// Lo que ve cada quien: central, repartidor y cliente.
import { mapPoint, places, riders } from '../fixtures.js';
import { GPS_MAX_MS, check } from './base.js';

export function motorVista({ one, rows, atomic, now, job, driver, expire }, { tickets }, { candidates }) {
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
  function track(code) {
    const o=one('SELECT id,code,status FROM orders WHERE code=?',code);
    check(o,'Código de prueba desconocido.',404);
    const detail=job(o.id);
    const moving=['assigned','picked_up','on_the_way'].includes(o.status);
    const d=moving && detail.driver_id?driver(detail.driver_id):null;
    const fresh=d && d.gps_ms>=now()-GPS_MAX_MS;
    return { code:o.code,status:o.status,ready:!!detail.ready,scenario:detail.scenario,
      preparing:tickets(o.id).some(t=>t.state!=='received'),
      rider:d?{name:d.name,...(fresh?mapPoint(d.lat,d.lng):{}),fresh}:null };
  }
  return { snapshot, track };
}
