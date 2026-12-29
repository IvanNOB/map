import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadOriginalMap } from './original-map.js';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');

// These pure ES modules only use named exports and single-line imports.
// Bundle just the shared domain rules. Node, fetch and filesystem adapters
// stay out of the mobile database, and no network loader is required.
export function pureModule(file){
  const source=read(file).replace(/^import \{[^}]+\} from '[^']+';$/gm,'')
    .replace(/^export (?=(const|function|class|async function) )/gm,'');
  if(/^\s*(import|export)\b/m.test(source)) throw Error('Módulo incompatible con la edición portátil: '+file);
  return source;
}

export function buildPortable(file, shopRoot=process.env.GHOST_LAB_SHOP) {
  if(!file) throw Error('Indica la ruta del mapa original.');
  const schema=read('../db/schema.sql')+'\n'+read('./schema.sql');
  const rules=['../src/utils.js','../src/workflow.js','./fixtures.js','./menu.js','./motor/base.js','./motor/pedidos.js','./motor/despacho.js','./motor/vista.js','./engine.js','./ghosty.js','./actions.js'].map(pureModule).join('\n');
  const sqlite=read('../node_modules/sql.js/dist/sql-asm.js');
  const license=read('../node_modules/sql.js/LICENSE');
  const init=`(()=>{\n${rules}\nconst examples=${!shopRoot},schema=${JSON.stringify(schema)};\n${read('./ui/portable-store.js')}\n})();`;
  const script=code=>'<script>'+code.replace(/<\/script/gi,'<\\/script')+'</script>';
  const offline=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'self'; form-action 'none'; base-uri 'none'">\n<!-- ${license} -->\n`+script(sqlite)+script(init);
  return loadOriginalMap(file,{offline,shopRoot});
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [, , original, output] = process.argv;
  if(!output || !output.endsWith('.html')) throw Error('Uso: node lab/portable.js original.html salida.html');
  writeFileSync(output,buildPortable(original),{flag:'wx'});
}
