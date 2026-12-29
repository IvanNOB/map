/**
 * ═══════════════════════════════════════════════════════════════════════════
 * Copias de seguridad de la base de datos en Cloud Firestore (plan GRATIS)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ¿Por qué? En Render, las bases PostgreSQL gratuitas **caducan a los 30 días**
 * y Render las borra (junto con todos sus datos) 14 días después. Además el
 * disco de los servicios web gratuitos es efímero y no hay backups. Este módulo
 * hace un volcado lógico (todas las tablas + filas) de la base actual, lo trocea
 * (Firestore limita 1 MiB por documento) y lo guarda en Firestore, que sí es
 * gratuito y no caduca.
 *
 * - PostgreSQL (DATABASE_URL) o SQLite local: la misma lógica sirve para ambos.
 * - Dos generaciones rotativas: la copia buena nunca se borra antes de que la
 *   nueva esté completa (y sirve de respaldo si la nueva falla).
 * - `npm run backup:firestore` fuerza una copia; `npm run restore:firestore`
 *   restaura. También se puede forzar por HTTP siendo admin (`POST /api/backup/run`).
 * - Si no hay credenciales de Firebase, todo queda desactivado y la app funciona
 *   exactamente igual que antes.
 *
 * Variables de entorno:
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *   FIREBASE_SERVICE_ACCOUNT_JSON   (alternativa: JSON crudo o base64)
 *   GOOGLE_APPLICATION_CREDENTIALS  (alternativa: ruta a un JSON)
 *   FIRESTORE_BACKUP_ENABLED=0      desactiva las copias
 *   FIRESTORE_BACKUP_COLLECTION     colección destino (default: db_backups)
 *   FIRESTORE_BACKUP_INTERVAL_MINUTES  minutos entre copias (default: 60, mín: 5)
 *   FIRESTORE_BACKUP_MAX_MB         tamaño máximo del volcado (default: 150)
 *   FIRESTORE_BACKUP_SKIP_TABLES    tablas a omitir, separadas por coma
 *   FIRESTORE_RESTORE               if-empty (default) | force | off
 * ═══════════════════════════════════════════════════════════════════════════
 */
import db, { onShutdown } from "./database.js";
import logger from "../src/config/logger.js";
import { INTERVAL_MS, RESTORE_MODE, sha256 } from "./copias/ajustes.js";
import { estado, stats } from "./copias/estado.js";
import { initBackup } from "./copias/conexion.js";
import { dumpDatabase, serializeDump, deserializeDump } from "./copias/volcado.js";
import { restoreDump } from "./copias/restaurar.js";
import { readMeta, uploadDump, downloadDump } from "./copias/nube.js";

export { initBackup, dumpDatabase, serializeDump, deserializeDump, restoreDump, downloadDump };

// ─── API pública ─────────────────────────────────────────────────────────────

/** true si todavía no hay usuarios (base vacía o recién creada). */
export async function isDatabaseEmpty() {
  try {
    const row = await db.get("SELECT COUNT(*) AS count FROM users");
    return Number(row && row.count) === 0;
  } catch (err) {
    logger.warn("No se pudo comprobar si la base está vacía", { error: err.message });
    return false;
  }
}

/**
 * Hace un volcado y lo sube a Firestore. Es seguro llamarlo varias veces: si
 * ya hay una copia en curso, se encola una segunda al terminar.
 * @param {{ reason?: string, dump?: object }} options `dump` permite subir un
 *        volcado ya calculado (así la verificación compara el mismo contenido).
 * @returns {Promise<object|null>} resumen de la copia (null si está desactivado o falló)
 */
export async function runBackup({ reason = "manual", dump = null } = {}) {
  if (!estado.enabled) return null;
  if (estado.inFlight) {
    estado.pendingReason = reason;
    return estado.inFlight;
  }

  estado.inFlight = (async () => {
    const startedAt = Date.now();
    try {
      const snapshot = dump || (await dumpDatabase());
      const text = serializeDump(snapshot);
      // Hash del contenido real (ignorando el sello de tiempo) para saber si algo cambió.
      const contentHash = sha256(JSON.stringify({ ...snapshot, exported_at: null }));
      stats.last_check_at = new Date().toISOString();
      const published = await uploadDump(text, { reason, rows: snapshot.totals.rows, contentHash });
      return {
        published,
        bytes: Buffer.byteLength(text, "utf8"),
        rows: snapshot.totals.rows,
        tables: snapshot.totals.tables,
        sha256: sha256(text),
        ms: Date.now() - startedAt,
      };
    } catch (err) {
      stats.last_error = err.message;
      logger.error("Error creando la copia de seguridad", { error: err.message, reason });
      return null;
    } finally {
      estado.inFlight = null;
      if (estado.pendingReason) {
        const next = estado.pendingReason;
        estado.pendingReason = null;
        const timer = setTimeout(() => runBackup({ reason: next }).catch(() => {}), 2000);
        if (timer.unref) timer.unref();
      }
    }
  })();

  return estado.inFlight;
}

