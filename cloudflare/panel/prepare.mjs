// Genera la entrada del panel desde el servidor de esta misma revisión.
// Falla si cambia el contrato. No copia .env, bases, claves, sesiones ni APK.
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const build=fileURLToPath(new URL("./.build/", import.meta.url));
mkdirSync(build,{recursive:true});
// Copia de compilación sin el inicializador SQLite top-level de Node.
// Los módulos de autenticación y actividad se referencian entre sí.
cpSync("src",resolve(build,"src"),{recursive:true,filter:path=>!path.split(/[\\/]/).some(n=>n.startsWith("."))});
mkdirSync(resolve(build,"db"),{recursive:true});
const db=readFileSync("db/database.js","utf8").replaceAll("\r\n","\n");
const sqlite=db.indexOf("} else {\n  // ─── sql.js");
const init=db.indexOf("/** Create tables and indexes.");
assert.ok(sqlite>0 && init>sqlite);
const postgres=db.slice(0,sqlite)+'} else {throw Error("PostgreSQL requerido");}\n'+db.slice(init);
assert.ok(!postgres.includes('import("sql.js")'));
writeFileSync(resolve(build,"db/database.js"),postgres);
cpSync("db/backup-firestore.js",resolve(build,"db/backup-firestore.js"));
const source=readFileSync(resolve("server.js"),"utf8").replaceAll("\r\n","\n");
const between=(a,b)=>{
  const start=source.indexOf(a), end=source.indexOf(b,start+1);
  assert.ok(start>=0 && end>start,"estructura de server.js inesperada");
  return source.slice(start,end);
};
const imports=between('import express','const __dirname')
  .split("\n").filter(line=>line.startsWith("import ") &&
    !/createServer|import \{ Server |fileURLToPath|dirname|seedIfEmpty|startGhostyPolling|startCronJobs/.test(line))
  .join("\n");
const routes=between('app.set("trust proxy"', '// ─── Health Check')
  .replace('app.use(express.static(join(__dirname, "public")));','');
assert.ok(!routes.includes("express.static"));
assert.equal((routes.match(/app\.use\("\/api\//g)||[]).length,
             (source.match(/app\.use\("\/api\//g)||[]).length);
const code=[
  imports,
  'import { createHub } from "../hub.mjs";',
  'export { db };',
  'export function mount({probeOnly=false}={}) {',
  '  if (!isPostgres || process.env.GHOST_MANUAL_ONLY !== "1") throw Error("Configuración de flota incompleta");',
  '  const app=express();',
  '  app.disable("x-powered-by");',
  '  app.use((_req,res,next)=>{res.set("Cache-Control","private, no-store");next()});',
  '  return createHub(app, io => {',
  routes,
  '    if (probeOnly) io.use((_socket,next)=>next(new Error("Ensayo sin acceso a la flota")));',
  '    else setupSocketHandlers(io);',
  '    initDispatcher(io);',
  '    app.get("/api/health",async (_req,res)=>{',
  '      try { await db.get("SELECT 1"); res.json({status:"healthy",database:"postgresql",dispatch:"manual"}); }',
  '      catch { res.status(503).json({status:"degraded"}); }',
  '    });',
  '    app.get("/api/metrics",(_req,res)=>res.status(404).end());',
  '    app.use((_err, _req, res, _next) => res.status(500).json({error:"Error en el panel"}));',
  '  }, {socketOptions:{cors:{origin:config.corsOrigin,credentials:true}}});',
  '}'
].join("\n");
assert.ok(!/seedIfEmpty|startCronJobs|await init\(|httpServer.listen/.test(code));
writeFileSync(resolve(build,'mount.mjs'),code);
console.log("Rutas Express montadas:",(routes.match(/app\.use\("\/api\//g)||[]).length);
