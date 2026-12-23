import test from 'node:test';
import assert from 'node:assert/strict';
import { openLab } from '../store.js';
import { barriosFromMap, findBarrio, normalize, fetchRealOrders } from '../real.js';
import { labAction } from '../actions.js';

// Datos inventados: ningún cliente, teléfono ni pedido de verdad.
const MAP = '[76,"Barrio Antioquia",-74.8448684,1.3330571],[67,"Barrio Villa Centro",-74.8433,1.3348],[1,"Parque Principal",-74.84,1.33]';
const barrios = barriosFromMap(MAP);
const pedido = (codigo, estado = 'recibido', extra = {}) => ({
  codigo, estado, total: 20000, creado_en: '2026-12-22T20:00:00Z',
  cliente: { modo: 'personal', pago: 'Efectivo', nombre: 'Cliente Prueba', telefono: '3000000000', barrio: 'Barrio antioquia', direccion: 'Casa azul', domicilio: 3000, notas: '' },
  items: [{ plato: 'Hamburguesa', cantidad: 2, restaurante: 'Local Prueba', restaurante_id: 'local-prueba', subtotal: 20000 }],
  ...extra,
});

test('Los barrios salen del mapa y solo cuentan si el nombre completo coincide', () => {
  assert.deepEqual(barrios.map(b => b.name), ['Antioquia', 'Villa Centro']);
  assert.equal(findBarrio('Barrio antioquía', barrios)?.name, 'Antioquia');
  assert.equal(findBarrio('Centro', barrios), null);
  assert.equal(findBarrio('villa centro, frente al parque', barrios)?.name, 'Villa Centro');
});

test('Un regalo se entrega al destinatario y no al que compra', () => {
  const r = normalize(pedido('GH-REGALO', 'recibido', {
    cliente: { modo: 'regalo', nombre: 'Compra', telefono: '3001111111', barrio: '', direccion: '',
      destinatario: { nombre: 'Recibe', telefono: '3002222222', referencia: 'Barrio Villa Centro' } },
  }), barrios);
  assert.equal(r.customer, 'Recibe');
  assert.equal(r.phone, '3002222222');
  assert.equal(r.destination.label, 'Barrio Villa Centro (aproximado)');
});

test('La lectura de la tienda es solo GET y solo pedidos activos de las últimas 48 horas', async () => {
  let seen;
  const rows = await fetchRealOrders({ url: 'https://x.supabase.co/', key: 'k', now: () => Date.parse('2026-12-23T00:00:00Z'),
    fetcher: async (url, opt) => { seen = { url, opt }; return { ok: true, json: async () => [pedido('GH-1')] }; } });
  assert.equal(rows.length, 1);
  assert.equal(seen.opt.method, 'GET');
  assert.equal(seen.opt.headers.apikey, 'k');
  assert.equal(seen.opt.headers.Authorization, undefined);
  assert.match(seen.url, /\/rest\/v1\/pedidos\?/);
  assert.match(decodeURIComponent(seen.url), /estado=in\.\(recibido,preparando,listo\)/);
  assert.match(decodeURIComponent(seen.url), /creado_en=gte\.2026-12-21T00:00:00\.000Z/);
});

test('Un pedido real se copia, pide ubicar el local y luego se despacha en la copia', () => {
  let t = Date.parse('2026-12-23T00:00:00Z');
  const store = openLab(':memory:', () => t, false);
  try {
    assert.deepEqual(store.syncReal([pedido('GH-A')], barrios), { nuevos: 1, activos: 1 });
    assert.deepEqual(store.syncReal([pedido('GH-A')], barrios), { nuevos: 0, activos: 1 });
    let o = store.snapshot().orders.find(x => x.code === 'GH-A');
    assert.equal(o.real.customer, 'Cliente Prueba');
    assert.equal(o.real.shops[0].pinned, false);
    assert.equal(o.stops.length, 0);
    assert.ok(o.destination, 'el barrio da un punto aproximado');

    store.ready(o.id);
    assert.throws(() => store.offer(o.id, 2), /Ubica primero en el mapa: Local Prueba/);
    assert.throws(() => labAction(store, { role: 'central' }, { action: 'pin', shop: 'local-prueba', lat: 4.6, lng: -74.08 }), /Cartagena del Chairá/);
    labAction(store, { role: 'central' }, { action: 'pin', shop: 'local-prueba', lat: 1.335, lng: -74.845 });
    o = store.snapshot().orders.find(x => x.code === 'GH-A');
    assert.equal(o.stops[0].label, 'Local Prueba');
    assert.ok(o.candidates.length > 0);
    store.offer(o.id, o.candidates[0].id);

    // El repartidor no ve los datos del cliente hasta aceptar.
    const rider = o.candidates[0].id;
    const offered = store.snapshot(rider).orders.find(x => x.code === 'GH-A');
    assert.equal(offered.real.customer, undefined);
    store.respond(offered.offer.id, rider, 'accepted');
    assert.equal(store.snapshot(rider).orders.find(x => x.code === 'GH-A').real.phone, '3000000000');

    // El punto del local queda guardado para el siguiente pedido.
    store.syncReal([pedido('GH-A'), pedido('GH-B')], barrios);
    assert.equal(store.snapshot().orders.find(x => x.code === 'GH-B').stops.length, 1);
  } finally { store.close(); }
});

