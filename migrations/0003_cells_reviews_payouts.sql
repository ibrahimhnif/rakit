-- Custom cells shared across all visitors, customer reviews/escrow completion, and login rate-limiting.
CREATE TABLE IF NOT EXISTS custom_cells (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_reviews (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  quote_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);

ALTER TABLE quotes ADD COLUMN completed_at TEXT;
ALTER TABLE quotes ADD COLUMN review_rating INTEGER;
ALTER TABLE quotes ADD COLUMN review_comment TEXT;

CREATE INDEX IF NOT EXISTS idx_reviews_seller ON seller_reviews (seller_id, created_at DESC);
