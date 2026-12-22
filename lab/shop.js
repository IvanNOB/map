import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { labMenu } from './menu.js';
import { places } from './fixtures.js';

// Read only the audited files from servicios-ghost at 142f4db. Never load
// store.js, data.js, remote styles, SDKs, customer records or account settings.
const readUI = name=>readFileSync(new URL('./ui/'+name,import.meta.url),'utf8');
const styles='fuentes carga style barra-dbarrio distribucion estados portada dorado locales platos escritorio checkout-atemporal'.split(' ');
const modules=['comun','logo','negocios','laboratorio-app'];
const htmlFile='laboratorio-vista.html';
const logo='assets/inicio/ghost.webp',font='assets/fuentes/dmsans-latin.woff2';
const script=str=>'<script>'+str.replace(/<\/script/gi,'<\\/script')+'</script>';

export function buildShop(root){
  const hash=createHash('sha256');
  const files=[htmlFile,...modules.map(m=>'js/'+m+'.js'),...styles.map(m=>'css/'+m+'.css'),
    logo,...labMenu.map(i=>'assets/'+i.photo+'.webp'),font];
  const source=new Map(files.map(file=>{
    const bytes=readFileSync(join(root,file));
    const raw=file.startsWith('assets/')?bytes:Buffer.from(bytes.toString('utf8').replaceAll('\r\n','\n'));
    hash.update(file+'\0'+raw.length+'\0').update(raw);
    return [file,raw];
  }));
  if(hash.digest('hex')!=='1dbe007855cdab14abda33a109dabfa8c1fc9372142d052f71710d4d12f746bc')throw Error('La tienda no coincide con la copia de ensayo verificada (142f4db).');
  const read=file=>source.get(file).toString('utf8');
  const data=file=>'data:'+(file===font?'font/woff2':'image/webp')+';base64,'+source.get(file).toString('base64');
  const template=read(htmlFile);
  const body=template.slice(template.indexOf('<body>'),template.indexOf('<script defer src="js/data.js'))
    .replaceAll(logo,data(logo)).replace(/href="(?!#)[^"]*"/g,'href="#"')
    .replaceAll(/(?:\+?57)?3\d{2} ?\d{3} ?\d{4}/g,'LAB');
  const css=styles.map(name=>{
    const css=read('css/'+name+'.css').replace(/url\(([^)]+)\)/gi,(_,path)=>{
      if(path.includes('dmsans-latin.woff2'))return 'url('+data(font)+')';
      return /data:/.test(path)?'url('+path+')':'none';
    });
    return '<style'+(name==='escritorio'?' media="screen and (min-width: 1024px)"':'')+'>'+css+'</style>';
  }).join('\n');
  const shops=['brasa','miga'].map((id,n)=>{
    const items=labMenu.filter(p=>p.shop===id).map(p=>({
      id:p.id,n:p.name,p:p.price,d:'',foto:data('assets/'+p.photo+'.webp')
    }));
    return {id,nombre:places[id].label,cat:n?'Café':'Comida rápida',tiempo:n?'10-15 min':'15-20 min',
      color:n?'#9c643d':'#c05926',logo:items[0].foto,abierto:true,visible:true,whatsapp:'',
      desc:n?'Sándwiches y bebidas frías':'Hamburguesas, alitas y bebidas',carta:[{sec:'Menú de prueba',items}]};
  });
  let app=read('js/laboratorio-app.js');
  const a=app.indexOf('    var c = leerLS(LS_CLIENTE',app.indexOf('  function renderSheet('));
  const b=app.indexOf('  function lineasDelCarrito(',a);
  if(a<0||b<0)throw Error('No se encontró el carrito de ensayo.');
  // Keep the actual site cart, quantity controls, product detail and totals.
  // Replace the personal form and outbound handler before it can be bound.
  app=app.slice(0,a)+`    $("#sheetTitle").textContent="Tu pedido";
    GhostLab.checkout(elSheetBody,gruposHTML,lineasDelCarrito(false),()=>{
      vaciarCarrito(false);closeSheet();refreshCart();irAInicio();
    });
  }
`+app.slice(b);
  app=app.replaceAll(logo,data(logo)).replace('function estadoApertura(r) {','function estadoApertura(r) { return {abierto:true,texto:"Abierto",detalle:""};')
    .replaceAll(/https:\/\/(?:wa\.me|maps\.google\.com|pay\.nequi\.com)\//g,'#')
    .replaceAll(/57[3]\d{9}/g,'').replaceAll('navigator.clipboard','(undefined)').replaceAll('navigator.share','(undefined)');
  const init='const WHATSAPP="",NOMBRE_NEGOCIO="Servicios Ghost",PROMOCIONES=[],RESTAURANTES='+JSON.stringify(shops)+';';
  return `<!doctype html><html lang="es" data-ghost-maintenance="public"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Servicios Ghost · LAB</title>
${css}<style>${readUI('shop.css')}</style></head>${body}
${script(init)}${script(readUI('shop-client.js'))}${modules.slice(0,3).map(m=>script(read('js/'+m+'.js'))).join('\n')}
${script(app)}</body></html>`;
}
