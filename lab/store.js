import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { createLabStore } from './engine.js';
import { attachReal } from './real-store.js';
import { localesConocidos } from './locales.js';
export { GPS_MAX_MS, OFFER_MS, statusNames, LabError } from './motor/base.js';

export function openLab(filename = ':memory:', now = Date.now, examples = true) {
  const applicationId = 0x47484c33;
  const existing = filename !== ':memory:' && existsSync(filename);
  const db = new DatabaseSync(filename);
  if (existing && db.prepare('PRAGMA application_id').get().application_id !== applicationId) {
    db.close();
    throw new Error('El archivo existente no pertenece al laboratorio.');
  }
  const schema = [
    'PRAGMA application_id='+applicationId+';',
    readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8'),
    readFileSync(new URL('./schema.sql',import.meta.url),'utf8'),
  ].join('\n');
  return attachReal(createLabStore(db,schema,now,examples),db,now,{locales:localesConocidos()});
}
