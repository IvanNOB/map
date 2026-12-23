// Trae los pedidos reales cada 20 segundos mientras la central está abierta.
import { barriosFromMap, fetchRealOrders } from './real.js';

export function startRealSync(store, mapHtml, { url, key, every = 20000, log = console, fetcher } = {}) {
  const barrios = barriosFromMap(mapHtml || '');
  let stopped = false, timer = null, lastError = '';
  async function tick() {
    try {
      const rows = await fetchRealOrders({ url, key, fetcher });
      const r = store.syncReal(rows, barrios);
      if (r.nuevos) log.log('Pedidos reales nuevos en la copia: ' + r.nuevos);
      lastError = '';
    } catch (e) {
      if (e.message !== lastError) log.error('No se pudieron leer los pedidos reales: ' + e.message);
      lastError = e.message;
    }
    if (!stopped) timer = setTimeout(tick, every);
  }
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}
