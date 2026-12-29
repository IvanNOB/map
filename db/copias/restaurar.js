import db, { isPostgres } from "../database.js";
import { sortTables, denormalizeValue, IDENTIFIER } from "./volcado.js";
import logger from "../../src/config/logger.js";

// ─── Restauración ────────────────────────────────────────────────────────────

const ROWS_PER_INSERT = 100;

/** Vacía las tablas (solo para restauraciones forzadas). */
async function wipeTables(names) {
  for (const name of [...names].reverse()) {
    if (!IDENTIFIER.test(name)) continue;
    try {
      if (isPostgres) await db.exec(`TRUNCATE TABLE ${name} RESTART IDENTITY CASCADE`);
      else await db.exec(`DELETE FROM ${name}`);
    } catch (err) {
      logger.warn(`No se pudo vaciar ${name}`, { error: err.message });
    }
  }
  if (!isPostgres) {
    try {
      await db.exec("DELETE FROM sqlite_sequence");
    } catch (_) {
      /* la tabla sqlite_sequence no existe si no hay AUTOINCREMENT */
    }
  }
}

/** Tras restaurar con ids explícitos, deja las secuencias de Postgres al día. */
async function fixSequences(names) {
  for (const name of names) {
    if (!IDENTIFIER.test(name)) continue;
    try {
      const row = await db.get("SELECT pg_get_serial_sequence(?, 'id') AS seq", [name]);
      const seq = row && row.seq;
      if (!seq || !/^[a-z0-9_."]+$/i.test(seq)) continue;
      const max = await db.get(`SELECT MAX(id) AS max FROM ${name}`);
      const value = Number(max && max.max) || 0;
      await db.exec(`SELECT setval('${seq}', ${value > 0 ? value : 1})`);
    } catch (err) {
      logger.warn(`No se pudo ajustar la secuencia de ${name}`, { error: err.message });
    }
  }
}

/**
 * Inserta los datos de un volcado. No borra nada salvo que se pida `wipe`.
 * Los ids se insertan tal cual y los conflictos se ignoran, así que es seguro
 * ejecutarlo sobre una base que ya tenga datos.
 */
export async function restoreDump(dump, { wipe = false } = {}) {
  const names = sortTables(Object.keys(dump.tables || {}));
  if (wipe) await wipeTables(names);

  const summary = { tables: 0, inserted: 0, failed: [] };

  for (const name of names) {
    const table = dump.tables[name];
    if (!table || !Array.isArray(table.columns) || !table.columns.length || !table.rows.length) continue;
    if (!IDENTIFIER.test(name)) continue;

    const columns = table.columns.filter((c) => IDENTIFIER.test(c));
    if (!columns.length) continue;
    const positions = columns.map((c) => table.columns.indexOf(c));
    const prefix = isPostgres ? "INSERT INTO" : "INSERT OR IGNORE INTO";
    const suffix = isPostgres ? " ON CONFLICT DO NOTHING" : "";
    const single = `(${columns.map(() => "?").join(", ")})`;

    for (let start = 0; start < table.rows.length; start += ROWS_PER_INSERT) {
      const slice = table.rows.slice(start, start + ROWS_PER_INSERT);
      const values = [];
      for (const row of slice) {
        for (const position of positions) values.push(denormalizeValue(row[position]));
      }
      const sql = `${prefix} ${name} (${columns.join(", ")}) VALUES ${slice
        .map(() => single)
        .join(", ")}${suffix}`;

      try {
        const result = await db.run(sql, values);
        summary.inserted += Number(result && result.changes) || 0;
      } catch (err) {
        // Si el lote falla (una columna que ya no existe, un tipo raro…) se
        // reintenta fila por fila para rescatar todo lo posible.
        logger.warn(`Lote rechazado en ${name}, reintentando fila por fila`, { error: err.message });
        for (const row of slice) {
          try {
            const result = await db.run(
              `${prefix} ${name} (${columns.join(", ")}) VALUES ${single}${suffix}`,
              positions.map((position) => denormalizeValue(row[position]))
            );
            summary.inserted += Number(result && result.changes) || 0;
          } catch (rowErr) {
            summary.failed.push(`${name}: ${rowErr.message}`);
          }
        }
      }
    }
    summary.tables++;
  }

  if (isPostgres) await fixSequences(names);
  return summary;
}
