// Shared operational panel for the original Cartagena del Chairá map.
// The portable edition supplies a local transport with the same lab rules.
const offline=typeof window.portableLab==='function';
const params=new URLSearchParams(location.search);
const readOnly=!offline && params.has('seguir');
const driverLink=!offline && [1,2,3].includes(Number(params.get('repartidor')));
const commerce=!!$('labShop');
let movingTrip=null,followingTrip=false;
const riderNames=['Luna','Sol','Río'];
const phases={pending:'En preparación',assigned:'Asignado',picked_up:'Recogido',on_the_way:'En camino',delivered:'Entregado',cancelled:'Cancelado'};
let page=readOnly?'track':driverLink?'driver':'central';
let riderId=driverLink?Number(params.get('repartidor')):1, chosenId=1, preferred=null;
let state=null,plan=null,candidates=[],liveOrder=null,chosenRider=null;
let token='',generation=0,busy=false,fetchSeq=0,signature='',serverOffset=0,viewKey='',receipt=null;
let disconnected=false,alerted=0,audio=null,sound=false,openForm=false;
const historyLines=[];
const panel=$('panel'),desk=document.createElement('section');
const layer=createDeskMap(id=>{
  if(!busy && page==='central'){preferred=id;renderDesk(true)}
});
const glyphs={
  box:'<path d="m3 7 9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5M12 12v10M7 5l9 5"/>',
  stars:'<path d="m10 3 2.5 6.5L19 12l-6.5 2.5L10 21l-2.5-6.5L1 12l6.5-2.5zM19 2v6m-3-3h6m-2 10v5m-2.5-2.5h5"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  route:'<circle cx="5" cy="6" r="3"/><circle cx="19" cy="18" r="3"/><path d="M8 6h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h9"/>',
};
const symbol=k=>glyphs[k]?`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${glyphs[k]}</svg>`:icon(k);
const control=(action,label,cls='',extra='')=>`<button type="button" class="${cls}" data-lab="${action}" ${extra}>${label}</button>`;
const accessible=label=>`aria-label="${plain(label)}" title="${plain(label)}"`;
const phase=o=>page==='track'?customerPhase(o):o.offer?'Esperando respuesta':o.status==='pending'&&o.ready?'Listo para recoger':startOfOrder(o)?'Recibido':phases[o.status];
const done=o=>o&&['delivered','cancelled'].includes(o.status);
const stageClass=o=>o.offer?'offer':done(o)?'done':o.ready?'ready':'waiting';
const role=()=>page==='driver'?{role:'driver',driverId:riderId}:{role:'central'};
const num=(n=0)=>String(n).padStart(2,'0');
// LAB_STORE_ADAPTER

document.title='Ghost Map 3.0 LAB · Cartagena del Chairá';
desk.id='labDesk';
desk.setAttribute('aria-label','Operación de prueba');
desk.innerHTML=`<button id="labHandle" aria-label="Ampliar mapa" aria-expanded="true"><span></span></button>
  <div id="labHead"></div><div id="labBody"><p>Abriendo la central…</p></div>
  <div id="labAct"></div><nav id="labNav" aria-label="Vistas del laboratorio"></nav>`;
panel.append(desk);
const head=$('labHead'),body=$('labBody'),foot=$('labAct'),nav=$('labNav');
$('openOps').insertAdjacentHTML('beforebegin',`<span id="labMode" role="status">LAB · Simulación</span>
  ${control('layers',icon('layers')+'<span>Capas</span>','labLayers',accessible('Capas y lugares'))}`);
const toggle=$('openOps');
const btnLayers=document.querySelector('.labLayers');
const visible=()=>panel.classList.contains('lab-show');
function openDesk(on=true){
  if(draft)return;
  files(false);endGaps(false);
  if(marking)finishMark(false);
  openPanel(false);toggleList(false);hidePin();
  panel.classList.toggle('lab-show',on);
  document.body.classList.toggle('lab-active',on);
  layer.show(on);
  toggle.innerHTML=on?icon('layers')+'<span>Tarifas</span>':icon('ride')+'<span>Operación</span>';
  toggle.setAttribute('aria-label',on?'Tarifas':'Operación');
  pressed('openOps',false);
  if(on && state)renderDesk(true);
  else if(!on)requestAnimationFrame(()=>fit());
}
window.openLabDesk=()=>openDesk(true);
toggle.onclick=()=>openDesk(!visible());
$('trackBtn').onclick=()=>openDesk(true);
btnLayers.onclick=()=>{
  openDesk(false);openPanel(true,'layers');
  pressed('openOps',false);
};
$('backOps').onclick=()=>openDesk(true);
$('locateMe').hidden=true;
if(readOnly || driverLink)document.body.classList.add('lab-restricted');
function fold(collapsed){
  panel.classList.toggle('lab-small',collapsed);
  $('labHandle').setAttribute('aria-label',collapsed?'Mostrar controles':'Ampliar mapa');
  $('labHandle').setAttribute('aria-expanded',String(!collapsed));
  requestAnimationFrame(()=>{size();layer.focusRoute()});
}
$('labHandle').onclick=()=>fold(!panel.classList.contains('lab-small'));
let startY;
$('labHandle').ontouchstart=e=>{startY=e.touches[0].clientY};
$('labHandle').ontouchend=e=>{
  const delta=e.changedTouches[0].clientY-startY;
  if(Math.abs(delta)>15){e.preventDefault();fold(delta>0)}
};

