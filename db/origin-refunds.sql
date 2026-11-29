
-- Origin-only simulated refund ledger, never a provider cancellation.
CREATE TABLE IF NOT EXISTS rental_origin_refunds (
 booking_id TEXT NOT NULL REFERENCES rental_origin_orders(booking_id), item_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>=0), reference TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(booking_id,item_id), FOREIGN KEY(booking_id,item_id) REFERENCES rental_origin_items(booking_id,item_id)
);
DROP TRIGGER IF EXISTS rental_origin_refund_guard_v1;
CREATE TRIGGER IF NOT EXISTS rental_origin_refund_guard_v2 BEFORE INSERT ON rental_origin_refunds
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rental_origin_orders o JOIN rental_origin_items i ON i.booking_id=o.booking_id
 WHERE o.booking_id=NEW.booking_id AND i.item_id=NEW.item_id AND o.payment_state='paid' AND o.owner IS NOT NULL
 AND o.state='REFUND_VERIFYING' AND i.state='CONFIRM_FAILED' AND i.hold_id IS NOT NULL
 AND json_extract(i.offer_json,'$.total_price')=NEW.amount)
 THEN RAISE(ABORT,'Refund prerequisites changed') END;
END;
