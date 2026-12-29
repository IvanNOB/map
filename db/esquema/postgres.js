// Tablas y columnas en PostgreSQL. Solo crea lo que falta: nunca borra datos.
export async function esquemaPostgres(impl) {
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
}
