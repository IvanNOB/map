import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LabError, openLab } from './store.js';
import { riders } from './fixtures.js';
import { askGhosty } from './ghosty.js';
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

function id(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new LabError('Identificador inválido.',400);
  return value;
}
const controlActions = {
  receive: (s,p) => s.receive({receipt:p.receipt,scenario:p.scenario,restaurant:p.restaurant}),
  ready: (s,p) => s.ready(id(p.orderId)),
  offer: (s,p) => s.offer(id(p.orderId),p.target == null ? null : id(p.target)),
  pickup: (s,p) => s.pickupByCustomer(id(p.orderId)),
};
const driverActions = {
  respond: (s,p,d) => s.respond(id(p.offerId),d,p.decision),
  move: (s,p,d) => s.move(d),
  duty: (s,p,d) => s.duty(d,p.on),
  collect: (s,p,d) => s.collect(id(p.orderId),d,id(p.position)),
  advance: (s,p,d) => {
    if (!['on_the_way','delivered'].includes(p.to)) throw new LabError('Paso de reparto inválido.',400);
    return s.advance(id(p.orderId),d,p.to);
  },
};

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
      if (req.method === 'GET' && url.pathname === '/original-map') {
        if (!originalMap) throw new LabError('Configura GHOST_LAB_ORIGINAL_MAP con el HTML original.',404);
        res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8',
          'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self'; media-src data: blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
        });
        return res.end(originalMap);
      }
      if (req.method === 'GET' && url.pathname === '/api/lab/cartography') {
        if (!originalMap) throw new LabError('Mapa original no configurado.',404);
        return respond(res,200,cartography(store));
      }
      if (req.method === 'GET' && assets.has(url.pathname)) {
        const [file, mime] = assets.get(url.pathname);
        return respond(res,200,readFileSync(new URL('./ui/'+file,import.meta.url)),mime);
      }
      if (req.method === 'GET' && url.pathname === '/api/lab/track') return respond(res,200,store.track(url.searchParams.get('code') ?? ''));
      if (req.method === 'POST' && url.pathname === '/api/lab/session') {
        const p = await readJSON(req);
        if (p.role !== 'central' && !(p.role === 'driver' && riders.some(r => r.id === p.driverId))) throw new LabError('Perfil de ensayo inválido.',400);
        const now = Date.now();
        for (const [k,v] of sessions) if (v.expires <= now) sessions.delete(k);
        const key = randomUUID();
        sessions.set(key,{role:p.role,driverId:p.role==='driver'?p.driverId:null,expires:now+8*3600*1000});
        return respond(res,201,{token:key});
      }
      if (!['/api/lab/state','/api/lab/action','/api/lab/ghosty'].includes(url.pathname)) throw new LabError('Ruta desconocida.',404);
      const token = req.headers.authorization?.replace(/^Bearer /,'');
      const session = sessions.get(token);
      if (!session || session.expires<=Date.now()) throw new LabError('Vuelve a seleccionar un perfil de ensayo.',401);
      if (req.method==='GET' && url.pathname==='/api/lab/state') return respond(res,200,store.snapshot(session.driverId));
      if (req.method!=='POST' || url.pathname==='/api/lab/state') throw new LabError('Método no admitido.',405);
      const p = await readJSON(req);
      if (url.pathname === '/api/lab/ghosty') {
        if (session.role!=='central') throw new LabError('Ghosty está disponible en la central.',403);
        return respond(res,200,askGhosty(store,p.message));
      }
      const actions = session.role==='central' ? controlActions : driverActions;
      if (typeof p.action!=='string' || !Object.hasOwn(actions,p.action)) throw new LabError('Acción ajena a este perfil.',403);
      const result = actions[p.action](store,p,session.driverId);
      return respond(res,200,result ?? {ok:true});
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
  const memory = args.includes('--memory');
  const folder = new URL('./.local/',import.meta.url);
  if (!memory) mkdirSync(folder,{recursive:true});
  const store = openLab(memory?':memory:':fileURLToPath(new URL('ghost-map-v3.sqlite',folder)));
  const server = makeServer(store,loadOriginalMap(process.env.GHOST_LAB_ORIGINAL_MAP));
  server.on('close',()=>store.close());
  server.on('error',e=>{ console.error(e.message); store.close(); process.exitCode=1; });
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close());
  server.listen(port,'127.0.0.1',()=>console.log('Ghost Map LAB · http://127.0.0.1:'+server.address().port));
}
