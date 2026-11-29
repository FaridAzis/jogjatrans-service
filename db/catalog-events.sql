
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
