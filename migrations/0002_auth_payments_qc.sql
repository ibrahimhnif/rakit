-- Issue #1 (Seller Auth), #2 (Payments ledger & stock reservation), #3 (QC media fields)

ALTER TABLE sellers ADD COLUMN pin_hash TEXT;
ALTER TABLE quotes ADD COLUMN qc_proof_url TEXT;
ALTER TABLE quotes ADD COLUMN qc_note TEXT;

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  quote_code TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  amount_idr INTEGER NOT NULL,
  status TEXT NOT NULL,
  provider_ref TEXT,
  payment_code TEXT,
  payment_url TEXT,
  expires_at TEXT,
  paid_at TEXT,
  received_amount INTEGER,
  anomaly TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (quote_code) REFERENCES quotes(code)
);

CREATE INDEX IF NOT EXISTS idx_payments_quote ON payments(quote_code, created_at DESC);
