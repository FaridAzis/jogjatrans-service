-- Origin-owned checkout journal. Does not replace incoming partner holds.
CREATE TABLE IF NOT EXISTS rental_origin_orders (
 booking_id TEXT PRIMARY KEY REFERENCES rental_bookings(booking_id),
 fingerprint TEXT NOT NULL, reference TEXT NOT NULL UNIQUE, method TEXT NOT NULL,
 rental_total INTEGER NOT NULL CHECK(rental_total>=0), total INTEGER NOT NULL CHECK(total>=rental_total),
 state TEXT NOT NULL, payment_state TEXT NOT NULL DEFAULT 'unpaid' CHECK(payment_state IN ('unpaid','paid')),
 owner TEXT, updated_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rental_origin_items (
 booking_id TEXT NOT NULL REFERENCES rental_origin_orders(booking_id), item_id TEXT NOT NULL,
 offer_json TEXT NOT NULL, state TEXT NOT NULL, hold_id TEXT, expires_ms INTEGER,
 voucher_code TEXT, error_code TEXT, PRIMARY KEY(booking_id,item_id)
);
-- The gross basket and rental payment commit in the same SQL transaction.
CREATE TRIGGER IF NOT EXISTS rental_origin_pay_v1 BEFORE UPDATE OF payment_state ON rental_origin_orders
WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid'
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id
  WHERE b.booking_id=NEW.booking_id AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=NEW.rental_total AND o.payment_status='unpaid')
  OR NOT EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id)
  OR EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id AND (state!='HELD' OR expires_ms IS NULL OR expires_ms<=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+30000))
  THEN RAISE(ABORT,'origin payment prerequisites changed') END;
 UPDATE rental_booking_options SET payment_status='paid',paid_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  paid_by='origin:'||NEW.reference,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE booking_id=NEW.booking_id;
END;