async function http(endpoint,body,key=token) {
  const response=await fetch('/api/lab/'+endpoint,{
    method:body?'POST':'GET',cache:'no-store',
    headers:{...(body?{'Content-Type':'application/json'}:{}),...(key?{Authorization:'Bearer '+key}:{})},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000)
  });
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Error de conexión.');
  return result;
}
function request(endpoint,payload){
  if(offline)return window.portableLab(role(),endpoint,payload);
  if(endpoint==='track')return http('track?code='+encodeURIComponent(payload.code),null,'');
  return http(endpoint,payload);
}
function connection(on){
  disconnected=!on;
  $('labMode').textContent=on?(offline?'LAB · Sin red':'LAB · Simulación'):'Sin conexión';
  $('labMode').classList.toggle('lost',!on);
}
function errorView(message) {
  connection(false);
  state=null;signature='';viewKey='';liveOrder=null;plan=null;
  layer.clear();
  head.innerHTML='<h2>Conexión interrumpida</h2>';
  body.innerHTML=`<p>${plain(message)}</p>`;
  foot.innerHTML=control('retry','Volver a conectar','lab-primary');
  nav.innerHTML='';
}
function beep() {
  if(!sound||!audio)return;
  for(const [delay,hz] of [[0,660],[.15,880]]){
    const osc=audio.createOscillator(),amp=audio.createGain(),start=audio.currentTime+delay;
    osc.frequency.value=hz;
    amp.gain.setValueAtTime(.001,start);amp.gain.exponentialRampToValueAtTime(.065,start+.02);
    amp.gain.exponentialRampToValueAtTime(.001,start+.21);
    osc.connect(amp);amp.connect(audio.destination);osc.start(start);osc.stop(start+.23);
  }
}
async function refresh(force=false){
  const ticket=++fetchSeq;
  try{
    const snapshot=readOnly?await request('track',{code:params.get('seguir')}):await request('state');
    if(ticket!==fetchSeq)return;
    connection(true);
    if(readOnly) {
      const {rider,...tracked}=snapshot;
      state={orders:[{...tracked,id:1,stops:[],driverId:rider?1:null}],fleet:rider?[{...rider,id:1,on:true}]:[],events:[]};
    } else {
      state=snapshot;
      serverOffset=state.now-Date.now();
    }
    const sig=JSON.stringify([state.orders,state.fleet,state.events]);
    const offer=page==='driver' && state.orders.find(o=>o.offer)?.offer;
    if(offer && offer.id!==alerted){
      alerted=offer.id;beep();toast('Nueva oferta de prueba para '+riderNames[riderId-1]);
    }
    if(sig!==signature || force){
      signature=sig;
      if(!openForm)renderDesk(force);
    }
  }catch(e){if(ticket===fetchSeq)errorView(e.message)}
}
async function switchDesk(to,driver=riderId) {
  if(busy || (readOnly && to!=='track') || (driverLink && (to!=='driver'||driver!==riderId)))return;
  movingTrip=null;followingTrip=false;
  const before=role(),turn=++generation;
  ++fetchSeq;openForm=false;preferred=null;page=to;riderId=driver;
  const current=role();
  const change=current.role!==before.role||current.driverId!==before.driverId;
  if(change||!state) {
    token='';state=null;signature='';viewKey='';plan=null;liveOrder=null;
    head.innerHTML=foot.innerHTML=nav.innerHTML='';
    body.innerHTML='<p>Abriendo vista…</p>';layer.clear();
  }
  fold(false);
  if(!offline && !readOnly && !token){
    try{
      const login=await http('session',current,'');
      if(turn!==generation)return;
      token=login.token;
    }catch(e){if(turn===generation)errorView(e.message);return}
  }
  if(turn===generation)await refresh(true);
}
function updateTimer(){
  for(const el of desk.querySelectorAll('[data-until]')){
    const remain=Math.max(0,Math.ceil((Number(el.dataset.until)-Date.now()-serverOffset)/1000));
    el.textContent=num(Math.floor(remain/60))+':'+num(remain%60);
  }
}
const countdown=offer=>`<time data-until="${offer.expires}"></time>`;

