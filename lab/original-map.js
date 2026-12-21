import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Pin the exact original file recovered from the user's PC. Do not redistribute
// the embedded imagery or arbitrary HTML; keep the supplied file outside Git.
const sha256 = '5318b456814a82eae6a3ec6bf6359431404e3c37bd374adb5b06b4d22c2795d4';
const anchor = 'window.syncOps=()=>{refreshPlan();heatList();refreshDraft()};';

const bridge = `
 // Ghost Map 3.0 LAB: read-only overlay. The original projection and road network
 // remain authoritative for drawing. The laboratory is authoritative for orders.
 let labState = { orders: [], fleet: [] };
 const labLabel = document.createElement('div');
 labLabel.style.cssText = 'position:fixed;z-index:999;bottom:14px;left:50%;transform:translateX(-50%);background:#101216;color:#ffcf61;border:1px solid #9f813b;border-radius:9px;padding:9px 14px;font:600 12px system-ui;pointer-events:none;text-align:center';
 labLabel.textContent = 'LAB · GPS y pedidos ficticios · conectando';
 document.body.append(labLabel);
 const labPoint = v => v && Number.isFinite(v.lat) && Number.isFinite(v.lng) ? fromGeo([v.lng,v.lat]) : null;
 const originalDraw = window.opDraw;
 window.opDraw = g => {
   originalDraw(g);
   if(followMode) return;
   g.save();
   for(const o of labState.orders) {
     const points = o.stops.map(labPoint).filter(Boolean), dest = labPoint(o.destination);
     if(dest) points.push(dest);
     for(let i=1;i<points.length;i++) {
       const route = linkPath(points[i-1],points[i]);
       if(route) routeLine(g,route,points[i-1],points[i],'#f9c451',3);
     }
     for(const s of o.stops) {
       const p=labPoint(s);
       if(p) marker(g,screen(p),'R','#71caff',null,11,s.label);
     }
     if(dest) marker(g,screen(dest),'E','#ff8585',null,11,o.code);
   }
   for(const d of labState.fleet) {
     const p=labPoint(d);
     if(p) marker(g,screen(p),'M',d.on&&d.fresh?'#7df2b2':'#a3a3a3',null,11,d.name);
   }
   g.restore();
 };
 async function refreshLab() {
   try {
     const res=await fetch('/api/lab/cartography',{cache:'no-store'});
     if(!res.ok) throw Error('LAB unavailable');
     labState=await res.json();
     labLabel.textContent='LAB · '+labState.orders.length+' pedidos ficticios · '+labState.fleet.length+' repartidores de prueba';
     queue();
   } catch {
     labState={orders:[],fleet:[]};
     labLabel.textContent='LAB · sin conexión; no se muestran posiciones antiguas';
     queue();
   }
 }
 refreshLab();
 setInterval(refreshLab,3000);
`;

export function loadOriginalMap(file) {
  if (!file) return null;
  const bytes=readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==sha256) throw new Error('El HTML no coincide con el original verificado de Cartagena del Chairá.');
  const html=bytes.toString('utf8');
  if(html.split(anchor).length!==2) throw new Error('Punto de integración del original no encontrado.');
  return html.replace(anchor,bridge+'\n'+anchor);
}

// Only the synthetic lab state is allowed in this view.
export function cartography(store) {
  const {orders,fleet}=store.snapshot();
  return {
    orders:orders.filter(o=>!['delivered','cancelled'].includes(o.status)).map(o=>({
      code:o.code, stops:o.stops.filter(s=>!s.collected).map(({label,lat,lng})=>({label,lat,lng})),
      destination:o.destination,
    })),
    fleet:fleet.map(({name,lat,lng,on,fresh})=>({name,lat,lng,on,fresh})),
  };
}
