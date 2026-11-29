window.attachPartnerDetails = function(apiFetch) {
  const view=document.getElementById('partner-extras'), hours=document.getElementById('partner-hours-form');
  const entries=document.getElementById('partner-entries'), form=document.getElementById('partner-entry-form');
  const feedback=document.getElementById('partner-feedback');
  let id='',generation=0;
  const base=()=>'/api/restaurants/'+id+'/details';
  async function load() {
    const current=++generation;
    entries.replaceChildren();hours.elements.hours.value='';feedback.textContent='Cargando…';
    try {
      const res=await apiFetch(base()); if(!res.ok)throw Error();
      const data=await res.json(); if(current!==generation)return;
      hours.elements.hours.value=data.hours;
      feedback.textContent=data.entries.length?'':'Aún no hay productos, promociones ni estados.';
      for(const item of data.entries){
        const card=document.createElement('article'), title=document.createElement('strong'), remove=document.createElement('button');
        title.textContent=item.title;
        if(item.image){const img=new Image();img.loading='lazy';img.alt='';img.referrerPolicy='no-referrer';img.src=item.image;card.append(img);}
        card.append(title,document.createTextNode(({product:'Producto',promotion:'Promoción',story:'Estado'})[item.kind]+
          (item.price==null?'':' · $'+Number(item.price).toLocaleString('es-CO'))));
        remove.type='button';remove.className='btn btn-outline btn-sm';remove.textContent='Retirar';
        remove.onclick=()=>{if(confirm('¿Retirar «'+item.title+'» del despacho?')) save('/entries/'+item.entry_key,'DELETE');};
        card.append(remove);entries.append(card);
      }
    } catch {if(current===generation)feedback.textContent='No se pudieron cargar los detalles.';}
  }
  async function save(path,method,body){
    const target=id;
    try{
      const res=await apiFetch(base()+path,{method,body:body?JSON.stringify(body):undefined});
      if(!res.ok)throw Error();
      if(target!==id)return;
      if(method==='POST')form.reset();
      await load();
    }catch{if(target===id)feedback.textContent='No se guardó el cambio. Revisa los datos y vuelve a intentar.';}
  }
  view.ontoggle=()=>{if(view.open&&id)load();};
  hours.onsubmit=e=>{e.preventDefault();save('/hours','PUT',{hours:hours.elements.hours.value});};
  form.onsubmit=e=>{
    e.preventDefault();const data=Object.fromEntries(new FormData(form));
    data.price=data.price===''?null:Number(data.price);save('/entries','POST',data);
  };
  return next=>{
    view.hidden=!next;
    if(id===next)return;
    generation++; id=next; view.open=false;form.reset();entries.replaceChildren();hours.reset();
  };
};
