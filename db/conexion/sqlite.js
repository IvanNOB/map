// Conexión con SQLite (sql.js), para trabajar en local sin DATABASE_URL.
import { readFileSync, writeFileSync, renameSync, existsSync } from "fs";
import { join } from "path";

/** `carpeta` es donde queda data.sqlite si no hay DB_PATH. */
export async function conectarSqlite(carpeta) {
  // ─── sql.js (SQLite) backend ─────────────────────────────────────────────────
  const initSqlJs = (await import("sql.js")).default;
  const SQL = await initSqlJs();

  const DB_PATH = process.env.DB_PATH || join(carpeta, "data.sqlite");
  const raw = existsSync(DB_PATH) ? new SQL.Database(readFileSync(DB_PATH)) : new SQL.Database();

  let dirty = false;
  let closed = false;
  const save = () => {
    if (closed) return;
    try {
      writeFileSync(DB_PATH, Buffer.from(raw.export()));
      dirty = false;
    } catch (e) {
      console.error("Error saving database:", e.message);
    }
  };
  const interval = setInterval(() => {
    if (dirty) save();
  }, 3000);

  const impl = {
    isPostgres: false,
    async eventBatch(statements) {
      const results = [];
      raw.run("BEGIN");
      try {
        for (const [sql, params] of statements) {
          const stmt = raw.prepare(sql);
          const rows = [];
          try {
            stmt.bind(params);
            while (stmt.step()) rows.push(stmt.getAsObject());
          } finally { stmt.free(); }
          results.push({changes:raw.getRowsModified(), rows});
          if (results.length === 1 && !results[0].changes) break;
        }
        raw.run("COMMIT");
      } catch (error) { raw.run("ROLLBACK"); throw error; }
      // sql.js is in memory. Finish the disk write before acknowledging the event.
      dirty = true;
      writeFileSync(DB_PATH + ".next", Buffer.from(raw.export()));
      renameSync(DB_PATH + ".next", DB_PATH);
      dirty = false;
      return results;
    },
    async run(sql, params = []) {
      raw.run(sql, params.length ? params : undefined);
      dirty = true;
      const idRes = raw.exec("SELECT last_insert_rowid() AS id");
      const lastInsertRowid = idRes[0]?.values[0]?.[0] ?? null;
      return { lastInsertRowid, changes: raw.getRowsModified() };
    },
    async get(sql, params = []) {
      const stmt = raw.prepare(sql);
      try {
        if (params.length) stmt.bind(params);
        if (stmt.step()) return stmt.getAsObject();
        return undefined;
      } finally {
        stmt.free();
      }
    },
    async all(sql, params = []) {
      const stmt = raw.prepare(sql);
      try {
        if (params.length) stmt.bind(params);
        const rows = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      } finally {
        stmt.free();
      }
    },
    async exec(sql) {
      raw.run(sql);
      dirty = true;
    },
    async end() {
      clearInterval(interval);
      save();
      closed = true;
      raw.close();
    },
    _save: save,
  };

  // El guardado final al apagar lo hace shutdown() (registrado en init()), que
  // además espera a los hooks, como la copia de seguridad en Firestore.
  process.on("exit", save);
  return impl;
}
