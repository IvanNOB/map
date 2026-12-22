// The operator may switch views to walk through a complete simulated order.
// Driver-only and tracking-only windows never initialise the shop.
const shopEnabled=commerce && !readOnly && !driverLink;
let lastWeb=null,shopWindow,shopStatus;
function showShop(on){
  if(!shopEnabled || busy)return;
  shopWindow.hidden=!on;
  if(!on){openDesk();fold(false)}
  else syncShop();
}
function syncShop(){
  if(!shopEnabled || !lastWeb || !shopStatus)return;
  const item=state?.orders.find(o=>o.id===lastWeb.id);
  if(item && page!=='driver')lastWeb.status=customerPhase(item);
  shopStatus.hidden=false;
  shopStatus.textContent=lastWeb.code+' · '+lastWeb.status+' ›';
}
function mountShop(){
  document.body.classList.add('lab-commerce');
  document.title='Servicios Ghost · Ghost Map 3.0 LAB';
  shopWindow=document.createElement('section');
  shopWindow.id='labStore';
  shopWindow.innerHTML=`<div id="shopTop"><strong>LAB <span>· Datos ficticios</span></strong>
    <button type="button" id="shopStatus" hidden></button><button type="button" id="toMap">Ver mapa ${symbol('arrow')}</button></div>
    <iframe title="Servicios Ghost · Tienda de prueba" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>`;
  document.body.append(shopWindow);
  const frame=shopWindow.querySelector('iframe');
  shopStatus=$('shopStatus');
  const toMap=async(to)=>{
    if(busy)return;
    if(lastWeb && to==='track')chosenId=lastWeb.id;
    await switchDesk(to);
    showShop(false);
  };
  $('toMap').onclick=()=>toMap('central');
  shopStatus.onclick=()=>toMap('track');
  const btn=document.createElement('button');
  btn.id='toStore';btn.textContent='Tienda';btn.onclick=async()=>{
    if(busy)return;
    if(page==='driver'||openForm)await switchDesk('central');
    showShop(true);
  };
  $('labMode').after(btn);
  addEventListener('message',async e=>{
    if(e.source!==frame.contentWindow || e.origin!=='null' || shopWindow.hidden)return;
    const data=e.data;
    if(data?.labShop==='track')return toMap('track');
    if(data?.labShop==='map')return toMap('central');
    if(data?.labShop==='quote'){
      const key=data.scenario==='multiple'?'personal':data.scenario;
      if(!Object.hasOwn(mockDestinations,key))return;
      const point=mockDestinations[key];
      const {zone,fee,info}=quoteDetails(fromGeo([point.lng,point.lat]));
      frame.contentWindow.postMessage({labQuote:data.scenario,zone,fee,info},'*');
      return;
    }
    if(data?.labShop!=='order' || busy || page==='driver')return;
    const {receipt,scenario,lines}=data;
    const reply=error=>frame.contentWindow.postMessage({labReply:receipt,error},'*');
    if(disconnected||(!offline&&!token)){
      await switchDesk('central');
      if(disconnected||!token&&!offline){reply('No hay conexión con el LAB. Intenta de nuevo.');return}
    }
    busy=true;
    ++fetchSeq;
    let result;
    try{
      result=await request('action',{action:'checkout',receipt,scenario,lines});
      chosenId=result.id;
      lastWeb={...result,status:'Recibido'};
      reply();
    }catch(error){reply(error.message);return}
    finally{busy=false}
    await toMap('kitchen');
    toast(result.code+' · Pedido recibido en el LAB');
  });
  frame.srcdoc=new TextDecoder().decode(Uint8Array.from(atob($('labShop').textContent),c=>c.charCodeAt(0)));
  $('labShop').remove();
}

