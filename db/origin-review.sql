CREATE TABLE IF NOT EXISTS rental_origin_review_history (
 booking_id TEXT NOT NULL, prior_reference TEXT PRIMARY KEY, new_reference TEXT NOT NULL UNIQUE,
 order_snapshot TEXT NOT NULL,item_snapshot TEXT NOT NULL,price_snapshot TEXT NOT NULL,created_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rental_origin_review_history_booking ON rental_origin_review_history(booking_id);
CREATE TABLE IF NOT EXISTS rental_origin_review_prices (
 booking_id TEXT NOT NULL,item_id TEXT NOT NULL,observed_total INTEGER NOT NULL CHECK(observed_total>=0),PRIMARY KEY(booking_id,item_id)
);
-- An empty basket may be paid only after an explicit, archived unpaid revision.
DROP TRIGGER IF EXISTS rental_origin_pay_v1;
CREATE TRIGGER IF NOT EXISTS rental_origin_pay_v2 BEFORE UPDATE OF payment_state ON rental_origin_orders
WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid'
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id
  WHERE b.booking_id=NEW.booking_id AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=NEW.rental_total AND o.payment_status='unpaid' AND o.payment_method=NEW.method)
  OR (NOT EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id) AND
      (NEW.total!=NEW.rental_total OR NOT EXISTS(SELECT 1 FROM rental_origin_review_history WHERE booking_id=NEW.booking_id AND new_reference=NEW.reference)))
  OR EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id AND (state!='HELD' OR expires_ms IS NULL OR expires_ms<=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+30000))
  THEN RAISE(ABORT,'origin payment prerequisites changed') END;
 UPDATE rental_booking_options SET payment_status='paid',paid_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  paid_by='origin:'||NEW.reference,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE booking_id=NEW.booking_id;
END;
