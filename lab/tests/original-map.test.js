import test from 'node:test';
import assert from 'node:assert/strict';
import { openLab } from '../store.js';
import { makeServer } from '../server.js';
import { loadOriginalMap,cartography } from '../original-map.js';

test('Original map is opt-in, pinned and read-only',async t=>{
  assert.equal(loadOriginalMap(null),null);
  assert.throws(()=>loadOriginalMap(new URL('./original-map.test.js',import.meta.url)),/no coincide/);
  const store=openLab();
  const server=makeServer(store,'<html>original map fixture</html>');
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>server.close(r));store.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const page=await fetch(url+'/original-map');
  assert.equal(page.status,200);
  assert.equal(await page.text(),'<html>original map fixture</html>');
  assert.match(page.headers.get('permissions-policy'),/geolocation=\(\)/);
  const payload=await (await fetch(url+'/api/lab/cartography')).json();
  assert.equal(payload.orders.length,2);
  assert.equal(payload.fleet.length,3);
  assert.equal(payload.orders[0].address,undefined);
  assert.equal(payload.fleet[0].id,undefined);
  assert.deepEqual(payload,cartography(store));
  const r=await fetch(url+'/api/lab/cartography',{method:'POST'});
  assert.equal(r.status,404);
});