test('Listo en la tienda se refleja; lo que deja de estar activo se cierra si nadie lo tomó', () => {
  const store = openLab(':memory:', Date.now, false);
  try {
    store.syncReal([pedido('GH-C'), pedido('GH-D')], barrios);
    store.syncReal([pedido('GH-C', 'listo'), pedido('GH-D')], barrios);
    const c = store.snapshot().orders.find(x => x.code === 'GH-C');
    assert.equal(c.ready, true);
    store.syncReal([pedido('GH-C', 'listo')], barrios);
    assert.equal(store.snapshot().orders.find(x => x.code === 'GH-D').status, 'cancelled');
    assert.equal(store.snapshot().orders.find(x => x.code === 'GH-C').status, 'pending');
  } finally { store.close(); }
});

import { coordenadasDe, esEnlaceGoogle, ubicacionDeEnlace } from '../google-maps.js';

test('Los enlaces de Google Maps dan la ubicación del local y los demás se rechazan', async () => {
  assert.deepEqual(coordenadasDe('https://www.google.com/maps/place/X/@1.33,-74.84,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d1.3341891!4d-74.8425531'), { lat: 1.3341891, lng: -74.8425531 });
  assert.deepEqual(coordenadasDe('https://maps.google.com/?q=1.3329,-74.8410'), { lat: 1.3329, lng: -74.841 });
  assert.equal(esEnlaceGoogle('https://maps.app.goo.gl/abc123'), true);
  assert.equal(esEnlaceGoogle('https://evil.example/maps/@1.33,-74.84'), false);
  assert.equal(esEnlaceGoogle('http://maps.app.goo.gl/abc123'), false);
  const visitas = [];
  const fetcher = async url => {
    visitas.push(url);
    if (url.includes('goo.gl')) return { ok: false, headers: new Map([['location', 'https://www.google.com/maps/place/Local/@1.335,-74.845,17z']]) };
    throw new Error('no debería abrir ' + url);
  };
  assert.deepEqual(await ubicacionDeEnlace('https://maps.app.goo.gl/abc123', fetcher), { lat: 1.335, lng: -74.845 });
  assert.equal(visitas.length, 1);
  await assert.rejects(ubicacionDeEnlace('https://evil.example/x', fetcher), /enlace de Google Maps/);
});

test('Un local con ficha en Google Maps llega ubicado y se puede ubicar otro con su enlace', async () => {
  const store = openLab(':memory:', Date.now, false);
  try {
    const tri = pedido('GH-TRI', 'listo', { items: [{ plato: 'Burger', cantidad: 1, restaurante: 'Tricarne', restaurante_id: 'tricarne' }] });
    store.syncReal([tri, pedido('GH-OTRO')], barrios);
    const o = store.snapshot().orders.find(x => x.code === 'GH-TRI');
    assert.equal(o.stops[0].label, 'Tricarne');
    assert.ok(Math.abs(o.stops[0].lat - 1.3341891) < 1e-6);
    assert.ok(o.candidates.length > 0, 'se puede ofrecer de una vez');
    const fetcher = async () => ({ ok: false, headers: new Map([['location', 'https://www.google.com/maps/@1.3345,-74.8441,18z']]) });
    await store.pinShopLink('local-prueba', 'https://maps.app.goo.gl/xyz', fetcher);
    assert.equal(store.snapshot().orders.find(x => x.code === 'GH-OTRO').stops[0].label, 'Local Prueba');
    await assert.rejects(store.pinShopLink('local-prueba', 'https://otro.sitio/mapa'), /Google Maps/);
  } finally { store.close(); }
});
