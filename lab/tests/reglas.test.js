import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { pureModule } from '../portable.js';

const raiz = new URL('../', import.meta.url);

test('ningún archivo de la Central pasa de 300 líneas', () => {
  const largos = readdirSync(raiz, { recursive: true })
    .filter(f => /\.(js|css|html|py|ps1)$/.test(f))
    .map(f => [f, readFileSync(new URL(f.replaceAll('\\', '/'), raiz), 'utf8').trimEnd().split('\n').length])
    .filter(([, lineas]) => lineas > 300);
  assert.deepEqual(largos, []);
});

test('el motor dividido sigue armando un solo bloque para la edición portátil', () => {
  const texto = readFileSync(new URL('portable.js', raiz), 'utf8').match(/const rules=(\[[^\]]+\])/)[1];
  const reglas = JSON.parse(texto.replaceAll("'", '"')).map(pureModule).join('\n');
  const partes = new Function(reglas + '\nreturn { createLabStore, LabError, statusNames, motorVista };')();
  assert.equal(typeof partes.createLabStore, 'function');
  assert.equal(partes.statusNames.delivered, 'Entregado');
});
