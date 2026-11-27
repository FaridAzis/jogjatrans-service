-- Additive, no data rewrite. Only used by explicit partner simulation confirmation.
CREATE TABLE IF NOT EXISTS interop_simulated_payments (
  hold_id TEXT PRIMARY KEY REFERENCES interop_holds(hold_id),
  reference TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>=0),
  confirm_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