function navigation(){
  const count=state.orders.filter(o=>o.offer).length;
  nav.hidden=readOnly||driverLink;
  nav.innerHTML=nav.hidden?'':(shopEnabled?[
    ['central','box','Central'],['kitchen','city','Local'],['ghosty','stars','Ghosty'],['driver','ride','Reparto'],['track','route','Cliente']
  ]:[
    ['central','box','Central'],['driver','ride','Repartidor'],['track','route','Seguimiento'],['ghosty','stars','Ghosty']
  ]).map(([id,key,label])=>control(id,symbol(key)+label+(id==='driver'&&count?'<b>'+count+'</b>':''),'',`aria-pressed="${(followingTrip?'track':page)===id}"`)).join('');
}

function routeCard(o){
  const title=o.address || (o.offer?'Se revela al aceptar':'Sin dirección');
  const stops=o.stops.map(s=>`<div class="lab-stop ${s.collected?'is-done':''}">
    ${symbol(s.collected?'check':'city')}<div><small>${s.collected?'Recogido':o.stops.length>1?'Recogida '+s.position:'Recogida'}</small><strong>${plain(s.label)}</strong></div></div>`).join('');
  const pending=o.scenario==='manual'?'Referencia manual':o.scenario==='regalo'?'Entrega de regalo':'Entrega';
  const destination=o.scenario==='recoger'?'':`<div class="lab-stop final">${icon('pin')}<div><small>${pending}${plan.tariff?' · '+plain(plan.tariff.zone):''}</small><strong>${plain(title)}</strong></div></div>`;
  return `<div class="lab-route ${o.stops.length===1&&destination?'pair':''}">${stops}${destination}</div>`;
}

function metrics(o){
  if(o.scenario==='recoger')return '<p>El cliente pasa por el local. No requiere moto.</p>';
  if(o.offer && page==='driver')return '<p>La dirección de entrega se habilita cuando aceptes.</p>';
  if(o.scenario==='manual'&&!o.destination)return '<p>Sin GPS de entrega. Usa la referencia escrita.</p>';
  if(done(o))return '';
  const m=plan.total;
  return `<div class="lab-metrics">
    <div><strong>${m==null?'—':unit(m)}</strong><small>Ruta restante</small></div>
    <div><strong>${plan.minutes||'—'}</strong><small>Estimado</small></div>
    <div title="${plain(plan.tariff?.info||'')}"><strong class="${plan.tariff?.fee==='Por confirmar'?'lab-pending-fee':''}">${plain(plan.tariff?.fee?.replace(' COP','')||'—')}</strong><small>Tarifa del mapa</small></div>
  </div>${m==null && plan.legs.length?'<p class="lab-warn">No se encontró una vía conectada para este tramo.</p>':''}`;
}

