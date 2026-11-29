import { Router } from "express";
import db from "../db/database.js";
import { requireAuth } from "./auth.js";
import { LocationPayloadError, normalizeLocationPayload } from "./location-protocol.js";
import {touchShift,sessionId,closeShift} from "./location-sessions.js";
import { acceptDriverLocation } from "./location-service.js";

function errorResponse(res, error) {
  const status = error instanceof LocationPayloadError ? error.status : (Number(error?.status) || 500);
  if (status >= 500) console.error("[location] request failed", error);
  return res.status(status).json({ error: status >= 500 ? "No se pudo guardar la ubicación" : error.message });
}

/**
 * Location routes. GPS is accepted only for the authenticated driver account.
 * @param {import("socket.io").Server} io
 */
export default function createLocationRouter(io) {
  const router = Router();

  // Legacy endpoint remains compatible but now validates coordinates and order ownership.
  router.post("/", requireAuth, async (req, res) => {
    if (req.user.role !== "driver") return res.status(403).json({ error: "Solo repartidores pueden reportar ubicación" });
    try {
      const point = normalizeLocationPayload(req.body);
      const orderId = Number(req.body?.order_id);
      if (!Number.isSafeInteger(orderId) || orderId <= 0) return res.status(400).json({ error: "order_id no es válido" });
      const order = await db.get("SELECT id FROM orders WHERE id = ? AND driver_id = ?", [orderId, req.user.id]);
      if (!order) return res.status(404).json({ error: "Pedido no encontrado" });
      await db.run(
        "INSERT INTO location_history (driver_id, order_id, lat, lng, timestamp) VALUES (?, ?, ?, ?, ?)",
        [req.user.id, orderId, point.lat, point.lng, point.captured_at]
      );
      return res.json({ ok: true, event_id: point.event_id });
    } catch (error) {
      return errorResponse(res, error);
    }
  });

  // HTTP fallback and primary transport for compatible/legacy clients.
  router.post("/ping", requireAuth, async (req, res) => {
    if (req.user.role !== "driver") return res.status(403).json({ error: "Solo repartidores pueden reportar ubicación" });
    try {
      const result = await acceptDriverLocation({ driver: req.user, payload: req.body, transport: "http", io });
      return res.json(result);
    } catch (error) {
      return errorResponse(res, error);
    }
  });

  // Connection heartbeat is intentionally separate from GPS measurement.
  router.post("/heartbeat", requireAuth, async (req, res) => {
    if (req.user.role !== "driver") return res.status(403).json({ error: "Solo repartidores pueden reportar conexión" });
    try {
      await touchShift(req.user.id,sessionId(req.body?.session_id));
      await db.run("UPDATE drivers SET last_seen = datetime('now') WHERE user_id = ?", [req.user.id]);
      const status = await db.get("SELECT status, last_location_at FROM drivers WHERE user_id = ?", [req.user.id]);
      return res.json({ ok: true, status: status?.status || "offline", last_location_at: status?.last_location_at || null });
    } catch (error) {
      return errorResponse(res, error);
    }
  });

  router.post("/offline", requireAuth, async (req, res) => {
    if (req.user.role !== "driver") return res.status(403).json({ error: "No autorizado" });
    try {
      await closeShift(req.user.id,sessionId(req.body?.session_id),io);
      return res.json({ ok: true });
    } catch (error) {
      return errorResponse(res, error);
    }
  });

  router.get("/orders/:id/route", requireAuth, async (req, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isSafeInteger(orderId) || orderId <= 0) return res.status(400).json({ error: "Pedido no válido" });
    try {
      const order = await db.get("SELECT id, driver_id FROM orders WHERE id = ?", [orderId]);
      if (!order) return res.status(404).json({ error: "Pedido no encontrado" });
      const allowed = req.user.role === "admin" || (req.user.role === "driver" && Number(order.driver_id) === Number(req.user.id));
      if (!allowed) return res.status(403).json({ error: "No tienes acceso a esta ruta" });
      const points = await db.all(
        "SELECT lat, lng, timestamp FROM location_history WHERE order_id = ? ORDER BY timestamp ASC",
        [orderId]
      );
      return res.json(points);
    } catch (error) {
      return errorResponse(res, error);
    }
  });

  return router;
}
