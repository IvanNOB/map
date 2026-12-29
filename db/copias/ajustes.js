// Ajustes de las copias (variables de entorno) y ayudas que usan todas las partes.
import { createHash } from "crypto";

export const COLLECTION = process.env.FIRESTORE_BACKUP_COLLECTION || "db_backups";
export const CHUNK_CHARS = 600_000; // base64 ASCII → ~586 KiB por documento (< 1 MiB)
export const INTERVAL_MS = clamp(Number(process.env.FIRESTORE_BACKUP_INTERVAL_MINUTES || 60), 5, 1440) * 60_000;
export const MAX_BYTES = clamp(Number(process.env.FIRESTORE_BACKUP_MAX_MB || 150), 1, 1000) * 1024 * 1024;
export const SKIP_TABLES = new Set(
  (process.env.FIRESTORE_BACKUP_SKIP_TABLES || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
);
export const RESTORE_MODE = (process.env.FIRESTORE_RESTORE || "if-empty").toLowerCase();
export const BACKUP_VERSION = 1;

// Orden de inserción seguro con claves foráneas (users antes que drivers/orders…).
export const PREFERRED_ORDER = [
  "users",
  "drivers",
  "restaurants",
  "restaurant_hours",
  "restaurant_entries",
  "contact_labels",
  "contacts",
  "zones",
  "branches",
  "places",
  "settings",
  "orders",
  "order_proofs",
  "location_history",
  "location_events",
  "messages",
  "push_subscriptions",
  "activity_log",
];

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
