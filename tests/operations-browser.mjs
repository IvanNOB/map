import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export async function checkScreens({origin, admin, rider, rest, order, driver, r}) {
  const {chromium}=await import(pathToFileURL(process.env.GHOST_QA_PLAYWRIGHT).href);
  const browser=await chromium.launch({executablePath:process.env.GHOST_QA_BROWSER,headless:true,args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
  const dir=process.env.GHOST_QA_SCREENSHOTS;
  if(dir) mkdirSync(dir,{recursive:true});
  const ctx=await browser.newContext({viewport:{width:1672,height:941},serviceWorkers:'block'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('console',msg=>{if(msg.type()==='error' && msg.text().includes('repartidor')) console.warn(msg.text())});
  page.on('pageerror',e=>{console.warn(e.stack);errors.push(e.message);});
  async function shot(name){
    if(!dir)return;
    await page.waitForFunction(()=>!document.querySelector('#toast-container .toast') && !document.querySelector('#ghost-welcome:not(.hidden)'),null,{timeout:12000});
    await page.screenshot({path:join(dir,name+'.png'),animations:'disabled',timeout:10000});
  }
  try{
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.evaluate(({admin,rider,rest})=>{
      localStorage.setItem('token',admin); localStorage.setItem('driver_token',rider); localStorage.setItem('rest_token',rest);
    },{admin,rider,rest});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#app:visible #btn-new-order').waitFor();
    await page.locator('#quick-replies-row').waitFor();
    for (const viewport of [{width:1366,height:768},{width:390,height:844}]) {
      await page.setViewportSize(viewport);
      const chatSize=await page.locator('#chat-messages').evaluate(el=>el.getBoundingClientRect().height);
      assert.ok(chatSize>=210,'Chat message area must remain readable: '+chatSize);
      const composer=await page.locator('#chat-input').evaluate(el=>el.getBoundingClientRect().width);
      assert.ok(composer>=70,'Composer must remain usable: '+composer);
    }
    await page.setViewportSize({width:1672,height:941});


    await page.locator('#btn-new-order').click();
    await page.locator('#customer_name').fill('Cliente de pantalla');
    await page.locator('#order-restaurant').selectOption(String(r.id));
    assert.equal(await page.locator('#pickup_address').inputValue(),'Punto de prueba');
    await page.locator('#dropoff_address').fill('Punto B');
    await shot('02-nuevo-pedido');
    await page.evaluate(async token => {
      const driverSocket = io({auth:{token},forceNew:true});
      await new Promise((resolve,reject)=>{driverSocket.once('connect',resolve);driverSocket.once('connect_error',reject);});
      window.qaOffer = new Promise(resolve => driverSocket.once('order:available', order => {
        driverSocket.disconnect();
        resolve(order);
      }));
    },rider);
    await page.locator('#btn-submit-order').click();
    const offered = await page.evaluate(() => window.qaOffer);
    assert.ok(offered.id);

    await page.locator('#modal-new-order').waitFor({state:'hidden'});
    await page.locator('#orders-list .order-card').first().waitFor();
    assert.equal(await page.locator('#desk-orders, #desk-gps').count(),0);
    await page.locator('#order-search').click();
    assert.ok(await page.locator('#order-search').evaluate(el => el === document.activeElement));
    await page.locator('#desk-follow').uncheck();
    await page.locator('#desk-follow').check();
    await page.locator('#desk-period').selectOption('today');
    await page.locator('#desk-period').selectOption('');
    await page.locator('#desk-add').click();
    await page.locator('#modal-new-driver:visible').waitFor();
    await page.locator('#btn-cancel-driver-form').first().click();
    const media = await page.evaluate(async ({admin,rider,id})=>{
      const central=io({auth:{token:admin},forceNew:true}), mobile=io({auth:{token:rider},forceNew:true});
      try {
        await Promise.all([central,mobile].map(s=>new Promise((ok,no)=>{s.once('connect',ok);s.once('connect_error',no);})));
        const call=crypto.randomUUID(), offer=new Promise(ok=>mobile.once('desk:signal',ok));
        const send=(s,m)=>s.timeout(4000).emitWithAck('desk:signal',m);
        const accepted=await send(central,{id:call,kind:'offer',sdp:'test offer',driverId:id});
        if(!accepted)throw Error('Oferta rechazada');
        const incoming=await offer, answer=new Promise(ok=>central.once('desk:signal',ok));
        await send(mobile,{id:call,kind:'answer',sdp:'test answer'});const reply=await answer;
        await send(central,{id:call,kind:'end'});
        mobile.on('desk:image',(bytes,ack)=>ack(new Uint8Array(bytes)[0]===137));
        const image=await central.timeout(5000).emitWithAck('desk:image',{driverId:id,data:new Uint8Array([137,80,78,71,13,10,26,10]).buffer});
        return [incoming.kind,reply.kind,image];
      } finally {central.disconnect();mobile.disconnect();}
    },{admin,rider,id:driver.id});
    assert.deepEqual(media,['offer','answer',true]);
    await ctx.grantPermissions(['camera','microphone'],{origin});
    const mobilePage=await ctx.newPage();
    try {
      await mobilePage.goto(origin+'/driver.html',{waitUntil:'domcontentloaded'});
      await mobilePage.locator('#app:visible').waitFor();
      await page.locator('#chat-contacts [data-driver="'+driver.id+'"]').click();
      await page.locator('#desk-video').click();
      await mobilePage.locator('dialog[open] [data-answer]').click({timeout:30000});
      await page.waitForFunction(()=>document.querySelector('dialog[open] video')?.readyState>=2,null,{timeout:30000});
      await mobilePage.waitForFunction(()=>document.querySelector('dialog[open] video')?.readyState>=2);
      await page.locator('dialog[open] [data-end]').click();
      await mobilePage.locator('dialog[open]').waitFor({state:'hidden'});
    } finally {await mobilePage.close();}
    await shot('01-despacho');
    const tab = name=>page.locator('[data-tab="'+name+'"]').click();
    await tab('repartidores');
    await page.locator('#fleet-search').fill('Moto de prueba');
    await page.locator('#drivers-grid .driver-card').waitFor();
    await page.locator('.fleet-history summary').click();
    await page.locator('.fleet-history select').selectOption({label:'Moto de prueba'});
    await page.locator('.trail-controls:visible').waitFor();
    await page.locator('.trail-controls button').click();
    await page.locator('#fleet-search').scrollIntoViewIfNeeded();
    await shot('03-flota');
    const ack = await page.evaluate(async token => {
      const s=io({auth:{token},transports:['websocket'],forceNew:true});
      try {
        await new Promise((resolve,reject)=>{s.once('connect',resolve); s.once('connect_error',reject);});
        const event={event_id:crypto.randomUUID(),captured_at:new Date().toISOString(),lat:1.34,lng:-74.84};
        const first=await s.timeout(4000).emitWithAck('driver:update',event);
        const retry=await fetch('/api/location/ping',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(event)}).then(r=>r.json());
        return [first.ok,first.transport,retry.duplicate];
      } finally {s.disconnect();}
    },rider);
    assert.deepEqual(ack,[true,'socket',true]);
    await tab('restaurantes');
    await page.locator('#partner-list button',{hasText:'Café de prueba'}).click();
    await page.locator('#partner-board article').first().waitFor();
    await shot('05-restaurantes');
    await tab('reportes');
    await page.locator('#reports-summary:visible').waitFor();
    await page.locator('#report-restaurant').selectOption(String(r.id));
    await page.waitForFunction(()=>document.querySelector('#summary-total-revenue').textContent.replace(/\D/g,'')==='3000');
    await shot('04-reportes');
    await page.setViewportSize({width:390,height:844});
    await page.locator('[data-mobile-target=inicio]').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),'overflow on mobile dispatch');
    await shot('06-admin-movil');
    const headers = {Authorization:'Bearer '+admin};
    const orderRows = await (await page.request.get(origin+'/api/orders',{headers})).json();
    const created = orderRows.find(o => o.customer_name === 'Cliente de pantalla');
    const assignment = await page.request.post(origin+'/api/orders/'+created.id+'/assign',{headers,data:{driver_id:driver.id}});
    assert.ok(assignment.ok(), 'asignar el pedido de pantalla');
    await page.goto(origin+'/driver.html',{waitUntil:'domcontentloaded'});
    await page.locator('#app:visible #consent-location').waitFor();
    assert.equal(await page.locator('#consent-location').isChecked(),false);
    await page.locator('#tut-skip').click();
    await shot('07-repartidor');
    await page.evaluate(async token => {
      const central = io({auth:{token}, forceNew:true});
      await new Promise((resolve,reject) => {central.once('connect',resolve);central.once('connect_error',reject);});
      window.qaSOS = new Promise(resolve => central.once('driver:sos', data => {central.disconnect();resolve(data);}));
    },admin);
    await page.locator('#btn-sos').click();
    await page.locator('#sos-confirm').click();
    await page.waitForFunction(() => document.querySelector('#sos-result').textContent.includes('Alerta enviada'));
    const sos = await page.evaluate(() => window.qaSOS);
    assert.equal(sos.id,driver.id);
    assert.equal(sos.lat,undefined);
    await page.locator('#sos-dialog button[autofocus]').click();

    await ctx.grantPermissions(['geolocation'],{origin});
    await ctx.setGeolocation({latitude:1.34,longitude:-74.84,accuracy:5});
    await page.locator('#consent-location').check();
    await page.locator('#online-toggle').click();
    await page.waitForFunction(()=>document.querySelector('#gps-status-text')?.textContent.includes('GPS confirmado'));
    // Observe a real browser geolocation change in a separate admin socket.
    await page.evaluate(async token=>{
      const central=io({auth:{token},forceNew:true});
      await new Promise((ok,no)=>{central.once('connect',ok);central.once('connect_error',no);});
      window.qaMovingGPS=new Promise(resolve=>{
        central.on('driver:location',p=>{if(Math.abs(p.lat-1.3406)<0.000001){central.disconnect();resolve(p);}});
      });
    },admin);
    const movedAt=Date.now();
    await ctx.setGeolocation({latitude:1.3406,longitude:-74.8406,accuracy:5});
    const movingPoint=await page.evaluate(()=>Promise.race([window.qaMovingGPS,new Promise((_,reject)=>setTimeout(()=>reject(new Error('GPS movement not delivered within 6s')),6000))]));
    assert.equal(movingPoint.id,driver.id);
    assert.ok(Date.now()-movedAt<6000);
    console.log('PASS · movimiento GPS recibido por la central sin recargar');
    await page.locator('#consent-location').uncheck();
    assert.equal(await page.locator('#gps-status-text').textContent(),'GPS detenido');
    // Simulate a native watcher failure and recovery, without a physical Android.
    await page.evaluate(() => {
      window.qaWatch={starts:0,removed:0,nativePaths:[],original:window.Capacitor};
      window.Capacitor={...(window.Capacitor||{}),isNativePlatform:()=>true,isPluginAvailable:()=>true,Plugins:{...(window.Capacitor?.Plugins||{}),CapacitorHttp:{post:async({url,headers,data})=>{
        window.qaWatch.nativePaths.push(new URL(url).pathname);
        const r=await fetch(url,{method:'POST',headers,body:JSON.stringify(data)});
        return {status:r.status,data:await r.json()};
      }},BackgroundGeolocation:{
        addWatcher:async(options,callback)=>{
          const id=++window.qaWatch.starts;
          if(id===1) setTimeout(()=>callback(null,{code:'TEMPORARY'}),50);
          else setTimeout(()=>callback({latitude:1.341,longitude:-74.841,accuracy:5,speed:0,time:Date.now()}),50);
          return String(id);
        },
        removeWatcher:async()=>{window.qaWatch.removed++;}
      }}};
    });
    await page.locator('#consent-location').check();
    await page.locator('#online-toggle').click();
    await page.waitForFunction(()=>window.qaWatch.starts===2 && document.querySelector('#gps-status-text')?.textContent.includes('GPS confirmado'),null,{timeout:15000});
    assert.equal(await page.evaluate(()=>window.qaWatch.removed),1);
    await page.evaluate(()=>{window.qaGpsAlerts=[]; window.ghostAlert=msg=>window.qaGpsAlerts.push(msg);});
    const sendGpsRequest=()=>page.evaluate(async ({token,id})=>{
      const r=await fetch('/api/push/notify',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({driver_id:id,title:'Ghost · Solicitud GPS',body:'Solicitud de prueba'})});
      if(!r.ok)throw Error('GPS request HTTP '+r.status);
    },{token:admin,id:driver.id});
    await sendGpsRequest();
    await page.waitForFunction(()=>window.qaWatch.starts===3 && window.qaGpsAlerts.some(m=>m.title.includes('Recuperando GPS')));
    assert.equal(await page.evaluate(()=>window.qaWatch.removed),2);
    assert.ok(await page.evaluate(()=>window.qaWatch.nativePaths.includes('/api/location/ping') && window.qaWatch.nativePaths.includes('/api/location/heartbeat')));
    await page.locator('#consent-location').uncheck();
    await page.waitForFunction(()=>window.qaWatch.removed===3 && window.qaWatch.nativePaths.includes('/api/location/offline'));
    await sendGpsRequest();
    await page.waitForFunction(()=>window.qaGpsAlerts.some(m=>m.title.includes('Solicitud de ubicación')));
    assert.equal(await page.evaluate(()=>window.qaWatch.starts),3);
    assert.equal(await page.locator('#consent-location').isChecked(),false);
    console.log('PASS · solicitud remota recupera el GPS solo durante turno autorizado');
    assert.equal(await page.locator('#gps-status-text').textContent(),'GPS detenido');
    await page.evaluate(()=>{window.Capacitor=window.qaWatch.original;});
    console.log('PASS · recuperación del watcher nativo simulado y parada por consentimiento');

    await page.locator('[data-panel="panel-semana"]').click();
    await page.waitForFunction(()=>document.querySelector('#weekly-commission')?.textContent.includes('%'));
    await page.goto(origin+'/customer.html?code='+encodeURIComponent(order.code),{waitUntil:'domcontentloaded'});
    await page.locator('#track-code',{hasText:order.code}).waitFor();
    await page.goto(origin+'/restaurant.html',{waitUntil:'domcontentloaded'});
    await page.locator('#app:visible #order-form').waitFor();
    const reloadPage=await ctx.newPage();
    try {
      await reloadPage.goto(origin,{waitUntil:'domcontentloaded'});
      await reloadPage.locator('#app:visible #btn-new-order').waitFor();
      await reloadPage.locator('#live-people-list .live-person').first().waitFor();
      const total=await reloadPage.locator('#live-people-list .live-person').count();
      const offline=await reloadPage.locator('#live-people-list .live-person').filter({hasText:'Desconectado'}).count();
      assert.equal(await reloadPage.locator('#stat-drivers').textContent(),(total-offline)+' / '+total);
      assert.equal(Number(await reloadPage.locator('#live-count').textContent()),total-offline);
      console.log('PASS · contador de repartidores coincide con los estados activos');
      const riderLabel=reloadPage.locator('#map .desk-rider-pin[title="Moto de prueba"]');
      await riderLabel.waitFor();
      assert.equal(await riderLabel.count(),1);
      assert.equal(await reloadPage.locator('#map .driver-label').count(),0);
      await reloadPage.reload({waitUntil:'domcontentloaded'});
      await reloadPage.locator('#app:visible #btn-new-order').waitFor();
      await riderLabel.waitFor();
      assert.equal(await riderLabel.count(),1);
      assert.equal(await reloadPage.locator('#map .driver-label').count(),0);
      assert.ok(await reloadPage.locator('#chat-messages').evaluate(e=>e.getBoundingClientRect().height)>=210);
      assert.ok(await reloadPage.locator('link[href="/css/console.css?v=ghost88"]').count());
      await riderLabel.hover();
      await reloadPage.locator('#map .driver-label').filter({hasText:'Moto de prueba'}).waitFor();
      await riderLabel.click();
      await reloadPage.locator('#map .leaflet-popup-content').filter({hasText:'GPS capturado'}).waitFor();
      console.log('PASS · marcador GPS único y chat al recargar');
    } finally {await reloadPage.close();}
    assert.deepEqual(errors,[]);
    console.log('PASS · navegador escritorio y móvil, alta de pedido, flota, restaurantes, reportes, repartidor y seguimiento');
  } finally {await browser.close();}
}
