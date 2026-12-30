import "./prepare.mjs";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";

assert.equal(process.env.GITHUB_ACTIONS,"true","solo se puede inicializar el servicio PostgreSQL nuevo de CI");
// Diagnóstico local de inicialización de los módulos del bundle.
for (const file of ["db/database.js","src/auth.js","src/config/metrics.js","src/activity.js","src/assistant.js","src/middleware/security.js","src/reports.js","src/push.js","src/ghosty/client-memory.js","db/backup-firestore.js","mount.mjs"]) {
  const path=resolve("cloudflare/panel/.build",file);
  const body=readFileSync(path,"utf8");
  writeFileSync(path,'console.log("QA módulo '+file+'");\n'+body);
}
const database="postgres://ghost_test:test_local_only@127.0.0.1:5432/ghost_ops_ci";
process.env.DATABASE_URL=database;
process.env.JWT_SECRET=randomUUID();
const out=resolve("cloudflare/panel/.build");
const {default:db,init}=await import("../../db/database.js");
const present=await db.get("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'");
assert.equal(present.n,0,"la base del runner debe estar vacía");
await init();
const { seedIfEmpty }=await import("../../db/seed.js");
assert.ok(await seedIfEmpty());
const {initClientMemory}=await import("../../src/ghosty/client-memory.js");
await initClientMemory();
await db.run("INSERT INTO settings (key,value) VALUES (?,?)",["vapid_private","fixture-do-not-return"]);
await db.end();

// Estas variables solo viven en el runner efímero, nunca en los archivos estáticos.
writeFileSync(resolve(out,".dev.vars"),[
  "DATABASE_URL="+database,"JWT_SECRET="+process.env.JWT_SECRET,
  "PUBLIC_URL=http://127.0.0.1:8793","CORS_ORIGIN=http://127.0.0.1:8793",
  "FIRESTORE_BACKUP_ENABLED=false","ALARM_ENABLED=false","GHOST_MANUAL_ONLY=1","GHOST_EDGE=1",
  "LOG_LEVEL=warn","TZ=UTC"
].join("\n"),{mode:0o600,flag:"wx"});
const config=JSON.parse(readFileSync("cloudflare/panel/wrangler.lab.jsonc","utf8"));
config.name="ghost-operations-ci";
config.main="../panel-lab.mjs";
config.durable_objects.bindings[0].class_name="PanelTest";
config.migrations[0].new_sqlite_classes=["PanelTest"];
// iconv-lite 0.4.24 anula streams en su campo "browser". workerd sí
// dispone de node:stream. Usar la implementación Node del paquete fijado.
for(const sub of ["lib","encodings"]) {
  cpSync("node_modules/iconv-lite/"+sub, resolve(out,"iconv",sub), {recursive:true});
}
writeFileSync(resolve(out,"iconv/package.json"),JSON.stringify({type:"commonjs"}));
config.alias={
  "iconv-lite":"./iconv/lib/index.js",
  "sql.js":"../forbidden.mjs","firebase-admin/app":"../forbidden.mjs",
  "firebase-admin/firestore":"../forbidden.mjs",
  "pdfkit":"../../../node_modules/pdfkit/js/pdfkit.standalone.js"
};
assert.ok(existsSync("node_modules/pdfkit/js/pdfkit.standalone.js"));
const publicDir=resolve(out,"static");
cpSync("public",publicDir,{recursive:true});
mkdirSync(resolve(publicDir,"socket.io"),{recursive:true});
cpSync("node_modules/socket.io/client-dist/socket.io.js",resolve(publicDir,"socket.io/socket.io.js"));
config.assets={directory:"./static",binding:"ASSETS",run_worker_first:true,html_handling:"none"};
writeFileSync(resolve(out,"wrangler.ci.jsonc"),JSON.stringify(config));
const source=readFileSync("tests/operations-e2e.mjs","utf8").replaceAll("\r\n","\n");
const api=source.slice(source.indexOf("async function api("),source.indexOf("\ntry {\n  for(let attempt="))
  .replace("const res = await fetch(","console.log('QA',body?'POST':'GET',path.split('?')[0].replace(/track.+/,'track')); const res=await fetch(")
  .replace("{method:body?", "{signal:AbortSignal.timeout(12000),method:body?");
let test=source.slice(source.indexOf("  const login ="),source.indexOf("} finally {\n  child.kill"));
assert.ok(api.length>100 && test.includes("PASS · pedido"));
test=test
  .replace("  point={...point,lat:1.34", "  await delay(25);\n  point={...point,lat:1.34")
  .replace("  const order = await api","  const check = await start({admin,rest,rider,api,origin});\n  const order = await api")
  .replace("  assert.equal(order.restaurant_id", "  await check.pending(order);\n  assert.equal(order.restaurant_id")
  .replace("  const path='/orders/'", "  await check.assigned(order);\n  const path='/orders/'")
  .replace("  await api(path,rider,{status:'on_the_way'});", "  await check.location(order);\n  await api(path,rider,{status:'on_the_way'});")
  .replace("  const q='?", "  await check.delivered(order);\n  const q='?")
  .replace("  assert.match(await api('/reports/orders'+q+'&format=pdf',admin),/^%PDF/);", `  const report=await api('/reports/orders'+q+'&format=pdf',admin);
  assert.match(report,/^%PDF/);assert.ok(report.trimEnd().endsWith('%%EOF'));console.log("PASS PDF completo");`)
  .replace("./operations-browser.mjs","../../../tests/operations-browser.mjs");
assert.ok(test.includes("check.delivered"));
writeFileSync(resolve(out,"operations.mjs"),[
  'import assert from "node:assert/strict";',
  'import {randomUUID} from "node:crypto";',
  'import {setTimeout as delay} from "node:timers/promises";',
  'import {start,release} from "../flow.mjs";',
  'const origin="http://127.0.0.1:8793";',
  'const limit=setTimeout(()=>{console.error("Límite de ensayo");process.exit(1)},85000);limit.unref();',
  api,
  'const health=await api("/health");',
  'assert.equal(health.status,"healthy");assert.equal(health.dispatch,"manual");',
  'console.log("PASS PostgreSQL en workerd");',
  'try {',test,'} finally { release(); }'
].join("\n"));
process.exit(0);
