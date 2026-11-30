/**
 * Socket.IO connection handler — extracted from server.js
 * Handles: driver location, chat, walkie-talkie, order tracking rooms.
 */
import db from "../../db/database.js";
import { verifyToken } from "../auth.js";
import { notifyAdmins } from "../notifications.js";
import logger from "../config/logger.js";
import metrics from "../config/metrics.js";
import {sessionId,closeShift} from "../location-sessions.js";
import { acceptDriverLocation } from "../location-service.js";
import { LocationPayloadError } from "../location-protocol.js";

/**
 * Sets up Socket.IO authentication middleware and connection handlers.
 * @param {import("socket.io").Server} io
 */
export function setupSocketHandlers(io) {
  // ─── Authentication Middleware ───────────────────────────────────────────
  io.use(async (socket, next) => {
    // Allow unauthenticated connections for order tracking
    const orderCode = socket.handshake.query?.order_code;
    if (orderCode) {
      try {
        if (typeof orderCode !== "string" || orderCode.length > 80 ||
            !await db.get("SELECT id FROM orders WHERE code=?", [orderCode])) return next(new Error("Pedido no disponible"));
      } catch { return next(new Error("Seguimiento no disponible")); }
      socket.data.trackingCode = orderCode;
      socket.data.user = null;
      return next();
    }

    const token =
      socket.handshake.auth?.token ||
      (socket.handshake.headers.cookie &&
        socket.handshake.headers.cookie
          .split(";")
          .map((c) => c.trim())
          .find((c) => c.startsWith("token="))
          ?.slice(6));

    if (!token) return next(new Error("No autenticado"));
    const user = verifyToken(token);
    if (!user) return next(new Error("Token invalido"));
    socket.data.user = user;
    next();
  });

  // ─── Connection Handler ─────────────────────────────────────────────────
  io.on("connection", (socket) => {
    const user = socket.data.user;
    metrics.trackSocketConnection();

    // Tracking-only connections (unauthenticated customers)
    if (socket.data.trackingCode) {
      socket.join(`tracking:${socket.data.trackingCode}`);
      return;
    }
    if (!user) return;

    // Join role-based rooms
    if (user.role === "admin") {
      socket.join("admins");
    } else if (user.role === "driver") {
      socket.join("drivers");
      socket.join(`driver:${user.id}`);
    } else if (user.role === "restaurant") {
      socket.join(`restaurant:${user.id}`);
    }

    // ─── Driver Location Update ──────────────────────────────────────────
    socket.on("driver:update", async (payload, acknowledge) => {
      metrics.trackSocketEvent("driver:update");
      const ack = typeof acknowledge === "function" ? acknowledge : () => {};
      if (user.role !== "driver") {
        ack({ ok: false, error: "Solo repartidores pueden reportar ubicación" });
        return;
      }

      try {
        const result = await acceptDriverLocation({ driver: user, payload, transport: "socket", io });
        ack(result);
      } catch (err) {
        if (err instanceof LocationPayloadError) {
          ack({ ok: false, error: err.message, status: err.status });
          return;
        }
        logger.error("driver:update error", { error: err.message, userId: user.id });
        ack({ ok: false, error: "No se pudo guardar la ubicación" });
      }
    });

    // ??? Chat ????????????????????????????????????????????????????????????
    socket.on("chat:send", async (payload) => {
      if (!["driver","admin"].includes(user.role)) return;
      metrics.trackSocketEvent("chat:send");
      if (!payload || !payload.body || !String(payload.body).trim()) return;
      const body = String(payload.body).trim().slice(0, 1000);
      const driverId = user.role === "driver" ? user.id : parseInt(payload.driverId, 10);
      if (!driverId) return;

      try {
        const info = await db.run(
          "INSERT INTO messages (driver_id, sender_id, sender_role, body) VALUES (?, ?, ?, ?)",
          [driverId, user.id, user.role, body]
        );
        const msg = {
          id: info.lastInsertRowid,
          driver_id: driverId,
          sender_id: user.id,
          sender_role: user.role,
          sender_name: user.name,
          body,
          created_at: new Date().toISOString(),
        };
        io.to("admins").emit("chat:message", msg);
        io.to(`driver:${driverId}`).emit("chat:message", msg);
      } catch (err) {
        logger.error("chat:send error", { error: err.message });
      }
    });

    // ─── Walkie-Talkie ───────────────────────────────────────────────────
    socket.on("walkie:audio", (payload) => {
      if (!["driver","admin"].includes(user.role)) return;
      if (!payload || !payload.audio) return;
      const driverId = user.role === "driver" ? user.id : parseInt(payload.driverId, 10);
      if (!driverId) return;

      const audioMsg = {
        audio: payload.audio,
        sender_id: user.id,
        sender_role: user.role,
        sender_name: user.name,
        driver_id: driverId,
        timestamp: new Date().toISOString(),
      };

      if (user.role === "admin") {
        io.to(`driver:${driverId}`).emit("walkie:audio", audioMsg);
      } else {
        io.to("admins").emit("walkie:audio", audioMsg);
      }
    });

    socket.on("walkie:talking", (payload) => {
      if (!["driver","admin"].includes(user.role)) return;
      const driverId = user.role === "driver" ? user.id : parseInt(payload?.driverId, 10);
      if (!driverId) return;
      const talkMsg = { talking: payload.talking, sender_id: user.id, sender_role: user.role, sender_name: user.name, driver_id: driverId };
      if (user.role === "admin") {
        io.to(`driver:${driverId}`).emit("walkie:talking", talkMsg);
      } else {
        io.to("admins").emit("walkie:talking", talkMsg);
      }
    });

    // ─── Driver Stop / SOS ───────────────────────────────────────────────
    socket.on("driver:stop", async (payload) => {
      if (user.role !== "driver") return;
      try {await closeShift(user.id,sessionId(payload?.session_id),io);}
      catch(err){ logger.error("driver:stop", {userId:user.id,error:err.message}); }
    });

    socket.on("driver:sos", (payload, ack) => {
      if (user.role !== "driver") {
        if (typeof ack === "function") ack({ok:false});
        return;
      }
      const lat = payload?.lat, lng = payload?.lng;
      const position = Number.isFinite(lat) && Math.abs(lat)<=90 && Number.isFinite(lng) && Math.abs(lng)<=180 ? {lat,lng} : {};
      io.to("admins").emit("driver:sos", { ...position, id:user.id, name:user.name });
      notifyAdmins(io, "driver_sos", { id: user.id, name: user.name });
      if (typeof ack === "function") ack({ok:true,dispatchers:io.sockets.adapter.rooms.get("admins")?.size || 0});
    });

    // ─── Disconnect ──────────────────────────────────────────────────────
    socket.on("disconnect", () => {
      metrics.trackSocketDisconnect();
      // A transient socket disconnect is not an offline event; HTTP GPS fallback may still be active.
      // The heartbeat timeout marks stale drivers offline.
    });
  });

  logger.info("Socket.IO handlers configured");
}
