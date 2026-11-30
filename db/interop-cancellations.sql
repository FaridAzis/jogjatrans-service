-- Incoming provider cancellations; preserve original payment receipt and legacy options.
CREATE TABLE IF NOT EXISTS interop_cancellations (
  partner_id TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  hold_id TEXT NOT NULL UNIQUE REFERENCES interop_holds(hold_id),
  fingerprint TEXT NOT NULL,
  refund_amount INTEGER NOT NULL CHECK(refund_amount>=0),
  payment_state TEXT NOT NULL CHECK(payment_state IN ('paid','refunded','partially_refunded','not_applicable')),
  created_at TEXT NOT NULL,
  PRIMARY KEY(partner_id,idem_key)
);
