// Tablas y columnas en SQLite. Solo crea lo que falta: nunca borra datos.
export async function esquemaSqlite(impl) {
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
