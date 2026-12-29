import { LabError, statusNames } from './motor/base.js';

function normalize(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[¿?¡!.,]/g, '').replace(/^z\s+/, '').trim().replace(/\s+/g, ' ');
}

export function askGhosty(store, message) {
  if (typeof message !== 'string' || message.length > 160) throw new LabError('Escribe una instrucción corta.', 400);
  const text = normalize(message.trim());
  const state = store.snapshot();
  if (text === 'resumen' || text === 'resumen del turno') {
    const ready = state.orders.filter(o => o.status === 'pending' && o.ready && !o.offer && o.scenario !== 'recoger').length;
    const live = state.orders.filter(o => ['assigned','picked_up','on_the_way'].includes(o.status)).length;
    return { reply: 'Listos para despacho: ' + ready + '. En reparto: ' + live + '. Ofertas abiertas: ' + state.orders.filter(o => o.offer).length + '.' };
  }
  const match = /^(quien puede recoger|estado de|ofrece) (lab-\d{4,})(?: a (luna|sol|rio))?$/.exec(text);
  if (!match || (match[3] && match[1] !== 'ofrece')) {
    return { reply: 'Puedo consultar el turno, buscar repartidor, indicar el estado u ofrecer un pedido. Usa los ejemplos del panel.' };
  }
  const [, intent, code, name] = match;
  const order = state.orders.find(o => o.code === code.toUpperCase());
  if (!order) throw new LabError('Ese código no existe en el laboratorio.', 404);
  if (intent === 'estado de') {
    const label=order.offer?'Oferta pendiente de respuesta':order.status==='pending'?
      (order.ready?'Listo para recoger':order.web?.shops.every(t=>t.state==='received')?'Recibido':'En preparación'):statusNames[order.status];
    return {reply:order.code+' · '+label+'.'};
  }
  if (intent === 'quien puede recoger') return { reply: order.candidates.length
    ? order.candidates.map(c => c.name + ' (' + c.meters + ' m en línea recta)').join(', ') + '.'
    : 'No hay candidatos para este pedido en su estado actual.' };
  const chosen = name ? state.fleet.find(d => normalize(d.name) === name).id : null;
  const sent = store.offer(order.id, chosen);
  const label = state.fleet.find(d => d.id === sent.driverId).name;
  return { reply: (sent.repeated ? 'La oferta ya estaba' : 'Oferta registrada') + ' en la bandeja de prueba de ' + label + ' para ' + order.code + '.', offerId: sent.offerId };
}
