import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLab, OFFER_MS, GPS_MAX_MS } from '../store.js';
import { askGhosty } from '../ghosty.js';

function fixture(t) {
  let clock=Date.now();
  const s=openLab(':memory:',()=>clock);
  t.after(()=>s.close());
  return {s,tick:ms=>clock+=ms};
}
function order(s,id) {return s.snapshot().orders.find(o=>o.id===id)}
function add(s,scenario,reference='LAB-TEST') {
  const result=s.receive({receipt:reference,scenario,restaurant:'brasa'});
  s.ready(result.id);
  return result.id;
}
test('Recepción idempotente y rechazo de referencia reutilizada con otros datos',t=>{
  const {s}=fixture(t);
  const p={receipt:'LAB-XYZ',scenario:'personal',restaurant:'brasa'};
  const original=s.receive(p);
  assert.equal(s.receive(p).id,original.id);
  assert.throws(()=>s.receive({...p,restaurant:'miga'}));
});
test('Oferta exclusiva, consentimiento simulado y privacidad del destinatario',t=>{
  const {s}=fixture(t);
  const result=s.offer(1);
  assert.equal(s.offer(1).offerId,result.offerId);
  const other=result.driverId===1?2:1;
  assert.throws(()=>s.respond(result.offerId,other,'accepted'));
  assert.equal(s.snapshot(result.driverId).orders[0].destination,null);
  s.respond(result.offerId,result.driverId,'accepted');
  const destination=s.snapshot(result.driverId).orders[0].destination;
  assert.ok(destination);
  assert.ok(Math.abs(destination.lat-1.33452)<0.01);
  assert.ok(Math.abs(destination.lng+74.84141)<0.01);
  assert.throws(()=>s.offer(1,other));
  assert.equal(s.snapshot(other).orders.length,0);
});
test('Recogida múltiple, entrega y liberación del repartidor',t=>{
  const {s}=fixture(t);
  const id=add(s,'multiple'),offer=s.offer(id);
  s.respond(offer.offerId,offer.driverId,'accepted');
  s.move(offer.driverId);
  assert.equal(s.snapshot().fleet.find(d=>d.id===offer.driverId).status,'busy');
  assert.throws(()=>s.advance(id,offer.driverId,'delivered'));
  s.collect(id,offer.driverId,1);
  assert.equal(order(s,id).status,'assigned');
  s.collect(id,offer.driverId,2);
  assert.equal(order(s,id).status,'picked_up');
  s.advance(id,offer.driverId,'on_the_way');
  s.advance(id,offer.driverId,'delivered');
  assert.equal(order(s,id).status,'delivered');
  assert.equal(s.track(order(s,id).code).rider,null);
  assert.equal(s.snapshot().fleet.find(d=>d.id===offer.driverId).status,'available');
});
test('Destino regalo, referencia manual y retirada en establecimiento',t=>{
  const {s}=fixture(t);
  const gift=add(s,'regalo','LAB-REGALO'),manual=add(s,'manual','LAB-MANUAL'),pickup=add(s,'recoger','LAB-PICKUP');
  assert.equal(order(s,gift).source,'Destinatario de prueba');
  assert.equal(order(s,manual).destination,null);
  assert.ok(order(s,manual).address);
  assert.throws(()=>s.offer(pickup));
  s.pickupByCustomer(pickup);
  assert.equal(order(s,pickup).status,'delivered');
});
test('Ofertas vencidas y GPS desactualizado',t=>{
  const {s,tick}=fixture(t);
  const f=s.offer(1);
  tick(OFFER_MS+1);
  assert.equal(order(s,1).offer,null);
  assert.throws(()=>s.respond(f.offerId,f.driverId,'accepted'));
  tick(GPS_MAX_MS+1);
  assert.throws(()=>s.offer(1));
  s.move(1);
  assert.equal(s.offer(1).driverId,1);
});
test('Ghosty ejecuta comandos de laboratorio y conserva idempotencia',t=>{
  const {s}=fixture(t);
  assert.match(askGhosty(s,'Z resumen').reply,/despacho/i);
  assert.match(askGhosty(s,'Z ¿Quién puede recoger LAB-0001?').reply,/Luna/);
  const first=askGhosty(s,'Z ofrece LAB-0001 a Luna');
  assert.equal(askGhosty(s,'Z ofrece LAB-0001 a Luna').offerId,first.offerId);
});
test('Persistencia local entre reinicios',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ghost-lab-'));
  try {
    const file=join(dir,'data.sqlite');
    let s=openLab(file);
    const id=add(s,'personal');
    const f=s.offer(id);
    s.close();
    s=openLab(file);
    try{assert.equal(order(s,id).offer.id,f.offerId)}finally{s.close()}
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test('Listo y ofrecer es una sola operación reversible e idempotente',t=>{
  const {s}=fixture(t);
  assert.equal(order(s,2).preview.length,2);
  assert.equal(order(s,2).candidates.length,0);
  const initial=s.snapshot().events.length;
  assert.throws(()=>s.readyAndOffer(2,3),/elegible/);
  assert.equal(s.snapshot().events.length,initial);
  assert.equal(order(s,2).ready,false);
  const offer=s.readyAndOffer(2,2);
  assert.equal(order(s,2).ready,true);
  assert.equal(s.readyAndOffer(2,2).offerId,offer.offerId);
  assert.equal(s.snapshot().events.length,initial+2);
  assert.throws(()=>s.readyAndOffer(2,1));
  assert.throws(()=>s.offer(1,2));
  s.respond(offer.offerId,2,'declined');
  assert.equal(s.offer(1,2).driverId,2);
});

test('Una señal vencida oculta la ubicación. La renovación respeta cada turno',t=>{
  const {s,tick}=fixture(t);
  const offer=s.offer(1,1);
  s.respond(offer.offerId,1,'accepted');
  tick(GPS_MAX_MS+1);
  const stale=s.track('LAB-0001').rider;
  assert.equal(stale.fresh,false);
  assert.equal(stale.lat,undefined);
  assert.equal(stale.lng,undefined);
  assert.equal(s.refreshFleet().count,2);
  assert.ok(s.track('LAB-0001').rider.lat);
  assert.equal(s.snapshot().fleet[2].fresh,false);
  assert.deepEqual(order(s,2).preview.map(d=>d.id),[2]);
});

test('Pasos simulados acotados y privacidad al cerrar el reparto',t=>{
  const {s}=fixture(t);
  const offer=s.offer(1,2);
  s.respond(offer.offerId,2,'accepted');
  const before=s.snapshot(2).fleet[0];
  const step={orderId:1,phase:'assigned',since:before.lastSeen,east:-315,north:155};
  assert.throws(()=>s.move(2,{...step,east:5000}),/inválido/);
  assert.throws(()=>s.move(2,{...step,orderId:2}),/cambió/);
  s.move(2,step);
  const rider=s.track('LAB-0001').rider;
  assert.ok(rider.lng<before.lng && rider.lat>before.lat);
  assert.throws(()=>s.move(2,step),/cambió/);
  s.collect(1,2,1);
  const {fleet:[d],orders:[o]}=s.snapshot(2);
  assert.equal(d.lat,o.stops[0].lat);
  assert.equal(d.lng,o.stops[0].lng);
  s.advance(1,2,'on_the_way');
  s.advance(1,2,'delivered');
  const closed=s.snapshot(2).orders[0];
  assert.equal(closed.address,null);
  assert.equal(closed.destination,null);
  assert.equal(s.track('LAB-0001').rider,null);
});
