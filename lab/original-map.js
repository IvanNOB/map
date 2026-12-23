import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildShop } from './shop.js';
import { coordinates, places } from './fixtures.js';

const hash = '5318b456814a82eae6a3ec6bf6359431404e3c37bd374adb5b06b4d22c2795d4';
const read = file => readFileSync(new URL(file,import.meta.url),'utf8');

// The private map is the actual renderer. Insert the adapter inside its
// closure so projections, roads, rates, 3D controls and assets stay native.
export function loadOriginalMap(file,{offline = '',shopRoot}={}) {
  if(shopRoot && !file)throw Error('La tienda LAB requiere el mapa original.');
  if (!file) return null;
  const bytes=readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==hash) throw new Error('El HTML no coincide con el original verificado de Cartagena del Chairá.');
  let html=bytes.toString('utf8');
  const insert=(anchor,content)=>{
    const pos=html.indexOf(anchor);
    if(pos<0 || pos!==html.lastIndexOf(anchor)) throw new Error('Punto de integración del original no encontrado.');
    html=html.slice(0,pos)+content+html.slice(pos);
  };
  // Namespace original preferences, local places and photos. A local HTML
  // tab must not import or overwrite the operator's previous saved settings.
  html=html.replaceAll('ghost.chaira.', 'ghost.lab.v3.chaira.')
    .replaceAll('ghost-chaira-ops-1','ghost-lab-v3-chaira-ops-1')
    .replaceAll("indexedDB.open('chaira-360'", "indexedDB.open('lab-v3-chaira-360'");
  // Even a portable file must never start GPS or connect to peer devices.
  html=html.replaceAll('navigator.geolocation','(undefined)').replaceAll('new RTCPeerConnection(', 'blockedLabPeer(');
  const shop=shopRoot?'<script type="application/octet-stream" id="labShop">'+Buffer.from(buildShop(shopRoot)).toString('base64')+'</script>':'';
  insert('</head>', '<style>'+read('./ui/desk.css')+'</style>\n'+offline+shop);
  // In LAB, route original order shortcuts to the shared queue.
  insert('function openPanel(on,pg=tab){', 'function blockedLabPeer(){throw Error("Dispositivos desactivados en LAB")}\n');
  html=html.replace('function openPanel(on,pg=tab){', `function openPanel(on,pg=tab){
    if(on && ['dispatch','orders'].includes(pg) && window.openLabDesk){window.openLabDesk();return}`);
  const destinations={personal:coordinates(places.casa),regalo:coordinates(places.regalo)};
  const bridge = ['desk-map','desk-real','desk','desk-paginas','desk-despacho'].map(name=>read('./ui/'+name+'.js')).join('\n')
    .replace('// LAB_STORE_ADAPTER',()=>'const mockDestinations='+JSON.stringify(destinations)+';\n'+read('./ui/shop-bridge.js'));
  insert('window.syncOps=()=>{refreshPlan();heatList();refreshDraft()};', '\n;(()=>{\n'+bridge+'\n})();\n');
  return html;
}

// Compatibility for older consumers. Use the same role filter as /state.
export function cartography(store,driverId = null) {
  const {orders,fleet}=store.snapshot(driverId);
  return {
    orders:orders.filter(o=>!['delivered','cancelled'].includes(o.status)).map(o=>({
      code:o.code,stops:o.stops.filter(s=>!s.collected).map(({label,lat,lng})=>({label,lat,lng})),
      destination:o.destination,
    })),
    fleet:fleet.map(({name,lat,lng,on,fresh})=>({name,lat,lng,on,fresh})),
  };
}
