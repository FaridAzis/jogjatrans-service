"""Replay the deploy schema on a pre-hold synthetic SQLite database; no D1 credentials."""
from pathlib import Path
import sqlite3
from contextlib import closing

root=Path(__file__).resolve().parents[1]/'db'
schema=(root/'schema.sql').read_text()
journal=(root/'phase2-addon-journal.sql').read_text()
marker='-- Contract 0.2 draft: one vehicle per hold.'
assert schema.count(marker)==1

def objects(db):
    return set(db.execute("SELECT type,name FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite_%'"))

with closing(sqlite3.connect(':memory:')) as db, closing(sqlite3.connect(':memory:')) as fresh:
    db.execute('PRAGMA foreign_keys=ON')
    db.executescript(schema.split(marker)[0])
    db.execute("""INSERT INTO rental_bookings(booking_id,access_token,idempotency_key,request_fingerprint,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,status,created_at)
      VALUES('RT-MIGRATION-QA','fixture-only','fixture-key','fixture-fingerprint','BRIO','2030-01-03','2030-01-03',0,'Synthetic legacy','0000000000',1,100000,'confirmed','2026-01-01T00:00:00.000Z')""")
    db.execute("""INSERT INTO rental_booking_options(booking_id,payment_status,paid_at,paid_by,updated_at)
      VALUES('RT-MIGRATION-QA','paid','2026-01-01T00:00:00.000Z','fixture-staff','2026-01-01T00:00:00.000Z')""")
    db.commit()
    before=[db.execute('SELECT * FROM '+t).fetchall() for t in ('rental_bookings','rental_booking_options')]
    for repeat in range(2):
        db.executescript(schema)
        db.executescript(journal)
        assert [db.execute('SELECT * FROM '+t).fetchall() for t in ('rental_bookings','rental_booking_options')]==before
        assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
        assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
    fresh.executescript(schema)
    fresh.executescript(journal)
    assert objects(db)==objects(fresh),(objects(db)-objects(fresh),objects(fresh)-objects(db))
    assert ('trigger','rental_origin_pay_v3') in objects(db)
    assert ('trigger','rental_origin_pay_v1') not in objects(db)
    assert ('trigger','rental_origin_pay_v2') not in objects(db)
    assert ('trigger','rental_origin_primary_cancel_v2') in objects(db)
    assert ('trigger','rental_origin_primary_cancel_v1') not in objects(db)
print('PASS Transport schema and add-on journal twice; legacy paid booking, integrity and fresh schema parity')
