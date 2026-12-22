import test from 'node:test';
import assert from 'node:assert/strict';
import { openLab, OFFER_MS } from '../store.js';
import { labAction, labProfile } from '../actions.js';
import { askGhosty } from '../ghosty.js';
import { buildShop } from '../shop.js';

function setup(t){
  let clock=Date.now();
  const s=openLab(':memory:',()=>clock,false);
  t.after(()=>s.close());
  const cart={action:'checkout',receipt:'LAB-TEST-WEB',scenario:'personal',lines:[{id:'burger',quantity:2}]};
  const desk=payload=>labAction(s,labProfile({role:'central'}),payload);
  const rider=(driverId,payload)=>labAction(s,labProfile({role:'driver',driverId}),payload);
  return {s,cart,desk,rider,tick:n=>clock+=n};
}
test('El carrito solo admite productos del LAB, aplica el precio local y no duplica envíos',t=>{
  const {s,cart,desk,rider}=setup(t);
  assert.equal(s.snapshot().orders.length,0);
  for(const lines of [[],[{}],[{id:'other',quantity:1}],[{id:'burger',quantity:0}],
    [{id:'burger',quantity:100}],cart.lines.concat(cart.lines)]){
    assert.throws(()=>desk({...cart,lines}));
  }
  assert.throws(()=>rider(2,cart),/perfil/);
  assert.equal(desk({...cart,lines:[{...cart.lines[0],price:1,phone:'omit'}]}).code,'LAB-0001');
  assert.equal(desk(cart).repeated,true);
  assert.throws(()=>desk({...cart,lines:[{id:'wings',quantity:1}]}),/carrito/);
  const {orders}=s.snapshot();
  assert.equal(orders.length,1);
  assert.equal(orders[0].web.subtotal,36000);
  assert.equal(orders[0].web.lines[0].phone,undefined);
  assert.equal(orders[0].accuracy,8);
});
test('La cocina confirma las dos comandas antes del despacho y Ghosty no puede saltarse la espera',t=>{
  const {s,cart,desk,rider}=setup(t);
  const lines=[...cart.lines,{id:'coffee',quantity:1}];
  assert.throws(()=>desk({...cart,lines}),/entrega/);
  const {id,code}=desk({...cart,scenario:'multiple',lines});
  assert.equal(s.track(code).preparing,false);
  const kitchen=(shop,to)=>desk({action:'kitchen',orderId:id,shop,to});
  assert.throws(()=>kitchen('miga','ready'),/orden/);
  assert.throws(()=>rider(2,{action:'kitchen',orderId:id,shop:'brasa',to:'preparing'}),/perfil/);
  kitchen('brasa','preparing');
  assert.equal(s.track(code).preparing,true);
  kitchen('brasa','ready');
  assert.equal(s.track(code).ready,false);
  assert.throws(()=>s.readyAndOffer(id,2),/confirmación/);
  assert.throws(()=>askGhosty(s,'Z ofrece '+code+' a Sol'),/despacho/);
  kitchen('miga','preparing');
  kitchen('miga','ready');
  assert.equal(s.track(code).ready,true);
  assert.equal(s.snapshot().orders[0].web.subtotal,45000);
  const {offerId}=askGhosty(s,'Z ofrece '+code+' a Sol');
  assert.equal(s.snapshot(2).orders[0].web,undefined);
  assert.equal(s.snapshot(2).orders[0].destination,null);
  s.respond(offerId,2,'accepted');
  s.collect(id,2,1);
  assert.throws(()=>s.advance(id,2,'on_the_way'));
  s.collect(id,2,2);
  s.advance(id,2,'on_the_way');
  assert.equal(s.track(code).rider.name,'Sol');
  s.advance(id,2,'delivered');
  assert.equal(s.track(code).rider,null);
  assert.equal(s.snapshot(2).fleet[0].status,'available');
  assert.equal(s.snapshot(2).orders[0].destination,null);
});
test('Las ofertas devueltas y vencidas no provocan otro envío',t=>{
  const {s,cart,desk,tick}=setup(t);
  const {id}=desk(cart);
  assert.throws(()=>s.kitchen(id,'miga','preparing'),/local/);
  s.kitchen(id,'brasa','preparing');
  s.kitchen(id,'brasa','ready');
  s.respond(s.offer(id,2).offerId,2,'declined');
  assert.deepEqual(s.snapshot().orders[0].returned,[2]);
  s.offer(id,1);
  tick(OFFER_MS+1);
  const order=s.snapshot().orders[0];
  assert.equal(order.offer,null);
  assert.deepEqual(order.returned.sort(),[1,2]);
  assert.equal(s.snapshot(1).orders.length,0);
});
test('Los escenarios de regalo, sin GPS y retiro no heredan el GPS del comprador',t=>{
  const {s,cart,desk}=setup(t);
  for(const [scenario,expected] of [['regalo','Casa del destinatario'],['manual','Portería del patio de prueba'],['recoger','Recogida en el local']]){
    const {id,code}=desk({...cart,scenario,receipt:'LAB-'+scenario.toUpperCase()});
    const o=s.snapshot().orders[0];
    assert.equal(o.address,expected);
    assert.equal(o.accuracy,null);
    assert.equal(!!o.destination,scenario==='regalo');
    if(scenario==='recoger'){
      s.kitchen(id,'brasa','preparing');
      s.kitchen(id,'brasa','ready');
      assert.throws(()=>s.offer(id,2));
      s.pickupByCustomer(id);
      assert.equal(s.track(code).status,'delivered');
    }
  }
});
test('El generador exige los archivos verificados y excluye los servicios externos',{skip:!process.env.GHOST_LAB_SHOP},()=>{
  const shop=buildShop(process.env.GHOST_LAB_SHOP);
  assert.match(shop,/connect-src 'none'/);
  assert.doesNotMatch(shop,/wa\.me\/|pay\.nequi|\.supabase\.co|<script [^>]*src=|https:\/\/servicioghost\.es/);
  assert.match(shop,/id="submitDemo"/);
});
