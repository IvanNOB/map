const MAX_CAPTURE_AGE_MS = 10 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 60 * 1000;

export class LocationPayloadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "LocationPayloadError";
    this.status = status;
  }
}

/** Normalize both legacy and current GPS clients to one validated event shape. */
export function normalizeLocationPayload(payload, { now = Date.now(), randomUUID = () => crypto.randomUUID() } = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new LocationPayloadError("Se requiere un evento de ubicación válido");
  }

  const { lat, lng } = payload;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new LocationPayloadError("Coordenadas fuera de rango");
  }

  let capturedAt = now;
  if (payload.captured_at != null) {
    capturedAt = Date.parse(payload.captured_at);
    if (!Number.isFinite(capturedAt)) throw new LocationPayloadError("captured_at debe ser una fecha ISO válida");
    if (capturedAt > now + MAX_FUTURE_SKEW_MS) throw new LocationPayloadError("La fecha de captura está en el futuro", 422);
    if (now - capturedAt > MAX_CAPTURE_AGE_MS) throw new LocationPayloadError("La ubicación venció; se requiere una posición reciente", 422);
  }

  const finiteOptional = (value, name, min, max) => {
    if (value == null) return null;
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new LocationPayloadError(`${name} fuera de rango`);
    }
    return value;
  };

  const eventId = payload.event_id == null ? randomUUID() : String(payload.event_id);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(eventId)) {
    throw new LocationPayloadError("event_id no es válido");
  }

  return {
    event_id: eventId,
    lat,
    lng,
    speed: finiteOptional(payload.speed, "speed", 0, 100),
    accuracy: finiteOptional(payload.accuracy, "accuracy", 0, 10000),
    heading: finiteOptional(payload.heading, "heading", 0, 360),
    captured_at: new Date(capturedAt).toISOString(),
    legacy: payload.captured_at == null,
  };
}
