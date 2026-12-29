// Todas las solicitudes van al mismo puerto local del runner desechable.
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
const clients=[];
export function release() { for(const socket of clients)socket.disconnect(); }
async function until(predicate, message) {
  for(let i=0;i<100;i++){if(predicate())return;await delay(40);}
  assert.fail(message);
}
export async function start({admin,rest,rider,api,origin}) {
  assert.equal(origin,"http://127.0.0.1:8793");
  const open=(options={})=>new Promise((resolve,reject)=>{
    const s=io(origin,{autoConnect:false,forceNew:true,reconnection:false,
      transports:["websocket"],timeout:5000,extraHeaders:{Origin:origin},...options});
    clients.push(s);
    s.once("connect_error",reject).once("connect",()=>resolve(s));
    s.connect();
  });
  await assert.rejects(open(),/No autenticado/);
  await assert.rejects(open({auth:{token:"inválido"}}),/Token invalido/);
  await assert.rejects(open({query:{order_code:"TEST-MISSING"}}),/Pedido no disponible/);
  const desk=await open({extraHeaders:{Origin:origin,Cookie:"token="+admin},transports:["polling","websocket"]});
  const driver=await open({auth:{token:rider}});
  const shop=await open({auth:{token:rest}});
  await until(()=>desk.io.engine.transport.name==="websocket","falló la mejora del panel");
  const own=[],publicFeed=[],positions=[],tracking=[],foreign=[],messages=[],received=[];
  driver.on("order:available",d=>publicFeed.push(d));
  driver.on("order:assigned",d=>own.push(d));
  desk.on("driver:location",d=>positions.push(d));
  shop.on("driver:location",d=>foreign.push(d));
  desk.on("chat:message",d=>messages.push(d));
  desk.on("order:new",d=>received.push(d));
  const settings=await api("/settings",rider);
  assert.equal(Object.hasOwn(settings,"vapid_private"),false);
  await api("/orders",null,undefined,401);
  const no=await shop.timeout(3000).emitWithAck("driver:update",{lat:1,lng:1});
  assert.equal(no.ok,false);
  console.log("PASS autenticación por sesión y por token, aislamiento de roles");
  let phone=driver;
  return {
    async pending(order) {
      await until(()=>received.length===1,"la central no recibió el pedido");
      assert.equal(received[0].code,order.code);
      assert.equal(order.status,"pending");
      await api("/orders/"+order.id+"/accept",rider,{},403);
      await api("/orders/"+order.id+"/auto-assign",admin,{},403);
      assert.deepEqual(publicFeed,[]);
      assert.deepEqual(own,[]);
      const customer=await open({query:{order_code:order.code}});
      customer.on("driver:location",d=>tracking.push(d));
    },
    async assigned(order) {
      await until(()=>own.length===1,"falta la asignación manual");
      assert.equal(own[0].code,order.code);
      assert.deepEqual(publicFeed,[]);
      console.log("PASS pedido ficticio despachado a una sola moto");
    },
    async location(order) {
      await until(()=>positions.length===2 && tracking.length===1,"filtro de ubicación al recoger");
      assert.equal(tracking[0].lat,1.34);
      phone.disconnect();
      await delay(80);
      phone=await open({auth:{token:rider}});
      const point={lat:1.341,lng:-74.847,captured_at:new Date().toISOString(),event_id:randomUUID()};
      const ack=await phone.timeout(4000).emitWithAck("driver:update",point);
      assert.equal(ack.freshness,"current");
      assert.equal((await api("/location/ping",rider,point)).duplicate,true);
      const older={...point,lat:1.33,event_id:randomUUID(),captured_at:new Date(Date.now()-150000).toISOString()};
      assert.equal((await phone.timeout(4000).emitWithAck("driver:update",older)).freshness,"delayed");
      await until(()=>positions.length===3 && tracking.length===2,"ubicación pendiente");
      assert.equal((await api("/track/"+order.code)).driver.lat,point.lat);
      assert.deepEqual(foreign,[]);
      phone.emit("chat:send",{body:"Ensayo aislado"});
      await until(()=>messages.length===1,"chat no recibido");
      assert.equal(messages[0].body,"Ensayo aislado");
      assert.equal(tracking.length,2);
      console.log("PASS GPS, cola tardía, deduplicación, reconexión y chat");
    },
    async delivered() {
      await delay(60);
      const point={lat:1.342,lng:-74.847,captured_at:new Date().toISOString(),event_id:randomUUID()};
      const ack=await phone.timeout(4000).emitWithAck("driver:update",point);
      assert.equal(ack.freshness,"current");
      await until(()=>positions.length===4,"se perdió el canal administrativo");
      assert.equal(tracking.length,2);
      assert.deepEqual(foreign,[]);
      console.log("PASS entrega sin exponer el siguiente GPS del repartidor");
    }
  };
}
