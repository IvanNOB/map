// Consultas: lista, estadísticas, ruta, prueba de entrega y detalle.
import db, { COUNT_INT } from "../../db/database.js";
import { requireAuth, requireRole } from "../auth.js";
import { logActivity } from "../activity.js";

export function registrarConsultas(router, io, ayudas) {
  const { dateEq } = ayudas;

  // ─── GET /api/orders ───────────────────────────────────────────────────────

  router.get("/", requireAuth, async (req, res) => {
    const { role, id: userId } = req.user;

    if (role === "admin") {
      const { status, driver_id } = req.query;

      // Filter by driver_id (for history view)
      if (driver_id) {
        const orders = await db.all(
          "SELECT * FROM orders WHERE driver_id = ? ORDER BY created_at DESC LIMIT 200",
          [parseInt(driver_id, 10)]
        );
        return res.json({ orders });
      }

      if (status) {
        const orders = await db.all(
          "SELECT * FROM orders WHERE status = ? AND archived = 0 ORDER BY created_at DESC",
          [status]
        );
        return res.json(orders);
      }
      const orders = await db.all("SELECT * FROM orders WHERE archived = 0 ORDER BY created_at DESC");
      return res.json(orders);
    }

    // Driver sees only their assigned orders
    if (role === "driver") {
      const orders = await db.all(
        "SELECT * FROM orders WHERE driver_id = ? ORDER BY created_at DESC",
        [userId]
      );
      return res.json(orders);
    }

    // Restaurant sees only the orders it sent
    const orders = await db.all(
      "SELECT * FROM orders WHERE restaurant_id = ? ORDER BY created_at DESC",
      [userId]
    );
    res.json(orders);
  });

  // ─── GET /api/orders/stats ───────────────────────────────────────────────────
  // NOTE: Must be defined BEFORE /:id to avoid "stats" being treated as an id

  router.get("/stats", requireAuth, requireRole("admin"), async (req, res) => {
    const today = new Date(Date.now()-5*3600000).toISOString().slice(0, 10);

    const ordersToday = (
      await db.get(`SELECT ${COUNT_INT} as count FROM orders WHERE ${dateEq("created_at")}`, [today])
    ).count;

    const deliveriesToday = (
      await db.get(
        `SELECT ${COUNT_INT} as count FROM orders WHERE status = 'delivered' AND ${dateEq("delivered_at")}`,
        [today]
      )
    ).count;

    const activeOrders = (
      await db.get(
        `SELECT ${COUNT_INT} as count FROM orders WHERE status IN ('assigned', 'picked_up', 'on_the_way')`
      )
    ).count;

    const availableDrivers = (
      await db.get(`SELECT ${COUNT_INT} as count FROM drivers WHERE status = 'available'`)
    ).count;

    const revenueToday = (
      await db.get(
        `SELECT COALESCE(SUM(amount), 0) as total FROM orders WHERE status = 'delivered' AND ${dateEq("delivered_at")}`,
        [today]
      )
    ).total;

    res.json({
      orders_today: Number(ordersToday),
      deliveries_today: Number(deliveriesToday),
      active_orders: Number(activeOrders),
      available_drivers: Number(availableDrivers),
      revenue_today: Number(revenueToday),
    });
  });

  // ─── GET /api/orders/:id/route ─────────────────────────────────────────────

  router.get("/:id/route", requireAuth, async (req, res) => {
    const order = await db.get("SELECT id,driver_id FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    if (req.user.role !== "admin" && !(req.user.role === "driver" && order.driver_id === req.user.id))
      return res.status(403).json({error:"Ruta restringida"});
    const route = await db.all(
      "SELECT lat, lng, timestamp FROM location_history WHERE order_id = ? ORDER BY timestamp ASC",
      [req.params.id]
    );

    res.json(route);
  });

  // ─── Proof of delivery ──────────────────────────────────────────────────────

  // POST /api/orders/:id/proof - driver (own order) or admin uploads a photo (data URL)
  router.post("/:id/proof", requireAuth, async (req, res) => {
    const { image } = req.body || {};
    if (!image || typeof image !== "string" || !image.startsWith("data:image/")) {
      return res.status(400).json({ error: "Imagen invalida" });
    }
    if (image.length > 1500000) {
      return res.status(413).json({ error: "La imagen es demasiado grande" });
    }
    const order = await db.get("SELECT id, driver_id, code FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });
    if (req.user.role === "driver" && order.driver_id !== req.user.id) {
      return res.status(403).json({ error: "No autorizado para esta orden" });
    }

    await db.run(
      "INSERT INTO order_proofs (order_id, image) VALUES (?, ?) ON CONFLICT(order_id) DO UPDATE SET image = excluded.image",
      [order.id, image]
    );
    logActivity(req.user, "proof_uploaded", "Prueba de entrega para " + order.code);
    res.json({ ok: true });
  });

  // GET /api/orders/:id/proof - view proof (admin or assigned driver)
  router.get("/:id/proof", requireAuth, async (req, res) => {
    const order = await db.get("SELECT id, driver_id FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });
    if (req.user.role === "driver" && order.driver_id !== req.user.id) {
      return res.status(403).json({ error: "No autorizado" });
    }
    const proof = await db.get("SELECT image, created_at FROM order_proofs WHERE order_id = ?", [order.id]);
    if (!proof) return res.status(404).json({ error: "Sin prueba de entrega" });
    res.json(proof);
  });

  // ─── GET /api/orders/:id ───────────────────────────────────────────────────

  router.get("/:id", requireAuth, async (req, res) => {
    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!order) return res.status(404).json({ error: "Orden no encontrada" });

    // Drivers can only view their own assigned orders
    if (req.user.role === "driver" && order.driver_id !== req.user.id) {
      return res.status(403).json({ error: "No autorizado para esta orden" });
    }

    res.json(order);
  });
}
