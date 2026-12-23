import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { buildCloud, cifrar, SUPABASE } from '../cloud.js';

const mapa = process.env.GHOST_LAB_ORIGINAL_MAP;

test('El archivo cifrado solo se abre con la llave y conserva el contenido', () => {
  const llave = randomBytes(32).toString('hex');
  const datos = cifrar('<h1>central</h1>', llave);
  const iv = datos.subarray(0, 12), tag = datos.subarray(datos.length - 16), cuerpo = datos.subarray(12, datos.length - 16);
  const d = createDecipheriv('aes-256-gcm', Buffer.from(llave, 'hex'), iv); d.setAuthTag(tag);
  assert.equal(Buffer.concat([d.update(cuerpo), d.final()]).toString(), '<h1>central</h1>');
  const otra = createDecipheriv('aes-256-gcm', randomBytes(32), iv); otra.setAuthTag(tag);
  assert.throws(() => Buffer.concat([otra.update(cuerpo), otra.final()]));
  assert.throws(() => cifrar('x', 'corta'), /64 caracteres/);
});

test('La central del navegador solo habla con Supabase y usa el despacho compartido', { skip: !mapa && 'Falta GHOST_LAB_ORIGINAL_MAP' }, () => {
  const html = buildCloud(mapa);
  assert.match(html, new RegExp("connect-src " + SUPABASE.replace(/\./g, '\\.') + ";"));
  assert.match(html, /window\.ghostCentral/);
  assert.match(html, /central_ubicaciones/);
  assert.match(html, /rpc\/sg_despacho/);
  assert.match(html, /window\.ghostDespacho=/);
  assert.match(html, /function equipoPage/);
  assert.doesNotMatch(html, /createLabStore|initSqlJs/, 'sin motor de ensayo ni repartidores de prueba');
});
