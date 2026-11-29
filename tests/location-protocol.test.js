import test from "node:test";
import assert from "node:assert/strict";
import { LocationPayloadError, normalizeLocationPayload } from "../src/location-protocol.js";

const valid = { lat: 1.55, lng: -75.28, captured_at: "2026-11-29T12:00:00.000Z", event_id: "gps-event-0001" };
const now = Date.parse("2026-11-29T12:00:10.000Z");

test("accepts a valid GPS event and normalizes optional fields", () => {
  const result = normalizeLocationPayload({ ...valid, speed: 4.2, accuracy: 8, heading: 90 }, { now });
  assert.equal(result.lat, 1.55);
  assert.equal(result.speed, 4.2);
  assert.equal(result.captured_at, valid.captured_at);
  assert.equal(result.legacy, false);
});

test("rejects non-finite and out-of-range coordinates", () => {
  for (const payload of [{ ...valid, lat: NaN }, { ...valid, lng: 181 }, { ...valid, lat: -91 }]) {
    assert.throws(() => normalizeLocationPayload(payload, { now }), LocationPayloadError);
  }
});

test("rejects invalid, too old, and future capture timestamps", () => {
  assert.throws(() => normalizeLocationPayload({ ...valid, captured_at: "bad" }, { now }), /fecha ISO/);
  assert.throws(() => normalizeLocationPayload({ ...valid, captured_at: "2026-11-29T11:00:00.000Z" }, { now }), /venció/);
  assert.throws(() => normalizeLocationPayload({ ...valid, captured_at: "2026-11-29T12:02:00.000Z" }, { now }), /futuro/);
});

test("rejects invalid optional telemetry and event IDs", () => {
  assert.throws(() => normalizeLocationPayload({ ...valid, accuracy: -1 }, { now }), /accuracy/);
  assert.throws(() => normalizeLocationPayload({ ...valid, heading: 361 }, { now }), /heading/);
  assert.throws(() => normalizeLocationPayload({ ...valid, event_id: "x" }, { now }), /event_id/);
});

test("keeps older clients compatible with server timestamps and generated IDs", () => {
  const result = normalizeLocationPayload({ lat: 1.55, lng: -75.28 }, { now, randomUUID: () => "generated-event-0001" });
  assert.equal(result.legacy, true);
  assert.equal(result.captured_at, new Date(now).toISOString());
  assert.equal(result.event_id, "generated-event-0001");
});
