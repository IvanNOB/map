// Copia de pedidos reales dentro de la base del laboratorio. Lo que pase aquí
// (ofrecer, recoger, entregar) queda en la copia y nunca vuelve a la tienda.
import { LabError } from './engine.js';
import { readFileSync } from 'node:fs';
import { normalize } from './real.js';
import { ubicacionDeEnlace } from './google-maps.js';

// Puntos de Google Maps de los locales aliados (lab/locales.json).
export function localesConocidos() {
  try {
    const j = JSON.parse(readFileSync(new URL('./locales.json', import.meta.url), 'utf8'));
    return Object.entries(j).filter(([k, v]) => !k.startsWith('_') && v && inTown(v.lat, v.lng));
  } catch { return []; }
}

const TABLES = `
CREATE TABLE IF NOT EXISTS lab_real (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  codigo TEXT NOT NULL UNIQUE, estado TEXT NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_pins (
  shop TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL
);`;

// Casco urbano y alrededores de Cartagena del Chairá.
export const inTown = (lat, lng) => lat > 1.29 && lat < 1.38 && lng > -74.89 && lng < -74.80;

export function attachReal(store, db, now = Date.now) {
  db.exec(TABLES);
  const one = (sql, ...v) => db.prepare(sql).get(...v);
  const rows = (sql, ...v) => db.prepare(sql).all(...v);
  const put = (sql, ...v) => db.prepare(sql).run(...v);
  const event = (orderId, kind, message) =>
    put('INSERT INTO lab_events(order_id,driver_id,kind,message,created_ms) VALUES(?,?,?,?,?)', orderId, null, kind, message, now());
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const pins = () => Object.fromEntries(rows('SELECT shop,name,lat,lng FROM lab_pins').map(p => [p.shop, p]));

  function insert(r) {
    const id = one('SELECT COALESCE(MAX(id),0)+1 n FROM orders').n;
    const pinned = r.shops.filter(s => s.pin);
    const first = pinned[0]?.pin;
    const scenario = !r.destination ? 'manual' : r.regalo ? 'regalo' : 'personal';
    put('INSERT INTO orders(id,code,customer_name,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,items,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      id, r.code, r.customer, r.shops.map(s => s.name).join(' + ') || 'Local sin nombre', first?.lat ?? null, first?.lng ?? null,
      r.address, r.destination?.lat ?? null, r.destination?.lng ?? null, JSON.stringify(r.lines), r.createdAt || new Date(now()).toISOString());
    put('INSERT INTO lab_jobs(order_id,receipt,scenario,restaurant,location_source,accuracy_m,ready,created_ms) VALUES(?,?,?,?,?,?,?,?)',
      id, 'REAL-' + r.code, scenario, r.shops.map(s => s.id).join(',') || 'sin-local',
      r.destination ? r.destination.label : 'Referencia escrita', null, Number(r.estado === 'listo'), now());
    pinned.forEach((s, i) => put('INSERT INTO lab_stops(order_id,position,label,lat,lng) VALUES(?,?,?,?,?)', id, i + 1, s.name, s.pin.lat, s.pin.lng));
    put('INSERT INTO lab_real(order_id,codigo,estado,data) VALUES(?,?,?,?)', id, r.code, r.estado, JSON.stringify(r));
    event(id, 'received', 'Pedido real copiado de la tienda.');
  }

  function sync(list, barrios = []) {
    return atomic(() => {
      const known = pins();
      const active = new Set();
      let nuevos = 0;
      for (const raw of list) {
        const r = normalize(raw, barrios, known);
        active.add(r.code);
        const prior = one('SELECT r.order_id id,r.estado,o.status,j.ready FROM lab_real r JOIN orders o ON o.id=r.order_id JOIN lab_jobs j ON j.order_id=r.order_id WHERE r.codigo=?', r.code);
        if (!prior) { insert(r); nuevos++; continue; }
        put('UPDATE lab_real SET estado=?,data=? WHERE order_id=?', r.estado, JSON.stringify(r), prior.id);
        if (r.estado === 'listo' && !prior.ready && prior.status === 'pending') {
          put('UPDATE lab_jobs SET ready=1 WHERE order_id=?', prior.id);
          event(prior.id, 'ready', 'La tienda marcó el pedido como listo.');
        }
      }
      // Lo que ya no está activo en la tienda se cierra en la copia si nadie lo tomó.
      for (const o of rows("SELECT r.order_id id,r.codigo FROM lab_real r JOIN orders o ON o.id=r.order_id WHERE o.status='pending'")) {
        if (active.has(o.codigo)) continue;
        put("UPDATE orders SET status='cancelled' WHERE id=?", o.id);
        put("UPDATE lab_offers SET state='expired' WHERE order_id=? AND state='open'", o.id);
        event(o.id, 'cancelled', 'Ya no está activo en la tienda.');
      }
      return { nuevos, activos: active.size };
    });
  }

  // Pone las paradas de los pedidos abiertos que usan ese local.
  function restop(shop, name) {
    const owners = rows("SELECT r.order_id id,r.data FROM lab_real r JOIN orders o ON o.id=r.order_id WHERE o.status='pending'");
    for (const o of owners) {
      const shops = JSON.parse(o.data).shops;
      if (!shops.some(s => s.id === shop)) continue;
      put('DELETE FROM lab_stops WHERE order_id=?', o.id);
      const all = pins();
      const pinned = shops.filter(s => all[s.id]);
      pinned.forEach((s, i) => put('INSERT INTO lab_stops(order_id,position,label,lat,lng) VALUES(?,?,?,?,?)', o.id, i + 1, s.name, all[s.id].lat, all[s.id].lng));
      const first = all[pinned[0].id];
      put('UPDATE orders SET pickup_lat=?,pickup_lng=? WHERE id=?', first.lat, first.lng, o.id);
      event(o.id, 'pin', name + ' quedó ubicado en el mapa.');
    }
  }

  function pin(shop, lat, lng) {
    if (typeof shop !== 'string' || !/^[a-z0-9-]{1,60}$/.test(shop)) throw new LabError('Local inválido.', 400);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inTown(lat, lng)) throw new LabError('Elige un punto en Cartagena del Chairá.', 400);
    return atomic(() => {
      const owners = rows("SELECT r.data FROM lab_real r JOIN orders o ON o.id=r.order_id WHERE o.status='pending'");
      const name = owners.map(o => JSON.parse(o.data).shops.find(s => s.id === shop)?.name).find(Boolean)
        ?? one('SELECT name FROM lab_pins WHERE shop=?', shop)?.name;
      if (!name) throw new LabError('Ningún pedido abierto usa ese local.', 404);
      put('INSERT INTO lab_pins(shop,name,lat,lng) VALUES(?,?,?,?) ON CONFLICT(shop) DO UPDATE SET lat=excluded.lat,lng=excluded.lng', shop, name, lat, lng);
      restop(shop, name);
      return { shop, lat, lng };
    });
  }

  // Los locales con ficha en Google Maps quedan ubicados desde el arranque.
  // Un punto que ya se ajustó a mano en la central no se pisa.
  atomic(() => {
    for (const [shop, v] of localesConocidos()) {
      if (one('SELECT 1 FROM lab_pins WHERE shop=?', shop)) continue;
      put('INSERT INTO lab_pins(shop,name,lat,lng) VALUES(?,?,?,?)', shop, v.name, v.lat, v.lng);
      restop(shop, v.name);
    }
  });

  // Un pedido real se ofrece solo cuando todos sus locales están en el mapa.
  function needsPins(id) {
    const r = one('SELECT data FROM lab_real WHERE order_id=?', id);
    if (!r) return;
    const all = pins();
    const missing = JSON.parse(r.data).shops.filter(s => !all[s.id]).map(s => s.name);
    if (missing.length) throw new LabError('Ubica primero en el mapa: ' + missing.join(', ') + '.', 409);
  }

  function snapshot(driverId = null) {
    const s = store.snapshot(driverId);
    const all = pins();
    for (const o of s.orders) {
      const r = one('SELECT estado,data FROM lab_real WHERE order_id=?', o.id);
      if (!r) continue;
      const d = JSON.parse(r.data);
      const mine = driverId === null || (o.driverId === driverId && !['delivered', 'cancelled'].includes(o.status));
      o.real = {
        estado: r.estado,
        shops: d.shops.map(x => ({ id: x.id, name: x.name, pinned: !!all[x.id] })),
        ...(mine ? { customer: d.customer, phone: d.phone, lines: d.lines, notes: d.notes, payment: d.payment, fee: d.fee, total: d.total } : {}),
      };
    }
    return s;
  }

  return {
    ...store,
    snapshot,
    syncReal: sync,
    pinShop: pin,
    pinShopLink: async (shop, url, fetcher) => {
      let p;
      try { p = await ubicacionDeEnlace(url, fetcher); } catch (e) { throw new LabError(e.message, 400); }
      return pin(shop, p.lat, p.lng);
    },
    offer: (id, d = null) => { needsPins(id); return store.offer(id, d); },
    readyAndOffer: (id, d) => { needsPins(id); return store.readyAndOffer(id, d); },
  };
}
