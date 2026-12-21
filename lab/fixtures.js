// Ubicaciones sintéticas en el casco urbano de Cartagena del Chairá.
// No representan domicilios ni establecimientos reales.
export const places = {
  brasa: { label: 'Cocina Brasa', x: 36, y: 51 },
  miga: { label: 'Café Miga', x: 60, y: 32 },
  casa: { label: 'Casa de prueba', x: 69, y: 69 },
  regalo: { label: 'Casa del destinatario', x: 25, y: 27 },
};
export const riders = [
  { id: 1, name: 'Luna', x: 26, y: 62 },
  { id: 2, name: 'Sol', x: 52, y: 40 },
  { id: 3, name: 'Río', x: 65, y: 51 },
];
export const scenarios = {
  personal: 'Personal · GPS autorizado',
  regalo: 'Regalo · destino del destinatario',
  manual: 'GPS denegado · referencia manual',
  multiple: 'Dos locales · una entrega',
  recoger: 'Recoge el cliente',
};

export function coordinates(point) {
  return { lat: 1.33952 - point.y * 0.0001, lng: -74.84641 + point.x * 0.0001 };
}

export function mapPoint(lat, lng) {
  return { lat, lng };
}

export function makeFixture(key, scenario, restaurant) {
  const keys = scenario === 'multiple' ? [restaurant, restaurant === 'brasa' ? 'miga' : 'brasa'] : [restaurant];
  const stops = keys.map(name => ({ key: name, ...places[name], ...coordinates(places[name]) }));
  const point = scenario === 'regalo' ? places.regalo : places.casa;
  const destination = scenario === 'recoger' || scenario === 'manual' ? null : coordinates(point);
  return {
    key, scenario, stops, destination,
    address: scenario === 'recoger' ? 'Recogida en el local' : scenario === 'manual' ? 'Portería del patio de prueba' : point.label,
    precision: scenario === 'personal' || scenario === 'multiple' ? 8 : null,
    source: { regalo: 'Destinatario de prueba', manual: 'Referencia manual', recoger: 'Recogida en local' }[scenario] || 'GPS simulado',
  };
}
