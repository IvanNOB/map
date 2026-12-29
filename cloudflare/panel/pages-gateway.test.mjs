import { strict as assert } from "node:assert";
import test from "node:test";
import gateway from "./pages-gateway.mjs";
const origin="https://preview.invalid";
function run() {
  const calls=[];
  const env={
    PANEL_ORIGIN:origin,
    ASSETS:{fetch(req){calls.push(["static",req]);return new Response("ok");}},
    PANEL:{
      idFromName:n=>{assert.equal(n,"flota");return 99;},
      get(id) {
        assert.equal(id,99);
        return {fetch(req){calls.push(["DO",req]);return new Response("ok");}};
      }
    }
  };
  return {env,calls,send:(path,params={})=>gateway.fetch(new Request(origin+path,params),env)};
}
test("las pantallas, la APK, el mapa y el cliente Socket.IO son estáticos",async()=>{
  const {calls,send}=run();
  for (const path of ["/","/driver.html","/restaurant.html","/central/central.enc","/reparto/","/socket.io/socket.io.js","/apk/ghost-repartidor-mapa.apk"])
    assert.equal((await send(path)).status,200);
  assert.ok(calls.length===7 && calls.every(([via])=>via==="static"));
});
test("API y socket ven el mismo objeto y reciben la solicitud original",async()=>{
  const {calls,send}=run();
  const path="/socket.io/?EIO=4&transport=websocket&sid=abc";
  await send(path,{headers:{upgrade:"websocket",origin,cookie:"test=1"}});
  await send("/api/location/ping",{method:"POST",headers:{"cf-connecting-ip":"192.0.2.5","x-forwarded-for":"wrong","x-forwarded-host":"wrong",authorization:"Bearer example"},body:"{}"});
  assert.deepEqual(calls.map(x=>x[0]),["DO","DO"]);
  assert.equal(calls[0][1].headers.get("upgrade"),"websocket");
  assert.equal(calls[0][1].headers.get("cookie"),"test=1");
  assert.equal(calls[0][1].url,origin+path);
  const req=calls[1][1];
  assert.equal(req.headers.get("x-forwarded-for"),"192.0.2.5");
  assert.equal(req.headers.has("x-forwarded-host"),false);
  assert.equal(req.headers.get("authorization"),"Bearer example");
  assert.equal(await req.text(),"{}");
});
test("un adelanto sin autorización nunca abre una sesión del dominio final",async()=>{
  const {calls,env,send}=run();
  assert.equal((await send("/api/orders",{headers:{origin:"https://elsewhere.invalid"}})).status,403);
  assert.equal((await send("/api/orders",{headers:{upgrade:"websocket"}})).status,404);
  assert.equal((await send("/index.html",{headers:{upgrade:"websocket"}})).status,404);
  env.PANEL_ORIGIN="https://different.invalid";
  assert.equal((await send("/api/auth/login")).status,403);
  delete env.PANEL;
  const res=await send("/api/orders");
  assert.equal(res.status,503);
  assert.match(res.headers.get("cache-control"),/no-store/);
  assert.deepEqual(calls,[]);
});
