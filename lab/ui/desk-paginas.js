function centralPage(o) {
  head.innerHTML=`<div class="lab-row"><h2>Despacho</h2>${control('new',icon('plus')+'Pedido','lab-add',accessible('Nuevo pedido'))}</div>
    <div class="lab-summary">${state.orders.filter(x=>!done(x)).length} en curso <i></i> ${state.orders.filter(done).length} entregados <i></i> ${state.fleet.filter(d=>d.on&&d.fresh).length} en turno con GPS</div>${menu(o)}`;
  if(!o){body.innerHTML='<p>Crea tu primer pedido de prueba.</p>';foot.innerHTML=shopEnabled?control('store','Abrir Servicios Ghost','lab-primary'):'';return}
  body.innerHTML=realCard(o)+routeCard(o)+metrics(o)+choices(o);
  const id=o.driverId||o.offer?.driverId;
  if(done(o))foot.innerHTML=control('new','Nuevo pedido','lab-primary');
  else if(o.web&&!o.ready)foot.innerHTML=control('kitchen','Ver pedido en cocina'+symbol('arrow'),'lab-primary');
  else if(o.real?.shops.some(x=>!x.pinned)){const x=o.real.shops.find(x=>!x.pinned);foot.innerHTML=control('pin','Ubicar '+plain(x.name),'lab-primary',`data-shop="${plain(x.id)}" data-name="${plain(x.name)}"`)}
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
    routeCard(o)+metrics(o)+(o.offer?'':realCard(o));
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
  if(action==='pin'){pinShop(button);return}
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
