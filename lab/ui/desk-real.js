// Datos de un pedido real de la tienda (copia de solo lectura) dentro del despacho.
// Corre dentro del mapa original: usa plain, icon, control, arm y asGeo de ese bloque.
const realPesos=n=>Number.isFinite(n)?'$'+Math.round(n).toLocaleString('es-CO'):'—';
// Lo escrito en los enlaces sobrevive a que el panel se vuelva a pintar.
const realEnlaces={};
document.addEventListener('input',e=>{if(e.target.name==='gmaps')realEnlaces[e.target.dataset.shop]=e.target.value});
const realTel=p=>String(p||'').replace(/\D/g,'').slice(-10);

function realCard(o){
  if(!o?.real)return '';
  const r=o.real;
  const missing=r.shops.filter(s=>!s.pinned);
  const pins=missing.length&&page==='central'?`<div class="lab-real-warn"><strong>Falta ubicar en el mapa: ${missing.map(s=>plain(s.name)).join(', ')}</strong>
    <small>Pega el enlace de Google Maps del local (Compartir en su ficha) o toca el botón de abajo y luego el punto en el mapa. Queda guardado.</small>
    ${missing.map(s=>`<div class="lab-real-link"><input type="url" inputmode="url" name="gmaps" data-shop="${plain(s.id)}" value="${plain(realEnlaces[s.id]||'')}" placeholder="Enlace de Google Maps de ${plain(s.name)}" aria-label="Enlace de Google Maps de ${plain(s.name)}">
      ${control('pin','Usar enlace','lab-secondary',`data-modo="enlace" data-shop="${plain(s.id)}" data-name="${plain(s.name)}"`)}</div>`).join('')}</div>`:'';
  if(!r.customer)return pins;
  const phone=realTel(r.phone);
  const contact=phone.length===10?`<div class="lab-real-contact">
      <a class="lab-secondary" href="tel:+57${phone}">Llamar</a>
      <a class="lab-secondary" href="https://wa.me/57${phone}" target="_blank" rel="noopener">WhatsApp</a></div>`:'';
  const lines=(r.lines||[]).map(l=>`<li><span>${l.quantity} × ${plain(l.name)}</span><small>${plain(l.shop)}</small></li>`).join('');
  return pins+`<div class="lab-real">
    <div class="lab-row"><strong>${plain(r.customer)}</strong><small>Tienda · ${plain(r.estado)}</small></div>
    ${contact}
    ${lines?'<ul class="lab-real-lines">'+lines+'</ul>':''}
    <dl class="lab-real-money"><div><dt>Productos</dt><dd>${realPesos(r.total)}</dd></div><div><dt>Domicilio</dt><dd>${realPesos(r.fee)}</dd></div><div><dt>Pago</dt><dd>${plain(r.payment||'—')}</dd></div></dl>
    ${r.notes?'<p class="lab-real-notes">'+plain(r.notes)+'</p>':''}
  </div>`;
}

// "Ubicar" deja tocar el mapa una vez y guarda el punto del local en la copia.
function pinShop(button){
  const shop=button.dataset.shop,name=button.dataset.name;
  if(button.dataset.modo==='enlace'){
    const url=button.parentElement.querySelector('input[name=gmaps]')?.value.trim();
    if(!url){toast('Pega primero el enlace de Google Maps de '+name+'.');return}
    send({action:'pinLink',shop,url});
    return;
  }
  arm('Toca dónde queda '+name,p=>{
    const [lng,lat]=asGeo(p);
    send({action:'pin',shop,lat,lng});
  });
}
