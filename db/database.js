import { readFileSync, writeFileSync, renameSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";


const DATABASE_URL = process.env.DATABASE_URL;
export const isPostgres = !!DATABASE_URL;

// ─── Apagado ordenado ────────────────────────────────────────────────────────
// Los módulos que necesitan hacer algo antes de que el proceso muera (por
// ejemplo guardar una copia de seguridad en la nube) se registran aquí.
// Sin esto, el handler de SIGTERM de SQLite saldría antes de tiempo y la copia
// final nunca se completaría.
const shutdownHooks = [];
let shutdownRegistered = false;
let shuttingDown = false;

/** Registra una tarea a ejecutar antes de apagar el servidor. */
export function onShutdown(hook) {
  if (typeof hook === "function") shutdownHooks.push(hook);
}

/** Ejecuta los hooks, cierra la base y termina el proceso. */
export async function shutdown(reason = "SIGTERM") {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[db] ${reason}: guardando lo pendiente...`);

  // Red de seguridad: nunca quedarse colgado más de 25 s (Render corta a los 30 s).
  const hardExit = setTimeout(() => process.exit(0), 25000);
  if (hardExit.unref) hardExit.unref();

  for (const hook of shutdownHooks) {
    try {
      await hook(reason);
    } catch (err) {
      console.error(`[db] Error en el apagado (${reason}):`, err.message);
    }
  }

  try {
    await impl.end();
  } catch (_) {
    /* la conexión ya estaba cerrada */
  }
  process.exit(0);
}

function registerShutdownHandlers() {
  if (shutdownRegistered) return;
  shutdownRegistered = true;
  process.on("SIGTERM", () => { shutdown("SIGTERM"); });
  process.on("SIGINT", () => { shutdown("SIGINT"); });
}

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

// Tables that have an auto-increment `id` column (need RETURNING id on pg).
const ID_TABLES = new Set(["users", "orders", "location_history", "messages", "zones", "branches", "places"]);

function insertTable(sql) {
  const m = /^\s*insert\s+into\s+["`\[]?(\w+)/i.exec(sql);
  return m ? m[1] : null;
}

let impl;

if (isPostgres) {
  // ─── PostgreSQL backend ────────────────────────────────────────────────────
  const pg = await import("pg");
  const { Pool } = pg.default;

  const needSsl = /render\.com/.test(DATABASE_URL) || process.env.PGSSL === "true";
  const pool = new Pool({
    connectionString: DATABASE_URL,
    connectionTimeoutMillis: 6500,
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

  impl = {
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
} else {
  // ─── sql.js (SQLite) backend ─────────────────────────────────────────────────
  const initSqlJs = (await import("sql.js")).default;
  const SQL = await initSqlJs();

  const DB_PATH = process.env.DB_PATH || join(dirname(fileURLToPath(import.meta.url)), "data.sqlite");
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

  impl = {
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
}

/** Create tables and indexes. Call once at startup. */
export async function init() {
  registerShutdownHandlers();
  if (isPostgres && process.env.DB_SCHEMA_MANAGED_EXTERNALLY === "true") {
    // The deployment role applies migrations. Verify the schema with runtime permissions.
    await impl.get(`SELECT d.last_location_at, d.gps_accuracy, d.heading, o.restaurant_id,
      e.captured_at, s.closed, h.hours, r.entry_key
      FROM drivers d, orders o, location_events e, driver_location_sessions s,
           restaurant_hours h, restaurant_entries r LIMIT 0`);
    return;
  }
  if (isPostgres) {
    await impl.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id          SERIAL PRIMARY KEY,
        name        TEXT NOT NULL,
        email       TEXT NOT NULL UNIQUE,
        password    TEXT NOT NULL,
        role        TEXT NOT NULL CHECK (role IN ('admin','driver','restaurant')),
        created_at  TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS drivers (
        user_id   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        phone     TEXT,
        vehicle   TEXT,
        plate     TEXT,
        status    TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('offline','available','busy')),
        lat       DOUBLE PRECISION,
        lng       DOUBLE PRECISION,
        speed     DOUBLE PRECISION,
        last_seen TIMESTAMP,
        last_location_at TIMESTAMP,
        gps_accuracy DOUBLE PRECISION,
        heading DOUBLE PRECISION
      );

      CREATE TABLE IF NOT EXISTS orders (
        id                    SERIAL PRIMARY KEY,
        code                  TEXT NOT NULL UNIQUE,
        customer_name         TEXT NOT NULL,
        customer_phone        TEXT,
        pickup_address        TEXT NOT NULL,
        pickup_lat            DOUBLE PRECISION,
        pickup_lng            DOUBLE PRECISION,
        dropoff_address       TEXT NOT NULL,
        dropoff_lat           DOUBLE PRECISION,
        dropoff_lng           DOUBLE PRECISION,
        items                 TEXT,
        notes                 TEXT,
        amount                DOUBLE PRECISION DEFAULT 0,
        payment_method        TEXT DEFAULT 'cash',
        estimated_distance_km DOUBLE PRECISION,
        estimated_minutes     DOUBLE PRECISION,
        status                TEXT NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','assigned','picked_up','on_the_way','delivered','cancelled')),
        driver_id             INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at            TIMESTAMP NOT NULL DEFAULT NOW(),
        assigned_at           TIMESTAMP,
        delivered_at          TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS location_history (
        id         SERIAL PRIMARY KEY,
        driver_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        order_id   INTEGER REFERENCES orders(id) ON DELETE SET NULL,
        lat        DOUBLE PRECISION,
        lng        DOUBLE PRECISION,
        timestamp  TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS location_events (
        event_id TEXT PRIMARY KEY, driver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, speed DOUBLE PRECISION,
        accuracy DOUBLE PRECISION, heading DOUBLE PRECISION, captured_at TIMESTAMP NOT NULL,
        received_at TIMESTAMP NOT NULL DEFAULT NOW(), transport TEXT NOT NULL DEFAULT 'http'
      );
      CREATE INDEX IF NOT EXISTS idx_location_events_driver_time ON location_events(driver_id, captured_at);

      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
      CREATE INDEX IF NOT EXISTS idx_orders_driver ON orders(driver_id);
      CREATE INDEX IF NOT EXISTS idx_lh_order ON location_history(order_id);
      CREATE INDEX IF NOT EXISTS idx_lh_driver ON location_history(driver_id);

      CREATE TABLE IF NOT EXISTS messages (
        id          SERIAL PRIMARY KEY,
        driver_id   INTEGER NOT NULL,
        sender_id   INTEGER NOT NULL,
        sender_role TEXT NOT NULL,
        body        TEXT NOT NULL,
        created_at  TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_messages_driver ON messages(driver_id);

      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT
      );

      CREATE TABLE IF NOT EXISTS order_proofs (
        order_id   INTEGER PRIMARY KEY,
        image      TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS activity_log (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER,
        user_name  TEXT,
        role       TEXT,
        action     TEXT NOT NULL,
        detail     TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at);

      CREATE TABLE IF NOT EXISTS zones (
        id         SERIAL PRIMARY KEY,
        name       TEXT NOT NULL,
        lat        DOUBLE PRECISION NOT NULL,
        lng        DOUBLE PRECISION NOT NULL,
        radius_km  DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint   TEXT PRIMARY KEY,
        user_id    INTEGER,
        subscription TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS branches (
        id      SERIAL PRIMARY KEY,
        name    TEXT NOT NULL,
        address TEXT,
        lat     DOUBLE PRECISION,
        lng     DOUBLE PRECISION
      );

      CREATE TABLE IF NOT EXISTS restaurants (
        user_id  INTEGER PRIMARY KEY,
        address  TEXT,
        phone    TEXT,
        lat      DOUBLE PRECISION,
        lng      DOUBLE PRECISION
      );

      CREATE TABLE IF NOT EXISTS places (
        id        SERIAL PRIMARY KEY,
        name      TEXT NOT NULL,
        category  TEXT NOT NULL DEFAULT 'otro',
        address   TEXT,
        lat       DOUBLE PRECISION NOT NULL,
        lng       DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS branch_id INTEGER"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS restaurant_id INTEGER"); } catch (_) {}
    // Allow the 'restaurant' role on existing databases (drop the old role check)
    try { await impl.exec("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check"); } catch (_) {}
    // rating column (safe add for existing tables)
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS rating INTEGER"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS review TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMP"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS on_the_way_at TIMESTAMP"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS dropoff_confirmed INTEGER DEFAULT 0"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS archived INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMP"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN IF NOT EXISTS gps_accuracy DOUBLE PRECISION"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN IF NOT EXISTS heading DOUBLE PRECISION"); } catch (_) {}
    try { await impl.exec("CREATE TABLE IF NOT EXISTS contact_labels (id SERIAL PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#d4af37', created_at TIMESTAMP NOT NULL DEFAULT NOW())"); } catch (_) {}
    try { await impl.exec("CREATE TABLE IF NOT EXISTS contacts (id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, label_id INTEGER REFERENCES contact_labels(id) ON DELETE SET NULL, notes TEXT, lat DOUBLE PRECISION, lng DOUBLE PRECISION, created_at TIMESTAMP NOT NULL DEFAULT NOW())"); } catch (_) {}
    try { await impl.exec("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION"); } catch (_) {}
    try { await impl.exec("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION"); } catch (_) {}
    try { await impl.exec("ALTER TABLE places ADD COLUMN IF NOT EXISTS phone TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE places ADD COLUMN IF NOT EXISTS image TEXT"); } catch (_) {}
  } else {
    await impl.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL,
        email       TEXT NOT NULL UNIQUE,
        password    TEXT NOT NULL,
        role        TEXT NOT NULL CHECK (role IN ('admin','driver','restaurant')),
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS drivers (
        user_id   INTEGER PRIMARY KEY,
        phone     TEXT,
        vehicle   TEXT,
        plate     TEXT,
        status    TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('offline','available','busy')),
        lat       REAL,
        lng       REAL,
        speed     REAL,
        last_seen TEXT,
        last_location_at TEXT,
        gps_accuracy REAL,
        heading REAL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS orders (
        id                    INTEGER PRIMARY KEY AUTOINCREMENT,
        code                  TEXT NOT NULL UNIQUE,
        customer_name         TEXT NOT NULL,
        customer_phone        TEXT,
        pickup_address        TEXT NOT NULL,
        pickup_lat            REAL,
        pickup_lng            REAL,
        dropoff_address       TEXT NOT NULL,
        dropoff_lat           REAL,
        dropoff_lng           REAL,
        items                 TEXT,
        notes                 TEXT,
        amount                REAL DEFAULT 0,
        payment_method        TEXT DEFAULT 'cash',
        estimated_distance_km REAL,
        estimated_minutes     REAL,
        status                TEXT NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','assigned','picked_up','on_the_way','delivered','cancelled')),
        driver_id             INTEGER,
        archived              INTEGER NOT NULL DEFAULT 0,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        assigned_at           TEXT,
        delivered_at          TEXT,
        FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS location_history (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        driver_id  INTEGER,
        order_id   INTEGER,
        lat        REAL,
        lng        REAL,
        timestamp  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS location_events (
        event_id TEXT PRIMARY KEY, driver_id INTEGER, lat REAL NOT NULL, lng REAL NOT NULL,
        speed REAL, accuracy REAL, heading REAL, captured_at TEXT NOT NULL,
        received_at TEXT NOT NULL DEFAULT (datetime('now')), transport TEXT NOT NULL DEFAULT 'http',
        FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_location_events_driver_time ON location_events(driver_id, captured_at);

      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
      CREATE INDEX IF NOT EXISTS idx_orders_driver ON orders(driver_id);
      CREATE INDEX IF NOT EXISTS idx_lh_order ON location_history(order_id);
      CREATE INDEX IF NOT EXISTS idx_lh_driver ON location_history(driver_id);

      CREATE TABLE IF NOT EXISTS messages (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        driver_id   INTEGER NOT NULL,
        sender_id   INTEGER NOT NULL,
        sender_role TEXT NOT NULL,
        body        TEXT NOT NULL,
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_messages_driver ON messages(driver_id);

      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT
      );

      CREATE TABLE IF NOT EXISTS order_proofs (
        order_id   INTEGER PRIMARY KEY,
        image      TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS activity_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER,
        user_name  TEXT,
        role       TEXT,
        action     TEXT NOT NULL,
        detail     TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at);

      CREATE TABLE IF NOT EXISTS zones (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        lat        REAL NOT NULL,
        lng        REAL NOT NULL,
        radius_km  REAL NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint   TEXT PRIMARY KEY,
        user_id    INTEGER,
        subscription TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS branches (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        name    TEXT NOT NULL,
        address TEXT,
        lat     REAL,
        lng     REAL
      );

      CREATE TABLE IF NOT EXISTS restaurants (
        user_id  INTEGER PRIMARY KEY,
        address  TEXT,
        phone    TEXT,
        lat      REAL,
        lng      REAL
      );

      CREATE TABLE IF NOT EXISTS places (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        name      TEXT NOT NULL,
        category  TEXT NOT NULL DEFAULT 'otro',
        address   TEXT,
        lat       REAL NOT NULL,
        lng       REAL NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    try { await impl.exec("ALTER TABLE orders ADD COLUMN branch_id INTEGER"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN restaurant_id INTEGER"); } catch (_) {}
    // rating column (safe add for existing sqlite tables)
    try { await impl.exec("ALTER TABLE orders ADD COLUMN rating INTEGER"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN review TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN scheduled_at TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN picked_up_at TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN on_the_way_at TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN dropoff_confirmed INTEGER DEFAULT 0"); } catch (_) {}
    try { await impl.exec("ALTER TABLE orders ADD COLUMN archived INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN last_location_at TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN gps_accuracy REAL"); } catch (_) {}
    try { await impl.exec("ALTER TABLE drivers ADD COLUMN heading REAL"); } catch (_) {}
    try { await impl.exec("CREATE TABLE IF NOT EXISTS contact_labels (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#d4af37', created_at TEXT NOT NULL DEFAULT (datetime('now')))"); } catch (_) {}
    try { await impl.exec("CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, label_id INTEGER, notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY (label_id) REFERENCES contact_labels(id) ON DELETE SET NULL)"); } catch (_) {}
    try { await impl.exec("ALTER TABLE contacts ADD COLUMN lat REAL"); } catch (_) {}
    try { await impl.exec("ALTER TABLE contacts ADD COLUMN lng REAL"); } catch (_) {}
    try { await impl.exec("ALTER TABLE places ADD COLUMN phone TEXT"); } catch (_) {}
    try { await impl.exec("ALTER TABLE places ADD COLUMN image TEXT"); } catch (_) {}
    impl._save();
  }
  await impl.exec(`CREATE TABLE IF NOT EXISTS driver_location_sessions (
    driver_id INTEGER NOT NULL REFERENCES drivers(user_id) ON DELETE CASCADE, session_id TEXT NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,last_seen TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(driver_id,session_id));
    CREATE TABLE IF NOT EXISTS restaurant_hours (
    restaurant_id INTEGER PRIMARY KEY REFERENCES restaurants(user_id) ON DELETE CASCADE, hours TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS restaurant_entries (
    entry_key TEXT PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(user_id) ON DELETE CASCADE,
    kind TEXT NOT NULL,title TEXT NOT NULL,price INTEGER,image TEXT,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS idx_partner_entries ON restaurant_entries(restaurant_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created ON orders(restaurant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_location_receipts_time ON location_events(received_at);`);

}

/** SQL fragment for an integer COUNT(*) (pg returns bigint as string otherwise). */
export const COUNT_INT = isPostgres ? "COUNT(*)::int" : "COUNT(*)";

export default impl;
