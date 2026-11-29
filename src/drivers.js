import { Router } from "express";
import bcrypt from "bcryptjs";
import db, { isPostgres } from "../db/database.js";
import { requireAuth, requireRole } from "./auth.js";
import { logActivity } from "./activity.js";
import config from "./config/index.js";

const router = Router();

/** Returns drivers joined with their user info + average rating + stats. */
async function listDrivers() {
  // Use different date functions for PostgreSQL vs SQLite
  const dateToday = isPostgres ? "CURRENT_DATE" : "date('now')";
  const date7dAgo = isPostgres ? "(NOW() - INTERVAL '7 days')" : "date('now', '-7 days')";
  const dateOfCol = (col) => isPostgres ? `${col}::date` : `date(${col})`;

  const rows = await db.all(
    `SELECT u.id, u.name, u.email,
            d.phone, d.vehicle, d.plate, d.status,
            d.lat, d.lng, d.speed, d.last_seen, d.last_location_at, d.gps_accuracy, d.heading,
            (SELECT ROUND(AVG(rating), 1) FROM orders WHERE driver_id = u.id AND rating IS NOT NULL) AS avg_rating,
            (SELECT COUNT(*) FROM orders WHERE driver_id = u.id AND status = 'delivered') AS deliveries,
            (SELECT COUNT(*) FROM orders WHERE driver_id = u.id AND status = 'delivered' AND ${dateOfCol('delivered_at')} = ${dateToday}) AS deliveries_today,
            (SELECT COUNT(*) FROM orders WHERE driver_id = u.id AND status = 'delivered' AND delivered_at >= ${date7dAgo}) AS deliveries_week,
            (SELECT COALESCE(SUM(amount), 0) FROM orders WHERE driver_id = u.id AND status = 'delivered') AS total_earnings,
            (SELECT COALESCE(SUM(amount), 0) FROM orders WHERE driver_id = u.id AND status = 'delivered' AND ${dateOfCol('delivered_at')} = ${dateToday}) AS earnings_today,
            (SELECT COALESCE(SUM(amount), 0) FROM orders WHERE driver_id = u.id AND status = 'delivered' AND delivered_at >= ${date7dAgo}) AS earnings_week
     FROM users u
     JOIN drivers d ON d.user_id = u.id
     WHERE u.role = 'driver'
     ORDER BY u.name`
  );

  const now = Date.now();
  return rows.map((driver) => {
    const communicationAt = driver.last_seen ? Date.parse(driver.last_seen) : NaN;
    const captureAt = driver.last_location_at ? Date.parse(driver.last_location_at) : NaN;
    driver.connection_state = Number.isFinite(communicationAt) && now - communicationAt <= config.offlineThresholdSeconds * 1000
      ? "online"
      : "offline";
    driver.gps_state = Number.isFinite(captureAt)
      ? (now - captureAt <= 60_000 ? "fresh" : "stale")
      : "unknown";
    return driver;
  });
}

// GET /api/drivers  (admin only) — list all drivers with status & location
router.get("/", requireAuth, requireRole("admin"), async (req, res) => {
  res.json(await listDrivers());
});

router.get("/:id/trail", requireAuth, requireRole("admin"), async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({error:"Repartidor inválido"});
  const since = new Date(Date.now() - 24*3600000).toISOString();
  const rows = await db.all(`SELECT captured_at,lat,lng,accuracy,speed,transport FROM location_events
    WHERE driver_id=? AND captured_at >= ? ORDER BY captured_at DESC LIMIT 1001`, [id,since]);
  res.json({truncated:rows.length>1000,points:rows.slice(0,1000).reverse()});
});

// POST /api/drivers  (admin only) — create a new driver
router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  const { name, email, password, phone, vehicle, plate } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: "Nombre, email y contraseña son obligatorios" });
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await db.get("SELECT id FROM users WHERE email = ?", [normalizedEmail]);
  if (existing) return res.status(409).json({ error: "Ya existe un usuario con ese email" });

  const userResult = await db.run(
    "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'driver')",
    [name.trim(), normalizedEmail, bcrypt.hashSync(password, 10)]
  );
  const id = userResult.lastInsertRowid;

  await db.run(
    "INSERT INTO drivers (user_id, phone, vehicle, plate, status) VALUES (?, ?, ?, ?, 'offline')",
    [id, phone || null, vehicle || null, plate || null]
  );

  logActivity(req.user, "driver_created", "Repartidor creado: " + name);

  res.status(201).json({ id, name, email: normalizedEmail, role: "driver", phone, vehicle, plate, status: "offline" });
});

// PUT /api/drivers/:id  (admin only) — edit a driver (and optional password)
router.put("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { name, phone, vehicle, plate, password } = req.body || {};

  const user = await db.get("SELECT id, role FROM users WHERE id = ?", [id]);
  if (!user || user.role !== "driver") return res.status(404).json({ error: "Repartidor no encontrado" });

  if (name) await db.run("UPDATE users SET name = ? WHERE id = ?", [name.trim(), id]);
  if (password) await db.run("UPDATE users SET password = ? WHERE id = ?", [bcrypt.hashSync(password, 10), id]);
  await db.run(
    `UPDATE drivers SET
       phone = COALESCE(?, phone),
       vehicle = COALESCE(?, vehicle),
       plate = COALESCE(?, plate)
     WHERE user_id = ?`,
    [phone ?? null, vehicle ?? null, plate ?? null, id]
  );

  logActivity(req.user, "driver_updated", "Repartidor #" + id + " actualizado");
  res.json({ ok: true });
});

// DELETE /api/drivers/:id  (admin only) — delete a driver
router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = await db.get("SELECT id, role, name FROM users WHERE id = ?", [id]);
  if (!user || user.role !== "driver") return res.status(404).json({ error: "Repartidor no encontrado" });

  // Explicit cleanup (sql.js doesn't enforce FK cascade/set-null)
  await db.run("UPDATE orders SET driver_id = NULL WHERE driver_id = ?", [id]);
  await db.run("DELETE FROM drivers WHERE user_id = ?", [id]);
  await db.run("DELETE FROM push_subscriptions WHERE user_id = ?", [id]);
  await db.run("DELETE FROM messages WHERE driver_id = ?", [id]);
  await db.run("DELETE FROM users WHERE id = ?", [id]);
  logActivity(req.user, "driver_deleted", "Repartidor eliminado: " + user.name);
  res.json({ ok: true });
});

export { listDrivers };
export default router;
