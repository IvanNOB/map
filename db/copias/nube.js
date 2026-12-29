import { CHUNK_CHARS, MAX_BYTES, sha256 } from "./ajustes.js";
import { metaRef, chunkRef } from "./conexion.js";
import { estado, stats } from "./estado.js";
import logger from "../../src/config/logger.js";

// ─── Firestore: subir / bajar el volcado ─────────────────────────────────────

function chunkDump(text) {
  const base64 = Buffer.from(text, "utf8").toString("base64");
  const chunks = [];
  for (let i = 0; i < base64.length; i += CHUNK_CHARS) chunks.push(base64.slice(i, i + CHUNK_CHARS));
  return chunks.length ? chunks : [""];
}

export async function readMeta() {
  const snapshot = await metaRef().get();
  return snapshot.exists ? snapshot.data() || {} : null;
}

/**
 * Publica una nueva copia. Siempre escribe en la generación que NO está activa,
 * así la copia buena permanece intacta hasta que la nueva está completa.
 * @returns {Promise<boolean>} true si se publicó una copia nueva
 */
export async function uploadDump(text, { reason, rows, contentHash }) {
  const bytes = Buffer.byteLength(text, "utf8");
  const hash = sha256(text);
  const meta = await readMeta();
  const previous = meta && meta.generations ? meta.generations[meta.current] : null;

  if (bytes > MAX_BYTES) {
    stats.last_error = `El volcado pesa ${(bytes / 1024 / 1024).toFixed(1)} MB y el máximo es ${MAX_BYTES / 1024 / 1024} MB`;
    logger.error("Copia cancelada: volcado demasiado grande", { bytes, maxMb: MAX_BYTES / 1024 / 1024 });
    return false;
  }
  // Los datos son los mismos que la última copia (el sello de tiempo no cuenta):
  // no se escribe NADA en Firestore. Así cada arranque del servicio no gasta cuota.
  if (previous && contentHash && previous.content_hash === contentHash) {
    stats.skipped++;
    logger.info("Sin cambios en los datos desde la última copia: no se escribió nada en Firestore", { reason });
    return false;
  }
  if (previous && previous.sha256 === hash) {
    stats.skipped++;
    logger.info("La copia es idéntica a la anterior: no se escribió nada en Firestore", { reason });
    return false;
  }
  // Red de seguridad: nunca reemplazar una copia con datos por una base vacía.
  if (previous && previous.rows > 0 && !rows) {
    stats.skipped++;
    logger.warn("La base parece vacía y ya hay una copia con datos: se omite la subida", { reason });
    return false;
  }

  const generation = meta && meta.current === "a" ? "b" : "a";
  const chunks = chunkDump(text);
  const hashes = chunks.map((chunk) => sha256(Buffer.from(chunk, "utf8")));

  // Documentos por lotes (el límite de un batch de Firestore es 500 escrituras).
  for (let start = 0; start < chunks.length; start += 400) {
    const batch = estado.firestore.batch();
    for (let i = start; i < Math.min(start + 400, chunks.length); i++) {
      batch.set(chunkRef(generation, i), {
        index: i,
        generation,
        data: chunks[i],
        updated_at: new Date().toISOString(),
      });
    }
    await batch.commit();
  }

  // Trozos sobrantes de una copia anterior más grande en esta misma generación.
  const oldCount = (meta && meta.generations && meta.generations[generation]?.chunks?.length) || 0;
  if (oldCount > chunks.length) {
    const batch = estado.firestore.batch();
    for (let i = chunks.length; i < oldCount; i++) batch.delete(chunkRef(generation, i));
    await batch.commit();
  }

  await metaRef().set({
    current: generation,
    generations: {
      ...((meta && meta.generations) || {}),
      [generation]: {
        chunks: hashes,
        count: chunks.length,
        size: bytes,
        sha256: hash,
        content_hash: contentHash || null,
        rows: rows || 0,
        backend: stats.backend,
        chunk_chars: CHUNK_CHARS,
        created_at: new Date().toISOString(),
        reason,
      },
    },
    updated_at: new Date().toISOString(),
    app: "agencia-domicilios",
  });

  estado.currentGeneration = generation;
  estado.currentSha = hash;
  stats.backups++;
  stats.last_backup_at = new Date().toISOString();
  stats.last_backup_reason = reason;
  stats.last_backup_bytes = bytes;
  stats.last_backup_rows = rows || 0;
  stats.last_error = null;
  logger.info("Copia guardada en Firestore", {
    generation,
    chunks: chunks.length,
    kb: Math.round(bytes / 1024),
    rows: rows || 0,
    reason,
  });
  return true;
}

/** Descarga la copia activa; si está incompleta, prueba la otra generación. */
export async function downloadDump() {
  if (!estado.enabled) return null;
  const meta = await readMeta();
  if (!meta || !meta.generations) {
    logger.warn("Todavía no hay copias en Firestore");
    return null;
  }

  const generations = [meta.current, meta.current === "a" ? "b" : "a"].filter(Boolean);
  for (const generation of generations) {
    const info = meta.generations[generation];
    if (!info || !Array.isArray(info.chunks) || !info.chunks.length) continue;
    try {
      const snapshots = await estado.firestore.getAll(...info.chunks.map((_, i) => chunkRef(generation, i)));
      const pieces = [];
      let complete = true;
      for (const snapshot of snapshots) {
        if (!snapshot.exists) {
          complete = false;
          break;
        }
        pieces.push(String(snapshot.get("data") || ""));
      }
      if (!complete) {
        logger.warn("Copia incompleta en Firestore, probando la otra generación", { generation });
        continue;
      }
      const text = Buffer.from(pieces.join(""), "base64").toString("utf8");
      if (info.sha256 && sha256(text) !== info.sha256) {
        logger.warn("El hash de la copia no coincide, probando la otra generación", { generation });
        continue;
      }
      return { text, generation, info };
    } catch (err) {
      logger.error("Error descargando la copia de Firestore", { generation, error: err.message });
    }
  }
  return null;
}
