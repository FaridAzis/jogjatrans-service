-- JogjaTrans database independen, tidak menyentuh data JogjaStay.
-- Idempotent: aman dijalankan ulang, tidak menghapus data pemesanan.
CREATE TABLE IF NOT EXISTS bookings (
    booking_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_fingerprint TEXT NOT NULL,
    option_id TEXT NOT NULL CHECK(option_id IN ('SHUTTLE','CAR','VAN')),
    origin TEXT NOT NULL,
    destination TEXT NOT NULL,
    travel_date TEXT NOT NULL,
    passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 8),
    customer_name TEXT NOT NULL,
    total_price INTEGER NOT NULL CHECK(total_price >= 0),
    status TEXT NOT NULL DEFAULT 'recorded',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transport_inventory
ON bookings(option_id, origin, destination, travel_date, status);

-- Rental bookings menggunakan tabel tersendiri agar data itinerary lama tetap utuh.
CREATE TABLE IF NOT EXISTS rental_bookings (
    booking_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_fingerprint TEXT NOT NULL,
    vehicle_id TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    with_driver INTEGER NOT NULL CHECK(with_driver IN (0,1)),
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    rental_days INTEGER NOT NULL CHECK(rental_days BETWEEN 1 AND 30),
    total_price INTEGER NOT NULL CHECK(total_price>=0),
    status TEXT NOT NULL DEFAULT 'recorded',
    created_at TEXT NOT NULL,
    CHECK(end_date>=start_date)
);
CREATE INDEX IF NOT EXISTS idx_rental_inventory
ON rental_bookings(vehicle_id, status, start_date, end_date);

-- Add-on berikut hanyalah MINAT terhadap layanan mitra, bukan booking Hotel/Wisata.
-- Pilihan pembayaran dilakukan pada saat penyerahan kendaraan. Status paid
-- hanya dapat dicatat staf setelah memeriksa penerimaan dana secara nyata.
-- Tabel tambahan menjaga data reservasi lama aman tanpa ALTER TABLE.
CREATE TABLE IF NOT EXISTS rental_booking_options (
    booking_id TEXT PRIMARY KEY REFERENCES rental_bookings(booking_id),
    payment_method TEXT NOT NULL DEFAULT 'cash_on_pickup'
       CHECK(payment_method IN ('cash_on_pickup','transfer_on_pickup','qris_on_pickup')),
    payment_status TEXT NOT NULL DEFAULT 'unpaid'
       CHECK(payment_status IN ('unpaid','paid')),
    paid_at TEXT,
    paid_by TEXT,
    addon_region TEXT,
    addon_hotel_id TEXT,
    addon_hotel_name TEXT,
    addon_wisata TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

-- Batasi percobaan cek booking dengan nomor HP, tanpa menyimpan nomor HP/IP mentah.
-- Tidak memodifikasi reservasi lama. Key SHA-256 hanya digunakan per jendela 10 menit.
CREATE TABLE IF NOT EXISTS rental_lookup_limits (
    request_key TEXT NOT NULL,
    window_id INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts > 0),
    PRIMARY KEY (request_key, window_id)
);

-- Index untuk pembersihan counter lookup yang sudah kedaluwarsa.
CREATE INDEX IF NOT EXISTS idx_rental_lookup_window ON rental_lookup_limits(window_id);

-- Override jumlah stok dapat diubah staf; reservasi historis tetap terpisah.
CREATE TABLE IF NOT EXISTS rental_stock_overrides (
    vehicle_id TEXT PRIMARY KEY,
    stock INTEGER NOT NULL CHECK(stock BETWEEN 0 AND 999),
    updated_at TEXT NOT NULL
);

