CREATE TABLE IF NOT EXISTS lab_jobs (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  receipt TEXT NOT NULL UNIQUE,
  scenario TEXT NOT NULL,
  restaurant TEXT NOT NULL,
  location_source TEXT NOT NULL,
  accuracy_m REAL,
  ready INTEGER NOT NULL DEFAULT 0,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_stops (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL,
  label TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
  collected INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (order_id, position)
);
CREATE TABLE IF NOT EXISTS lab_duty (
  driver_id INTEGER PRIMARY KEY REFERENCES drivers(user_id),
  on_duty INTEGER NOT NULL,
  gps_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_offers (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  driver_id INTEGER NOT NULL REFERENCES drivers(user_id),
  state TEXT NOT NULL CHECK(state IN ('open','accepted','declined','expired')),
  expires_ms INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS lab_one_open_per_order ON lab_offers(order_id) WHERE state='open';
CREATE UNIQUE INDEX IF NOT EXISTS lab_one_open_per_driver ON lab_offers(driver_id) WHERE state='open';
CREATE UNIQUE INDEX IF NOT EXISTS lab_one_active_job ON orders(driver_id)
  WHERE status IN ('assigned','picked_up','on_the_way');
CREATE TABLE IF NOT EXISTS lab_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER REFERENCES orders(id),
  driver_id INTEGER REFERENCES drivers(user_id),
  kind TEXT NOT NULL, message TEXT NOT NULL, created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_kitchen (
  order_id INTEGER NOT NULL REFERENCES lab_jobs(order_id),
  shop TEXT NOT NULL CHECK(shop IN ('brasa','miga')),
  state TEXT NOT NULL DEFAULT 'received' CHECK(state IN ('received','preparing','ready')),
  PRIMARY KEY(order_id,shop)
);
