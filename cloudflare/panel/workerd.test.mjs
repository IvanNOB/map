import test from "node:test";
import { strict as assert } from "node:assert";
import { setTimeout as wait } from "node:timers/promises";
import { io } from "socket.io-client";

const origin = "http://127.0.0.1:8793";
const sockets = [];
function connect(role, transports) {
  const client = io(origin, {
    autoConnect:false, forceNew:true, reconnection:false, transports,
    auth:{role}, timeout:3500, extraHeaders:{Origin:origin}
  });
  sockets.push(client);
  return new Promise((resolve, reject) => {
    client.once("connect_error", reject);
    client.once("connect", () => resolve(client));
    client.connect();
  });
}
async function until(testFn, name) {
  for (let i=0;i<100;i++) {
    if (testFn()) return;
    await wait(50);
  }
  assert.fail(name);
}

test("round trip con clientes Socket.IO 4 en workerd", {timeout:30000}, async t => {
  t.after(() => sockets.forEach(s => s.close()));
  // Primero el WebSocket en frío. Una llamada HTTP previa ocultaba el cierre 1001.
  await assert.rejects(connect("unknown",["websocket"]), /denied/);
  assert.equal(await (await fetch(origin+"/health")).text(),"PANEL_LAB");
  const endpoint = origin+"/socket.io/?EIO=4&transport=polling";
  assert.equal((await fetch(endpoint,{headers:{origin:"https://foreign.invalid"}})).status,403);

  const admin = await connect("admin", ["polling","websocket"]);
  await until(()=>admin.io.engine.transport.name==="websocket","polling no llegó a WebSocket");
  console.log("OK upgrade polling -> websocket");
  const driver = await connect("driver", ["websocket"]);
  const rest = await connect("restaurant", ["polling"]);
  assert.equal(driver.io.engine.transport.name, "websocket");
  assert.equal(rest.io.engine.transport.name, "polling");
  const seen=[], forbidden=[];
  admin.on("point", data => seen.push(data));
  rest.on("point", data => forbidden.push(data));
  assert.equal(await rest.timeout(3000).emitWithAck("point", {lat:5}), false);
  for(let i=0;i<8;i++) {
    assert.equal(await driver.timeout(3000).emitWithAck("point", {i}),true);
  }
  await until(()=>seen.length===8,"faltan puntos en la central");
  assert.deepEqual(seen.map(row=>row.i),[0,1,2,3,4,5,6,7]);
  const audio = Buffer.from([0,1,255,87]);
  assert.deepEqual(Buffer.from(await driver.timeout(3000).emitWithAck("echo",audio)),audio);
  let pings=0;
  driver.io.on("ping",()=>pings++);
  await until(()=>pings>=2,"falta heartbeat");
  assert.deepEqual(forbidden,[]);
  assert.ok(admin.connected && driver.connected && rest.connected);
  const sid = driver.id;
  driver.disconnect();
  const reconnected = await connect("driver", ["websocket"]);
  assert.notEqual(reconnected.id,sid);
  assert.equal(await reconnected.timeout(3000).emitWithAck("point",{i:8}),true);
  await until(()=>seen.length===9,"no se reanudó la sala");
  assert.deepEqual(seen[8],{i:8});
  console.log("OK directo, permisos, binarios, latidos y vuelta tras desconexión");
});