function startOfOrder(o){
  return !o.ready && (o.preparing===false||o.web?.shops.every(s=>s.state==='received'));
}
function customerPhase(o){
  if(o.status!=='pending')return phases[o.status];
  if(o.ready)return o.scenario==='recoger'?'Listo para recoger':'Listo para despacho';
  return startOfOrder(o)?'Recibido':'En preparación';
}
const pesos=value=>'$'+value.toLocaleString('es-CO');
function kitchenPage(o){
  const ticket=o?.web?.shops.find(t=>t.state!=='ready')||o?.web?.shops[0];
  head.innerHTML=`<div class="lab-row"><h2>${ticket?plain(ticket.label):'Restaurante'}</h2><small>Cocina · LAB</small></div>${menu(o)}`;
  if(!ticket){
    body.innerHTML='<p>Los pedidos de la tienda aparecen aquí.</p>';
    foot.innerHTML=control('store','Abrir Servicios Ghost','lab-primary');
    return;
  }
  const lines=o.web.lines.filter(i=>i.shop===ticket.shop);
  const items=lines.map(i=>`<div class="lab-row"><span>${i.quantity} × ${plain(i.name)}</span><b>${pesos(i.price*i.quantity)}</b></div>`).join('');
  const readyCount=o.web.shops.filter(t=>t.state==='ready').length;
  const note=o.web.shops.length>1?`${readyCount} de 2 locales listos`:o.scenario==='recoger'?'Retiro en el local':o.scenario==='regalo'?'Regalo':'Domicilio';
  const msg=ticket.state==='received'?'Nuevo pedido de la tienda':ticket.state==='preparing'?'El cliente ya ve “En preparación”':'Preparación terminada';
  body.innerHTML=`<div class="lab-ticket"><div class="lab-row"><strong>${msg}</strong><small>${note}</small></div>
    ${items}<div class="lab-row"><span>Subtotal del local</span><strong>${pesos(lines.reduce((n,i)=>n+i.price*i.quantity,0))}</strong></div></div>`;
  if(!o.ready)foot.innerHTML=control('prepare',ticket.state==='received'?'Aceptar y preparar':'Ya está listo','lab-primary',`data-shop="${ticket.shop}" data-state="${ticket.state}"`);
  else if(done(o))foot.innerHTML=control('track','Ver entrega','lab-primary');
  else if(o.scenario==='recoger')foot.innerHTML=control('pickup','Confirmar retiro en local','lab-primary');
  else foot.innerHTML=control('ghosty','Ver despacho con Ghosty'+symbol('arrow'),'lab-primary');
}

function commerceGhost(o,next){
  let text='',cta='';
  const who=chosenRider?.name;
  const other=candidates[1];
  if(done(o)){
    text='La entrega quedó registrada. El seguimiento de la moto terminó.';
    cta=control('track','Ver entrega','lab-primary');
  }else if(!o.ready){
    text='Espero la confirmación de cocina antes de ofrecer este pedido.';
    cta=control('kitchen','Ver preparación','lab-primary');
  }else if(o.scenario==='recoger'){
    text='El cliente recoge en el restaurante. No se necesita repartidor.';
    cta=control('kitchen','Ir al local','lab-primary');
  }else if(o.offer){
    text='Envié la oferta a '+who+'. Tiene 90 segundos para responder. La dirección se mostrará cuando acepte.';
    cta=control('riderView','Ver oferta de '+plain(who)+symbol('arrow'),'lab-primary');
  }else if(o.driverId){
    text=who+' aceptó el pedido. '+(o.status==='on_the_way'?'Ya va hacia la entrega.':'Puedes revisar el recorrido.');
    cta=control('riderView','Ver reparto','lab-primary');
  }else if(next?.leg){
    text=(o.returned.length?'La oferta anterior se cerró. ':'')+'Te sugiero a '+next.name+'. Por las calles del mapa está a '+unit(next.leg.total)+' de '+o.pickup+'.'+
      (other?.leg?' '+other.name+' está a '+unit(other.leg.total)+'.':'');
    cta=control('recommend','Ofrecer a '+plain(next.name)+symbol('arrow'),'lab-primary');
  }else if(needsSignal()){
    text='La última señal de prueba venció. Actualiza las posiciones para comparar rutas.';
    cta=control('renew','Renovar GPS de prueba','lab-primary');
  }else{
    text='No hay otro repartidor con ruta disponible. Revisa los turnos. No reenvié la oferta.';
    cta=control('driver','Revisar turnos','lab-primary');
  }
  body.querySelector('.lab-tip div').textContent=text;
  const chips=body.querySelector('.lab-chips');
  chips.querySelector('[data-lab="recommend"]')?.remove();
  const chat=$('labChat');
  chips.after(chat);
  foot.innerHTML=cta;
  body.scrollTop=historyLines.length?body.scrollHeight:0;
}
