// Asignar, aceptar y asignar al más cercano.
import db from "../../db/database.js";
import { requireAuth, requireRole } from "../auth.js";
import { haversineDistance } from "../utils.js";
import { notifyAdmins, notifyDriver } from "../notifications.js";
import { logActivity } from "../activity.js";
import { sendPush } from "../push.js";
import { sendWhatsApp } from "../whatsapp.js";

export function registrarAsignar(router, io, ayudas) {
  const { notifyRestaurant } = ayudas;

  // ─── POST /api/orders/:id/assign ───────────────────────────────────────────

  router.post("/:id/assign", requireAuth, requireRole("admin"), async (req, res) => {
    const { driver_id } = req.body || {};
    if (!driver_id) return res.status(400).json({ error: "driver_id es obligatorio" });

    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    // Verify driver exists
    const driver = await db.get("SELECT user_id FROM drivers WHERE user_id = ?", [driver_id]);
    if (!driver) return res.status(404).json({ error: "Conductor no encontrado" });

    await db.run(
      "UPDATE orders SET driver_id = ?, status = 'assigned', assigned_at = datetime('now') WHERE id = ?",
      [driver_id, req.params.id]
    );

    const updated = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);

    // Notify admins and the assigned driver
    io.to("admins").emit("order:assigned", updated);
    io.to(`driver:${driver_id}`).emit("order:assigned", updated);
    notifyDriver(io, driver_id, "order_assigned", updated);

    // Emit to tracking room
    io.to(`tracking:${updated.code}`).emit("order:assigned", {code:updated.code,status:updated.status});

    logActivity(req.user, "order_assigned", "Pedido " + updated.code + " asignado a repartidor " + driver_id);
    sendPush(driver_id, { title: "Nuevo pedido asignado", body: updated.code + " - " + (updated.dropoff_address || "Sin direccion"), url: "/driver.html" });
    notifyRestaurant(updated, "order:assigned", "Tu pedido fue asignado", updated.code + ": un repartidor va en camino");

    // Auto WhatsApp to customer (only if Twilio is configured)
    if (updated.customer_phone) {
      const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
      const link = `${base}/customer.html?code=${encodeURIComponent(updated.code)}`;
      sendWhatsApp(updated.customer_phone, `🚨 ¡NUEVA ACTUALIZACIÓN EN SERVICIOS GHOST! 🚨\n\n¡En Servicios Ghost no nos detenemos y seguimos evolucionando para ti! 👻🚀 Queremos contarte que hemos activado un nuevo sistema de seguimiento de pedidos.\n\nA partir de ahora, tendrás el control total de tus entregas:\n✅ Mayor tranquilidad: Sabrás exactamente el estado de tu domicilio.\n✅ Máxima seguridad: Todo monitoreado directamente por nuestra central logística.\n✅ Rapidez garantizada: Rompemos las barreras del tiempo con tecnología premium. ⏱️⚡\n\n🔗 Sigue tu pedido *${updated.code}* en tiempo real aquí:\n${link}\n\n¿Tienes un antojo o necesitas despachar en tu negocio? ¡Pruébalo ya mismo! Tu entrega está en las mejores manos. ⭐⭐⭐⭐⭐\n\n📲 Guarda nuestro contacto y pide al instante: 321 428 6626 📞`);
    }

    res.json(updated);
  });

  // ─── POST /api/orders/:id/accept ───────────────────────────────────────────
  // Driver accepts an available (pending) order — first come, first served.
  // Uses an atomic "compare-and-swap" UPDATE to handle race conditions safely.

  router.post("/:id/accept", requireAuth, async (req, res) => {
    if (req.user.role !== "driver") {
      return res.status(403).json({ error: "Solo repartidores pueden aceptar pedidos" });
    }

    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    // Only pending orders can be accepted
    if (order.status !== "pending") {
      return res.status(409).json({
        error: "Este pedido ya fue tomado por otro repartidor",
        current_status: order.status,
      });
    }

    // Atomic update: only succeeds if status is still 'pending' (race-condition safe)
    const result = await db.run(
      `UPDATE orders SET driver_id = ?, status = 'assigned', assigned_at = datetime('now')
       WHERE id = ? AND status = 'pending'`,
      [req.user.id, req.params.id]
    );

    // If no rows were changed, another driver already took it
    if (result.changes === 0) {
      return res.status(409).json({
        error: "Este pedido ya fue tomado por otro repartidor",
      });
    }

    const updated = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);

    // Notify admins that the order was accepted
    io.to("admins").emit("order:assigned", updated);
    io.to("admins").emit("order:accepted", {
      order: updated,
      driver_name: req.user.name,
    });

    // Notify the driver who accepted
    io.to(`driver:${req.user.id}`).emit("order:assigned", updated);

    // Notify ALL drivers that this order is no longer available
    io.to("drivers").emit("order:taken", {
      order_id: updated.id,
      code: updated.code,
      driver_name: req.user.name,
    });

    // Emit to tracking room
    io.to(`tracking:${updated.code}`).emit("order:assigned", {code:updated.code,status:updated.status});

    logActivity(req.user, "order_accepted", "Pedido " + updated.code + " aceptado por " + req.user.name);
    sendPush(req.user.id, { title: "Pedido aceptado!", body: updated.code + " es tuyo", url: "/driver.html" });
    notifyAdmins(io, "order_accepted", { ...updated, accepted_by: req.user.name });
    notifyRestaurant(updated, "order:assigned", "Pedido aceptado", updated.code + " fue aceptado por " + req.user.name);

    // WhatsApp to customer
    if (updated.customer_phone) {
      const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
      const link = `${base}/customer.html?code=${encodeURIComponent(updated.code)}`;
      sendWhatsApp(updated.customer_phone, `🚨 ¡NUEVA ACTUALIZACIÓN EN SERVICIOS GHOST! 🚨\n\n¡En Servicios Ghost no nos detenemos y seguimos evolucionando para ti! 👻🚀 Queremos contarte que hemos activado un nuevo sistema de seguimiento de pedidos.\n\nA partir de ahora, tendrás el control total de tus entregas:\n✅ Mayor tranquilidad: Sabrás exactamente el estado de tu domicilio.\n✅ Máxima seguridad: Todo monitoreado directamente por nuestra central logística.\n✅ Rapidez garantizada: Rompemos las barreras del tiempo con tecnología premium. ⏱️⚡\n\n🔗 Sigue tu pedido *${updated.code}* en tiempo real aquí:\n${link}\n\n¿Tienes un antojo o necesitas despachar en tu negocio? ¡Pruébalo ya mismo! Tu entrega está en las mejores manos. ⭐⭐⭐⭐⭐\n\n📲 Guarda nuestro contacto y pide al instante: 321 428 6626 📞`);
    }

    res.json(updated);
  });

  // ─── POST /api/orders/:id/auto-assign ──────────────────────────────────────
  // Assigns the order to the nearest AVAILABLE driver (by pickup location).

  router.post("/:id/auto-assign", requireAuth, requireRole("admin"), async (req, res) => {
    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    // Candidate drivers that are available
    const available = await db.all(
      `SELECT u.id, u.name, d.lat, d.lng
       FROM users u JOIN drivers d ON d.user_id = u.id
       WHERE u.role = 'driver' AND d.status = 'available'`
    );
    if (available.length === 0) {
      return res.status(409).json({ error: "No hay repartidores disponibles en este momento" });
    }

    // Pick nearest to pickup if coords available, otherwise the first available
    let chosen = available[0];
    if (order.pickup_lat != null && order.pickup_lng != null) {
      const withCoords = available.filter((d) => d.lat != null && d.lng != null);
      if (withCoords.length > 0) {
        chosen = withCoords.reduce((best, d) => {
          const dist = haversineDistance(order.pickup_lat, order.pickup_lng, d.lat, d.lng);
          return dist < best._dist ? Object.assign({}, d, { _dist: dist }) : best;
        }, Object.assign({}, withCoords[0], { _dist: Infinity }));
      }
    }

    await db.run(
      "UPDATE orders SET driver_id = ?, status = 'assigned', assigned_at = datetime('now') WHERE id = ?",
      [chosen.id, req.params.id]
    );
    const updated = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);

    io.to("admins").emit("order:assigned", updated);
    io.to(`driver:${chosen.id}`).emit("order:assigned", updated);
    notifyDriver(io, chosen.id, "order_assigned", updated);
    io.to(`tracking:${updated.code}`).emit("order:assigned", {code:updated.code,status:updated.status});

    logActivity(req.user, "order_auto_assigned", "Pedido " + updated.code + " auto-asignado a " + chosen.name);
    sendPush(chosen.id, { title: "Nuevo pedido asignado", body: updated.code + " - " + (updated.dropoff_address || "Sin direccion"), url: "/driver.html" });
    notifyRestaurant(updated, "order:assigned", "Tu pedido fue asignado", updated.code + " asignado a " + chosen.name);

    if (updated.customer_phone) {
      const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
      const link = `${base}/customer.html?code=${encodeURIComponent(updated.code)}`;
      sendWhatsApp(updated.customer_phone, `🚨 ¡NUEVA ACTUALIZACIÓN EN SERVICIOS GHOST! 🚨\n\n¡En Servicios Ghost no nos detenemos y seguimos evolucionando para ti! 👻🚀 Queremos contarte que hemos activado un nuevo sistema de seguimiento de pedidos.\n\nA partir de ahora, tendrás el control total de tus entregas:\n✅ Mayor tranquilidad: Sabrás exactamente el estado de tu domicilio.\n✅ Máxima seguridad: Todo monitoreado directamente por nuestra central logística.\n✅ Rapidez garantizada: Rompemos las barreras del tiempo con tecnología premium. ⏱️⚡\n\n🔗 Sigue tu pedido *${updated.code}* en tiempo real aquí:\n${link}\n\n¿Tienes un antojo o necesitas despachar en tu negocio? ¡Pruébalo ya mismo! Tu entrega está en las mejores manos. ⭐⭐⭐⭐⭐\n\n📲 Guarda nuestro contacto y pide al instante: 321 428 6626 📞`);
    }

    res.json({ order: updated, driver_name: chosen.name });
  });
}
