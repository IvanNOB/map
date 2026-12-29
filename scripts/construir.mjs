// Une las partes de web/js/<nombre>/ y web/css/<nombre>/ en public/js/<nombre>.js
// y public/css/<nombre>.css, y las de web/html/<nombre>/ en public/<nombre>.html. Los archivos de public/ que salen de aquí no se editan a mano.
// Con --comprobar no escribe nada: falla si algún archivo generado está desactualizado.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

const raiz = new URL("..", import.meta.url).pathname;
const comprobar = process.argv.includes("--comprobar");

export function aviso(carpeta) {
  if (carpeta === "html") return "<!-- Generado por scripts/construir.mjs desde web/html/. No editar a mano. -->\n";
  return carpeta.endsWith("css")
    ? `/* Generado por scripts/construir.mjs desde web/css/. No editar a mano. */\n`
    : `/* Generado por scripts/construir.mjs desde web/js/. No editar a mano. */\n`;
}

export function construir() {
  const salidas = [];
  for (const [tipo, ext] of [["js", ".js"], ["css", ".css"], ["html", ".html"]]) {
    const base = join(raiz, "web", tipo);
    if (!existsSync(base)) continue;
    for (const nombre of readdirSync(base).sort()) {
      const partes = readdirSync(join(base, nombre)).filter((f) => f.endsWith(ext)).sort();
      const unido = partes.map((p) => readFileSync(join(base, nombre, p), "utf8")).join("");
      // En HTML el aviso va al final: <!DOCTYPE html> tiene que ser lo primero.
      const esHtml = tipo === "html";
      const texto = esHtml ? unido + aviso(tipo) : aviso(tipo) + unido;
      const ruta = join(raiz, "public", esHtml ? "" : tipo, nombre + ext);
      salidas.push({ ruta, texto, partes: partes.length });
    }
  }
  return salidas;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  let viejos = 0;
  for (const { ruta, texto, partes } of construir()) {
    const actual = existsSync(ruta) ? readFileSync(ruta, "utf8") : null;
    if (actual === texto) continue;
    if (comprobar) {
      console.error("Desactualizado: " + ruta.replace(raiz, "") + " (corre node scripts/construir.mjs)");
      viejos++;
    } else {
      writeFileSync(ruta, texto);
      console.log("Generado " + ruta.replace(raiz, "") + " desde " + partes + " partes");
    }
  }
  if (viejos) process.exit(1);
}
