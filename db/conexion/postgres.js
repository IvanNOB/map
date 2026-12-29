// Conexión con PostgreSQL (producción, cuando hay DATABASE_URL).
// Tables that have an auto-increment `id` column (need RETURNING id on pg).
const ID_TABLES = new Set(["users", "orders", "location_history", "messages", "zones", "branches", "places"]);

function insertTable(sql) {
  const m = /^\s*insert\s+into\s+["`\[]?(\w+)/i.exec(sql);
  return m ? m[1] : null;
}

export async function conectarPostgres(DATABASE_URL) {
  // ─── PostgreSQL backend ────────────────────────────────────────────────────
  const pg = await import("pg");
  const { Pool } = pg.default;

  const needSsl = /render\.com/.test(DATABASE_URL) || process.env.PGSSL === "true";
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: needSsl ? { rejectUnauthorized: false } : false,
  });

  function translate(sql) {
    // datetime('now') -> NOW()
    let s = sql.replace(/datetime\('now'\)/gi, "NOW()");
    // ? -> $1, $2, ...
    let i = 0;
    s = s.replace(/\?/g, () => `$${++i}`);
    return s;
  }

  return {
    isPostgres: true,
    // The first statement claims a unique event. A duplicate skips all side effects.
    async eventBatch(statements) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const results = [];
        for (const [sql, params] of statements) {
          const result = await client.query(translate(sql), params);
          results.push({changes:result.rowCount, rows:result.rows});
          if (results.length === 1 && !result.rowCount) break;
        }
        await client.query("COMMIT");
        return results;
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    },
    async run(sql, params = []) {
      let s = translate(sql);
      const isInsert = /^\s*insert/i.test(sql);
      const table = insertTable(sql);
      if (isInsert && table && ID_TABLES.has(table) && !/returning/i.test(s)) {
        s += " RETURNING id";
      }
      const result = await pool.query(s, params);
      let lastInsertRowid = null;
      if (isInsert && result.rows && result.rows[0] && "id" in result.rows[0]) {
        lastInsertRowid = result.rows[0].id;
      }
      return { lastInsertRowid, changes: result.rowCount };
    },
    async get(sql, params = []) {
      const result = await pool.query(translate(sql), params);
      return result.rows[0];
    },
    async all(sql, params = []) {
      const result = await pool.query(translate(sql), params);
      return result.rows;
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async end() {
      await pool.end();
    },
  };
}
