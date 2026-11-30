CREATE TABLE IF NOT EXISTS rental_origin_primary_cancellations (
 booking_id TEXT PRIMARY KEY REFERENCES rental_origin_orders(booking_id), reference TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('requested','done','manual_required')),
 refund_percent INTEGER NOT NULL CHECK(refund_percent BETWEEN 0 AND 100),
 refund_amount INTEGER CHECK(refund_amount IS NULL OR refund_amount>=0),payment_state TEXT,error_code TEXT
);
CREATE TRIGGER IF NOT EXISTS rental_origin_primary_cancel_v1 BEFORE UPDATE OF state ON rental_origin_primary_cancellations
WHEN OLD.state<>'done' AND NEW.state='done' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_origin_orders o ON o.booking_id=b.booking_id
 JOIN rental_booking_options p ON p.booking_id=b.booking_id
 WHERE b.booking_id=NEW.booking_id AND b.status IN ('recorded','contacted','confirmed') AND b.start_date>date('now','+7 hours')
 AND b.total_price=o.rental_total AND o.payment_state='paid' AND o.state='CONFIRMED' AND o.owner IS NULL
 AND p.payment_status='paid' AND p.paid_at IS NOT NULL AND p.paid_by='origin:'||o.reference
 AND NEW.refund_amount=o.rental_total*NEW.refund_percent/100)
 OR NOT EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id)
 OR EXISTS(SELECT 1 FROM rental_origin_items i LEFT JOIN rental_origin_cancellations c ON c.booking_id=i.booking_id AND c.item_id=i.item_id
 WHERE i.booking_id=NEW.booking_id AND (i.state<>'CONFIRMED' OR c.state IS NOT 'done'))
 THEN RAISE(ABORT,'Primary cancellation prerequisites changed') END;
 UPDATE rental_bookings SET status='cancelled' WHERE booking_id=NEW.booking_id;
END;
