import "./prepare.mjs";
import {readFileSync,writeFileSync,cpSync,existsSync} from "node:fs";
import {resolve} from "node:path";
const out=resolve("cloudflare/panel/.build");
if (existsSync(resolve(out,".dev.vars"))) throw Error("Usa un directorio limpio para la vista previa");
const config=JSON.parse(readFileSync("cloudflare/panel/wrangler.lab.jsonc","utf8"));
config.name="ghost-panel-qa";
config.main="../preview.mjs";
config.minify=true;
config.durable_objects.bindings[0].class_name="PreviewPanel";
config.migrations[0]={tag:"qa1",new_sqlite_classes:["PreviewPanel"]};
config.vars={GHOST_EDGE:"1",GHOST_MANUAL_ONLY:"1",ALARM_ENABLED:"false",FIRESTORE_BACKUP_ENABLED:"false",LOG_LEVEL:"warn"};
for(const sub of ["lib","encodings"]) {
  cpSync("node_modules/iconv-lite/"+sub,resolve(out,"iconv",sub),{recursive:true});
}
writeFileSync(resolve(out,"iconv/package.json"),JSON.stringify({type:"commonjs"}));
config.alias={
  "iconv-lite":"./iconv/lib/index.js", "sql.js":"../forbidden.mjs",
  "firebase-admin/app":"../forbidden.mjs","firebase-admin/firestore":"../forbidden.mjs",
  "pdfkit":"../../../node_modules/pdfkit/js/pdfkit.standalone.js"
};
writeFileSync(resolve(out,"wrangler.preview.jsonc"),JSON.stringify(config,null,2));
