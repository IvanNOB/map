import { fileURLToPath } from "url";
import { dirname } from "path";
import { registerShutdownHandlers } from "./apagado.js";
import { conectarPostgres } from "./conexion/postgres.js";
import { conectarSqlite } from "./conexion/sqlite.js";
import { esquemaPostgres } from "./esquema/postgres.js";
import { esquemaSqlite } from "./esquema/sqlite.js";
import { esquemaComun } from "./esquema/comun.js";

export { onShutdown, shutdown } from "./apagado.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const DATABASE_URL = process.env.DATABASE_URL;
export const isPostgres = !!DATABASE_URL;

/**
 * Unified async database layer.
 *
 * - If DATABASE_URL is set  -> PostgreSQL (via `pg`)  [production / Render]
 * - Otherwise               -> sql.js SQLite file     [local development]
 *
 * Public async API (used by the rest of the app):
 *   await db.get(sql, params)  -> first row object (or undefined)
 *   await db.all(sql, params)  -> array of row objects
 *   await db.run(sql, params)  -> { lastInsertRowid, changes }
 *   await db.exec(sql)         -> run raw SQL (no params)
 *   await db.end()             -> close connections (used by seed)
 *   db.isPostgres              -> boolean
 *
 * SQL is written in SQLite-ish style using `?` placeholders and
 * `datetime('now')`. For PostgreSQL these are translated automatically.
 */

const impl = isPostgres ? await conectarPostgres(DATABASE_URL) : await conectarSqlite(__dirname);

/** Create tables and indexes. Call once at startup. */
export async function init() {
  registerShutdownHandlers(() => impl.end());
  if (isPostgres) await esquemaPostgres(impl);
  else await esquemaSqlite(impl);
  await esquemaComun(impl);
}

/** SQL fragment for an integer COUNT(*) (pg returns bigint as string otherwise). */
export const COUNT_INT = isPostgres ? "COUNT(*)::int" : "COUNT(*)";

export default impl;