function choices(o){
  if(o.scenario==='recoger'||done(o))return '';
  if(o.offer)return `<div class="lab-info">${icon('ride')}<div><strong>Oferta para ${plain(chosenRider?.name)}</strong><small>A la espera de aceptación</small></div>${countdown(o.offer)}</div>`;
  if(o.driverId)return `<div class="lab-info">${icon('ride')}<div><strong>${plain(chosenRider?.name)}</strong><small>${chosenRider?.fresh?'GPS simulado':'GPS vencido'}</small></div></div>`;
  const stale=needsSignal();
  const rows=candidates.map((d,i)=>{
    const selected=chosenRider?.id===d.id;
    const desc=d.leg?.total===0?'En el local':d.leg?unit(d.leg.total)+'<span> · '+eta(d.leg,false)+' hasta el local</span>':'Sin ruta vial';
    return control('choose',`<span class="lab-person">${icon('ride')}</span><div><strong>${plain(d.name)}</strong><small>${desc}</small></div>
      ${!i&&d.leg?'<em>Sugerido</em>':''}${selected?icon('check'):''}`,'lab-choice',`data-id="${d.id}" aria-pressed="${selected}"`);
  }).join('');
  return `<div class="lab-row lab-sub"><h3>Repartidor</h3><small>${candidates.length} disponibles</small></div>
    ${rows?'<div class="lab-choices" role="group" aria-label="Distancia hasta el restaurante">'+rows+'</div>':stale?
      '<p>La señal de prueba venció. Renueva el GPS para ver las motos disponibles.</p>':
      '<p>Sin motos disponibles. Revisa los turnos y las ofertas abiertas.</p>'}
    ${stale&&rows?control('renew','Renovar GPS de prueba','lab-link'):''}`;
}
function needsSignal(){
  return state.fleet.some(d=>d.on&&!d.fresh&&d.status==='available'&&!state.orders.some(o=>o.offer?.driverId===d.id));
}
function progress(o) {
  const labels=o.scenario==='recoger'?['Pedido recibido','Listo para recoger','Retirado en el local']:['Pedido recibido','Repartidor asignado','Pedido recogido','En camino','Entregado'];
  const current=o.scenario==='recoger'?done(o)?2:o.ready?1:0:['pending','assigned','picked_up','on_the_way','delivered'].indexOf(o.status);
  return '<ol class="lab-timeline">'+labels.map((label,i)=>`<li class="${i<=current?'passed':''}" ${i===current?'aria-current="step"':''}><span>${i<=current?icon('check'):''}</span>${label}</li>`).join('')+'</ol>';
}
function menu(o) {
  if(!o)return '';
  const completed=state.orders.filter(done);
  const active=state.orders.filter(item=>!done(item));
  const opt=item=>`<option value="${item.id}" ${item.id===o.id?'selected':''}>${plain(item.code)} · ${plain(item.pickup)} · ${phase(item)}</option>`;
  return `<div class="lab-picker">
    <select aria-label="Elegir pedido" id="labOrder">
      ${active.length?`<optgroup label="En curso (${active.length})">${active.map(opt).join('')}</optgroup>`:''}
      ${completed.length?`<optgroup label="Cerrados (${completed.length})">${completed.map(opt).join('')}</optgroup>`:''}
    </select>
    <strong>${o.code}</strong><span class="lab-phase ${stageClass(o)}">${phase(o)}</span>${icon('down')}
  </div>`;
}
function centralPage(o) {
  head.innerHTML=`<div class="lab-row"><h2>Despacho</h2>${control('new',icon('plus')+'Pedido','lab-add',accessible('Nuevo pedido'))}</div>
    <div class="lab-summary">${state.orders.filter(x=>!done(x)).length} en curso <i></i> ${state.orders.filter(done).length} entregados <i></i> ${state.fleet.filter(d=>d.on&&d.fresh).length} en turno con GPS</div>${menu(o)}`;
  if(!o){body.innerHTML='<p>Crea tu primer pedido de prueba.</p>';foot.innerHTML=shopEnabled?control('store','Abrir Servicios Ghost','lab-primary'):'';return}
  body.innerHTML=routeCard(o)+metrics(o)+choices(o);
  const id=o.driverId||o.offer?.driverId;
  if(done(o))foot.innerHTML=control('new','Nuevo pedido','lab-primary');
  else if(o.web&&!o.ready)foot.innerHTML=control('kitchen','Ver pedido en cocina'+symbol('arrow'),'lab-primary');
  else if(id)foot.innerHTML=control('riderView',(o.offer?'Ver oferta de ':'Abrir reparto de ')+plain(chosenRider?.name)+symbol('arrow'),'lab-primary');
  else if(o.scenario==='recoger')foot.innerHTML=control(o.ready?'pickup':'ready',o.ready?'Confirmar retiro en local':'Marcar listo','lab-primary');
  else if(!chosenRider && needsSignal())foot.innerHTML=control('renew','Renovar GPS de prueba','lab-primary');
  else {
    const suggested=chosenRider?plain(chosenRider.name):'repartidor';
    foot.innerHTML=(!o.ready && chosenRider?control('ready','Solo marcar listo','lab-link'):'')+
    (chosenRider?control(o.ready?'offer':'readyOffer',(o.ready?'Ofrecer a ':'Listo y ofrecer a ')+suggested+symbol('arrow'),'lab-primary'):
    control(o.ready?'driver':'ready',o.ready?'Revisar turnos':'Marcar listo','lab-primary'));
  }
}

