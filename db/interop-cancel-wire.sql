-- Preserve original unpaid wire state without rewriting historical replay.
CREATE TABLE IF NOT EXISTS interop_cancel_wire (
 hold_id TEXT PRIMARY KEY REFERENCES interop_cancellations(hold_id),
 payment_state TEXT NOT NULL CHECK(payment_state='unpaid')
);
CREATE TRIGGER IF NOT EXISTS interop_cancel_wire_v1 AFTER INSERT ON interop_cancellations
WHEN NEW.payment_state='not_applicable' BEGIN
 INSERT INTO interop_cancel_wire(hold_id,payment_state) VALUES(NEW.hold_id,'unpaid');
END;