-- Sesi staff; tidak menyimpan kata sandi maupun token mentah.
CREATE TABLE IF NOT EXISTS staff_sessions (
    session_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_expiry ON staff_sessions(expires_at_ms);

-- Contract 0.2 draft: one vehicle per hold. No payment or dispatch confirmation.
-- Expiry uses epoch milliseconds; D1 queries ignore expired holds without a scheduler.
CREATE TABLE IF NOT EXISTS interop_holds (
    hold_id TEXT PRIMARY KEY,
    partner_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    external_ref TEXT NOT NULL,
    offer_id TEXT NOT NULL,
    vehicle_id TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    with_driver INTEGER NOT NULL CHECK(with_driver IN (0,1)),
    customer_name TEXT,
    customer_phone TEXT,
    rental_days INTEGER NOT NULL CHECK(rental_days BETWEEN 1 AND 30),
    total_price INTEGER NOT NULL CHECK(total_price >= 0),
    state TEXT NOT NULL DEFAULT 'awaiting_payment'
      CHECK(state IN ('awaiting_payment','reserved','cancelled','expired')),
    expires_at_ms INTEGER NOT NULL,
    booking_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(partner_id,idempotency_key),
    UNIQUE(partner_id,external_ref),
    CHECK(end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_interop_hold_inventory
ON interop_holds(vehicle_id,state,expires_at_ms,start_date,end_date);
-- A confirmed hold no longer consumes inventory here: its linked rental booking
-- does. Legacy rental, partner hold and staff inventory use the same commitments.
CREATE VIEW IF NOT EXISTS rental_inventory_commitments AS
    SELECT vehicle_id,start_date,end_date,status FROM rental_bookings
       WHERE status IN ('recorded','contacted','confirmed')
    UNION ALL
    SELECT vehicle_id,start_date,end_date,'recorded' AS status FROM interop_holds
       WHERE state='awaiting_payment'
         AND expires_at_ms > CAST((julianday('now')-2440587.5)*86400000 AS INTEGER);

-- Additive, no data rewrite. Only used by explicit partner simulation confirmation.
CREATE TABLE IF NOT EXISTS interop_simulated_payments (
  hold_id TEXT PRIMARY KEY REFERENCES interop_holds(hold_id),
  reference TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>=0),
  confirm_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Event journal records committed rental reservations and payment transitions only.
-- Never copy customer identity, tokens, booking IDs or fingerprints.
CREATE TABLE IF NOT EXISTS booking_event_outbox (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT,
 event_type TEXT NOT NULL, resource_id TEXT NOT NULL, visit_date TEXT NOT NULL,
 end_date TEXT NOT NULL, quantity INTEGER NOT NULL, status TEXT NOT NULL,
 previous_date TEXT, previous_status TEXT, payment_state TEXT NOT NULL, occurred_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS rental_event_insert_v1 AFTER INSERT ON rental_bookings BEGIN
 INSERT INTO booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,payment_state,occurred_at)
 VALUES('booking.created',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,NEW.status,'unpaid',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS rental_event_update_v1 AFTER UPDATE ON rental_bookings
WHEN OLD.status IS NOT NEW.status OR OLD.start_date IS NOT NEW.start_date OR OLD.end_date IS NOT NEW.end_date OR OLD.vehicle_id IS NOT NEW.vehicle_id
BEGIN
 INSERT INTO booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_date,previous_status,payment_state,occurred_at)
 VALUES('booking.changed',NEW.vehicle_id,NEW.start_date,NEW.end_date,1,NEW.status,OLD.start_date,OLD.status,
 COALESCE((SELECT payment_status FROM rental_booking_options WHERE booking_id=NEW.booking_id),'unpaid'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS rental_event_payment_v1 AFTER UPDATE OF payment_status ON rental_booking_options
WHEN OLD.payment_status IS NOT NEW.payment_status
BEGIN
 INSERT INTO booking_event_outbox(event_type,resource_id,visit_date,end_date,quantity,status,previous_date,previous_status,payment_state,occurred_at)
 SELECT 'booking.changed',b.vehicle_id,b.start_date,b.end_date,1,b.status,b.start_date,b.status,NEW.payment_status,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM rental_bookings b WHERE b.booking_id=NEW.booking_id;
END;

CREATE TABLE IF NOT EXISTS booking_event_inbox (
 scope TEXT NOT NULL, provider TEXT NOT NULL, sequence INTEGER NOT NULL, payload TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope,provider,sequence)
);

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


-- Separate catalogue invalidation for mutable stock overrides.
CREATE TABLE IF NOT EXISTS catalog_event_outbox (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT, event_type TEXT NOT NULL,
 resource_id TEXT NOT NULL, price_changed INTEGER NOT NULL,
 capacity_changed INTEGER NOT NULL, occurred_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS catalog_stock_insert_v1 AFTER INSERT ON rental_stock_overrides BEGIN
 INSERT INTO catalog_event_outbox(event_type,resource_id,price_changed,capacity_changed,occurred_at)
 VALUES('catalog.changed',NEW.vehicle_id,0,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS catalog_stock_update_v1 AFTER UPDATE ON rental_stock_overrides
WHEN OLD.stock IS NOT NEW.stock BEGIN
 INSERT INTO catalog_event_outbox(event_type,resource_id,price_changed,capacity_changed,occurred_at)
 VALUES('catalog.changed',NEW.vehicle_id,0,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS catalog_stock_delete_v1 AFTER DELETE ON rental_stock_overrides BEGIN
 INSERT INTO catalog_event_outbox(event_type,resource_id,price_changed,capacity_changed,occurred_at)
 VALUES('catalog.changed',OLD.vehicle_id,0,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TABLE IF NOT EXISTS catalog_event_inbox (
 scope TEXT NOT NULL, provider TEXT NOT NULL, sequence INTEGER NOT NULL,
 payload TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(scope,provider,sequence)
);
CREATE TRIGGER IF NOT EXISTS catalog_inbox_immutable_v1 BEFORE UPDATE OF payload ON catalog_event_inbox
WHEN OLD.payload IS NOT NEW.payload BEGIN
 SELECT RAISE(ABORT,'Conflicting catalogue replay');
END;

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

-- Durable scheduler state, scoped per partner and environment.
CREATE TABLE IF NOT EXISTS booking_event_sync_state (
 scope TEXT NOT NULL, provider TEXT NOT NULL,
 failures INTEGER NOT NULL DEFAULT 0, next_attempt_ms INTEGER NOT NULL DEFAULT 0,
 lease_id TEXT, last_attempt_ms INTEGER, last_success_ms INTEGER,
 sync_state TEXT NOT NULL DEFAULT 'lagging' CHECK(sync_state IN ('current','lagging','failed')),
 PRIMARY KEY(scope,provider)
);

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

CREATE TABLE IF NOT EXISTS rental_origin_cancellations (
 booking_id TEXT NOT NULL,item_id TEXT NOT NULL,
 cancel_key TEXT NOT NULL UNIQUE,reference TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('requested','pending_confirmation','done','rejected','manual_required')),
 armed INTEGER NOT NULL DEFAULT 0,owner TEXT,lease_until INTEGER NOT NULL DEFAULT 0,
 refund_amount INTEGER CHECK(refund_amount IS NULL OR refund_amount>=0),payment_state TEXT,error_code TEXT,
 PRIMARY KEY(booking_id,item_id),FOREIGN KEY(booking_id,item_id) REFERENCES rental_origin_items(booking_id,item_id)
);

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

CREATE TABLE IF NOT EXISTS rental_origin_recovery (
 booking_id TEXT PRIMARY KEY REFERENCES rental_origin_orders(booking_id),
 started_ms INTEGER NOT NULL, deadline_ms INTEGER NOT NULL, next_attempt_ms INTEGER NOT NULL,
 lease_id TEXT, lease_until_ms INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','done','manual_required'))
);
CREATE INDEX IF NOT EXISTS rental_origin_recovery_due ON rental_origin_recovery(state,next_attempt_ms);
CREATE TRIGGER IF NOT EXISTS rental_origin_recovery_start_v1 AFTER UPDATE OF payment_state ON rental_origin_orders
WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid' BEGIN
 INSERT INTO rental_origin_recovery(booking_id,started_ms,deadline_ms,next_attempt_ms)
 VALUES(NEW.booking_id,NEW.updated_ms,NEW.updated_ms+1800000,NEW.updated_ms+120000) ON CONFLICT(booking_id) DO NOTHING;
END;

-- Preserve original unpaid wire state without rewriting historical replay.
CREATE TABLE IF NOT EXISTS interop_cancel_wire (
 hold_id TEXT PRIMARY KEY REFERENCES interop_cancellations(hold_id),
 payment_state TEXT NOT NULL CHECK(payment_state='unpaid')
);
CREATE TRIGGER IF NOT EXISTS interop_cancel_wire_v1 AFTER INSERT ON interop_cancellations
WHEN NEW.payment_state='not_applicable' BEGIN
 INSERT INTO interop_cancel_wire(hold_id,payment_state) VALUES(NEW.hold_id,'unpaid');
END;

CREATE TABLE IF NOT EXISTS interop_log (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, correlation_id TEXT, trace_id TEXT, event_id TEXT,
 transaction_id TEXT, request_id TEXT, source TEXT NOT NULL,target TEXT NOT NULL,direction TEXT NOT NULL,
 operation TEXT NOT NULL,contract_version TEXT NOT NULL,http_status INTEGER,business_status TEXT,
 latency_ms INTEGER,retry_count INTEGER NOT NULL,error_code TEXT,before_json TEXT,after_json TEXT,
 receiver_action TEXT,created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS interop_log_correlation ON interop_log(correlation_id,seq);
CREATE INDEX IF NOT EXISTS interop_log_created ON interop_log(created_at);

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

CREATE TABLE IF NOT EXISTS rental_origin_primary_cancellations (
 booking_id TEXT PRIMARY KEY REFERENCES rental_origin_orders(booking_id), reference TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('requested','done','manual_required')),
 refund_percent INTEGER NOT NULL CHECK(refund_percent BETWEEN 0 AND 100),
 refund_amount INTEGER CHECK(refund_amount IS NULL OR refund_amount>=0),payment_state TEXT,error_code TEXT
);
DROP TRIGGER IF EXISTS rental_origin_primary_cancel_v1;
CREATE TRIGGER IF NOT EXISTS rental_origin_primary_cancel_v2 BEFORE UPDATE OF state ON rental_origin_primary_cancellations
WHEN OLD.state<>'done' AND NEW.state='done' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_origin_orders o ON o.booking_id=b.booking_id
 JOIN rental_booking_options p ON p.booking_id=b.booking_id
 WHERE b.booking_id=NEW.booking_id AND b.status IN ('recorded','contacted','confirmed') AND b.start_date>date('now','+7 hours')
 AND b.total_price=o.rental_total AND o.payment_state='paid' AND o.state IN ('CONFIRMED','PARTIAL') AND o.owner IS NULL
 AND p.payment_status='paid' AND p.paid_at IS NOT NULL AND p.paid_by='origin:'||o.reference
 AND NEW.refund_amount=o.rental_total*NEW.refund_percent/100)
 OR EXISTS(SELECT 1 FROM rental_origin_items i LEFT JOIN rental_origin_cancellations c ON c.booking_id=i.booking_id AND c.item_id=i.item_id
 WHERE i.booking_id=NEW.booking_id AND NOT ((i.state='CONFIRMED' AND c.state IS 'done') OR (i.state='CONFIRM_FAILED' AND EXISTS(SELECT 1 FROM rental_origin_refunds f WHERE f.booking_id=i.booking_id AND f.item_id=i.item_id AND f.amount=json_extract(i.offer_json,'$.total_price')))))
 THEN RAISE(ABORT,'Primary cancellation prerequisites changed') END;
 UPDATE rental_bookings SET status='cancelled' WHERE booking_id=NEW.booking_id;
END;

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
