// Central en el navegador: cada pestaña tiene su propia copia (SQLite) y lee los
// pedidos reales de la tienda con la sesión del administrador. Solo lee pedidos;
// lo único que escribe en la tienda es la ubicación de un local que ubiques.
const nube=window.ghostCentral, GUARDADO='ghost-central-copia-v1';
async function supa(path,opt={}){
  const token=await nube.token();
  const res=await fetch(nube.url+path,{...opt,headers:{apikey:nube.anon,Authorization:'Bearer '+token,Accept:'application/json',...(opt.headers||{})}});
  if(res.status===401)nube.salir('Tu sesión venció. Entra de nuevo.');
  if(!res.ok)throw Error('La tienda respondió '+res.status+'.');
  return res.status===204||res.status===201?null:res.json();
}
const aBase64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s)};
const instance=initSqlJs().then(async SQL=>{
  let guardada=null;
  try{const b=localStorage.getItem(GUARDADO);if(b)guardada=Uint8Array.from(atob(b),c=>c.charCodeAt(0))}catch{}
  let memory;
  try{memory=guardada?new SQL.Database(guardada):new SQL.Database()}catch{memory=new SQL.Database()}
  const db={
    exec:sql=>memory.exec(sql),
    close:()=>memory.close(),
    prepare(sql){
      const query=(args,all)=>{
        const stmt=memory.prepare(sql);
        try{stmt.bind(args);if(!all)return stmt.step()?stmt.getAsObject():undefined;const out=[];while(stmt.step())out.push(stmt.getAsObject());return out}
        finally{stmt.free()}
      };
      return {get:(...a)=>query(a,false),all:(...a)=>query(a,true),run(...a){memory.run(sql,a);return {changes:memory.getRowsModified(),lastInsertRowid:memory.exec('SELECT last_insert_rowid()')[0].values[0][0]}}};
    },
  };
  const guardar=()=>{try{localStorage.setItem(GUARDADO,aBase64(memory.export()))}catch{}};
  const ubicados=await supa('/rest/v1/central_ubicaciones?select=shop,name,lat,lng').catch(()=>[]);
  const store=attachReal(createLabStore(db,schema,Date.now,false),db,Date.now,{
    locales:ubicados.map(p=>[p.shop,p]),
    onPin:(shop,name,lat,lng)=>supa('/rest/v1/central_ubicaciones?on_conflict=shop',{method:'POST',
      headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify({shop,name,lat,lng,fuente:'central'})}).catch(e=>console.warn('No se guardó la ubicación en la tienda:',e.message)),
  });
  const barrios=barriosFromMap(document.documentElement.innerHTML);
  async function leer(){
    try{
      const token=await nube.token();
      const rows=await fetchRealOrders({url:nube.url,key:token,fetcher:(url,opt)=>fetch(url,{...opt,headers:{...opt.headers,apikey:nube.anon,Authorization:'Bearer '+token}})});
      store.syncReal(rows,barrios);guardar();
      window.dispatchEvent(new CustomEvent('ghost-central-leido',{detail:{ok:true,n:rows.length}}));
    }catch(e){window.dispatchEvent(new CustomEvent('ghost-central-leido',{detail:{ok:false,error:e.message}}))}
    setTimeout(leer,nube.cada||20000);
  }
  await leer();
  return {store,guardar};
});
window.portableLab=async function(profile,endpoint,payload){
  const {store,guardar}=await instance;
  if(endpoint==='track')return store.track(payload.code);
  const session=labProfile(profile);
  if(endpoint==='state')return store.snapshot(session.driverId);
  if(endpoint==='action'||endpoint==='ghosty'){const r=await labAction(store,session,payload,endpoint==='ghosty');guardar();return r}
  throw Error('Acción desconocida.');
};
