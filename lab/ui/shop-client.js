// This script runs in an opaque, scripts-only frame. The parent can receive
// product ids, quantities and a scenario. No address or contact fields.
(()=>{
  const memory=()=>{
    const entries=new Map();
    return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,String(v)),removeItem:k=>entries.delete(k)};
  };
  window.Store={supabaseDisponible:()=>false,estadosActivos:()=>[],normalizarWhatsapp:()=>''};
  window.GhostMaintenance={canOrder:()=>true};
  window.open=()=>null;
  const post=(type,values={})=>parent.postMessage({labShop:type,...values},'*');
  const options={
    personal:['Para mí','Casa de prueba','El GPS simulado adjunta el destino al confirmar. Precisión de prueba de ±8 m.'],
    regalo:['Es un regalo','Casa del destinatario','La ruta usa el destino de quien recibe el regalo.'],
    manual:['Sin GPS','Portería del patio de prueba','El repartidor recibe la referencia escrita. La tarifa queda pendiente.'],
    recoger:['Recoger en el local','Retiro en el local','El restaurante confirma cuando puedes pasar.'],
    multiple:['Dos locales','Casa de prueba','GPS simulado. Se recogen ambos pedidos antes de salir hacia tu casa.']
  };
  let selection='personal',flight=null,attempt=null;
  const money=n=>window.GhostComun.money(n);
  function checkout(container,html,products,clear){
    const lines=products.map(p=>({id:p.plato_id,quantity:p.cantidad}));
    const subtotal=products.reduce((n,p)=>n+p.subtotal,0);
    const multiple=new Set(products.map(p=>p.restaurante_id)).size>1;
    if(multiple)selection='multiple';
    else if(selection==='multiple')selection='personal';
    const variants=multiple?['multiple']:['personal','regalo','manual','recoger'];
    container.innerHTML=`<section data-bolsa>${html}</section>
      <div id="shopConfirm">
        <label for="deliveryDemo">¿Cómo lo quieres recibir?</label>
        <select id="deliveryDemo">${variants.map(k=>`<option value="${k}">${options[k][0]}</option>`).join('')}</select>
        <div id="destinationDemo"></div>
        <div class="sumDemo">Productos <strong>${money(subtotal)}</strong></div>
        <div class="sumDemo" id="feeDemo"></div><small id="feeReason"></small>
        <div id="shopError" role="alert"></div>
        <button type="button" id="submitDemo">Confirmar pedido de prueba</button>
        <small>Sin cobros, mensajes ni acceso al GPS del celular.</small>
      </div>`;
    const field=document.getElementById('deliveryDemo');
    field.value=selection;
    field.onchange=()=>{
      selection=field.value;
      const [,name,detail]=options[selection];
      document.getElementById('destinationDemo').innerHTML=`<strong>${name}</strong><p>${detail}</p>`;
      document.getElementById('feeReason').textContent='';
      document.getElementById('feeDemo').innerHTML=selection==='recoger'?'':'Domicilio <span>Por confirmar</span>';
      if(!['recoger','manual'].includes(selection))post('quote',{scenario:selection});
    };
    field.onchange();
    const submit=document.getElementById('submitDemo');
    submit.onclick=()=>{
      if(flight)return;
      const key=JSON.stringify([lines,selection]);
      if(key!==attempt?.key){
        const suffix=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
        attempt={key,receipt:'LAB-'+suffix.toUpperCase()};
      }
      flight={clear,submit};
      submit.disabled=true;
      submit.textContent='Registrando en el LAB…';
      post('order',{lines,scenario:selection,receipt:attempt.receipt});
    };
  }
  window.GhostLab={sessionStorage:memory(),localStorage:memory(),checkout,volver:()=>post('map')};
  addEventListener('message',e=>{
    if(e.source===parent&&e.data?.labQuote===selection){
      const box=document.getElementById('feeDemo');
      if(!box||['recoger','manual'].includes(selection))return;
      const fee=document.createElement('strong');
      fee.textContent=e.data.fee;
      box.replaceChildren('Domicilio · '+e.data.zone,fee);
      document.getElementById('feeReason').textContent=e.data.info;
      return;
    }
    if(e.source!==parent||e.data?.labReply!==attempt?.receipt||!flight)return;
    const {submit,clear}=flight;
    flight=null;
    if(e.data.error){
      submit.textContent='Volver a intentar';
      submit.disabled=false;
      document.getElementById('shopError').textContent=e.data.error;
      return;
    }
    attempt=null;
    selection='personal';
    clear();
  });
  document.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(link)e.preventDefault();
    if(e.target.closest('[data-track-open],[data-lab-track]')){
      e.stopImmediatePropagation();post('track');
    }
  },true);
  const last=document.querySelector('.sg-dock [data-destino="cuenta"]');
  last.dataset.labTrack='';
  last.querySelector('span').textContent='Seguir';
  last.querySelector('use').setAttribute('href','#sg-envio');
})();