function driverPage(o) {
  const d=state.fleet[0];
  const selector=driverLink?`<strong>${plain(d.name)}</strong>`:`<select id="labDriver" aria-label="Perfil de repartidor">${riderNames.map((n,i)=>`<option value="${i+1}" ${i+1===riderId?'selected':''}>${n}</option>`).join('')}</select>`;
  const popOut=offline||driverLink?'':control('driverTab',icon('external'),'lab-sound',accessible('Abrir este repartidor en otra pestaña'));
  head.innerHTML=`<div class="lab-row"><h2>Mi reparto</h2><div class="lab-row">${popOut}${control('sound',icon(sound?'sound':'mute'),'lab-sound',accessible(sound?'Silenciar avisos':'Activar avisos sonoros'))}</div></div>
    <div class="lab-row lab-duty">${selector}<span>${!d.on?'Fuera de turno':!d.fresh?'GPS vencido':d.status==='busy'?'En reparto':'En turno'}</span>
    ${d.status!=='busy'?control('duty',d.on?'Salir':'Entrar','lab-link'):''}</div>`;
  if(!o || done(o)) {
    body.innerHTML=(done(o)?`<div class="lab-success">${icon('check')}${o.code} entregado</div>`:'')+
      `<p>${d.on?'Tu bandeja está al día. Aquí aparecerá la próxima oferta.':'Entra en turno para recibir una oferta de prueba.'}</p>`;
    foot.innerHTML=control(d.on?'move':'duty',d.on?'Actualizar GPS de prueba':'Entrar en turno','lab-primary');
    if(shopEnabled&&done(o))foot.innerHTML=control('track','Ver entrega como cliente'+symbol('arrow'),'lab-primary');
    return;
  }
  const pending=o.stops.find(s=>!s.collected);
  body.innerHTML=`<div class="lab-row lab-status"><strong>${o.code} · ${o.offer?'Nueva oferta':phase(o)}</strong>${o.offer?countdown(o.offer):''}</div>`+
    routeCard(o)+metrics(o);
  if(o.offer)foot.innerHTML=control('decline','Devolver','lab-secondary')+
    (d.fresh?control('accept','Aceptar pedido','lab-primary'):control('move','Renovar GPS','lab-primary'));
  else foot.innerHTML=control('move',icon('pin')+(plan.legs[0]?.road?.total&&o.status!=='picked_up'?'Avanzar':'GPS'),'lab-secondary',accessible('Simular avance GPS'))+
    (pending?control('collect','Confirmar recogida'+(o.stops.length>1?' '+pending.position:''),'lab-primary'):
    o.status==='picked_up'?control('depart','Iniciar entrega','lab-primary'):control('deliver','Confirmar entrega','lab-primary'));
  if(commerce&&!o.offer){
    const remaining=plan.legs[0]?.road?.total;
    if(o.status==='picked_up')foot.innerHTML=control('depart','Iniciar entrega'+symbol('arrow'),'lab-primary');
    else if(movingTrip){
      foot.innerHTML=control('pauseRide','Pausar','lab-secondary')+
        (shopEnabled?control('track','Ver como cliente'+symbol('arrow'),'lab-primary'):'<small>Recorriendo la ruta de prueba…</small>');
    }else if(remaining>0){
      foot.innerHTML=control('move','Un paso','lab-secondary')+
        control('drive',icon('ride')+(pending?'Ir al local':'Ir a la entrega'),'lab-primary');
    }else if(remaining===0)foot.querySelector('[data-lab=move]')?.remove();
  }
}

