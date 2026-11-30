-- Separate candidate stream: do not replace legacy cursor or advertise until cutover.
CREATE TABLE IF NOT EXISTS canonical_booking_event_outbox (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT,
 event_type TEXT NOT NULL CHECK(event_type IN ('booking.created','booking.changed')),
 resource_id TEXT NOT NULL, visit_date TEXT NOT NULL, end_date TEXT,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 status TEXT NOT NULL CHECK(status IN ('awaiting_payment','reserved','released','expired','cancelled')),
 previous_status TEXT CHECK(previous_status IN ('awaiting_payment','reserved','released','expired','cancelled')),
 previous_date TEXT,
 payment_state TEXT CHECK(payment_state IN ('unpaid','paid','failed','refunded','partially_refunded','not_applicable')),
 occurred_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS canonical_hold_insert_v1 AFTER INSERT ON interop_holds
WHEN NEW.state='awaiting_payment' BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at) VALUES('booking.created',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,'awaiting_payment',NULL,'unpaid',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS canonical_hold_change_v1 AFTER UPDATE OF state ON interop_holds
WHEN OLD.state='awaiting_payment' AND NEW.state IN ('reserved','cancelled','expired') BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at) VALUES('booking.changed',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,CASE WHEN NEW.state='cancelled' THEN 'released' ELSE NEW.state END,'awaiting_payment','unpaid',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS canonical_provider_cancel_v1 AFTER INSERT ON interop_cancellations BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at)
 SELECT 'booking.changed',h.vehicle_id,h.start_date,h.end_date,1,'cancelled','reserved',NEW.payment_state,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM interop_holds h WHERE h.hold_id=NEW.hold_id;
END;
CREATE TRIGGER IF NOT EXISTS canonical_direct_booking_insert_v1 AFTER INSERT ON rental_bookings
WHEN NOT EXISTS(SELECT 1 FROM interop_holds WHERE booking_id=NEW.booking_id) BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at) VALUES('booking.created',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,CASE WHEN NEW.status='cancelled' THEN 'cancelled' ELSE 'reserved' END,NULL,'unpaid',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS canonical_booking_change_v1 AFTER UPDATE ON rental_bookings
WHEN (OLD.status IS NOT NEW.status OR OLD.start_date IS NOT NEW.start_date OR OLD.end_date IS NOT NEW.end_date OR OLD.vehicle_id IS NOT NEW.vehicle_id)
 AND NOT EXISTS(SELECT 1 FROM interop_holds h JOIN interop_cancellations c ON c.hold_id=h.hold_id WHERE h.booking_id=NEW.booking_id)
BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at,previous_date)
 VALUES('booking.changed',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,CASE WHEN NEW.status='cancelled' THEN 'cancelled' ELSE 'reserved' END,CASE WHEN OLD.status='cancelled' THEN 'cancelled' ELSE 'reserved' END,CASE WHEN COALESCE((SELECT payment_status FROM rental_booking_options WHERE booking_id=NEW.booking_id),'unpaid') IN ('unpaid','paid','failed','refunded','partially_refunded','not_applicable') THEN COALESCE((SELECT payment_status FROM rental_booking_options WHERE booking_id=NEW.booking_id),'unpaid') ELSE NULL END,strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.start_date);
END;
CREATE TRIGGER IF NOT EXISTS canonical_rental_payment_v1 AFTER UPDATE OF payment_status ON rental_booking_options
WHEN OLD.payment_status IS NOT NEW.payment_status BEGIN
 INSERT INTO canonical_booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_status,payment_state,occurred_at)
 SELECT 'booking.changed',b.vehicle_id,b.start_date,b.end_date,1,CASE WHEN b.status='cancelled' THEN 'cancelled' ELSE 'reserved' END,CASE WHEN b.status='cancelled' THEN 'cancelled' ELSE 'reserved' END,CASE WHEN NEW.payment_status IN ('unpaid','paid','failed','refunded','partially_refunded','not_applicable') THEN NEW.payment_status ELSE NULL END,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM rental_bookings b WHERE b.booking_id=NEW.booking_id;
END;
