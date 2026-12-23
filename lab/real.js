// Lectura de pedidos reales de la tienda (Supabase) para la central en modo copia.
// Solo hace GET: nada de lo que pase en la central vuelve a la tienda.

export const ACTIVE = ['recibido', 'preparando', 'listo'];
const HOURS = 48;

// Los barrios con coordenadas salen del mapa privado ([id,"Barrio X",lng,lat]).
export function barriosFromMap(html) {
  const found = [];
  for (const m of html.matchAll(/\[\d+,"Barrio ([^"]{2,40})",(-74\.\d+),(1\.\d+)\]/g)) {
    found.push({ name: m[1], key: clean(m[1]), lng: Number(m[2]), lat: Number(m[3]) });
  }
  return found;
}

export function clean(text = '') {
  return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(barrio|el|la|los|las)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// Un barrio cuenta solo si su nombre completo aparece en lo que escribió el cliente.
export function findBarrio(text, barrios) {
  const said = ' ' + clean(text) + ' ';
  const hits = barrios.filter(b => b.key && said.includes(' ' + b.key + ' '));
  return hits.sort((a, b) => b.key.length - a.key.length)[0] ?? null;
}

export function normalize(p, barrios = [], pins = {}) {
  const c = p.cliente ?? {};
  const items = Array.isArray(p.items) ? p.items : [];
  const shops = [];
  for (const i of items) {
    const id = String(i.restaurante_id ?? '').trim() || clean(i.restaurante).replace(/ /g, '-');
    if (id && !shops.some(s => s.id === id)) shops.push({ id, name: String(i.restaurante ?? id), pin: pins[id] ?? null });
  }
  const regalo = c.modo === 'regalo';
  const reference = [c.direccion, regalo ? c.destinatario?.referencia : null].filter(Boolean).join(' · ');
  const barrio = findBarrio(c.barrio, barrios) ?? findBarrio(reference, barrios);
  return {
    code: String(p.codigo),
    estado: String(p.estado),
    createdAt: p.creado_en,
    regalo,
    shops,
    customer: String((regalo ? c.destinatario?.nombre : null) || c.nombre || 'Cliente'),
    phone: String((regalo ? c.destinatario?.telefono : null) || c.telefono || ''),
    address: [c.barrio, reference].filter(s => s && String(s).trim()).join(' · ') || 'Sin dirección escrita',
    destination: barrio ? { lat: barrio.lat, lng: barrio.lng, label: 'Barrio ' + barrio.name + ' (aproximado)' } : null,
    notes: String(c.notas ?? ''),
    payment: String(c.pago ?? ''),
    fee: Number.isFinite(c.domicilio) ? c.domicilio : null,
    total: Number.isFinite(p.total) ? p.total : null,
    lines: items.map(i => ({ name: String(i.plato ?? ''), quantity: Number(i.cantidad) || 1, shop: String(i.restaurante ?? '') })),
  };
}

export async function fetchRealOrders({ url, key, now = Date.now, fetcher = fetch, estados = ACTIVE }) {
  if (!url || !key) throw new Error('Faltan GHOST_REAL_URL y GHOST_REAL_KEY.');
  const since = new Date(now() - HOURS * 3600e3).toISOString();
  const query = new URLSearchParams({
    select: 'codigo,estado,cliente,items,total,creado_en',
    estado: 'in.(' + estados.join(',') + ')',
    creado_en: 'gte.' + since,
    order: 'creado_en.asc',
    limit: '60',
  });
  const res = await fetcher(url.replace(/\/$/, '') + '/rest/v1/pedidos?' + query, {
    method: 'GET',
    // Las claves nuevas (sb_secret_) van solo en apikey; la antigua service_role también en Authorization.
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}), Accept: 'application/json' },
  });
  if (!res.ok) throw new Error('La tienda respondió ' + res.status + ' al leer pedidos.');
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('Respuesta inesperada de la tienda.');
  return rows;
}
