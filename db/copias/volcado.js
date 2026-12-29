import db, { isPostgres } from "../database.js";
import { SKIP_TABLES, PREFERRED_ORDER, BACKUP_VERSION } from "./ajustes.js";
import { stats } from "./estado.js";

// ─── Volcado lógico de la base de datos ──────────────────────────────────────

/** Descubre las tablas reales de la base (sirve para Postgres y SQLite). */
async function listTables() {
  const rows = isPostgres
    ? await db.all(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
      )
    : await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");

  return rows
    .map((r) => r.name)
    .filter((name) => typeof name === "string" && /^[a-z_][a-z0-9_]*$/i.test(name))
    .filter((name) => !SKIP_TABLES.has(name));
}

/** Ordena las tablas para que la restauración respete las claves foráneas. */
export function sortTables(names) {
  const preferred = PREFERRED_ORDER.filter((t) => names.includes(t));
  const rest = names.filter((t) => !PREFERRED_ORDER.includes(t)).sort();
  return [...preferred, ...rest];
}

/** Convierte un valor de la base a algo serializable en JSON. */
function normalizeValue(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return { __bytes: value.toString("base64") };
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "bigint") return Number(value);
  return value;
}

/** Convierte un valor del volcado de vuelta a lo que espera el driver. */
export function denormalizeValue(value) {
  if (value && typeof value === "object" && typeof value.__bytes === "string") {
    return Buffer.from(value.__bytes, "base64");
  }
  return value;
}

export const IDENTIFIER = /^[a-z_][a-z0-9_]*$/i;

/**
 * Lee todas las tablas y devuelve el volcado lógico completo.
 * Las filas van como arrays para que el JSON sea mucho más pequeño.
 */
export async function dumpDatabase() {
  const tables = sortTables(await listTables());
  const dumpTables = {};
  let totalRows = 0;

  for (const name of tables) {
    const rows = await db.all(`SELECT * FROM ${name}`);
    if (!rows.length) {
      dumpTables[name] = { columns: [], rows: [] };
      continue;
    }
    const columns = Object.keys(rows[0]);
    dumpTables[name] = {
      columns,
      rows: rows.map((row) => columns.map((column) => normalizeValue(row[column]))),
    };
    totalRows += rows.length;
  }

  return {
    version: BACKUP_VERSION,
    backend: stats.backend,
    exported_at: new Date().toISOString(),
    tables: dumpTables,
    totals: { tables: tables.length, rows: totalRows },
  };
}

export function serializeDump(dump) {
  return JSON.stringify(dump);
}

export function deserializeDump(text) {
  const dump = JSON.parse(text);
  if (!dump || typeof dump !== "object" || !dump.tables) {
    throw new Error("El volcado no tiene el formato esperado");
  }
  return dump;
}
