import {touchShift,sessionId} from "./location-sessions.js";
import db from "../db/database.js";
import { normalizeLocationPayload } from "./location-protocol.js";

/**
 * Persist one normalized GPS event and deduplicate retries across transports.
 * Historical queued points are recorded but are never broadcast as live points.
 */
export async function acceptDriverLocation({ driver, payload, transport, io }) {
  const location = normalizeLocationPayload(payload);
  const shift = sessionId(payload.session_id);
  await touchShift(driver.id,shift);
  const receivedAt = new Date().toISOString();
  const { event_id, captured_at, lat, lng, speed, accuracy, heading } = location;
  const fresh = Date.now() - Date.parse(captured_at) <= 60_000;
  const afterPickup = db.isPostgres ? "picked_up_at <= ?::timestamp" : "julianday(picked_up_at) <= julianday(?)";
  const afterAssignment = db.isPostgres ? "assigned_at <= ?::timestamp" : "julianday(assigned_at) <= julianday(?)";
  const result = await db.eventBatch([
    [`INSERT INTO location_events(event_id,driver_id,lat,lng,speed,accuracy,heading,captured_at,transport)
      SELECT ?,?,?,?,?,?,?,?,? WHERE 1=1 ${shift ? "AND EXISTS(SELECT 1 FROM driver_location_sessions WHERE driver_id=? AND session_id=? AND closed=0)" : ""}
      ON CONFLICT(event_id) DO NOTHING`, [event_id,driver.id,lat,lng,speed,accuracy,heading,captured_at,transport,...(shift?[driver.id,shift]:[])]],
    ["UPDATE drivers SET last_seen=datetime('now') WHERE user_id=?", [driver.id]],
    [`UPDATE drivers SET lat=?,lng=?,speed=?,gps_accuracy=?,heading=?,last_location_at=?,
      status=CASE WHEN status='offline' THEN 'available' ELSE status END WHERE user_id=?
      AND 1=? AND (last_location_at IS NULL OR last_location_at < ?)`,
      [lat,lng,speed,accuracy,heading,captured_at,driver.id,Number(fresh),captured_at]],
    [`INSERT INTO location_history(driver_id,order_id,lat,lng,timestamp)
      SELECT driver_id,id,?,?,? FROM orders WHERE driver_id=? AND status IN ('assigned','picked_up','on_the_way')
      AND (assigned_at IS NULL OR ${afterAssignment})`, [lat,lng,captured_at,driver.id,captured_at]],
    [`SELECT code FROM orders WHERE driver_id=? AND status IN ('picked_up','on_the_way') AND ${afterPickup}`, [driver.id,captured_at]],
  ]);
  const response = {ok:true,event_id,captured_at,received_at:receivedAt,transport,duplicate:!result[0].changes};
  if (response.duplicate) return response;
  if (!result[2].changes) return {...response,freshness:fresh ? "out_of_order" : "delayed"};
  const point = {...location, received_at:receivedAt, id:driver.id, name:driver.name, transport};
  io.to("admins").emit("driver:location",point);
  for (const order of result[4].rows) io.to(`tracking:${order.code}`).emit("driver:location",point);
  return {...response, freshness:"current"};
}
