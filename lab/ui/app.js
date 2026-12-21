(() => {
  const app=document.querySelector('#app'), tabs=[...document.querySelectorAll('.tab')], toast=document.querySelector('#toast');
  const sessionKey='ghost-map-lab-session';let token='',role='',driverId=1,view='central',data=null,selected=1,fetching=false,toastTimer,busy=false,pendingReceipt=null,chatHistory=[],lastState='';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function request(path,body){
    const response=await fetch(path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
    const value=await response.json();if(!response.ok)throw Error(value.error||'La solicitud falló.');return value;
  }
  function say(message){toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2500)}
  const names={pending:'Por despachar',assigned:'Asignado',picked_up:'Recogido',on_the_way:'En camino',delivered:'Entregado',cancelled:'Cancelado'};
  function point(v){return{x:55+v.x*7.1,y:30+v.y*3.05}}
  function icon(x,y,symbol,fill='#e2b94d',subtitle='',orderId=''){
    const p=point({x,y});
    return '<g class="marker" data-order="'+orderId+'" transform="translate('+p.x+' '+p.y+')"><circle r="19" fill="'+fill+'" opacity=".19"/><circle r="12" fill="'+fill+'" stroke="#101113" stroke-width="2"/><text y="4" text-anchor="middle" font-size="12" font-weight="800" fill="#111">'+esc(symbol)+'</text>'+(subtitle?'<text y="32" text-anchor="middle" font-size="13" fill="#ece9dc">'+esc(subtitle)+'</text>':'')+'</g>';
  }
  function drawMap(orders=data?.orders??[],fleet=data?.fleet??[],showDelivered=false){
    const parts=[];
    for(let i=0;i<4;i++)parts.push('<path d="M0 '+(72+i*69)+' C180 '+(28+i*74)+' 355 '+(110+i*68)+' 615 '+(37+i*65)+' 820 '+(90+i*80)+'" fill="none" stroke="#38413b" stroke-width="5"/>');
    for(const d of fleet){const rgb=d.status==='busy'?'#e4b84b':d.on?'#77d5a4':'#8d9693';parts.push(icon(d.x,d.y,d.name.slice(0,1),rgb,d.name))}
    const placed=new Set();
    for(const o of orders){
      const c=o.status==='delivered'?'#777a80':o.status==='pending'?'#9bbcff':'#e4b84b';
      if(o.stops?.length) for(const stop of o.stops)if(!placed.has(stop.label)){placed.add(stop.label);parts.push(icon(stop.x,stop.y,'R','#65b5b0',stop.label));}
      if(o.destination && (showDelivered||o.status!=='delivered') && !placed.has(o.address)){placed.add(o.address);parts.push(icon(o.destination.x,o.destination.y,'E',c,o.code,o.id));}
      if(o.id===selected && o.destination && o.stops.length){const start=point(o.stops[0]),end=point(o.destination);parts.unshift('<line x1="'+start.x+'" y1="'+start.y+'" x2="'+end.x+'" y2="'+end.y+'" stroke="#e4b84b" stroke-width="3" stroke-dasharray="8 6"/>');}
    }
    return '<div class="map" role="img" aria-label="Esquema ficticio de locales, domicilios y repartidores"><span class="schematic">CARTAGENA DEL CHAIRÁ · ESQUEMA</span><svg viewBox="0 0 820 380" preserveAspectRatio="xMidYMid meet" aria-hidden="true">'+parts.join('')+'</svg><div class="map-legend"><span class="legend"><b>●</b> Repartidor</span><span class="legend"><b>●</b> Local</span><span class="legend"><b>●</b> Entrega</span><span class="legend">Distancia en línea recta</span></div></div>';
  }
  function options(list,active,key,label){return list.map(item=>'<option value="'+item[key]+'" '+(item[key]===active?'selected':'')+'>'+esc(label(item))+'</option>').join('')}
  function orderCard(o){
    const stops=o.stops.map(s=>'<div class="stop"><span>'+esc(s.position)+'. '+esc(s.label)+'</span><span class="'+(s.collected?'ok':'muted')+'">'+(s.collected?'Recogido':'Pendiente')+'</span></div>').join('');
    const candidate=o.candidates?.[0];
    const ready='<button class="action" data-action="ready" data-id="'+o.id+'" '+(o.ready||o.status!=='pending'?'disabled':'')+'>Marcar listo</button>';
    const offer=o.scenario==='recoger'?'<button class="action" data-action="pickup" data-id="'+o.id+'" '+(!o.ready||o.status!=='pending'?'disabled':'')+'>Entrega en local</button>':
      o.offer?'<span class="pill warn">Oferta para '+esc(data.fleet.find(d=>d.id===o.offer.driverId)?.name||'repartidor')+'</span><button class="action" disabled>Oferta abierta</button>':
      '<button class="action" data-action="offer" data-id="'+o.id+'" '+(!candidate?'disabled':'')+'>Ofrecer al más cercano</button>';
    const line=candidate?'Candidato: '+candidate.name+' · '+candidate.meters+' m':o.scenario==='recoger'?'El cliente recoge el pedido':o.status==='pending'&&o.ready?'Sin repartidor elegible':'';
    return '<article class="order '+(selected===o.id?'selected':'')+'" data-card="'+o.id+'"><div class="order-top"><strong>'+esc(o.code)+'</strong><span class="pill '+(o.ready?'ready':'')+'">'+esc(names[o.status])+'</span></div><p class="order-location">'+esc(o.pickup)+' → '+esc(o.address??(o.scenario==='regalo'?'Destino reservado hasta aceptar':'Dirección protegida'))+'</p><p class="order-desc">'+esc(o.scenario.replace('_',' '))+' · '+esc(o.source||'GPS de prueba')+(o.accuracy?' · '+o.accuracy+' m':'')+'</p>'+stops+(line?'<p class="order-desc">'+esc(line)+'</p>':'')+'<div class="actions">'+ready+offer+'</div></article>';
  }
  function timestamp(value){return new Intl.DateTimeFormat('es-CO',{hour:'2-digit',minute:'2-digit'}).format(value)}
  function central(){
    const fleet=data.fleet.map(d=>'<div class="driver-chip"><strong>'+esc(d.name)+'</strong><small>'+(d.on?(d.status==='busy'?'En entrega':d.fresh?'Disponible':'GPS vencido'):'Fuera de turno')+'</small></div>').join('');
    const events=data.events.map(e=>'<div class="event"><time>'+timestamp(e.created_ms)+'</time>'+esc(e.message)+'</div>').join('')||'<div class="blank">Aquí aparecerán los eventos de prueba.</div>';
    return '<div class="heading"><div><div class="eyebrow">OPERACIONES · LABORATORIO</div><h1>Central de despacho</h1></div><span class="pill">'+data.orders.length+' pedidos de ensayo</span></div><div class="workspace"><section class="panel"><div class="panel-head"><div><h2>Mapa y flota</h2><p>Posiciones esquemáticas basadas en datos ficticios</p></div><span class="pill ready">'+data.fleet.filter(d=>d.on&&d.fresh).length+' conectados</span></div>'+drawMap()+'<div class="driver-strip">'+fleet+'</div></section><div class="right-col"><section class="panel"><div class="panel-head"><div><h2>Entrada de pedido</h2><p>Escenarios de prueba sin datos de clientes</p></div></div><form id="new-order" class="pad"><div class="twocol"><div class="field"><label for="scenario">Tipo de pedido</label><select id="scenario"><option value="personal">Entrega a quien compra</option><option value="regalo">Regalo a otra persona</option><option value="manual">GPS no disponible · dirección manual</option><option value="multiple">Dos locales · una entrega</option><option value="recoger">Cliente recoge en el local</option></select></div><div class="field"><label for="restaurant">Local de recogida</label><select id="restaurant"><option value="brasa">Cocina Brasa</option><option value="miga">Café Miga</option></select></div></div><button class="primary" type="submit">Crear pedido de prueba</button></form></section><section class="panel"><div class="panel-head"><div><h2>Bandeja de pedidos</h2><p>Listos para ofrecer al equipo en turno</p></div><span class="pill">'+data.orders.filter(o=>o.status==='pending'&&o.ready).length+' listos</span></div><div class="order-list">'+(data.orders.length?data.orders.map(orderCard).join(''):'<div class="blank">No hay pedidos.</div>')+'</div></section><section class="panel"><div class="panel-head"><h2>Actividad</h2><span class="caption">Más recientes</span></div><div class="events">'+events+'</div></section></div></div>';
  }
  function driver(){
    const me=data.fleet.find(d=>d.id===driverId),orders=data.orders.filter(o=>o.driverId===driverId),offered=data.orders.find(o=>o.offer?.driverId===driverId);
    const active=orders.find(o=>['assigned','picked_up','on_the_way'].includes(o.status));
    let content=offered?'<div class="offer-card"><span class="eyebrow">NUEVA OFERTA</span><h3>'+esc(offered.code)+' · '+esc(offered.pickup)+'</h3><p>Una vez aceptes verás la dirección de entrega. La oferta caduca en 90 segundos.</p><div class="actions"><button class="primary" data-action="respond" data-id="'+offered.offer.id+'" data-decision="accepted">Aceptar pedido</button><button class="action" data-action="respond" data-id="'+offered.offer.id+'" data-decision="declined">Devolver oferta</button></div></div>'
      :active?'<div class="offer-card"><span class="eyebrow">PEDIDO ASIGNADO</span><h3>'+esc(active.code)+' · '+esc(names[active.status])+'</h3><p>Entrega: '+esc(active.address)+' · '+esc(active.source)+'</p>'+active.stops.map(s=>'<div class="stop"><span>'+esc(s.label)+'</span>'+(s.collected?'<span class="ok">✓ recogido</span>':'<button class="action" data-action="collect" data-id="'+active.id+'" data-position="'+s.position+'">Confirmar recogida</button>')+'</div>').join('')+(active.status==='picked_up'?'<div class="actions"><button class="primary" data-action="advance" data-id="'+active.id+'" data-to="on_the_way">Iniciar entrega</button></div>':'')+(active.status==='on_the_way'?'<div class="actions"><button class="primary" data-action="advance" data-id="'+active.id+'" data-to="delivered">Confirmar entrega</button></div>':'')+'</div>'
      :'<div class="blank">Todavía no tienes ofertas. Abre otra pestaña en la central y asigna un pedido de prueba.</div>';
    return '<div class="heading"><div><div class="eyebrow">EQUIPO DE REPARTO</div><h1>Bandeja del repartidor</h1></div><select aria-label="Repartidor de ensayo" class="driver-select" id="driver-select">'+options([{id:1,name:'Luna'},{id:2,name:'Sol'},{id:3,name:'Río'}],driverId,'id',d=>d.name+' · prueba')+'</select></div><div class="split"><section class="panel"><div class="panel-head"><div><h2>'+esc(me.name)+' · estado del turno</h2><p>El seguimiento usa solo posiciones simuladas</p></div><span class="pill '+(me.on?'ready':'')+'">'+(me.on?(me.status==='busy'?'En entrega':me.fresh?'En turno':'GPS vencido'):'Fuera de turno')+'</span></div><div class="pad"><div class="notice">La bandeja local de esta pantalla no envía avisos al teléfono de nadie.</div><div class="actions"><button class="action" data-action="duty" data-on="'+(!me.on)+'">'+(me.on?'Cerrar turno de prueba':'Iniciar turno de prueba')+'</button><button class="action" data-action="move" '+(!me.on?'disabled':'')+'>Simular una actualización GPS</button></div><p class="caption">'+(me.fresh?'GPS actualizado · listo para recibir ofertas':'Activa el turno o actualiza la posición')+'</p><div class="driver-details">'+content+'</div></div></section><section class="panel"><div class="panel-head"><h2>Mis entregas</h2><span class="pill">'+orders.length+' asignadas</span></div><div class="order-list">'+(orders.length?orders.map(o=>'<article class="order"><div class="order-top"><strong>'+esc(o.code)+'</strong><span class="pill '+(o.ready?'ready':'')+'">'+esc(names[o.status])+'</span></div><p class="order-location">'+esc(o.pickup)+' → '+esc(o.address)+'</p><p class="order-desc">'+esc(o.source)+'</p>'+o.stops.map(s=>'<div class="stop">'+esc(s.label)+'<span class="'+(s.collected?'ok':'muted')+'">'+(s.collected?'Recogido':'Por recoger')+'</span></div>').join('')+'</article>').join(''):'<div class="blank">Las entregas aceptadas aparecerán aquí.</div>')+'</div></section></div>';
  }
  function track(){
    const target=data.orders.find(o=>o.id===selected)||data.orders[0];
    return '<div class="heading"><div><div class="eyebrow">VISTA PARA CLIENTE</div><h1>Seguimiento del pedido</h1></div><span class="pill">Código de prueba</span></div>'+(target?'<div class="split"><section class="panel"><div class="panel-head"><div><h2>Tu pedido de ensayo</h2><p>Consulta el estado y la posición simulada del repartidor</p></div></div><div class="pad"><div class="track-code">'+esc(target.code)+'</div><p><strong>'+esc(names[target.status])+'</strong></p><div class="steps">'+['assigned','picked_up','on_the_way','delivered'].map((s,i)=>'<span class="step '+((['assigned','picked_up','on_the_way','delivered'].indexOf(target.status)>=i&&target.status!=='pending')?'done':'')+'"></span>').join('')+'</div><p class="order-location">'+esc(target.pickup)+' → '+esc(target.address||'Destino reservado hasta aceptar la oferta')+'</p><p class="caption">'+(target.offer?'Esperando confirmación del repartidor':target.driverId?'Repartidor '+esc(data.fleet.find(d=>d.id===target.driverId)?.name||'asignado')+' · localización simulada':'En espera del despacho')+'</p></div>'+drawMap([target],data.fleet.filter(d=>d.id===target.driverId&&['assigned','picked_up','on_the_way'].includes(target.status)),true)+'</section><section class="panel"><div class="panel-head"><h2>Pedido a consultar</h2></div><div class="order-list">'+data.orders.map(o=>'<button class="action" data-action="select-track" data-id="'+o.id+'">'+esc(o.code)+' · '+esc(names[o.status])+'</button>').join('')+'</div></section></div>':'<p class="blank">Crea un pedido de ensayo en la central para seguirlo.</p>');
  }
  function ghosty(){
    const enabled=['Z resumen','Z ¿Quién puede recoger LAB-0001?','Z ofrece LAB-0001 a Luna','Z estado de LAB-0001'];
    return '<div class="heading"><div><div class="eyebrow">ASISTENTE DE OPERACIONES</div><h1>Ghosty · pruebas de despacho</h1></div><span class="pill">Modo local</span></div><div class="split"><section class="panel"><div class="panel-head"><div><h2>Habla con Ghosty</h2><p>Escribe un comando para ver cómo respondería</p></div></div><div class="pad"><div class="notice">Esta integración interpreta comandos concretos sin usar el micro, ChatGPT, WhatsApp ni servicios externos. El despacho aparece en la bandeja del repartidor.</div><div class="chat" id="chat"><div class="bubble system">Ghosty de laboratorio está listo. Puedes escribir «Z resumen».</div></div><form class="actions" id="ghost-form"><input id="ghost-input" autocomplete="off" aria-label="Instrucción de prueba" placeholder="Z ofrece LAB-0001 a Luna"><button class="primary" type="submit">Consultar</button></form><p class="caption">Comandos de ejemplo · '+enabled.map(s=>'«'+esc(s)+'»').join(' · ')+'</p></div></section><section class="panel"><div class="panel-head"><h2>Qué resuelve en esta prueba</h2></div><div class="pad"><p class="order-desc">Ghosty puede consultar el estado, resumir pedidos listos y ofrecer un pedido a un repartidor. Cada orden queda visible en el registro de la central.</p><p class="order-desc">El asistente no toma decisiones comerciales, no usa un modelo de IA y no despacha pedidos reales.</p><button class="action" data-view="central">Volver a la central</button></div></section></div>';
  }
  function render(){
    tabs.forEach(t=>t.classList.toggle('active',t.dataset.view===view));
    document.querySelector('#connection').textContent='En línea · solo local';
    const scenario=app.querySelector('#scenario')?.value, restaurant=app.querySelector('#restaurant')?.value;
    app.innerHTML=view==='central'?central():view==='driver'?driver():view==='track'?track():ghosty();
    if(scenario && app.querySelector('#scenario'))app.querySelector('#scenario').value=scenario;
    if(restaurant && app.querySelector('#restaurant'))app.querySelector('#restaurant').value=restaurant;
    if(view==='ghosty')for(const item of chatHistory)showBubble(...item);
    app.querySelectorAll('[data-view]').forEach(el=>el.addEventListener('click',()=>switchView(el.dataset.view)));
    const form=app.querySelector('#new-order');
    if(form)form.addEventListener('submit',async e=>{
      e.preventDefault();if(busy)return;
      const scenario=form.querySelector('#scenario').value,restaurant=form.querySelector('#restaurant').value;
      if(!pendingReceipt || pendingReceipt.scenario!==scenario || pendingReceipt.restaurant!==restaurant)
        pendingReceipt={receipt:'LAB-'+crypto.randomUUID().toUpperCase(),scenario,restaurant};
      const result=await action('receive',pendingReceipt);
      if(result?.id){pendingReceipt=null;selected=result.id;render();say('Pedido de prueba '+result.code+' creado.')}
    });
    app.querySelector('#driver-select')?.addEventListener('change',async e=>{await login('driver',Number(e.target.value));await refresh()});
    app.querySelector('#ghost-form')?.addEventListener('submit',async e=>{e.preventDefault();const input=e.currentTarget.querySelector('input'),message=input.value.trim();if(!message)return;appendBubble('tú',message);input.value='';try{const reply=await request('/api/lab/ghosty',{message});appendBubble('Ghosty',reply.reply,'system')}catch(err){appendBubble('Ghosty',err.message,'system bad')}});
    app.querySelectorAll('[data-action]').forEach(el=>el.addEventListener('click',async()=>{
      const p=el.dataset,payload={};
      if(p.action==='select-track'){selected=Number(p.id);render();return}
      if(p.action==='respond')payload.offerId=Number(p.id);
      else if(p.id)payload.orderId=Number(p.id);
      if(p.position)payload.position=Number(p.position);
      if(p.on!==undefined)payload.on=p.on==='true';
      if(p.target)payload.target=Number(p.target);
      if(p.decision)payload.decision=p.decision;
      if(p.to)payload.to=p.to;
      const result=await action(p.action,payload);
      if(p.action==='offer'&&result)say('Oferta colocada en la bandeja de '+(data.fleet.find(d=>d.id===result.driverId)?.name||'reparto')+'.');
    }));
    app.querySelectorAll('svg .marker').forEach(el=>el.addEventListener('click',()=>{if(el.dataset.order){selected=Number(el.dataset.order);switchView('track')}}));
  }
  function appendBubble(name,text,kind=''){chatHistory.push([name,text,kind]);showBubble(name,text,kind)}
  function showBubble(name,text,kind=''){
    const chat=app.querySelector('#chat');if(!chat)return;
    const box=document.createElement('div');box.className='bubble '+kind;box.textContent=name+': '+text;chat.append(box);
  }
  async function action(name,payload){
    if(busy)return null;busy=true;
    try{const result=await request('/api/lab/action',{action:name,...payload});await refresh(true);return result}
    catch(e){say(e.message);await refresh(true);return null}finally{busy=false}
  }
  async function login(newRole,newDriver){
    role=newRole;if(newDriver)driverId=newDriver;
    const value=await request('/api/lab/session',{role,driverId});token=value.token;sessionStorage.setItem(sessionKey,JSON.stringify({role,driverId,token}));return refresh(true);
  }
  async function refresh(force=false){
    if(fetching&&!force)return;fetching=true;const requestedToken=token;
    try{
      const state=await request('/api/lab/state');
      if(requestedToken!==token)return;
      const signature=JSON.stringify([state.orders,state.fleet,state.events]);
      data=state;
      if(force||signature!==lastState){lastState=signature;render()}
    }catch(e){
      if(requestedToken!==token)return;
      app.innerHTML='<div class="panel pad"><h2>El laboratorio no está disponible</h2><p class="muted">'+esc(e.message)+'</p><button class="primary" id="connect">Volver a abrir central de prueba</button></div>';
      app.querySelector('#connect').onclick=()=>{view='central';login('central')};
    }finally{fetching=false}
  }
  async function switchView(next){
    if(!['central','driver','track','ghosty'].includes(next))return;
    toast.classList.remove('show');clearTimeout(toastTimer);
    view=next;
    if(next==='driver'&&role!=='driver')await login('driver',driverId);
    else if(next!=='driver'&&role!=='central')await login('central');
    else if(data)render();
  }
  function boot(){
    tabs.forEach(t=>t.addEventListener('click',()=>switchView(t.dataset.view)));
    const old=JSON.parse(sessionStorage.getItem(sessionKey)||'null');
    if(old?.token){role=old.role;driverId=old.driverId||1;token=old.token;view=role==='driver'?'driver':'central'}
    if(token)refresh();else login('central');
    setInterval(()=>{if(!document.hidden&&!fetching&&!busy&&view!=='ghosty'&&!['INPUT','SELECT'].includes(document.activeElement?.tagName))refresh()},5000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy&&view!=='ghosty')refresh()});
  }
  boot();
})();
