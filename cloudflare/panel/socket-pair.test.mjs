import test from "node:test";
import { strict as assert } from "node:assert";
import { EventEmitter, once } from "node:events";
import { PairEngine, checkTransport, routeSocket } from "./socket-pair.mjs";

const root = "https://lab.invalid/socket.io/?transport=";
const ws = root+"websocket&EIO=4";
const http = root+"polling&EIO=4";
const upgrade = {upgrade:"WebSocket", origin:"https://lab.invalid"};
function request(url=ws,headers=upgrade,method="GET") { return new Request(url,{headers,method}); }
class Endpoint extends EventTarget {
  readyState=0;
  sent=[];
  accept() { this.readyState=1; }
  send(value) { this.sent.push(value); }
  close(code) { this.readyState=3;this.code=code; }
  input(data) { this.dispatchEvent(new MessageEvent("message",{data})); }
}
function rig(prepare, timeout) {
  const engine=new PairEngine({maxPayload:6});
  const accepted=[];
  const io={engine:{handleUpgrade(req,transport,head){
    const accept=()=>engine.handleUpgrade(req,transport,head,socket=>accepted.push({req,socket,transport}));
    if(prepare) prepare(req,transport,accept);
    else accept();
  }}};
  const options={pair:()=>[{},new Endpoint()],reply:(webSocket,headers)=>({status:101,webSocket,headers}),timeout};
  return {open:(req=request())=>routeSocket(req,io,()=>assert.fail(),options),engine,accepted};
}
test("el polling sigue en su manejador original",async()=>{
  const req=request(http,{});
  assert.equal(await routeSocket(req,{},r=>r===req),true);
});
test("rechaza origen externo en los dos transportes y conserva el origen nativo",()=>{
  const foreign={origin:"https://lab.invalid.example"};
  assert.equal(checkTransport(request(ws,{...upgrade,...foreign})),403);
  assert.equal(checkTransport(request(http,foreign)),403);
  assert.equal(checkTransport(request(ws,{upgrade:"websocket"})),0);
  assert.equal(checkTransport(request(ws,{...upgrade,origin:"null"})),403);
});
test("ruta, versión, sid, método y transporte se validan antes de aceptar",()=>{
  for(const url of [ws+"&sid=",ws+"&sid=x&sid=y",ws+"&transport=polling",ws+"&EIO=4",ws.replace("4","3"),http,ws.replace("socket.io","otra")])
    assert.ok(checkTransport(request(url))>=400);
  assert.equal(checkTransport(request(ws,{})),400);
  assert.equal(checkTransport(request(ws,upgrade,"POST")),400);
  assert.equal(checkTransport(request(http,{},"DELETE")),405);
  assert.equal(checkTransport(request(ws+"&sid=dkA-4_Z")),0);
});
test("una sesión que Engine.IO deniega nunca se acepta",async()=>{
  const lab=rig((req,socket,accept)=>{socket.destroy();accept();});
  assert.equal((await lab.open()).status,400);
  assert.equal(lab.accepted.length,0);
});
test("una excepción o un validador sin respuesta no dejan sockets",async()=>{
  const fail=rig(()=>{throw Error()});
  const wait=rig(()=>{},15);
  assert.equal((await fail.open()).status,500);
  assert.equal((await wait.open()).status,504);
  assert.equal(fail.engine.active.size+wait.engine.active.size,0);
});
test("múltiples upgrades, cabeceras y cookies permanecen separados",async()=>{
  const lab=rig((req,sock,accept)=>setTimeout(accept,req.url.endsWith("A")?15:0));
  lab.engine.on("headers",(headers,req)=>headers.push("Vary: Origin","X-Private: do-not-emit","Set-Cookie: "+req.headers.cookie));
  const results=await Promise.all(["A","B"].map(sid=>lab.open(request(ws+"&sid="+sid,
    {...upgrade,cookie:"token="+sid,"cf-connecting-ip":"192.0.2.1"}))));
  for (const [i,r] of results.entries()) {
    assert.equal(r.status,101);
    assert.equal(r.headers.get("vary"),"Origin");
    assert.equal(r.headers.has("x-private"),false);
    assert.equal(r.headers.get("set-cookie"),"token="+["A","B"][i]);
  }
  assert.notEqual(results[0].webSocket,results[1].webSocket);
  assert.equal(lab.accepted[0].req.connection.remoteAddress,"192.0.2.1");
  assert.equal(lab.accepted[0].req.connection.encrypted,true);
  assert.equal(lab.engine.active.size,2);
  lab.engine.close();
  assert.equal(lab.engine.active.size,0);
});
test("texto y binarios conservan tipo y orden",async()=>{
  const lab=rig();await lab.open();
  const {socket}=lab.accepted[0], got=[];
  socket.on("message",(data,bin)=>got.push([data,bin]));
  socket.endpoint.input("0hola");
  socket.endpoint.input(new Uint8Array([0,1,255]).buffer);
  assert.deepEqual(got,[["0hola",false],[Buffer.from([0,1,255]),true]]);
  await new Promise((ok,fail)=>socket.send("2probe",err=>err?fail(err):ok()));
  assert.deepEqual(socket.endpoint.sent,["2probe"]);
  socket.close();
});
test("corta exceso de bytes UTF-8, sin eventos posteriores",async()=>{
  const lab=rig();await lab.open();
  const {socket}=lab.accepted[0];let closed=0;
  socket.on("close",()=>closed++);
  socket.on("message",()=>assert.fail());
  socket.endpoint.input("íííí");
  socket.endpoint.input("late");
  socket.close();
  assert.equal(socket.endpoint.code,1009);
  assert.equal(closed,1);
  assert.equal(lab.engine.active.size,0);
});
test("los errores de envío terminan la sesión y avisan al transporte",async()=>{
  const lab=rig();await lab.open();
  const {socket}=lab.accepted[0];
  socket.endpoint.send=()=>{throw Error("lab")};
  const done=once(socket,"close");
  const error=await new Promise(resolve=>socket.send("ping",{},resolve));
  assert.match(error.message,/lab/);
  await done;
  assert.equal(lab.engine.active.size,0);
});
test("al desaparecer el móvil se libera el canal una sola vez",async()=>{
  const lab=rig();await lab.open();
  const {socket}=lab.accepted[0];let closed=0;
  socket.on("close",()=>closed++);
  socket.endpoint.dispatchEvent(new Event("close"));
  socket.endpoint.dispatchEvent(new Event("error"));
  assert.equal(closed,1);
  assert.equal(lab.engine.active.size,0);
});
