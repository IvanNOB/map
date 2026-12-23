// Central para el navegador (camino sin servidor). Arma el mapa original con la
// central y lo cifra: el archivo cifrado puede estar en internet porque solo se
// abre con la llave que Supabase entrega a una cuenta de administrador.
import { createCipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadOriginalMap } from './original-map.js';
import { pureModule } from './portable.js';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
export const SUPABASE = 'https://pljbshoffskusdvjmidv.supabase.co';
const MODULOS = ['../src/utils.js', '../src/workflow.js', './fixtures.js', './menu.js', './engine.js', './ghosty.js',
  './actions.js', './real.js', './google-maps.js', './real-store.js'];

export function buildCloud(file) {
  const schema = read('../db/schema.sql') + '\n' + read('./schema.sql');
  const rules = MODULOS.map(pureModule).join('\n');
  const init = `(()=>{\n${rules}\nconst schema=${JSON.stringify(schema)};\n${read('./ui/cloud-store.js')}\n})();`;
  const script = code => '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>';
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src ${SUPABASE}; frame-src 'self'; form-action 'none'; base-uri 'none'">\n`;
  const head = csp + '<!-- ' + read('../node_modules/sql.js/LICENSE') + ' -->\n' + script(read('../node_modules/sql.js/dist/sql-asm.js')) + script(init);
  return loadOriginalMap(file, { offline: head });
}

// AES-256-GCM: 12 bytes de vector + texto cifrado + 16 bytes de etiqueta (lo que espera WebCrypto).
export function cifrar(html, llaveHex) {
  const llave = Buffer.from(llaveHex, 'hex');
  if (llave.length !== 32) throw Error('La llave debe tener 64 caracteres hexadecimales.');
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', llave, iv);
  return Buffer.concat([iv, c.update(html, 'utf8'), c.final(), c.getAuthTag()]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , original, salida] = process.argv;
  const llave = process.env.GHOST_CENTRAL_LLAVE;
  if (!original || !salida || !llave) throw Error('Uso: GHOST_CENTRAL_LLAVE=<64 hex> node lab/cloud.js mapa.html central.enc');
  writeFileSync(salida, cifrar(buildCloud(original), llave));
  console.log('Central cifrada en ' + salida);
}
