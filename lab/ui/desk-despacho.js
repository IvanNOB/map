// Central en vivo: cuando la central abre en el navegador con el despacho compartido
// (window.ghostDespacho), las vistas de ensayo se cambian por Central y Equipo.
// Corre dentro del mapa original, después de desk-paginas: usa sus funciones y variables.
const despacho=window.ghostDespacho;
let enlaceNuevo=null,retiroPedido=null;
if(despacho){
  document.title='Ghost Central · En vivo';
  $('labMode').classList.add('en-vivo');
  connection=on=>{
    disconnected=!on;
    $('labMode').textContent=on?'En vivo':'Sin conexión';
    $('labMode').classList.toggle('lost',!on);
  };
  navigation=()=>{
    nav.hidden=false;
    nav.innerHTML=[['central','box','Central'],['equipo','ride','Equipo']]
      .map(([id,key,label])=>control(id,symbol(key)+label,'',`aria-pressed="${page===id}"`)).join('');
  };
  needsSignal=()=>false;
  const elegir=choices;
  choices=o=>elegir(o).replace(/GPS (simulado|vencido)/,senal(chosenRider))
    .replace('Revisa los turnos y las ofertas abiertas.','Nadie en turno. Invita o avisa a un repartidor desde Equipo.');
  const central=centralPage;
  centralPage=o=>{
    document.body.classList.remove('lab-equipo');
    central(o);
    head.querySelector('[data-lab="new"]')?.remove();
    if(!o){body.innerHTML='<p>Sin pedidos activos en la tienda. Los nuevos aparecen aquí solos.</p>';foot.innerHTML='';return}
    if(o.offer)foot.innerHTML=control('retirarOferta','Retirar oferta a '+plain(chosenRider?.name||'repartidor'),'lab-secondary',`data-job="${o.offer.id}"`);
    else if(o.driverId)foot.innerHTML=`<p class="lab-live">En reparto con ${plain(chosenRider?.name||'repartidor')}. Sigue su avance en el mapa.</p>`;
    else if(o.scenario==='recoger'&&o.ready)foot.innerHTML='<p class="lab-live">El cliente lo retira en el local. Se cierra desde el panel de la tienda.</p>';
  };
  paginasExtra.equipo=equipoPage;
}

// Hora de la última ubicación del repartidor, para la central.
function senal(d){
  if(!d?.lastSeen)return 'Sin ubicación todavía';
  if(d.vivo)return 'Ubicación en vivo';
  const min=Math.max(1,Math.round((state.now-d.lastSeen)/60000));
  return min<60?'Ubicación de hace '+min+' min':'Ubicación de las '+new Date(d.lastSeen).toLocaleTimeString('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit'});
}
function equipoPage(){
  const r=despacho.resumen(),equipo=state.fleet;
  document.body.classList.add('lab-equipo');
  // En Equipo el mapa muestra a todos los que tienen ubicación en este turno.
  layer.paint(layer.describe(null,null),equipo.filter(d=>d.lat!=null).map(d=>({...d,leg:true,location:d})),false);
  const enTurno=equipo.filter(d=>d.on).length;
  head.innerHTML=`<div class="lab-row"><h2>Equipo</h2>${control('equipoPausa',r.activo?'Pausar ofertas':'Reanudar ofertas','lab-add')}</div>
    <div class="lab-summary">${enTurno} en turno <i></i> ${equipo.length} en el equipo <i></i> ${r.entregados} entregados hoy</div>`;
  const nuevo=enlaceNuevo?`<div class="lab-real-warn lab-enlace"><strong>Enlace para ${plain(enlaceNuevo.nombre)}</strong>
      <small>Sirve una sola vez y vence en 15 minutos. Ábrelo en el celular del repartidor.</small>
      <input type="text" readonly value="${plain(enlaceNuevo.enlace)}" aria-label="Enlace de entrada">
      <div class="lab-real-contact">${control('equipoCopiar','Copiar','lab-secondary')}
      <a class="lab-secondary" href="https://wa.me/?text=${encodeURIComponent('Tu enlace de reparto de Servicios Ghost: '+enlaceNuevo.enlace)}" target="_blank" rel="noopener">Enviar por WhatsApp</a></div></div>`:'';
  const filas=equipo.map(d=>{
    const estado=(d.status==='busy'?'En reparto · ':d.on?'En turno · ':'')+(d.on||d.status==='busy'?senal(d):d.vinculado?'Fuera de turno':'Sin entrar todavía');
    const retirar=retiroPedido===d.id?control('equipoRetirar','Confirmar retiro','lab-secondary',`data-id="${d.id}"`):control('equipoRetirar','Retirar','lab-link',`data-id="${d.id}"`);
    return `<div class="lab-equipo"><div><strong>${plain(d.name)}</strong><small>${estado}${d.avisos?' · avisos activos':''}</small></div>
      <div class="lab-row">${control('equipoRenovar','Nuevo enlace','lab-link',`data-id="${d.id}"`)}${retirar}</div></div>`;
  }).join('');
  body.innerHTML=nuevo+(filas||'<p>Todavía no hay repartidores. Invita al primero con su nombre o apodo.</p>')+
    `<p class="lab-live">Cada repartidor entra por su enlace en servicioghost.es/reparto. El acceso dura 16 horas; luego se le envía un enlace nuevo.</p>`;
  foot.innerHTML=`<form id="labEquipo" class="lab-row"><input name="alias" maxlength="32" minlength="2" required autocomplete="off" placeholder="Nombre del repartidor" aria-label="Nombre del repartidor">
    <button type="submit" class="lab-primary">Invitar</button></form>`;
}

async function equipoHacer(trabajo,mensaje){
  if(busy)return;
  busy=true;desk.setAttribute('aria-busy','true');
  try{const r=await trabajo();if(mensaje)toast(mensaje);return r}
  catch(e){toast(e.message,4800)}
  finally{busy=false;desk.removeAttribute('aria-busy');await refresh(true)}
}
if(despacho){
  desk.addEventListener('submit',async e=>{
    if(e.target.id!=='labEquipo')return;
    e.preventDefault();e.stopImmediatePropagation();
    const alias=new FormData(e.target).get('alias');
    const r=await equipoHacer(()=>despacho.invitar(alias));
    if(r){enlaceNuevo=r;renderDesk()}
  },true);
  desk.addEventListener('click',async e=>{
    const b=e.target.closest('[data-lab]');
    if(!b||busy)return;
    const accion=b.dataset.lab,id=Number(b.dataset.id);
    if(accion==='equipoPausa'){const activo=!despacho.resumen().activo;await equipoHacer(()=>despacho.pausa(activo),activo?'Ofertas activas.':'Ofertas en pausa.')}
    if(accion==='equipoRenovar'){const r=await equipoHacer(()=>despacho.renovar(id));if(r){enlaceNuevo=r;renderDesk()}}
    if(accion==='equipoRetirar'){
      if(retiroPedido!==id){retiroPedido=id;renderDesk();return}
      retiroPedido=null;await equipoHacer(()=>despacho.revocar(id),'Repartidor retirado.');
    }
    if(accion==='equipoCopiar'){
      try{await navigator.clipboard.writeText(enlaceNuevo.enlace);toast('Enlace copiado.')}
      catch{desk.querySelector('.lab-enlace input')?.select();toast('Mantén presionado el enlace para copiarlo.')}
    }
    if(accion==='retirarOferta'&&liveOrder)await equipoHacer(()=>window.portableLab({role:'central'},'action',{action:'retirar',orderId:liveOrder.id,jobId:Number(b.dataset.job)}),'Oferta retirada.');
  });
}
