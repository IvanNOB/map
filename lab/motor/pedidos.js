// Pedidos de ensayo: recibir, comprar, cocina y recogida en el local.
import { makeFixture, scenarios, places } from '../fixtures.js';
import { labMenu } from '../menu.js';
import { check } from './base.js';

export function motorPedidos({ one, rows, put, iso, now, event, job }) {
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
  function pickupByCustomer(id) {
    const o=job(id);
    check(o.scenario==='recoger' && o.ready,'La recogida en local aún no está lista.');
    if(o.status==='delivered') return;
    check(o.status==='pending','Estado incompatible.');
    put("UPDATE orders SET status='delivered',delivered_at=? WHERE id=?",iso(),id);
    put('UPDATE lab_stops SET collected=1 WHERE order_id=?',id);
    event(id,null,'delivered','El cliente recogió en el local.');
  }
  return { receive, checkout, tickets, kitchen, ready, pickupByCustomer };
}
