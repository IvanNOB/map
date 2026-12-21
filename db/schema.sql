CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL UNIQUE,
  password     TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'driver')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS drivers (
  user_id      INTEGER PRIMARY KEY,
  phone        TEXT,
  vehicle      TEXT,
  plate        TEXT,
  status       TEXT NOT NULL DEFAULT 'offline'
               CHECK (status IN ('offline', 'available', 'busy')),
  lat          REAL,
  lng          REAL,
  speed        REAL,
  last_seen    TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL UNIQUE,
  customer_name    TEXT NOT NULL,
  customer_phone   TEXT,
  pickup_address   TEXT NOT NULL,
  pickup_lat       REAL,
  pickup_lng       REAL,
  dropoff_address  TEXT NOT NULL,
  dropoff_lat      REAL,
  dropoff_lng      REAL,
  items            TEXT,
  notes            TEXT,
  amount           REAL DEFAULT 0,
  payment_method   TEXT DEFAULT 'cash',
  estimated_distance_km REAL,
  estimated_minutes REAL,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'assigned', 'picked_up', 'on_the_way', 'delivered', 'cancelled')),
  driver_id        INTEGER,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  assigned_at      TEXT,
  delivered_at     TEXT,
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
