DROP TRIGGER IF EXISTS rental_origin_pay_v1;
DROP TRIGGER IF EXISTS rental_origin_pay_v2;
CREATE TRIGGER IF NOT EXISTS rental_origin_pay_v3 BEFORE UPDATE OF payment_state ON rental_origin_orders
WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid'
BEGIN
 SELECT CASE WHEN NEW.state<>'PAID_CONFIRMING' OR OLD.state<>'PREPARING' OR NEW.owner IS NULL OR NEW.owner IS NOT OLD.owner
 OR NEW.total<>NEW.rental_total+COALESCE((SELECT SUM(json_extract(offer_json,'$.total_price')) FROM rental_origin_items WHERE booking_id=NEW.booking_id),0)
 OR EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id AND (json_extract(offer_json,'$.total_price') IS NULL OR typeof(json_extract(offer_json,'$.total_price'))<>'integer' OR json_extract(offer_json,'$.total_price')<0))
 OR NOT EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id
  WHERE b.booking_id=NEW.booking_id AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=NEW.rental_total AND o.payment_status='unpaid' AND o.payment_method=NEW.method)
  OR (NOT EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id) AND
      (NEW.total!=NEW.rental_total OR NOT EXISTS(SELECT 1 FROM rental_origin_review_history WHERE booking_id=NEW.booking_id AND new_reference=NEW.reference)))
  OR EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=NEW.booking_id AND (state!='HELD' OR hold_id IS NULL OR expires_ms IS NULL OR expires_ms<=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+30000))
  THEN RAISE(ABORT,'origin payment prerequisites changed') END;
 UPDATE rental_booking_options SET payment_status='paid',paid_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  paid_by='origin:'||NEW.reference,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE booking_id=NEW.booking_id;
END;
