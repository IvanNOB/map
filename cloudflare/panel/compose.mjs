// Arma una salida nueva a partir de los sitios públicos verificados. No sustituye originales.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, basename } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here=dirname(fileURLToPath(import.meta.url));
const [fleet,central,target]=process.argv.slice(2).map(x=>resolve(x));
assert.ok(fleet && central && target && !existsSync(target),"Se requiere una carpeta nueva");
assert.ok(basename(fleet)==="public" && existsSync(join(fleet,"js/dispatcher.js")));
assert.ok(existsSync(join(central,"central/operacion.html")));
assert.ok(!target.startsWith(fleet) && !target.startsWith(central));
const out=join(target,"www");
const fingerprints={};
const digest=data=>createHash("sha256").update(data).digest("hex");
function add(key,body) {
  const hash=digest(body);
  assert.ok(Buffer.byteLength(body)<25*1024*1024,key+" supera el límite de Pages");
  if(fingerprints[key]) {
    assert.equal(hash,fingerprints[key],"Conflicto "+key);
    return;
  }
  const dest=join(out,key);
  mkdirSync(dirname(dest),{recursive:true});
  writeFileSync(dest,body,{flag:"wx"});
  fingerprints[key]=hash;
}
const extensions=new Set([".webmanifest",".svg",".css",".js",".json",".html",".webp",".png",".woff2",".ico",".enc",".apk"]);
function include(root,folder="") {
  for(const e of readdirSync(join(root,folder),{withFileTypes:true})) {
    const key=folder+e.name;
    assert.ok(!e.isSymbolicLink(),"No se admiten enlaces");
    if(["_headers","_redirects",".gitkeep","README.md"].includes(e.name)) continue;
    assert.ok(!/^[._]/.test(e.name) && !/^(?:src|db|api|node_modules|functions|socket\.io)$/i.test(e.name),key);
    if(e.isDirectory()) {include(root,key+"/");continue;}
    assert.ok(e.isFile() && extensions.has(extname(key)),key);
    if(extname(key)===".apk") assert.equal(key,"apk/ghost-repartidor-mapa.apk");
    add(key,readFileSync(join(root,key)));
  }
}
include(fleet);
include(central);

// Leaflet consulta _map después de emitir load. El cambio de capa debe esperar
// a que se complete el callback interno, incluso si han fallado todas las imágenes.
const entry="js/dispatcher.js";
const from=readFileSync(join(out,entry),"utf8");
const change="if (!loadedTile && map.hasLayer(satellite)) { map.removeLayer(satellite); streetLayer.addTo(map); }";
const fix="queueMicrotask(() => { if (!loadedTile && map && map.hasLayer(satellite) && !satellite.isLoading()) { map.removeLayer(satellite); streetLayer.addTo(map); } });";
assert.equal(from.split(change).length,2,"Verificar la versión de la capa satélite");
const before=fingerprints[entry];
const to=from.replace(change,fix);
writeFileSync(join(out,entry),to);
fingerprints[entry]=digest(to);
const index=readFileSync(join(out,"index.html"),"utf8");
assert.ok(index.includes('id="sg-central-3d"') && index.includes('href="/central/"'));
const socketClient=resolve(here,"../../node_modules/socket.io/client-dist/socket.io.js");
add("socket.io/socket.io.js",readFileSync(socketClient));
add("_worker.js",readFileSync(join(here,"pages-gateway.mjs")));
add("_routes.json",JSON.stringify({
  version:1,include:["/api/*","/socket.io/*"],exclude:["/socket.io/socket.io.js"]
}));
add("_headers",[
  "/*","  Cache-Control: no-store","  X-Content-Type-Options: nosniff","  X-Frame-Options: DENY",
  "  Referrer-Policy: no-referrer","  X-Robots-Tag: noindex, nofollow",
  "  Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  "/central/*","  Permissions-Policy: camera=(), microphone=(), payment=()",
  "/reparto/*","  Permissions-Policy: camera=(), microphone=(), payment=()",""
].join("\n"));
for(const [key,sha] of Object.entries(fingerprints)) {
  assert.equal(digest(readFileSync(join(out,key))),sha);
}
for(const required of ["index.html","driver.html","customer.html","restaurant.html","sw.js","central/index.html",
  "central/operacion.html","central/central.enc","reparto/index.html","apk/ghost-repartidor-mapa.apk"]) {
  assert.ok(fingerprints[required] && statSync(join(out,required)).size>0,required);
}
writeFileSync(join(target,"hashes.json"),JSON.stringify({before,fingerprints},null,2));
console.log("Archivos verificados",Object.keys(fingerprints).length,"Mapa",fingerprints["central/central.enc"]);
