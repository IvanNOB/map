// Orders use UTC timestamps. Business days in Cartagena start at 05:00 UTC.
const DAY = 86400000;
function startOfDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Fecha inválida");
  const time = Date.parse(value + 'T05:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error("Fecha inválida");
  return time;
}
const stamp = time => new Date(time).toISOString().slice(0, 19).replace('T', ' ');

export function reportPeriod({ from, to, restaurant_id }, previous = false) {
  let start = from ? startOfDay(from) : null;
  let end = to ? startOfDay(to) + DAY : null;
  if (start !== null && end !== null && end <= start) throw new Error("Revisa el orden de las fechas");
  if (previous) {
    if (start === null || end === null) return null;
    const length = end - start;
    end = start;
    start -= length;
  }
  const clauses = [], params = [];
  if (start !== null) { clauses.push("o.created_at >= ?"); params.push(stamp(start)); }
  if (end !== null) { clauses.push("o.created_at < ?"); params.push(stamp(end)); }
  if (restaurant_id) {
    if (!/^\d+$/.test(restaurant_id) || !Number.isSafeInteger(Number(restaurant_id)) || Number(restaurant_id) < 1) throw new Error("Restaurante inválido");
    clauses.push("o.restaurant_id = ?"); params.push(Number(restaurant_id));
  }
  return { where: clauses.length ? "WHERE " + clauses.join(" AND ") : "WHERE 1=1", params };
}
