// Lo que las copias recuerdan mientras el servidor está prendido.
import { isPostgres } from "../database.js";
import { COLLECTION, INTERVAL_MS } from "./ajustes.js";

/** Compartido por todas las partes: se cambia aquí, no con variables sueltas. */
export const estado = {
  firestore: null,
  enabled: false,
  initTried: false,
  currentGeneration: null, // "a" | "b"
  currentSha: null,
  inFlight: null,
  pendingReason: null,
  intervalTimer: null,
};

export const stats = {
  enabled: false,
  backend: isPostgres ? "postgresql" : "sqlite",
  collection: COLLECTION,
  interval_minutes: INTERVAL_MS / 60_000,
  last_backup_at: null,
  last_backup_reason: null,
  last_backup_bytes: 0,
  last_backup_rows: 0,
  last_check_at: null,
  last_restore_at: null,
  last_restore_rows: 0,
  last_error: null,
  backups: 0,
  skipped: 0,
};
