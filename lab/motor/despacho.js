// Despacho: ofertas, turnos, recogidas, recorrido y cambios de estado.
import { haversineDistance } from '../../src/utils.js';
import { nextDeliveryState } from '../../src/workflow.js';
import { coordinates, riders } from '../fixtures.js';
import { GPS_MAX_MS, OFFER_MS, statusNames, check } from './base.js';

export function motorDespacho({ one, rows, put, iso, now, event, job, driver, expire }, { ready }) {
  function candidates(id, preview = false) {
    const o = job(id);
    if (o.status !== 'pending' || (!o.ready && !preview) || o.scenario === 'recoger' || o.pickup_lat == null) return [];
    return rows("SELECT d.user_id id,u.name,d.lat,d.lng FROM drivers d JOIN users u ON u.id=d.user_id JOIN lab_duty s ON s.driver_id=d.user_id WHERE s.on_duty=1 AND s.gps_ms>=? AND d.status='available' AND NOT EXISTS(SELECT 1 FROM lab_offers f WHERE f.driver_id=d.user_id AND f.state='open' AND f.expires_ms>?)",
      now()-GPS_MAX_MS, now()).map(d => ({
        id:d.id, name:d.name, meters: Math.round(1000*haversineDistance(d.lat,d.lng,o.pickup_lat,o.pickup_lng)),
      })).sort((a,b) => a.meters-b.meters || a.id-b.id);
  }
  function offerTo(id, driverId = null) {
    expire();
    const o = job(id);
    check(o.status==='pending' && o.ready && o.scenario!=='recoger', 'Este pedido todavía no admite despacho.');
    const current = one("SELECT * FROM lab_offers WHERE order_id=? AND state='open'",id);
    if (current) {
      check(driverId===null || driverId===current.driver_id,'Ya tiene una oferta activa.');
      return { offerId:current.id, driverId:current.driver_id, repeated:true };
    }
    const allowed = candidates(id);
    const chosen = driverId===null ? allowed[0] : allowed.find(d=>d.id===driverId);
    check(chosen,'Sin repartidor elegible. Comprueba el turno, la carga y la antigüedad del GPS.');
    const result = put("INSERT INTO lab_offers(order_id,driver_id,state,expires_ms) VALUES(?,?,'open',?)", id, chosen.id, now()+OFFER_MS);
    event(id, chosen.id, 'offer', 'Oferta en la bandeja de '+chosen.name+'.');
    return { offerId:Number(result.lastInsertRowid), driverId:chosen.id, repeated:false };
  }
  function readyAndOffer(id,driverId) {
    // Either both actions succeed, or the order stays in the previous state.
    ready(id);
    return offerTo(id,driverId);
  }
  function respond(offerId, driverId, decision) {
    const f=one('SELECT * FROM lab_offers WHERE id=? AND driver_id=?',offerId,driverId);
    check(f,'Esta oferta no está en tu bandeja.',404);
    check(['accepted','declined'].includes(decision),'Respuesta inválida.',400);
    if(f.state===decision) return;
    check(f.state==='open' && f.expires_ms>now(),'Esta oferta ya se cerró.');
    if(decision==='accepted'){
      const d=driver(driverId);
      check(d.status==='available' && d.on_duty && d.gps_ms>=now()-GPS_MAX_MS,'Actualiza el turno y el GPS de prueba.');
      const changed=put("UPDATE orders SET status='assigned',driver_id=?,assigned_at=? WHERE id=? AND status='pending' AND driver_id IS NULL",driverId,iso(),f.order_id);
      check(changed.changes===1,'Ya se asignó el pedido.');
      put("UPDATE drivers SET status='busy' WHERE user_id=?",driverId);
    }
    put('UPDATE lab_offers SET state=? WHERE id=?',decision,offerId);
    event(f.order_id,driverId,decision,decision==='accepted'?'El repartidor aceptó.':'El repartidor devolvió la oferta.');
  }
  function transition(id, driverId, to) {
    const o=job(id);
    check(o.driver_id===driverId,'Pedido fuera de tu turno.',403);
    if (o.status===to) return;
    check(nextDeliveryState(o.status)===to,'Ese paso no corresponde al estado actual.');
    if(to==='picked_up'){
      const pending=one('SELECT COUNT(*) n FROM lab_stops WHERE order_id=? AND collected=0',id).n;
      check(pending===0,'Confirma todas las recogidas antes de salir.');
    }
    put('UPDATE orders SET status=? WHERE id=?',to,id);
    if(to==='delivered'){
      put('UPDATE orders SET delivered_at=? WHERE id=?',iso(),id);
      put("UPDATE drivers SET status=CASE WHEN (SELECT on_duty FROM lab_duty WHERE driver_id=?)=1 THEN 'available' ELSE 'offline' END WHERE user_id=?",driverId,driverId);
    }
    event(id,driverId,to,statusNames[to]+'.');
  }
  function collect(id, driverId, position) {
    const o=job(id);
    check(o.driver_id===driverId,'Pedido fuera de tu turno.',403);
    const stop=one('SELECT * FROM lab_stops WHERE order_id=? AND position=?',id,position);
    check(stop,'Parada desconocida.',404);
    if(stop.collected) return;
    check(o.status==='assigned','El pedido no admite esta recogida.');
    put('UPDATE lab_stops SET collected=1 WHERE order_id=? AND position=?',id,position);
    // A confirmed mock pickup places the simulated motorcycle at the stop.
    put('UPDATE drivers SET lat=?,lng=?,last_seen=? WHERE user_id=?',stop.lat,stop.lng,iso(),driverId);
    put('UPDATE lab_duty SET gps_ms=? WHERE driver_id=?',now(),driverId);
    event(id,driverId,'stop','Recogida en '+stop.label+'.');
    if(!one('SELECT 1 FROM lab_stops WHERE order_id=? AND collected=0',id)) transition(id,driverId,'picked_up');
  }
  function move(driverId, step) {
    const d=driver(driverId);
    check(d.on_duty,'Activa el turno de prueba.');
    const unit=riders.find(r=>r.id===driverId);
    const active=one("SELECT * FROM orders WHERE driver_id=? AND status IN ('assigned','picked_up','on_the_way')",driverId);
    const target=active?.status==='assigned' ? one('SELECT lat,lng FROM lab_stops WHERE order_id=? AND collected=0 ORDER BY position LIMIT 1',active.id)
      : active?.dropoff_lat!=null ? {lat:active.dropoff_lat,lng:active.dropoff_lng} : coordinates(unit);
    let lat=d.lat, lng=d.lng;
    if(step!==undefined){
      // Only a relative step from the simulated motorcycle is supported.
      // Reject late clicks from an old order, stop, or browser tab.
      check(active && active.id===step?.orderId && active.status===step.phase && d.gps_ms===step.since,
        'El reparto cambió. Revisa la ruta actual.');
      check(Number.isInteger(step.east)&&Number.isInteger(step.north)&&Math.hypot(step.east,step.north)<=1010,
        'Paso de ensayo inválido.',400);
      const canMove = active.status==='assigned' || (active.status==='on_the_way' && active.dropoff_lat!=null);
      check(canMove || (!step.east && !step.north),'Esta parada no tiene recorrido activo.');
      lat+=step.north/1105750;
      lng+=step.east/1112900;
      check(haversineDistance(lat,lng,1.33452,-74.84141)<1.2,'Fuera del área de ensayo.',400);
    }else if(active && (active.status==='assigned'||(active.status==='on_the_way'&&active.dropoff_lat!=null))){
      // Legacy panel without the original road graph.
      lat+=(target.lat-lat)*0.55;
      lng+=(target.lng-lng)*0.55;
    }
    put('UPDATE drivers SET lat=?,lng=?,last_seen=? WHERE user_id=?',lat,lng,iso(),driverId);
    put('UPDATE lab_duty SET gps_ms=? WHERE driver_id=?',Math.max(d.gps_ms+1,now()),driverId);
    if(active) put('INSERT INTO location_history(driver_id,order_id,lat,lng,timestamp) VALUES(?,?,?,?,?)',driverId,active.id,lat,lng,iso());
  }
  function duty(driverId,on) {
    check(typeof on === 'boolean','Turno inválido.',400);
    const d=driver(driverId);
    check(d.status!=='busy','Termina la entrega antes de cerrar el turno.');
    if(!on){
      const f=one("SELECT id FROM lab_offers WHERE driver_id=? AND state='open'",driverId);
      if(f) respond(f.id,driverId,'declined');
    }
    put('UPDATE lab_duty SET on_duty=? WHERE driver_id=?',Number(on),driverId);
    put('UPDATE drivers SET status=? WHERE user_id=?',on?'available':'offline',driverId);
    if(on) move(driverId);
  }
  return { candidates, offerTo, readyAndOffer, respond, transition, collect, move, duty };
}