// Run a real sequence of simulated GPS updates. Only the assigned driver
// session can move this motorcycle. Never collect or deliver automatically.
async function driveTrip(){
  if(movingTrip||page!=='driver'||!liveOrder||liveOrder.offer||!chosenRider)return;
  const ride=movingTrip={id:liveOrder.id,phase:liveOrder.status};
  renderDesk();
  let previous=Infinity;
  for(let i=0;i<40;i++){
    await new Promise(resolve=>setTimeout(resolve,820));
    if(ride!==movingTrip)return;
    if(disconnected||document.hidden||!visible()||liveOrder?.id!==ride.id||ride.phase!==liveOrder?.status)break;
    const distance=plan.legs[0]?.road?.total;
    if(!distance)break;
    if(distance>=previous){toast('Revisa el tramo antes de continuar.');break}
    previous=distance;
    const step=layer.stepAlongRoad(liveOrder,chosenRider);
    if(!await send({action:'move',step}))break;
  }
  if(movingTrip===ride){movingTrip=null;renderDesk()}
}
function trackPage(o) {
  head.innerHTML=`<div class="lab-row"><h2>Seguimiento</h2>${readOnly?`<strong>${plain(o.code)}</strong>`:''}</div>${readOnly?'':menu(o)}`;
  const driver=chosenRider;
  const estimate=!readOnly&&driver?.fresh&&plan.total!=null?`<strong class="lab-eta">${unit(plan.total)} · ${plan.minutes}</strong>`:'';
  body.innerHTML=o?`<div class="lab-status">${done(o)?'Entrega completada':driver?plain(driver.name)+(driver.fresh?' · GPS simulado':' · Sin señal reciente'):phase(o)}${estimate}</div>
    ${progress(o)}${readOnly?'':metrics(o)}`:'<p>Sin pedidos.</p>';
  foot.innerHTML=readOnly?'':offline?control('central','Volver al despacho','lab-secondary'):control('trackTab',icon('external')+'Abrir vista del cliente','lab-primary');
  if(shopEnabled){
    if(!o||done(o))foot.innerHTML=control('store','Volver a Servicios Ghost','lab-primary');
    else if(o.driverId)foot.innerHTML=control('riderView','Volver al reparto'+symbol('arrow'),'lab-primary');
    else if(o.web&&!o.ready)foot.innerHTML=control('kitchen','Ver pedido en cocina','lab-primary');
    else foot.innerHTML=control('central','Ver despacho','lab-primary');
    if(!offline&&o)foot.insertAdjacentHTML('beforeend',control('trackTab',icon('external'),'lab-secondary',accessible('Abrir seguimiento en otra pestaña')));
  }
}

function ghostPage(o) {
  head.innerHTML=`<div class="lab-row"><h2>Ghosty</h2><small>Comandos locales</small></div>${menu(o)}`;
  const next=candidates[0];
  const summary=next?.leg?`${plain(next.name)} tiene la mejor ruta al local. Son ${unit(next.leg.total)} por las calles del mapa, unos ${eta(next.leg,false)}. La oferta requiere aceptación.`:
    o?.offer?'La oferta está abierta. El repartidor puede aceptarla o devolverla.':o?.driverId?phase(o)+'.':'Puedo consultar el turno y las ofertas de prueba.';
  body.innerHTML=`<div class="lab-tip">${symbol('stars')}<div>${summary}</div></div>
    <div class="lab-chips">${control('summary','Resumen del turno')}${o?control('status','Estado del pedido'):''}
      ${o?.ready&&next?.leg?control('recommend','Ofrecer a '+plain(next.name)):''}</div>
    <div id="labMessages" role="log" aria-live="polite">${historyLines.map(([who,s])=>`<p class="${who}">${plain(s)}</p>`).join('')}</div>`;
  foot.innerHTML=`<form id="labChat"><input aria-label="Instrucción para Ghosty" required maxlength="160" placeholder="Z resumen" autocomplete="off"><button aria-label="Enviar a Ghosty">${symbol('arrow')}</button></form>`;
  body.scrollTop=body.scrollHeight;
  if(shopEnabled&&o?.web)commerceGhost(o,next);
}
function newOrder(){
  openForm=true;layer.clear();fold(false);fit();
  head.innerHTML=`<div class="lab-row"><h2>Nuevo pedido</h2>${control('back',icon('close'),'lab-close',accessible('Cancelar'))}</div>`;
  body.innerHTML=`<form id="labNew">
    <label>Restaurante de prueba<select name="restaurant"><option value="brasa">Cocina Brasa</option><option value="miga">Café Miga</option></select></label>
    <label>Tipo de pedido<select name="scenario">
      <option value="personal">Personal · GPS simulado</option><option value="regalo">Regalo · otro destino</option>
      <option value="multiple">Dos locales · una entrega</option><option value="manual">Sin GPS · referencia escrita</option>
      <option value="recoger">Retiro en el local</option></select></label>
    <p id="labHint"></p></form>`;
  foot.innerHTML='<button form="labNew" class="lab-primary">Crear pedido de prueba</button>';
  body.scrollTop=0;
  const field=body.querySelector('[name=scenario]');
  field.onchange=()=>{$('labHint').textContent=({personal:'Se coloca automáticamente el destino de prueba. No se solicita tu ubicación.',regalo:'La entrega usa la ubicación ficticia de quien recibe el regalo.',multiple:'Habrá que confirmar ambas recogidas antes de iniciar la entrega.',manual:'La referencia escrita reemplaza al GPS. No se dibuja un destino inventado.',recoger:'El cliente retira en el local. No se ofrece a un repartidor.'})[field.value]};
  field.onchange();
}

