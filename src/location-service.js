import db from "../db/database.js";
import { normalizeLocationPayload } from "./location-protocol.js";

/**
 * Persist one normalized GPS event and deduplicate retries across transports.
 * Historical queued points are recorded but are never broadcast as live points.
 */
export async function acceptDriverLocation({ driver, payload, transport, io }) {
  const location = normalizeLocationPayload(payload);
  const receivedAt = new Date().toISOString();
  const driverRecord = await db.get("SELECT user_id FROM drivers WHERE user_id = ?", [driver.id]);
  if (!driverRecord) {
    const error = new Error("No existe el perfil de repartidor");
    error.status = 404;
    throw error;
  }

  const receipt = await db.run(
    `INSERT INTO location_events
      (event_id, driver_id, lat, lng, speed, accuracy, heading, captured_at, transport)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(event_id) DO NOTHING`,
    [
      location.event_id,
      driver.id,
      location.lat,
      location.lng,
      location.speed,
      location.accuracy,
      location.heading,
      location.captured_at,
      transport,
    ]
  );

  if (!receipt.changes) {
    return { ok: true, duplicate: true, event_id: location.event_id, received_at: receivedAt };
  }

  // Communication time and measurement time are independent signals.
  await db.run("UPDATE drivers SET last_seen = datetime('now') WHERE user_id = ?", [driver.id]);

  const latest = await db.get("SELECT last_location_at FROM drivers WHERE user_id = ?", [driver.id]);
  const isNewest = !latest?.last_location_at || Date.parse(location.captured_at) >= Date.parse(latest.last_location_at);
  const isFresh = Date.now() - Date.parse(location.captured_at) <= 60_000;
  const shouldBroadcast = isNewest && isFresh;

  if (shouldBroadcast) {
    await db.run(
      `UPDATE drivers SET lat = ?, lng = ?, speed = ?, last_location_at = ?,
        gps_accuracy = ?, heading = ?, status = CASE WHEN status = 'offline' THEN 'available' ELSE status END
       WHERE user_id = ?`,
      [location.lat, location.lng, location.speed, location.captured_at, location.accuracy, location.heading, driver.id]
    );
  }

  const activeOrders = await db.all(
    "SELECT id, code FROM orders WHERE driver_id = ? AND status IN ('assigned','picked_up','on_the_way')",
    [driver.id]
  );
  const currentDriver = shouldBroadcast
    ? await db.get("SELECT status FROM drivers WHERE user_id = ?", [driver.id])
    : null;

  for (const order of activeOrders) {
    // Idempotent event IDs prevent duplicate route points after a transport retry.
    await db.run(
      "INSERT INTO location_history (driver_id, order_id, lat, lng, timestamp) VALUES (?, ?, ?, ?, ?)",
      [driver.id, order.id, location.lat, location.lng, location.captured_at]
    );

    if (shouldBroadcast) {
      io.to(`tracking:${order.code}`).emit("driver:location", {
        id: driver.id,
        name: driver.name,
        lat: location.lat,
        lng: location.lng,
        speed: location.speed,
        accuracy: location.accuracy,
        heading: location.heading,
        captured_at: location.captured_at,
        received_at: receivedAt,
        event_id: location.event_id,
      });
    }
  }

  if (shouldBroadcast) {
    io.to("admins").emit("driver:location", {
      id: driver.id,
      name: driver.name,
      lat: location.lat,
      lng: location.lng,
      speed: location.speed,
      accuracy: location.accuracy,
      heading: location.heading,
      captured_at: location.captured_at,
      received_at: receivedAt,
      event_id: location.event_id,
      transport,
    });
  }

  return {
    ok: true,
    duplicate: false,
    event_id: location.event_id,
    captured_at: location.captured_at,
    received_at: receivedAt,
    freshness: shouldBroadcast ? "current" : isNewest ? "delayed" : "out_of_order",
    transport,
  };
}
