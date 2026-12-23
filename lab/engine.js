import { haversineDistance } from '../src/utils.js';
import { nextDeliveryState } from '../src/workflow.js';
import { coordinates, makeFixture, mapPoint, riders, scenarios, places } from './fixtures.js';
import { labMenu } from './menu.js';

export const GPS_MAX_MS = 5 * 60 * 1000;
export const OFFER_MS = 90_000;
export const statusNames = {
  pending: 'Por asignar', assigned: 'Asignado', picked_up: 'Recogido',
  on_the_way: 'En camino', delivered: 'Entregado', cancelled: 'Cancelado',
};

export class LabError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}

function check(ok, message, status) {
  if (!ok) throw new LabError(message, status);
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Shared domain logic. SQLite runs in Node for the local LAB and in memory
// in the portable browser edition. No access to a production data source.
export function createLabStore(db, schema, now = Date.now, examples = true) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
  const one = (sql, ...values) => db.prepare(sql).get(...values);
  const rows = (sql, ...values) => db.prepare(sql).all(...values);
  const put = (sql, ...values) => db.prepare(sql).run(...values);
  const atomic = fn => transaction(db, fn);
  const iso = () => new Date(now()).toISOString();

  function event(orderId, driverId, kind, message) {
    put('INSERT INTO lab_events(order_id,driver_id,kind,message,created_ms) VALUES(?,?,?,?,?)',
      orderId, driverId, kind, message, now());
  }
  function job(id) {
    const item = one('SELECT o.*,j.scenario,j.ready,j.receipt,j.location_source,j.accuracy_m FROM orders o JOIN lab_jobs j ON j.order_id=o.id WHERE o.id=?', id);
    check(item, 'Pedido de prueba desconocido.', 404);
    return item;
  }
  function driver(id) {
    const row = one('SELECT u.name,d.*,s.on_duty,s.gps_ms FROM drivers d JOIN users u ON u.id=d.user_id JOIN lab_duty s ON s.driver_id=d.user_id WHERE d.user_id=?', id);
    check(row, 'Repartidor de prueba desconocido.', 404);
    return row;
  }
  function expire() {
    const expired = rows("SELECT * FROM lab_offers WHERE state='open' AND expires_ms<=?", now());
    for (const offer of expired) {
      put("UPDATE lab_offers SET state='expired' WHERE id=?", offer.id);
      event(offer.order_id, offer.driver_id, 'expired', 'La oferta venció. Vuelve a la central.');
    }
  }
  function receive({ receipt, scenario, restaurant }) {
    check(typeof receipt === 'string' && /^LAB-[A-Z0-9-]{1,64}$/.test(receipt), 'Usa una referencia de prueba LAB.', 400);
    check(Object.hasOwn(scenarios, scenario) && ['brasa','miga'].includes(restaurant), 'Escenario de prueba inválido.', 400);
    const prior = one('SELECT order_id,scenario,restaurant FROM lab_jobs WHERE receipt=?', receipt);
    if (prior) {
      check(prior.scenario === scenario && prior.restaurant === restaurant, 'Esta referencia ya identifica otro pedido.');
      return { id: prior.order_id, code: job(prior.order_id).code, repeated: true };
    }
    const f = makeFixture(receipt, scenario, restaurant);
    const id = one('SELECT COALESCE(MAX(id),0)+1 n FROM orders').n;
    const code = 'LAB-' + String(id).padStart(4,'0');
    const first = f.stops[0];
    put('INSERT INTO orders(id,code,customer_name,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,items,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      id, code, 'Cliente de prueba', first.label, first.lat, first.lng, f.address, f.destination?.lat ?? null,
      f.destination?.lng ?? null, JSON.stringify(f.stops.map(s => ({ restaurant: s.key, quantity: 1 }))), iso());
    put('INSERT INTO lab_jobs(order_id,receipt,scenario,restaurant,location_source,accuracy_m,created_ms) VALUES(?,?,?,?,?,?,?)',
      id, receipt, scenario, restaurant, f.source, f.precision, now());
    for (const [i, stop] of f.stops.entries()) {
      put('INSERT INTO lab_stops(order_id,position,label,lat,lng) VALUES(?,?,?,?,?)', id, i+1, stop.label, stop.lat, stop.lng);
    }
    event(id, null, 'received', 'Pedido de ensayo registrado.');
    return { id, code, repeated: false };
  }
  function checkout({receipt,scenario,lines}) {
    check(Array.isArray(lines) && lines.length>0 && lines.length<=labMenu.length,'Carrito inválido.',400);
    const seen=new Set();
    const items=lines.map(line=>{
      const product=labMenu.find(p=>p.id===line?.id);
      check(product && !seen.has(product.id) && Number.isInteger(line.quantity) && line.quantity>=1 && line.quantity<=99,
        'Revisa los productos y cantidades del carrito.',400);
      seen.add(product.id);
      const {id,name,shop,price}=product;
      return {id,name,shop,price,quantity:line.quantity};
    });
    const shops=[...new Set(items.map(i=>i.shop))];
    check(shops.length===2 ? scenario==='multiple' : ['personal','regalo','manual','recoger'].includes(scenario),
      'La entrega no coincide con el carrito.',400);
    const result=receive({receipt,scenario,restaurant:shops[0]});
    if(result.repeated){
      check(job(result.id).items===JSON.stringify(items),'Este comprobante ya corresponde a otro carrito.');
      return result;
    }
    put('UPDATE orders SET items=? WHERE id=?',JSON.stringify(items),result.id);
    for(const shop of shops)put('INSERT INTO lab_kitchen(order_id,shop) VALUES(?,?)',result.id,shop);
    event(result.id,null,'shop','Servicios Ghost recibió el carrito de prueba.');
    return result;
  }
  function tickets(id) {
    return rows('SELECT shop,state FROM lab_kitchen WHERE order_id=?',id);
  }
  function kitchen(id,shop,to) {
    const ticket=tickets(id).find(t=>t.shop===shop);
    check(ticket,'El local no tiene este pedido.',404);
    if(ticket.state===to)return;
    check(job(id).status==='pending' && (ticket.state==='received' && to==='preparing' ||
      ticket.state==='preparing' && to==='ready'),'Confirma la preparación en orden.');
    put('UPDATE lab_kitchen SET state=? WHERE order_id=? AND shop=?',to,id,shop);
    event(id,null,'kitchen',places[shop].label+(to==='ready'?' terminó el pedido.':' aceptó el pedido.'));
    if(tickets(id).every(t=>t.state==='ready'))ready(id);
  }
  function ready(id) {
    const o = job(id);
    if (o.ready) return;
    check(tickets(id).every(t=>t.state==='ready'),'Espera la confirmación de cada restaurante.');
    check(o.status === 'pending', 'El pedido ya salió de preparación.');
    put('UPDATE lab_jobs SET ready=1 WHERE order_id=?', id);
    event(id, null, 'ready', 'El restaurante confirmó que está listo.');
  }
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
  function pickupByCustomer(id) {
    const o=job(id);
    check(o.scenario==='recoger' && o.ready,'La recogida en local aún no está lista.');
    if(o.status==='delivered') return;
    check(o.status==='pending','Estado incompatible.');
    put("UPDATE orders SET status='delivered',delivered_at=? WHERE id=?",iso(),id);
    put('UPDATE lab_stops SET collected=1 WHERE order_id=?',id);
    event(id,null,'delivered','El cliente recogió en el local.');
  }
  function snapshot(driverId = null) {
    atomic(expire);
    const all = driverId===null;
    const selected = all ? rows('SELECT id FROM orders ORDER BY id DESC')
      : rows("SELECT o.id FROM orders o WHERE o.driver_id=? OR EXISTS(SELECT 1 FROM lab_offers f WHERE f.order_id=o.id AND f.driver_id=? AND f.state='open') ORDER BY o.id DESC",driverId,driverId);
    const orders=selected.map(({id})=>{
      const o=job(id);
      const offer=one("SELECT id,driver_id driverId,expires_ms expires FROM lab_offers WHERE order_id=? AND state='open'",id) ?? null;
      const visible=all || (o.driver_id===driverId && !['delivered','cancelled'].includes(o.status));
      const shops=tickets(id);
      const lines=shops.length?JSON.parse(o.items):[];
      return {
        ...(all && shops.length ? {
          web:{shops:shops.map(t=>({...t,label:places[t.shop].label})),lines,
            subtotal:lines.reduce((sum,i)=>sum+i.price*i.quantity,0)},
          returned:rows("SELECT DISTINCT driver_id id FROM lab_offers WHERE order_id=? AND state IN ('declined','expired')",id).map(r=>r.id),
        }:{}),
        id, code:o.code, status:o.status, ready:!!o.ready, scenario:o.scenario,
        pickup:o.pickup_address, driverId:o.driver_id, receipt:all?o.receipt:undefined,
        stops:rows('SELECT position,label,lat,lng,collected FROM lab_stops WHERE order_id=? ORDER BY position',id)
          .map(s=>({position:s.position,label:s.label,collected:!!s.collected,...mapPoint(s.lat,s.lng)})),
        address:visible?o.dropoff_address:null, source:visible?o.location_source:null, accuracy:visible?o.accuracy_m:null,
        destination:visible && o.dropoff_lat!=null?mapPoint(o.dropoff_lat,o.dropoff_lng):null,
        offer, candidates:all && !offer && o.ready?candidates(id):[],
        preview:all && !offer && !o.ready?candidates(id,true):[],
      };
    });
    const fleet=(all?riders:riders.filter(r=>r.id===driverId)).map(r=>{
      const d=driver(r.id);
      return {id:r.id,name:r.name,...mapPoint(d.lat,d.lng),status:d.status,on:!!d.on_duty,
        fresh:d.gps_ms>=now()-GPS_MAX_MS,lastSeen:d.gps_ms};
    });
    const recent=all?rows('SELECT * FROM lab_events ORDER BY id DESC LIMIT 24')
      :rows('SELECT * FROM lab_events WHERE driver_id=? ORDER BY id DESC LIMIT 24',driverId);
    return {orders,fleet,events:recent,now:now()};
  }

  try {
    atomic(()=>{
      db.exec(schema);
      if(!one('SELECT id FROM users LIMIT 1')){
        for(const r of riders){
          const p=coordinates(r), online=r.id!==3;
          put("INSERT INTO users(id,name,email,password,role) VALUES(?,?,?,'!','driver')",r.id,r.name,'r'+r.id+'@lab.invalid');
          put('INSERT INTO drivers(user_id,status,lat,lng,last_seen) VALUES(?,?,?,?,?)',r.id,online?'available':'offline',p.lat,p.lng,iso());
          put('INSERT INTO lab_duty(driver_id,on_duty,gps_ms) VALUES(?,?,?)',r.id,Number(online),now());
        }
        if(examples){
          const first=receive({receipt:'LAB-INICIAL-1',scenario:'personal',restaurant:'brasa'});
          ready(first.id);
          receive({receipt:'LAB-INICIAL-2',scenario:'regalo',restaurant:'miga'});
        }
      }
    });
  } catch (err) { db.close(); throw err; }
  // Persist expiration even when the requested action subsequently fails.
  const write = fn => { atomic(expire); return atomic(fn); };
  return {
    snapshot, close:()=>db.close(), receive:p=>write(()=>receive(p)), ready:id=>write(()=>ready(id)),
    checkout:p=>write(()=>checkout(p)), kitchen:(id,shop,to)=>write(()=>kitchen(id,shop,to)),
    readyAndOffer:(id,d)=>write(()=>readyAndOffer(id,d)),
    offer:(id,d=null)=>write(()=>offerTo(id,d)), respond:(f,d,a)=>write(()=>respond(f,d,a)),
    refreshFleet:()=>write(()=>{
      const result=put('UPDATE lab_duty SET gps_ms=? WHERE on_duty=1',now());
      if(result.changes)event(null,null,'fleet','Se renovaron las señales ficticias del turno.');
      return {count:result.changes};
    }),
    move:(d,step)=>write(()=>move(d,step)), duty:(d,on)=>write(()=>duty(d,on)),
    collect:(id,d,pos)=>write(()=>collect(id,d,pos)), advance:(id,d,to)=>write(()=>transition(id,d,to)),
    pickupByCustomer:id=>write(()=>pickupByCustomer(id)),
    track(code){
      const o=one('SELECT id,code,status FROM orders WHERE code=?',code);
      check(o,'Código de prueba desconocido.',404);
      const detail=job(o.id);
      const moving=['assigned','picked_up','on_the_way'].includes(o.status);
      const d=moving && detail.driver_id?driver(detail.driver_id):null;
      const fresh=d && d.gps_ms>=now()-GPS_MAX_MS;
      return { code:o.code,status:o.status,ready:!!detail.ready,scenario:detail.scenario,
        preparing:tickets(o.id).some(t=>t.state!=='received'),
        rider:d?{name:d.name,...(fresh?mapPoint(d.lat,d.lng):{}),fresh}:null };
    },
  };
}
