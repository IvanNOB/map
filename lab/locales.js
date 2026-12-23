// Ubicaciones de Google Maps de los locales aliados (lab/locales.json) para el servidor.
import { readFileSync } from 'node:fs';

export function localesConocidos() {
  try {
    const j = JSON.parse(readFileSync(new URL('./locales.json', import.meta.url), 'utf8'));
    return Object.entries(j).filter(([k]) => !k.startsWith('_'));
  } catch { return []; }
}
