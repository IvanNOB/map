// Base del motor: errores, consultas y lo que comparten pedidos, despacho y vista.
export const GPS_MAX_MS = 5 * 60 * 1000;
export const OFFER_MS = 90_000;
export const statusNames = {
  pending: 'Por asignar', assigned: 'Asignado', picked_up: 'Recogido',
  on_the_way: 'En camino', delivered: 'Entregado', cancelled: 'Cancelado',
};

export class LabError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}

export function check(ok, message, status) {
  if (!ok) throw new LabError(message, status);
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function motorBase(db, now) {
  const one = (sql, ...values) => db.prepare(sql).get(...values);
  const rows = (sql, ...values) => db.prepare(sql).all(...values);
  const put = (sql, ...values) => db.prepare(sql).run(...values);
  const atomic = fn => transaction(db, fn);
  const iso = () => new Date(now()).toISOString();

  function event(orderId, driverId, kind, message) {
    put('INSERT INTO lab_events(order_id,driver_id,kind,message,created_ms) VALUES(?,?,?,?,?)',
      orderId, driverId, kind, message, now());
  }
  function job(id) {
    const item = one('SELECT o.*,j.scenario,j.ready,j.receipt,j.location_source,j.accuracy_m FROM orders o JOIN lab_jobs j ON j.order_id=o.id WHERE o.id=?', id);
    check(item, 'Pedido de prueba desconocido.', 404);
    return item;
  }
  function driver(id) {
    const row = one('SELECT u.name,d.*,s.on_duty,s.gps_ms FROM drivers d JOIN users u ON u.id=d.user_id JOIN lab_duty s ON s.driver_id=d.user_id WHERE d.user_id=?', id);
    check(row, 'Repartidor de prueba desconocido.', 404);
    return row;
  }
  function expire() {
    const expired = rows("SELECT * FROM lab_offers WHERE state='open' AND expires_ms<=?", now());
    for (const offer of expired) {
      put("UPDATE lab_offers SET state='expired' WHERE id=?", offer.id);
      event(offer.order_id, offer.driver_id, 'expired', 'La oferta venció. Vuelve a la central.');
    }
  }
  return { one, rows, put, atomic, iso, now, event, job, driver, expire };
}
