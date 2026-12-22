// Revisa las reglas de CLAUDE.md: archivos generados al día, un máximo de 300
// líneas por archivo, sintaxis de JavaScript y sin emojis en títulos ni botones.
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { construir } from "./construir.mjs";

const raiz = new URL("..", import.meta.url).pathname;
const MAX = 300;

// Archivos grandes que todavía falta dividir. Pueden achicarse, nunca crecer.
export const PENDIENTES = {
  "public/index.html": 802,
  "public/estado.html": 450,
  "public/driver.html": 404,
  "db/backup-firestore.js": 753,
  "db/database.js": 608,
};

// Se generan desde web/ con scripts/construir.mjs: su tamaño no cuenta.
const generados = new Set(construir().map((s) => s.ruta.replace(raiz, "")));

// Documentos y datos, no código.
const sinLimite = (f) => /\.(md|yaml|yml|json|svg|txt)$/.test(f) || f.startsWith("docs/");

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const TITULO_O_BOTON = new RegExp(String.raw`<(h[1-4]|button|label|summary)[^>]*>\s*` + EMOJI.source + String.raw`\uFE0F?\s+[A-Za-zÁÉÍÓÚáéíóú¡]`, "u");

export function revisar() {
  const errores = [];
  for (const s of construir()) {
    if (readFileSync(s.ruta, "utf8") !== s.texto) errores.push(`${s.ruta.replace(raiz, "")}: desactualizado, corre node scripts/construir.mjs`);
  }
  const archivos = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: raiz, encoding: "utf8" })
    .split("\n").filter((f) => /\.(js|mjs|css|html)$/.test(f) && !f.startsWith("node_modules/"));
  for (const f of archivos) {
    let texto;
    try { texto = readFileSync(raiz + f, "utf8"); } catch { continue; }
    const lineas = texto.split("\n").length - (texto.endsWith("\n") ? 1 : 0);
    const tope = PENDIENTES[f] ?? MAX;
    if (!generados.has(f) && !sinLimite(f) && lineas > tope) {
      errores.push(`${f}: ${lineas} líneas (máximo ${tope}). Divídelo por tema.`);
    }
    // Las partes de web/ no se revisan solas: se revisa el archivo que forman.
    if (/\.(js|mjs)$/.test(f) && !f.startsWith("web/")) {
      try { execFileSync(process.execPath, ["--check", raiz + f], { stdio: "pipe" }); }
      catch (e) { errores.push(`${f}: error de sintaxis\n${e.stderr}`); }
    }
    if ((f.startsWith("web/") || f.endsWith(".html")) && TITULO_O_BOTON.test(texto)) {
      errores.push(`${f}: emoji en un título o botón`);
    }
  }
  return errores;
}

if (import.meta.url.endsWith(process.argv[1]?.split("/").pop() ?? "")) {
  const errores = revisar();
  if (errores.length) {
    console.error(errores.join("\n"));
    process.exit(1);
  }
  console.log("Reglas en orden");
}
