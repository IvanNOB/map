import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = mkdtempSync(join(tmpdir(), "ghost-gps-test-"));
delete process.env.DATABASE_URL;
process.env.DB_PATH = join(temp, "gps.sqlite");
process.env.JWT_SECRET = "gps-test-secret-not-for-production";
const { default: db, init } = await import("../db/database.js");
const { acceptDriverLocation } = await import("../src/location-service.js");
await init();

const userResult = await db.run(
  "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'driver')",
  ["GPS Prueba", "gps-test@example.invalid", "synthetic"]
);
const driverId = userResult.lastInsertRowid;
await db.run("INSERT INTO drivers (user_id, status) VALUES (?, 'offline')", [driverId]);
const orderResult = await db.run(
  "INSERT INTO orders (code, customer_name, pickup_address, dropoff_address, status, driver_id) VALUES (?, ?, ?, ?, 'assigned', ?)",
  ["TEST-GPS-0001", "Cliente sintético", "Restaurante de prueba", "Dirección de prueba", driverId]
);
const orderId = orderResult.lastInsertRowid;

const emitted = [];
const io = { to(room) { return { emit(event, data) { emitted.push({ room, event, data }); } }; } };

after(async () => {
  await db.end();
  rmSync(temp, { recursive: true, force: true });
});

test("durably accepts one event, preserves busy state and deduplicates HTTP retry", async () => {
  const firstPayload = {
    event_id: "gps-integration-0001",
    captured_at: new Date().toISOString(),
    lat: 1.33488,
    lng: -74.84289,
    speed: 3.4,
    accuracy: 7,
    heading: 180,
  };
  await db.run("UPDATE drivers SET status = 'busy' WHERE user_id = ?", [driverId]);

  const accepted = await acceptDriverLocation({
    driver: { id: driverId, name: "GPS Prueba" },
    payload: firstPayload,
    transport: "socket",
    io,
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.duplicate, false);
  assert.equal(accepted.freshness, "current");

  const retry = await acceptDriverLocation({
    driver: { id: driverId, name: "GPS Prueba" },
    payload: firstPayload,
    transport: "http",
    io,
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.duplicate, true);

  const driver = await db.get("SELECT status, lat, lng, gps_accuracy, last_location_at FROM drivers WHERE user_id = ?", [driverId]);
  assert.equal(driver.status, "busy");
  assert.equal(driver.lat, 1.33488);
  assert.equal(driver.lng, -74.84289);
  assert.equal(driver.gps_accuracy, 7);

  const receipts = await db.get("SELECT COUNT(*) AS n FROM location_events WHERE event_id = ?", [firstPayload.event_id]);
  const history = await db.get("SELECT COUNT(*) AS n FROM location_history WHERE order_id = ?", [orderId]);
  assert.equal(receipts.n, 1);
  assert.equal(history.n, 1);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].room, "admins");
  assert.ok(emitted.every((item) => item.data.event_id === firstPayload.event_id));
});

test("an older queued point is stored but cannot move the live marker backwards", async () => {
  const before = await db.get("SELECT last_location_at FROM drivers WHERE user_id = ?", [driverId]);
  const oldPoint = {
    event_id: "gps-integration-old-0002",
    captured_at: new Date(Date.now() - 30_000).toISOString(),
    lat: 1.335,
    lng: -74.843,
  };
  const result = await acceptDriverLocation({
    driver: { id: driverId, name: "GPS Prueba" },
    payload: oldPoint,
    transport: "http",
    io,
  });
  assert.equal(result.freshness, "out_of_order");
  const afterPoint = await db.get("SELECT lat, lng, last_location_at FROM drivers WHERE user_id = ?", [driverId]);
  assert.equal(afterPoint.lat, 1.33488);
  assert.equal(afterPoint.lng, -74.84289);
  assert.equal(Date.parse(afterPoint.last_location_at), Date.parse(before.last_location_at));
  const history = await db.get("SELECT COUNT(*) AS n FROM location_history WHERE order_id = ?", [orderId]);
  assert.equal(history.n, 2);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].room, "admins");
});
