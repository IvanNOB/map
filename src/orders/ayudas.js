// Ayudas que comparten las rutas de pedidos.
import db from "../../db/database.js";
import { sendPush } from "../push.js";

export function crearAyudas(io) {
  // ─── Helpers ───────────────────────────────────────────────────────────────

  function generateCode() {
    const ts = Date.now().toString(36).toUpperCase().slice(-4);
    return `ORD-${ts}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  }

  /**
   * Tarifa fija de domicilio por horario (zona horaria Colombia UTC-5):
   * - $3000 hasta las 9:00 PM (21:00)
   * - $4000 después de las 9:00 PM
   */
  function getDeliveryFare() {
    const now = new Date();
    // Colombia es UTC-5
    const colombiaHour = new Date(now.toLocaleString("en-US", { timeZone: "America/Bogota" })).getHours();
    return colombiaHour >= 21 ? 4000 : 3000;
  }

  /**
   * Normalizes a Colombian phone number to +57XXXXXXXXXX format.
   * Accepts: "300 123 4567", "3001234567", "+573001234567", "573001234567", "03001234567"
   * Returns: "+573001234567" or null if empty/invalid.
   */
  function normalizePhone(raw) {
    if (!raw) return null;
    let digits = String(raw).replace(/[^\d]/g, '');
    if (!digits) return null;
    // Remove country code 57 if present (12 digits: 57 + 10)
    if (digits.length === 12 && digits.startsWith('57')) digits = digits.slice(2);
    // Remove leading 0 (11 digits: 0 + 10)
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    // Valid Colombian number: 10 digits
    if (digits.length !== 10) return '+57' + digits; // best effort
    return '+57' + digits;
  }

  const STATUS_LABELS = {
    pending: "Pendiente", assigned: "Asignado", picked_up: "Recogido",
    on_the_way: "En camino", delivered: "Entregado", cancelled: "Cancelado",
  };
  const statusLabel = (s) => STATUS_LABELS[s] || s;

  // Notify the originating restaurant (socket + push) about an order change
  function notifyRestaurant(order, event, pushTitle, pushBody) {
    if (!order || !order.restaurant_id) return;
    io.to(`restaurant:${order.restaurant_id}`).emit(event, order);
    sendPush(order.restaurant_id, { title: pushTitle, body: pushBody, url: "/restaurant.html" });
  }

  // date(col) = ?  vs  col::date = ?::date
  const dateEq = (col) => (db.isPostgres ? `(${col} - interval '5 hours')::date = ?::date` : `date(${col}, '-5 hours') = ?`);

  return { generateCode, getDeliveryFare, normalizePhone, statusLabel, notifyRestaurant, dateEq };
}