function renderDesk(refit=false) {
  if(!state||openForm)return;
  const lastFocus=desk.contains(document.activeElement)?document.activeElement:null;
  const oldText=$('labChat')?.querySelector('input')?.value;
  const oldScroll=body.scrollTop;
  navigation();
  syncShop();
  const orders=state.orders;
  const selected=orders.find(o=>o.id===chosenId);
  const active=orders.find(o=>!done(o));
  // A returned or expired offer leaves this driver's inbox. Do not replace
  // the selection with an unrelated past delivery when returning to dispatch.
  liveOrder=page==='driver'?(active||selected):(selected||active||orders[0]);
  const o=liveOrder;
  if(o)chosenId=o.id;
  candidates=page==='central'||page==='ghosty'?layer.rank(o,state.fleet):[];
  const id=page==='driver'?riderId:o?.driverId||o?.offer?.driverId||
    (candidates.find(x=>x.id===preferred)||candidates[0])?.id;
  chosenRider=done(o)||(!o && page!=='driver')?null:state.fleet.find(d=>d.id===id);
  if(page==='track'&&!o?.driverId)chosenRider=null;
  const key=[page,chosenId,id,o?.status,o?.stops.filter(s=>s.collected).length].join('/');
  plan=layer.describe(done(o)?null:o,chosenRider);
  const pins=candidates.map(d=>({...d,location:state.fleet.find(r=>r.id===d.id)}));
  layer.paint(plan,pins,refit||key!==viewKey);
  const previousKey=viewKey;viewKey=key;
  ({central:centralPage,kitchen:kitchenPage,driver:driverPage,track:trackPage,ghosty:ghostPage})[followingTrip?'track':page](o);
  if(page!=='ghosty')body.scrollTop=previousKey===key?oldScroll:0;
  if(oldText && $('labChat'))$('labChat').querySelector('input').value=oldText;
  if(lastFocus?.closest('form')?.id==='labChat' && $('labChat'))$('labChat').querySelector('input').focus({preventScroll:true});
  if(lastFocus?.id)$(lastFocus.id)?.focus({preventScroll:true});
  updateTimer();
}

// Keep typed, untargeted offers consistent with the street-based suggestion.
// Eligibility and offer ownership are still checked by the shared engine.
function routeCommand(message){
  const normalized=message.normalize('NFD').replace(/[\u0300-\u036f¿?¡!.,]/g,'')
    .trim().toLowerCase().replace(/\s+/g,' ').replace(/^z /,'');
  const match=/^(ofrece|quien puede recoger) (lab-\d{4,})$/.exec(normalized);
  if(!match)return {message};
  const job=state.orders.find(o=>o.code===match[2].toUpperCase());
  if(!job||!job.ready||job.offer||!job.candidates.length)return {message};
  const available=layer.rank(job,state.fleet).filter(r=>r.leg);
  if(!available.length)return {reply:'No hay ruta vial confirmada. Revisa la oferta en la central.'};
  if(match[1]==='ofrece')return {message:'Z ofrece '+job.code+' a '+available[0].name};
  return {reply:'Hasta el local por las calles del mapa · '+available.map(r=>r.name+' ('+unit(r.leg.total)+')').join(', ')+'.'};
}

async function send(bodyToSend,chat=false) {
  if(busy||readOnly||disconnected)return;
  busy=true;
  ++fetchSeq;
  desk.setAttribute('aria-busy','true');
  try{
    const payload=chat?routeCommand(bodyToSend.message):bodyToSend;
    const result=payload.reply?payload:await request(chat?'ghosty':'action',payload);
    if(chat && !bodyToSend.suggestion) {
      historyLines.push(['question',bodyToSend.message],['answer',result.reply]);
      if(historyLines.length>24)historyLines.splice(0,2);
    }
    if(bodyToSend.action==='receive'){
      chosenId=result.id;receipt=null;openForm=false;preferred=null;
      toast(result.code+' creado en el laboratorio.');
    }
    if(result.driverId)toast('Oferta de prueba para '+riderNames[result.driverId-1]);
    if(bodyToSend.action==='refreshFleet')toast('Señales de prueba renovadas · '+result.count);
    await refresh(true);
    return result;
  } catch(error) {
    if(chat)historyLines.push(['answer',error.message]);
    toast(error.message,4800);
    await refresh(true);
  }finally{busy=false;desk.removeAttribute('aria-busy')}
}

