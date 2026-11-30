// Start a loopback-only instance with new synthetic records and no external credentials.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const probe = createServer();
await new Promise(resolve => probe.listen(0,'127.0.0.1',resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = 'http://127.0.0.1:'+port;
const temp = mkdtempSync(join(tmpdir(),'ghost-ops-'));
const env = {PORT:String(port), BIND_HOST:'127.0.0.1', DB_PATH:join(temp,'qa.sqlite'), JWT_SECRET:randomUUID(), TZ:'UTC'};
for (const key of ['PATH','SystemRoot','TEMP','TMP','HOME']) if (process.env[key]) env[key]=process.env[key];
if (process.env.GHOST_QA_POSTGRES === '1' && process.env.GITHUB_ACTIONS === 'true') {
  env.DATABASE_URL='postgres://ghost_test:test_local_only@127.0.0.1:5432/ghost_ops_ci';
}
const child = spawn(process.execPath,['server.js'],{env,stdio:['ignore','ignore','pipe']});
let logs='';
child.stderr.on('data',d=>{logs=(logs+d).slice(-1500)});
const exited = new Promise(resolve=>child.once('exit',resolve));
async function api(path, token, body, status=200) {
  const res = await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.text();
  assert.equal(res.status,status,path+' returned '+res.status+' '+data.slice(0,100));
  return res.headers.get('content-type')?.includes('json') ? JSON.parse(data) : data;
}
try {
  for(let attempt=0;attempt<100;attempt++){
    if(child.exitCode !== null) throw Error('Test server exited '+logs);
    if(await fetch(origin+'/api/health').then(r=>r.ok,()=>false)) break;
    await delay(100);
  }
  const login = async(email,password)=>(await api('/auth/login',null,{email,password})).token;
  const admin = await login('admin@agencia.com','admin123'), password=randomUUID();
  const r = await api('/restaurants',admin,{name:'Café de prueba',email:'cafe@example.invalid',address:'Punto de prueba',password},201);
  const second = await api('/restaurants',admin,{name:'Cocina de prueba',email:'cocina@example.invalid',password},201);
  const rest = await login('cafe@example.invalid',password);
  const details='/restaurants/'+r.id+'/details';
  const entry=await api(details+'/entries',admin,{title:'Menú de prueba',kind:'product',price:5000},201);
  assert.ok(entry.entry_key);
  const hrs=await fetch(origin+'/api'+details+'/hours',{method:'PUT',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json'},body:JSON.stringify({hours:'Lun a vie, 8–18'})});
  assert.equal(hrs.status,200);
  assert.equal((await api(details,admin)).hours,'Lun a vie, 8–18');
  assert.equal((await api(details,admin)).entries[0].price,5000);
  await api(details,rest,undefined,403);
  const driver = await api('/drivers',admin,{name:'Moto de prueba',email:'moto@example.invalid',password},201);
  const rider = await login('moto@example.invalid',password);
  const order = await api('/orders',admin,{restaurant_id:r.id,customer_name:'Cliente de prueba',pickup_address:'Punto A',dropoff_address:'Punto B',items:'Café',amount:3000},201);
  assert.equal(order.restaurant_id,r.id);
  assert.equal((await api('/restaurants/'+r.id+'/board',admin))[0].code,order.code);
  await api('/orders/'+order.id+'/assign',admin,{driver_id:driver.id});
  const path='/orders/'+order.id+'/status';
  await api(path,rest,{status:'picked_up'},403);
  await api('/orders/'+order.id+'/route',rest,undefined,403);
  let point={lat:1.33,lng:-74.84,event_id:randomUUID(),captured_at:new Date().toISOString()};
  const ping=()=>api('/location/ping',rider,point);
  assert.equal((await ping()).freshness,'current');
  const track=()=>api('/track/'+order.code);
  assert.equal((await track()).driver.lat,null);
  assert.deepEqual((await track()).route,[]);
  await api(path,rider,{status:'picked_up'});
  point={...point,lat:1.34,event_id:randomUUID(),captured_at:new Date().toISOString()};
  await ping();
  assert.equal((await ping()).duplicate,true);
  assert.equal((await track()).driver.lat,1.34);
  const trail=await api('/drivers/'+driver.id+'/trail',admin);
  assert.equal(trail.points.length,2);
  await api('/drivers/'+driver.id+'/trail',rest,undefined,403);
  const captured=(await api('/location/heartbeat',rider,{})).last_location_at;
  assert.equal(Date.parse(captured),Date.parse(point.captured_at));
  await api(path,rider,{status:'on_the_way'});
  await api(path,rider,{status:'delivered'});
  assert.equal((await track()).driver.lat,null);
  assert.deepEqual((await track()).route,[]);
  assert.deepEqual(await api('/restaurants/'+r.id+'/board',admin),[]);
  const q='?restaurant_id='+r.id+'&from=2020-01-01&to=2040-01-01';
  const driverStats=(await api('/drivers',admin)).find(d=>d.id===driver.id);
  assert.equal(Number(driverStats.deliveries_today),1);
  assert.equal(Number(driverStats.earnings_today),3000);
  const draft=await api('/ghosty/voice',admin,{command:'Crea un pedido de prueba'});
  assert.equal(draft.action,'draft_order');
  assert.match((await api('/ghosty/voice',admin,{command:'Cuántos pedidos hay hoy'})).reply,/creados hoy: 1/);
  const summary=await api('/reports/summary'+q,admin);
  assert.equal(summary.total_revenue,3000);
  assert.equal(summary.total_orders,1);
  assert.equal(Number(summary.previous.orders),0);
  assert.equal((await api('/reports/summary?restaurant_id='+second.id,admin)).total_orders,0);
  const stats=await api('/reports/dashboard'+q,admin);
  assert.equal(stats.orders_by_hour.reduce((a,b)=>a+b,0),1);
  assert.equal(stats.driver_ranking[0].name,'Moto de prueba');
  assert.equal(Number(stats.daily[0].amount),3000);
  assert.match(await api('/reports/orders'+q,admin),new RegExp(order.code));
  assert.match(await api('/reports/orders'+q+'&format=pdf',admin),/^%PDF/);
  await api('/reports/summary?from=2030-02-31',admin,undefined,400);
  await api('/reports/dashboard',rider,undefined,403);
  const sessionA=randomUUID(), sessionB=randomUUID();
  await api('/location/heartbeat',rider,{session_id:sessionA});
  await api('/location/ping',rider,{...point,event_id:randomUUID(),session_id:sessionB,captured_at:new Date().toISOString()});
  await api('/location/offline',rider,{session_id:sessionA});
  assert.notEqual((await api('/location/heartbeat',rider,{session_id:sessionB})).status,'offline');
  await api('/location/ping',rider,{...point,event_id:randomUUID(),session_id:sessionA},409);
  await api('/location/offline',rider,{session_id:sessionB});
  console.log('PASS · pedido, asignación, permisos, ubicación, cierre, filtros y exportación');
  const challenger = await api('/drivers',admin,{name:'Segunda moto',email:'segunda@example.invalid',password},201);
  const challengerToken = await login('segunda@example.invalid',password);
  const race = await api('/orders',admin,{customer_name:'Pedido competitivo de prueba',pickup_address:'Origen',dropoff_address:'Destino',amount:3000},201);
  const accepted = await Promise.all([rider,challengerToken].map(token =>
    fetch(origin+'/api/orders/'+race.id+'/accept',{method:'POST',headers:{Authorization:'Bearer '+token}})
  ));
  assert.deepEqual(accepted.map(result=>result.status).sort(),[200,409]);
  const winner = accepted[0].ok ? driver.id : challenger.id;
  assert.equal((await api('/orders',admin)).find(order=>order.id===race.id).driver_id,winner);
  console.log('PASS · pedido competitivo: una sola asignación entre dos repartidores');
  if(process.env.GHOST_QA_BROWSER) {
    const {checkScreens} = await import('./operations-browser.mjs');
    await checkScreens({origin,admin,rider,rest,order,driver,r});
  }
} finally {
  child.kill('SIGKILL'); await exited;
  rmSync(temp,{recursive:true,force:true,maxRetries:5});
}
