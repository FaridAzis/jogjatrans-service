-- Draft Phase 2 only. Apply to isolated staging after approval, not to production yet.
-- At most one order per provider per rental, with one shared cross-service reference.
-- No customer contact or raw provider response is stored.
CREATE TABLE IF NOT EXISTS rental_addon_orders (
  booking_id TEXT NOT NULL REFERENCES rental_bookings(booking_id),
  provider TEXT NOT NULL CHECK(provider IN ('hotel','wisata')),
  external_ref TEXT NOT NULL CHECK(length(external_ref) BETWEEN 1 AND 64),
  request_hash TEXT NOT NULL CHECK(length(request_hash)=64),
  offer_json TEXT NOT NULL,
  hold_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'creating'
    CHECK(state IN ('creating','held','confirming','releasing','reserved','cancelled','expired','rejected')),
  hold_id TEXT,
  voucher_code TEXT,
  payment_state TEXT,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  send_attempts INTEGER NOT NULL DEFAULT 0 CHECK(send_attempts>=0),
  lease_until_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(booking_id,provider),
  UNIQUE(provider,external_ref),
  UNIQUE(provider,hold_id),
  CHECK(state IN ('creating','rejected') OR hold_id IS NOT NULL),
  CHECK(state!='reserved' OR voucher_code IS NOT NULL)
);
-- Prevent accidental duplicate/new attempts or reversal of a terminal state.
CREATE TRIGGER IF NOT EXISTS rental_addon_order_immutable
BEFORE UPDATE ON rental_addon_orders
WHEN NEW.booking_id!=OLD.booking_id OR NEW.provider!=OLD.provider
 OR NEW.external_ref!=OLD.external_ref OR NEW.request_hash!=OLD.request_hash
 OR NEW.offer_json!=OLD.offer_json OR NEW.hold_key!=OLD.hold_key
 OR (OLD.hold_id IS NOT NULL AND NEW.hold_id IS NOT OLD.hold_id)
 OR (OLD.state IN ('reserved','cancelled','expired','rejected') AND NEW.state!=OLD.state)
 OR NEW.revision!=OLD.revision+1
 OR NOT (
   (OLD.state='creating' AND NEW.state IN ('creating','held','reserved','cancelled','expired','rejected'))
   OR (OLD.state='held' AND NEW.state IN ('held','confirming','releasing','reserved','cancelled','expired'))
   OR (OLD.state='confirming' AND NEW.state IN ('confirming','reserved','cancelled','expired'))
   OR (OLD.state='releasing' AND NEW.state IN ('releasing','reserved','cancelled','expired'))
   OR (OLD.state=NEW.state AND OLD.state IN ('reserved','cancelled','expired','rejected'))
 )
BEGIN SELECT RAISE(ABORT,'invalid add-on journal transition'); END;

-- Cache only server-validated signed provider offers. Contact data is not included.
CREATE TABLE IF NOT EXISTS rental_addon_offers (
  booking_id TEXT NOT NULL REFERENCES rental_bookings(booking_id),
  provider TEXT NOT NULL CHECK(provider IN ('hotel','wisata')),
  offer_key TEXT NOT NULL CHECK(length(offer_key)=64),
  offer_json TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  PRIMARY KEY(booking_id,provider,offer_key)
);
CREATE INDEX IF NOT EXISTS idx_rental_addon_offers_expiry ON rental_addon_offers(expires_at_ms);
