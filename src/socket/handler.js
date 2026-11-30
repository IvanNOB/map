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

  // Each call belongs to one dispatch socket and one authenticated rider.
  const calls = new Map();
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

    if (user.role === 'admin' || user.role === 'driver') {
      let activeId;
      const finish = () => {
        const call = calls.get(activeId);
        if (!call) return;
        io.to(call.admin).to('driver:' + call.driver).emit('desk:signal',{id:activeId,kind:'end'});
        clearTimeout(call.timeout); calls.delete(activeId);
      };
      if (user.role === 'admin') {
        let lastImage = 0;
        socket.on('desk:image',async (msg,ack) => {
          if(typeof ack !== 'function') return;
          const data = msg?.data, driver = Number(msg?.driverId);
          if(!Number.isSafeInteger(driver) || !Buffer.isBuffer(data) || data.length > 512*1024 ||
             !(data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ||
               data.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) || Date.now()-lastImage<2000) return ack(false);
          lastImage = Date.now();
          const peers = await io.in('driver:' + driver).fetchSockets();
          if(!peers.length)return ack(false);
          try {
            await Promise.any(peers.map(async peer => {
              const ok=await peer.timeout(12000).emitWithAck('desk:image',data);
              if(ok!==true)throw Error('No recibido');
            }));
            ack(true);
          } catch {ack(false);}
        });
      }
      socket.on('disconnect',finish);
      socket.on('desk:signal', (msg, callback) => {
        const ack = typeof callback === 'function' ? callback : () => {};
        if (!msg || typeof msg.id !== 'string' || !/^[a-f0-9-]{36}$/.test(msg.id)) return ack(false);
        const {id,kind,sdp} = msg;
        if (kind !== 'end' && (typeof sdp !== 'string' || sdp.length > 65000)) return ack(false);
        let call = calls.get(id);
        if (kind === 'offer') {
          const driver = Number(msg.driverId);
          if (user.role !== 'admin' || !Number.isSafeInteger(driver) || call || calls.has(activeId) ||
              !io.sockets.adapter.rooms.has('driver:' + driver) || [...calls.values()].some(c => c.driver === driver)) return ack(false);
          activeId = id;
          call = {admin:socket.id, driver, timeout:setTimeout(finish,75000)};
          calls.set(id,call);
          io.to('driver:' + driver).emit('desk:signal',{id,kind,sdp});
        } else {
          if (!call || !(socket.id === call.admin || (user.role === 'driver' && user.id == call.driver && (!call.rider || call.rider === socket.id)))) return ack(false);
          activeId = id;
          if (kind === 'answer' && user.role === 'driver' && !call.rider) {
            call.rider = socket.id; clearTimeout(call.timeout);
            io.to(call.admin).emit('desk:signal',{id,kind,sdp});
          } else if (kind === 'end') finish();
          else return ack(false);
        }
        ack(true);
      });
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