desk.addEventListener('change',event=>{
  if(busy)return;
  if(event.target.id==='labOrder') {
    chosenId=Number(event.target.value);preferred=null;renderDesk(true);
  }
  if(event.target.id==='labDriver')switchDesk('driver',Number(event.target.value));
});
desk.addEventListener('submit',event=>{
  event.preventDefault();
  if(busy)return;
  if(event.target.id==='labNew') {
    const {restaurant,scenario}=Object.fromEntries(new FormData(event.target));
    if(!receipt||receipt.scenario!==scenario||receipt.restaurant!==restaurant){
      const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      receipt={restaurant,scenario,receipt:'LAB-'+id.toUpperCase()};
    }
    send({action:'receive',...receipt});
  } else if(event.target.id==='labChat') {
    const field=event.target.querySelector('input'),message=field.value.trim();
    if(!message)return;
    field.value='';
    send({message},true);
  }
});
desk.addEventListener('click',event=>{
  const button=event.target.closest('[data-lab]');
  if(!button||busy)return;
  const action=button.dataset.lab,o=liveOrder;
  const involved=o?.offer?.driverId||o?.driverId;
  if(action==='drive'){driveTrip();return}
  if(action==='pauseRide'){movingTrip=null;renderDesk();return}
  if(shopEnabled&&page==='driver'&&movingTrip&&action==='track'){
    followingTrip=true;renderDesk();return;
  }
  if(followingTrip&&['driver','riderView'].includes(action)){
    followingTrip=false;renderDesk();return;
  }
  if(action==='store'){showShop(true);return}
  if(action==='prepare'){
    const to=button.dataset.state==='received'?'preparing':'ready';
    send({action:'kitchen',orderId:o.id,shop:button.dataset.shop,to}).then(result=>{
      if(result&&liveOrder?.ready&&liveOrder.scenario!=='recoger')switchDesk('ghosty');
    });
    return;
  }
  if(['central','driver','track','ghosty','kitchen'].includes(action)){
    if(action===page && !openForm){fold(false);layer.focusRoute();return}
    const destination=involved||state.orders.find(job=>job.offer)?.offer.driverId||riderId;
    switchDesk(action,action==='driver'?destination:riderId);return;
  }
  if(action==='retry'){switchDesk(page);return}
  if(action==='back'){openForm=false;receipt=null;renderDesk(true);return}
  if(action==='new'){if(shopEnabled)showShop(true);else newOrder();return}
  if(action==='riderView'){switchDesk('driver',involved);return}
  if(action==='choose'){preferred=Number(button.dataset.id);renderDesk(true);return}
  if(action==='sound'){
    try{
      if(!audio)audio=new AudioContext();
      audio.resume();sound=!sound;beep();renderDesk();
    }catch{toast('No se pudo iniciar el aviso sonoro.')}
    return;
  }
  if(action==='trackTab'||action==='driverTab'){
    const url=new URL('/',location.origin);
    if(action==='driverTab')url.searchParams.set('repartidor',riderId);
    else url.searchParams.set('seguir',o.code);
    window.open(url.href,'_blank','noopener');
    return;
  }
  if(action==='status'||action==='summary'||action==='recommend') {
    const text=action==='summary'?'Z resumen':action==='status'?'Z estado de '+o.code:'Z ofrece '+o.code+' a '+candidates[0].name;
    send({message:text,suggestion:shopEnabled&&action==='recommend'},true);return;
  }
  if(action==='renew')send({action:'refreshFleet'});
  if(action==='duty')send({action,on:!state.fleet[0].on});
  if(action==='move'){
    const step=o&&!o.offer&&!done(o)?layer.stepAlongRoad(o,chosenRider):undefined;
    send({action,step});
  }
  if(action==='ready'||action==='pickup')send({action,orderId:o.id});
  if(action==='offer'||action==='readyOffer')send({action,orderId:o.id,target:chosenRider.id});
  if(action==='accept'||action==='decline')send({action:'respond',offerId:o.offer.id,decision:action==='accept'?'accepted':'declined'}).then(result=>{
    if(result&&shopEnabled&&action==='decline')switchDesk('ghosty');
  });
  if(action==='collect')send({action,orderId:o.id,position:o.stops.find(s=>!s.collected).position});
  if(action==='depart'||action==='deliver')send({action:'advance',orderId:o.id,to:action==='depart'?'on_the_way':'delivered'});
});

function poll() {
  if(document.hidden||busy||disconnected||(!offline&&!readOnly&&!token))return;
  refresh();
}
let resizeTimer;
window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);resizeTimer=setTimeout(layer.focusRoute,180);
});
document.addEventListener('visibilitychange',poll);
setInterval(poll,offline?3500:2100);
setInterval(updateTimer,500);
openDesk();
switchDesk(page);
if(shopEnabled)mountShop();