/**
 * Copia final antes de apagar el servidor. Render envía SIGTERM al dormir el
 * servicio o antes de un deploy, así que este es el momento clave para no perder
 * los últimos cambios.
 */
export async function flushBackup({ timeoutMs = 20000 } = {}) {
  if (!estado.enabled) return false;
  try {
    await Promise.race([
      estado.inFlight || runBackup({ reason: "shutdown" }),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    return true;
  } catch (err) {
    logger.error("No se pudo completar la copia final", { error: err.message });
    return false;
  }
}

/** Descarga la copia de Firestore y la inserta en la base actual. */
export async function restoreFromCloud({ wipe = false, reason = "manual" } = {}) {
  const downloaded = await downloadDump();
  if (!downloaded) return null;

  let dump;
  try {
    dump = deserializeDump(downloaded.text);
  } catch (err) {
    stats.last_error = err.message;
    logger.error("La copia de Firestore no se pudo interpretar", { error: err.message });
    return null;
  }

  const summary = await restoreDump(dump, { wipe });
  stats.last_restore_at = new Date().toISOString();
  stats.last_restore_rows = summary.inserted;
  logger.info("Base restaurada desde Firestore", {
    generation: downloaded.generation,
    exported_at: dump.exported_at,
    tables: summary.tables,
    inserted: summary.inserted,
    failed: summary.failed.length,
    reason,
  });
  return {
    ...summary,
    generation: downloaded.generation,
    exported_at: dump.exported_at,
    rows_in_dump: dump.totals ? dump.totals.rows : null,
  };
}

/**
 * Arranca todo: conexión con Firestore, restauración si hace falta y copias
 * periódicas (+ copia final en SIGTERM). Nunca lanza.
 * @returns {Promise<boolean>} true si las copias quedaron activas
 */
export async function startBackup() {
  const ready = await initBackup();
  if (!ready) return false;

  // Reflejar en el estado la copia que YA existe en Firestore: así, tras un
  // reinicio (o un despertar del servicio), el panel de estado muestra la fecha
  // y el tamaño de la última copia real en lugar de "aún no hay copia".
  try {
    const meta = await readMeta();
    const info = meta && meta.generations ? meta.generations[meta.current] : null;
    if (info) {
      estado.currentGeneration = meta.current || null;
      estado.currentSha = info.sha256 || null;
      stats.last_backup_at = info.created_at || null;
      stats.last_backup_reason = info.reason || null;
      stats.last_backup_bytes = info.size || 0;
      stats.last_backup_rows = info.rows || 0;
      logger.info("Copia existente en Firestore detectada", {
        generation: meta.current,
        created_at: info.created_at,
        rows: info.rows,
        backend: info.backend,
      });
    }
  } catch (err) {
    logger.warn("No se pudo leer la copia existente en Firestore", { error: err.message });
  }

  if (RESTORE_MODE !== "off") {
    try {
      if (RESTORE_MODE === "force") {
        await restoreFromCloud({ reason: "boot-force" });
      } else if (await isDatabaseEmpty()) {
        await restoreFromCloud({ reason: "boot-empty-db" });
      } else {
        logger.info("La base ya tiene datos: no se restaura al arrancar");
      }
    } catch (err) {
      logger.error("Error restaurando la base al arrancar", { error: err.message });
    }
  }

  if (estado.intervalTimer) clearInterval(estado.intervalTimer);
  estado.intervalTimer = setInterval(() => {
    runBackup({ reason: "interval" }).catch(() => {});
  }, INTERVAL_MS);
  if (estado.intervalTimer.unref) estado.intervalTimer.unref();

  // Copia final al apagar (SIGTERM/SIGINT) antes de que el host corte el proceso.
  onShutdown(async () => {
    await flushBackup();
  });

  // Copia de arranque: SIEMPRE se intenta poco después de levantar el servicio.
  // Si los datos no cambiaron respecto a la última copia, no se escribe nada en
  // Firestore (se compara el hash del contenido), así que cada despertar/dormida
  // de Render no gasta cuota. Si la base es nueva o cambió, sí copia.
  const startupTimer = setTimeout(() => runBackup({ reason: "startup" }).catch(() => {}), 30000);
  if (startupTimer.unref) startupTimer.unref();

  return true;
}

/** Estado de las copias (se expone en /api/health y /api/backup/status). */
export function backupStatus() {
  return {
    ...stats,
    current_generation: estado.currentGeneration,
    last_snapshot: estado.currentSha ? estado.currentSha.slice(0, 12) : null,
    running: Boolean(estado.inFlight),
  };
}
