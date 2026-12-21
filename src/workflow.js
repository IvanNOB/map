// Transiciones de reparto compartidas por Map y su laboratorio.
const nextState = new Map([
  ['assigned', 'picked_up'],
  ['picked_up', 'on_the_way'],
  ['on_the_way', 'delivered'],
]);

export function nextDeliveryState(status) {
  return nextState.get(status) ?? null;
}
