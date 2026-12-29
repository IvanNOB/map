// Tablas e índices que se crean igual en PostgreSQL y en SQLite.
export async function esquemaComun(impl) {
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
