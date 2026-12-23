// Saca la ubicación de un enlace de Google Maps (el de "Compartir" del local).
// Solo abre enlaces de Google, para que la central no visite cualquier dirección.
const GOOGLE = /^(?:www\.)?(?:google\.[a-z.]+|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl)$/i;

export function esEnlaceGoogle(texto) {
  try {
    const u = new URL(String(texto).trim());
    return u.protocol === 'https:' && GOOGLE.test(u.hostname) && (u.hostname.includes('goo.gl') || /\/maps|[?&](q|ll|query)=/.test(u.pathname + u.search));
  } catch { return false; }
}

// Formatos: !3d<lat>!4d<lng> (ficha del lugar), @<lat>,<lng> (vista del mapa), ?q=<lat>,<lng>.
export function coordenadasDe(texto) {
  const t = decodeURIComponent(String(texto));
  const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    t.match(/[?&](?:q|ll|query)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

export async function ubicacionDeEnlace(texto, fetcher = fetch) {
  if (!esEnlaceGoogle(texto)) throw new Error('Pega el enlace de Google Maps del local (el de Compartir).');
  let url = String(texto).trim();
  for (let saltos = 0; saltos < 5; saltos++) {
    const directa = coordenadasDe(url);
    if (directa) return directa;
    const res = await fetcher(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
    const siguiente = res.headers.get('location');
    if (siguiente) {
      const absoluta = new URL(siguiente, url).href;
      if (!esEnlaceGoogle(absoluta) && !coordenadasDe(absoluta)) break;
      url = absoluta;
      continue;
    }
    const cuerpo = res.ok ? (await res.text()).slice(0, 400000) : '';
    const enPagina = coordenadasDe(cuerpo);
    if (enPagina) return enPagina;
    break;
  }
  throw new Error('Ese enlace no trae la ubicación. Abre el local en Google Maps, toca Compartir y copia ese enlace.');
}
