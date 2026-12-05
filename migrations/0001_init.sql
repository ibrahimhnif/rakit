-- LiosRakit D1 initial schema: multi-seller stock, battery services, quotes, and QRIS payments.

CREATE TABLE IF NOT EXISTS sellers (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  rating REAL NOT NULL DEFAULT 5.0,
  completed_packs INTEGER NOT NULL DEFAULT 0,
  lead_time TEXT NOT NULL,
  warranty TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 1,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  code TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_whatsapp TEXT NOT NULL,
  customer_note TEXT NOT NULL DEFAULT '',
  pack_json TEXT NOT NULL,
  cell_json TEXT NOT NULL,
  estimated_total_idr INTEGER NOT NULL,
  fix_amount_idr INTEGER,
  shipping_idr INTEGER,
  deal_note TEXT,
  tracking_number TEXT,
  payment_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (seller_id) REFERENCES sellers(id)
);

CREATE INDEX IF NOT EXISTS idx_quotes_seller ON quotes(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
