import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LabError, openLab } from './store.js';
import { startRealSync } from './real-sync.js';
import { labProfile, labAction } from './actions.js';
import { loadOriginalMap, cartography } from './original-map.js';

const assets = new Map([
  ['/', ['index.html','text/html']], ['/lab.css',['lab.css','text/css']],
  ['/app.js',['app.js','text/javascript']], ['/map-layers.js',['../../public/js/map-layers.js','text/javascript']], ['/lab-map.js',['lab-map.js','text/javascript']],
]);
const headers = {
  'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'strict-origin-when-cross-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self' https://unpkg.com; style-src 'self' https://unpkg.com; connect-src 'self'; img-src 'self' data: https://unpkg.com https://*.tile.openstreetmap.org https://mapas2.igac.gov.co; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  'Permissions-Policy':'geolocation=(), microphone=(), camera=()',
};

function respond(res, status, value, type = 'application/json') {
  res.writeHead(status, { ...headers, 'Content-Type': type + '; charset=utf-8' });
  res.end(type === 'application/json' ? JSON.stringify(value) : value);
}

async function readJSON(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new LabError('Se requiere JSON.',415);
  let size=0;
  const chunks=[];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2048) throw new LabError('Solicitud demasiado extensa.',413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new LabError('JSON inválido.',400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LabError('Se requiere un objeto.',400);
  return body;
}

export function makeServer(store, originalMap = null) {
  const sessions = new Map();
  const server = createServer(async (req,res) => {
    try {
      const port = server.address().port;
      const host = req.headers.host;
      if (host !== '127.0.0.1:'+port && host !== 'localhost:'+port) throw new LabError('Acceso local únicamente.',403);
      const origin = 'http://'+host;
      const url = new URL(req.url,origin);
      if (req.headers.origin && req.headers.origin !== origin) throw new LabError('Origen distinto al laboratorio.',403);
      if (req.method === 'GET' && (url.pathname === '/original-map' || (originalMap && url.pathname === '/'))) {
        if (!originalMap) throw new LabError('Configura GHOST_LAB_ORIGINAL_MAP con el HTML original.',404);
        res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8',
          'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self'; media-src data: blob:; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
        });
        return res.end(originalMap);
      }
      if (req.method === 'GET' && url.pathname==='/panel') url.pathname='/';
      if (req.method === 'GET' && assets.has(url.pathname)) {
        const [file, mime] = assets.get(url.pathname);
        const content=readFileSync(new URL('./ui/'+file,import.meta.url));
        if(file==='index.html' && !originalMap) return respond(res,200,content.toString().replace(/<a class="action" href="\/original-map".*?<\/a>/,''),mime);
        return respond(res,200,content,mime);
      }
      if (req.method === 'GET' && url.pathname === '/api/lab/track') return respond(res,200,store.track(url.searchParams.get('code') ?? ''));
      if (req.method === 'POST' && url.pathname === '/api/lab/session') {
        const p = await readJSON(req);
        const profile=labProfile(p);
        const now = Date.now();
        for (const [k,v] of sessions) if (v.expires <= now) sessions.delete(k);
        const key = randomUUID();
        sessions.set(key,{...profile,expires:now+8*3600*1000});
        return respond(res,201,{token:key});
      }
      if (!['/api/lab/cartography','/api/lab/state','/api/lab/action','/api/lab/ghosty'].includes(url.pathname)) throw new LabError('Ruta desconocida.',404);
      if(url.pathname==='/api/lab/cartography' && (!originalMap || req.method!=='GET')) throw new LabError('Ruta desconocida.',404);
      const token = req.headers.authorization?.replace(/^Bearer /,'');
      const session = sessions.get(token);
      if (!session || session.expires<=Date.now()) throw new LabError('Vuelve a seleccionar un perfil de ensayo.',401);
      if (url.pathname==='/api/lab/cartography') return respond(res,200,cartography(store,session.driverId));
      if (req.method==='GET' && url.pathname==='/api/lab/state') return respond(res,200,store.snapshot(session.driverId));
      if (req.method!=='POST' || url.pathname==='/api/lab/state') throw new LabError('Método no admitido.',405);
      const p = await readJSON(req);
      return respond(res,200,await labAction(store,session,p,url.pathname==='/api/lab/ghosty'));
    } catch (error) {
      return respond(res,error instanceof LabError?error.status:500,{error:error instanceof LabError?error.message:'Error interno del laboratorio.'});
    }
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') throw new Error('Inicia el laboratorio solo en desarrollo local.');
  const args = process.argv.slice(2);
  if (args.some(v=>v!=='--memory' && !/^--port=\d+$/.test(v))) throw new Error('Opciones admitidas: --memory y --port=4317.');
  const port = Number(args.find(a=>a.startsWith('--port='))?.slice(7) ?? '4317');
  if (!Number.isInteger(port) || port<0 || port>65535) throw new Error('Puerto inválido.');
  const shopRoot=process.env.GHOST_LAB_SHOP;
  const memory = !!shopRoot || args.includes('--memory');
  const folder = new URL('./.local/',import.meta.url);
  if (!memory) mkdirSync(folder,{recursive:true});
  const originalMap = loadOriginalMap(process.env.GHOST_LAB_ORIGINAL_MAP,{shopRoot});
  // Con GHOST_REAL_URL y GHOST_REAL_KEY la central copia los pedidos reales (solo lectura) en vez de los de ejemplo.
  const real = process.env.GHOST_REAL_URL && process.env.GHOST_REAL_KEY;
  if (real && shopRoot) throw new Error('El modo de pedidos reales no se mezcla con la tienda de ensayo.');
  const store = openLab(memory?':memory:':fileURLToPath(new URL(real?'ghost-map-v3-real.sqlite':'ghost-map-v3.sqlite',folder)),Date.now,!shopRoot && !real);
  const server = makeServer(store,originalMap);
  const stopReal = real ? startRealSync(store,originalMap,{url:process.env.GHOST_REAL_URL,key:process.env.GHOST_REAL_KEY}) : ()=>{};
  server.on('close',()=>{ stopReal(); store.close(); });
  server.on('error',e=>{ console.error(e.message); store.close(); process.exitCode=1; });
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close());
  server.listen(port,'127.0.0.1',()=>console.log('Ghost Map LAB · http://127.0.0.1:'+server.address().port));
}
