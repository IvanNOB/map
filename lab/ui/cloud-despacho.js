// Central en el navegador conectada al despacho compartido de la tienda.
// Pedidos, repartidores, ofertas y GPS viven en Supabase (esquema ghost_dispatch):
// todos los celulares ven lo mismo. La central solo escribe con sg_despacho, que
// exige una cuenta de administrador. Los repartidores usan servicioghost.es/reparto.
const nube=window.ghostCentral, REPARTO='https://servicioghost.es/reparto/#alta=';
async function supa(path,opt={}){
  const token=await nube.token();
  const res=await fetch(nube.url+path,{...opt,headers:{apikey:nube.anon,Authorization:'Bearer '+token,Accept:'application/json',...(opt.headers||{})}});
  if(res.status===401)nube.salir('Tu sesión venció. Entra de nuevo.');
  if(!res.ok){
    let msg='';try{msg=(await res.json()).message||''}catch{}
    throw Error(msg||'La tienda respondió '+res.status+'.');
  }
  return res.status===204||res.status===201?null:res.json();
}
const rpc=(op,d={})=>supa('/rest/v1/rpc/sg_despacho',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,d})});

// La central trabaja con números; la base, con identificadores largos.
const numeros=new Map(),largos=new Map();
const num=u=>{if(!u)return null;if(!numeros.has(u)){numeros.set(u,numeros.size+1);largos.set(numeros.size,u)}return numeros.get(u)};
const largo=n=>{const u=largos.get(Number(n));if(!u)throw Error('Ese elemento ya no está en la central. Espera un momento.');return u};
const metros=(a,b)=>{const r=Math.PI/180,x=(b.lng-a.lng)*r*Math.cos((a.lat+b.lat)*r/2),y=(b.lat-a.lat)*r;return Math.round(6371e3*Math.hypot(x,y))};

let panel=null,leido=0,pendiente=null,barrios=null;
const clientes=new Map(),intentados=new Set();
let ubicados=null;
async function sembrar(){
  // Los locales ubicados antes en la central pasan al despacho compartido una sola vez.
  ubicados??=await supa('/rest/v1/central_ubicaciones?select=shop,lat,lng').catch(()=>[]);
  const faltan=panel.locales.filter(l=>!l.punto&&!intentados.has(l.id));
  for(const l of faltan){
    intentados.add(l.id);
    const u=ubicados.find(p=>p.shop===l.id);
    if(u)await rpc('local',{shop:l.id,lat:u.lat,lng:u.lng}).catch(e=>console.warn('No se copió '+l.id+':',e.message));
  }
  if(faltan.some(l=>ubicados.some(p=>p.shop===l.id)))panel=await rpc('panel');
}
function traer(){
  pendiente??=rpc('panel').then(async p=>{panel=p;leido=Date.now();await sembrar()}).finally(()=>{pendiente=null});
  return pendiente;
}
async function leerClientes(){
  try{
    barrios??=barriosFromMap(document.documentElement.innerHTML);
    const token=await nube.token();
    const rows=await fetchRealOrders({url:nube.url,key:token,estados:[...ACTIVE,'en-camino'],
      fetcher:(url,opt)=>fetch(url,{...opt,headers:{...opt.headers,apikey:nube.anon,Authorization:'Bearer '+token}})});
    clientes.clear();
    for(const r of rows)clientes.set(String(r.codigo),normalize(r,barrios));
  }catch(e){console.warn('No se leyeron los datos de clientes:',e.message)}
  setTimeout(leerClientes,nube.cada||20000);
}

