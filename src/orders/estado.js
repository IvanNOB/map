// Cambiar estado, archivar y borrar pedidos.
import db from "../../db/database.js";
import { requireAuth, requireRole } from "../auth.js";
import { notifyAdmins } from "../notifications.js";
import { logActivity } from "../activity.js";

export function registrarEstado(router, io, ayudas) {
  const { statusLabel, notifyRestaurant } = ayudas;

  // ─── POST /api/orders/:id/status ───────────────────────────────────────────

  router.post("/:id/status", requireAuth, async (req, res) => {
    if (!["admin","driver"].includes(req.user.role)) return res.status(403).json({error:"Sin acceso al despacho"});
    const { status } = req.body || {};
    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    // Drivers can only update their own orders
    if (req.user.role === "driver" && order.driver_id !== req.user.id) {
      return res.status(403).json({ error: "No autorizado para esta orden" });
    }

    const workflow = {
      assigned: "picked_up",
      picked_up: "on_the_way",
      on_the_way: "delivered",
    };

    const nextAllowed = workflow[order.status];
    if (!nextAllowed || nextAllowed !== status) {
      return res.status(400).json({
        error: `Transicion invalida: ${order.status} -> ${status}`,
        allowed: nextAllowed || null,
      });
    }

    if (status === "delivered") {
      await db.run("UPDATE orders SET status = ?, delivered_at = datetime('now'), archived = 1 WHERE id = ?", [
        status,
        req.params.id,
      ]);
    } else if (status === "picked_up") {
      await db.run("UPDATE orders SET status = ?, picked_up_at = ? WHERE id = ?", [
        status,new Date().toISOString(),
        req.params.id,
      ]);
    } else if (status === "on_the_way") {
      await db.run("UPDATE orders SET status = ?, on_the_way_at = datetime('now') WHERE id = ?", [
        status,
        req.params.id,
      ]);
    } else {
      await db.run("UPDATE orders SET status = ? WHERE id = ?", [status, req.params.id]);
    }

    const updated = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);

    // Notify admins
    io.to("admins").emit("order:status", updated);

    // Emit to tracking room
    io.to(`tracking:${updated.code}`).emit("order:status", {code:updated.code,status:updated.status});

    if (status === "delivered") {
      notifyAdmins(io, "order_delivered", updated);
    }
    logActivity(req.user, "order_status", "Pedido " + updated.code + " -> " + status);
    notifyRestaurant(updated, "order:status", "Pedido " + updated.code, "Estado: " + statusLabel(status));

    res.json(updated);
  });

  // ─── POST /api/orders/auto-clean ── archive old delivered/cancelled orders ──
  // Marks delivered/cancelled orders from previous days as archived (not deleted)
  router.post("/auto-clean", requireAuth, requireRole("admin"), async (req, res) => {
    const today = new Date(Date.now()-5*3600000).toISOString().slice(0, 10); // YYYY-MM-DD
    const result = await db.run(
      `UPDATE orders SET archived = 1 WHERE status IN ('delivered', 'cancelled') AND date(created_at) < date(?) AND archived = 0`,
      [today]
    );
    const archived = result.changes || 0;
    if (archived > 0) {
      logActivity(req.user, "auto_archive", `Archivados automaticamente: ${archived} pedidos de dias anteriores`);
    }
    res.json({ ok: true, archived: archived });
  });

  // ─── POST /api/orders/clear-selected ── delete specific orders by IDs ───────
  router.post("/clear-selected", requireAuth, requireRole("admin"), async (req, res) => {
    const { ids } = req.body || {};
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "Selecciona al menos un pedido" });
    }
    let deleted = 0;
    for (const id of ids) {
      await db.run("DELETE FROM location_history WHERE order_id = ?", [id]);
      await db.run("DELETE FROM order_proofs WHERE order_id = ?", [id]);
      const r = await db.run("DELETE FROM orders WHERE id = ?", [id]);
      if (r.changes) deleted++;
    }
    logActivity(req.user, "orders_deleted", `Eliminados manualmente: ${deleted} pedidos seleccionados`);
    io.to("admins").emit("orders:cleared", { which: "selected", deleted });
    res.json({ ok: true, deleted });
  });

  // ─── POST /api/orders/clear ── delete orders permanently (admin) ───────────
  // body: { which: 'delivered' | 'cancelled' | 'all' }
  router.post("/clear", requireAuth, requireRole("admin"), async (req, res) => {
    const which = (req.body && req.body.which) || "all";
    let cond = "";
    if (which === "delivered") cond = "WHERE status = 'delivered'";
    else if (which === "cancelled") cond = "WHERE status = 'cancelled'";
    else if (which === "old") {
      const today = new Date(Date.now()-5*3600000).toISOString().slice(0, 10);
      cond = "WHERE date(created_at) < date('" + today + "')";
    }
    // 'all' -> no condition

    const rows = await db.all(`SELECT id FROM orders ${cond}`);
    for (const r of rows) {
      await db.run("DELETE FROM location_history WHERE order_id = ?", [r.id]);
      await db.run("DELETE FROM order_proofs WHERE order_id = ?", [r.id]);
    }
    await db.run(`DELETE FROM orders ${cond}`);

    logActivity(req.user, "orders_cleared", `Limpieza de pedidos (${which}): ${rows.length}`);
    io.to("admins").emit("orders:cleared", { which, deleted: rows.length });
    res.json({ ok: true, deleted: rows.length });
  });

  // ─── DELETE /api/orders/:id ────────────────────────────────────────────────

  router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    await db.run("UPDATE orders SET status = 'cancelled' WHERE id = ?", [req.params.id]);

    const updated = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    io.to("admins").emit("order:status", updated);

    logActivity(req.user, "order_cancelled", "Pedido " + updated.code + " cancelado");
    notifyRestaurant(updated, "order:status", "Pedido " + updated.code, "Tu pedido fue cancelado");

    res.json(updated);
  });
}
