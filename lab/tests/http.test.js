import test from 'node:test';
import assert from 'node:assert/strict';
import { openLab } from '../store.js';
import { makeServer } from '../server.js';

test('API HTTP: roles, bandejas, asignación simultánea y seguimiento',async t=>{
  const store=openLab();
  const server=makeServer(store);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close()});
  const base='http://127.0.0.1:'+server.address().port;
  async function req(path,body,token){
    const r=await fetch(base+path,{method:body?'POST':'GET',
      headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
      body:body?JSON.stringify(body):undefined});
    return {status:r.status,result:await r.json()};
  }
  const central=(await req('/api/lab/session',{role:'central'})).result.token;
  const luna=(await req('/api/lab/session',{role:'driver',driverId:1})).result.token;
  const sol=(await req('/api/lab/session',{role:'driver',driverId:2})).result.token;
  const action=(token,body)=>req('/api/lab/action',body,token);
  assert.equal((await req('/api/lab/state')).status,401);
  assert.equal((await action(luna,{action:'ready',orderId:1})).status,403);
  assert.equal((await action(luna,{action:'readyOffer',orderId:2,target:1})).status,403);
  assert.equal((await action(luna,{action:'refreshFleet'})).status,403);
  assert.equal((await action(central,{action:'move'})).status,403);
  const offers=await Promise.all([action(central,{action:'offer',orderId:1,target:1}),action(central,{action:'offer',orderId:1,target:2})]);
  assert.equal(offers.filter(x=>x.status===200).length,1);
  const offer=offers.find(x=>x.status===200).result;
  const driver=offer.driverId===1?luna:sol;
  const other=offer.driverId===1?sol:luna;
  const response={action:'respond',offerId:offer.offerId,decision:'accepted'};
  assert.equal((await action(other,response)).status,404);
  assert.equal((await action(driver,response)).status,200);
  assert.equal((await action(driver,{action:'collect',orderId:1,position:1})).status,200);
  assert.equal((await action(driver,{action:'advance',orderId:1,to:'on_the_way'})).status,200);
  assert.equal((await action(driver,{action:'move'})).status,200);
  const tracking=await req('/api/lab/track?code=LAB-0001');
  assert.equal(tracking.result.status,'on_the_way');
  assert.ok(tracking.result.rider);
  assert.equal((await action(driver,{action:'advance',orderId:1,to:'delivered'})).status,200);
  assert.equal((await req('/api/lab/track?code=LAB-0001')).result.rider,null);
  const page=await fetch(base+'/');
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/leaflet@1\.9\.4/);
  assert.doesNotMatch(html,/href="\/original-map"/);
  assert.equal((await fetch(base+'/original-map')).status,404);
  const layerScript=await fetch(base+'/map-layers.js');
  assert.equal(layerScript.status,200);
  const layers=await layerScript.text();
  assert.match(layers,/tile\.openstreetmap\.org/);
  assert.match(layers,/Ortoimagen IGAC 2024/);
  assert.equal((await fetch(base+'/lab-map.js')).status,200);
  assert.equal((await fetch(base+'/plan.js')).status,404);
  assert.equal((await fetch(base+'/app.js')).status,200);
  assert.equal((await fetch(base+'/lab.css')).status,200);
});