function estado(){
  const p=panel,ahora=Date.parse(p.ahora);
  const ocupados=new Set(p.pedidos.map(x=>x.servicio?.repartidor).filter(Boolean));
  // El último punto del turno se conserva y se dibuja siempre; "vivo" dice si llegó hace menos de 90 segundos.
  const fleet=p.equipo.map(a=>({id:num(a.id),name:a.nombre,lat:a.punto?.lat??null,lng:a.punto?.lng??null,
    status:ocupados.has(a.id)?'busy':'available',on:!!a.turno,fresh:!!a.punto,
    vivo:!!a.punto?.hora&&ahora-Date.parse(a.punto.hora)<=90e3,lastSeen:a.punto?.hora?Date.parse(a.punto.hora):null,
    vinculado:!!a.vinculado,vence:a.vence,avisos:!!a.avisos}));
  const orders=p.pedidos.map(x=>{
    const s=x.servicio,etapa=s?.etapa,d=x.destino||{},r=clientes.get(String(x.codigo));
    const status=x.estado==='en-camino'?'on_the_way':etapa==='recogido'?'picked_up':etapa==='aceptado'?'assigned':'pending';
    const stops=(x.paradas||[]).map((t,i)=>({position:i+1,label:t.nombre,collected:i<(s?.recogidas||0),lat:t.punto?.lat??null,lng:t.punto?.lng??null}));
    const punto=d.punto||r?.destination||null;
    const scenario=d.tipo==='recoger'?'recoger':d.tipo==='regalo'?'regalo':punto?'domicilio':'manual';
    const ready=['listo','en-camino'].includes(x.estado);
    const devueltos=(x.devueltos||[]).map(num);
    const libres=status==='pending'&&!s&&scenario!=='recoger'&&stops.length&&stops.every(t=>t.lat!=null)
      ?fleet.filter(f=>f.on&&f.status==='available'&&!devueltos.includes(f.id))
        .map(f=>({id:f.id,name:f.name,meters:f.lat==null?Infinity:metros(f,stops[0])})).sort((a,b)=>a.meters-b.meters):[];
    return {id:num(x.id),code:String(x.codigo),status,ready,scenario,pickup:stops[0]?.label||'',
      driverId:etapa&&etapa!=='oferta'?num(s.repartidor):null,stops,
      address:d.referencia||r?.address||null,destination:punto?{lat:punto.lat,lng:punto.lng}:null,
      offer:etapa==='oferta'?{id:num(s.id),driverId:num(s.repartidor),expires:Date.parse(s.vence)}:null,
      candidates:ready?libres:[],preview:ready?[]:libres,returned:devueltos,
      real:{estado:x.estado,shops:(x.paradas||[]).map(t=>({id:t.id,name:t.nombre,pinned:!!t.punto})),fee:x.domicilio,total:x.importe,
        ...(r?{customer:r.customer,phone:r.phone,lines:r.lines,notes:r.notes,payment:r.payment}:{})}};
  });
  return {orders,fleet,events:[],now:ahora};
}

async function fijar(shop,lat,lng){
  await rpc('local',{shop,lat,lng});
  await supa('/rest/v1/central_ubicaciones?on_conflict=shop',{method:'POST',
    headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
    body:JSON.stringify({shop,name:panel?.locales.find(l=>l.id===shop)?.nombre||shop,lat,lng,fuente:'central'})}).catch(()=>{});
}
async function listo(x){
  if(x.estado==='recibido')await rpc('preparar',{order:x.id});
  if(['recibido','preparando'].includes(x.estado))await rpc('listo',{order:x.id});
}
async function accion(p){
  const pedido=()=>{const x=panel.pedidos.find(o=>num(o.id)===Number(p.orderId));if(!x)throw Error('Ese pedido ya cambió. Espera un momento.');return x};
  if(p.action==='ready')await listo(pedido());
  else if(p.action==='offer'||p.action==='readyOffer'){const x=pedido();await listo(x);await rpc('ofrecer',{order:x.id,rider:largo(p.target)})}
  else if(p.action==='retirar')await rpc('retirar',{order:pedido().id,job:largo(p.jobId)});
  else if(p.action==='pin')await fijar(p.shop,Number(p.lat),Number(p.lng));
  else if(p.action==='pinLink'){
    const c=coordenadasDe(String(p.url||'').slice(0,600));
    if(!c)throw Error('Ese enlace no trae la ubicación. En Google Maps abre el local, toca Compartir y pega el enlace, o ubícalo tocando el mapa.');
    await fijar(p.shop,c.lat,c.lng);
  }
  else if(p.action==='pickup')throw Error('El retiro en el local se cierra desde el panel de la tienda.');
  else throw Error('Esta acción no está disponible en la central en vivo.');
  await traer();
  return {ok:true};
}

window.portableLab=async function(profile,endpoint,payload){
  if(profile.role!=='central')throw Error('Los repartidores entran por servicioghost.es/reparto.');
  if(endpoint==='state'){if(!panel||Date.now()-leido>4000)await traer();return estado()}
  if(endpoint==='action')return accion(payload);
  throw Error('Esta acción no está disponible en la central en vivo.');
};
// Lo que usa la vista "Equipo" de la central.
const cambio=async(op,d)=>{const r=await rpc(op,d);await traer();return r};
window.ghostDespacho={
  resumen:()=>({activo:!!panel?.activo,entregados:panel?.entregados||0}),
  invitar:alias=>cambio('invitar',{alias:String(alias||'').trim()}).then(r=>({nombre:r.nombre,enlace:REPARTO+r.clave})),
  renovar:id=>cambio('renovar',{rider:largo(id)}).then(r=>({nombre:r.nombre,enlace:REPARTO+r.clave})),
  revocar:id=>cambio('revocar',{rider:largo(id)}),
  pausa:activo=>cambio('pausa',{enabled:!!activo}),
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',leerClientes,{once:true});else leerClientes();
