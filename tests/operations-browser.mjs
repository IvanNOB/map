import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export async function checkScreens({origin, admin, rider, rest, order, r}) {
  const {chromium}=await import(pathToFileURL(process.env.GHOST_QA_PLAYWRIGHT).href);
  const browser=await chromium.launch({executablePath:process.env.GHOST_QA_BROWSER,headless:true});
  const dir=process.env.GHOST_QA_SCREENSHOTS;
  if(dir) mkdirSync(dir,{recursive:true});
  const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
  // Sin internet: GHOST_QA_VENDOR apunta a una carpeta node_modules con leaflet, lucide y chart.js.
  if(process.env.GHOST_QA_VENDOR) await ctx.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\//,route=>{
    const ruta=new URL(route.request().url()).pathname.replace(/^\/npm\//,'/').replace(/^\/([^/@]+)@[^/]+/,'/$1');
    route.fulfill({path:join(process.env.GHOST_QA_VENDOR,ruta)}).catch(()=>route.abort());
  });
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
    await shot('01-despacho');
    await page.locator('#btn-new-order').click();
    await page.locator('#customer_name').fill('Cliente de pantalla');
    await page.locator('#order-restaurant').selectOption(String(r.id));
    assert.equal(await page.locator('#pickup_address').inputValue(),'Punto de prueba');
    await page.locator('#dropoff_address').fill('Punto B');
    await shot('02-nuevo-pedido');
    await page.locator('#btn-submit-order').click();
    await page.locator('#modal-new-order').waitFor({state:'hidden'});
    const tab = name=>page.locator('[data-tab="'+name+'"]').click();
    await tab('repartidores');
    await page.locator('#fleet-search').fill('Moto de prueba');
    await page.locator('#drivers-grid .driver-card').waitFor();
    await page.locator('.fleet-history summary').click();
    await page.locator('.fleet-history select').selectOption({label:'Moto de prueba'});
    await page.locator('.trail-controls:visible').waitFor();
    await page.locator('.trail-controls button').click();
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
    await page.setViewportSize({width:360,height:780});
    await page.locator('[data-mobile-target=inicio]').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),'overflow on mobile dispatch');
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.navbar-right > button, #btn-tools-toggle')].filter(b=>b.offsetParent).every(b=>b.getBoundingClientRect().height>=44)),'botones de la barra de menos de 44 px');
    await shot('06-admin-movil');
    await page.goto(origin+'/driver.html',{waitUntil:'domcontentloaded'});
    await page.locator('#app:visible #consent-location').waitFor();
    assert.equal(await page.locator('#consent-location').isChecked(),false);
    await page.locator('#tut-skip').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),'desborde a 360 px en el repartidor');
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.drv-nav-item')].every(b=>b.getBoundingClientRect().height>=44)),'menu del repartidor de menos de 44 px');
    await shot('07-repartidor');
    await ctx.grantPermissions(['geolocation'],{origin});
    await ctx.setGeolocation({latitude:1.34,longitude:-74.84,accuracy:5});
    await page.locator('#consent-location').check();
    await page.locator('#online-toggle').click();
    await page.waitForFunction(()=>document.querySelector('#gps-status-text')?.textContent.includes('GPS confirmado'));
    await page.locator('#consent-location').uncheck();
    assert.equal(await page.locator('#gps-status-text').textContent(),'GPS detenido');
    await page.locator('[data-panel="panel-semana"]').click();
    await page.waitForFunction(()=>document.querySelector('#weekly-commission')?.textContent.includes('%'));
    await page.goto(origin+'/customer.html?code='+encodeURIComponent(order.code),{waitUntil:'domcontentloaded'});
    await page.locator('#track-code',{hasText:order.code}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),'desborde a 360 px en el seguimiento');
    await shot('08-seguimiento');
    await page.goto(origin+'/restaurant.html',{waitUntil:'domcontentloaded'});
    await page.locator('#app:visible #order-form').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2),'desborde a 360 px en el restaurante');
    await shot('09-restaurante');
    assert.deepEqual(errors,[]);
    console.log('PASS · navegador escritorio y móvil, alta de pedido, flota, restaurantes, reportes, repartidor y seguimiento');
  } finally {await browser.close();}
}
