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
const paginasExtra={}; // vistas que agrega la central en vivo (desk-despacho)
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
