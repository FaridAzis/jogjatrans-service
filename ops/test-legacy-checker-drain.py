"""Run against disposable synthetic SQLite only."""
from pathlib import Path
import sqlite3

sql=Path(__file__).with_name('legacy-checker-outstanding.sql').read_text()
db=sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE interop_holds (hold_id TEXT PRIMARY KEY, booking_id TEXT, partner_id TEXT, external_ref TEXT, state TEXT, expires_at_ms INTEGER);
CREATE TABLE rental_bookings (booking_id TEXT PRIMARY KEY, status TEXT);
CREATE TABLE rental_booking_options (booking_id TEXT PRIMARY KEY, payment_status TEXT);
""")
def check(name,state,booking,payment=None,ref='CT-fixture',expires=0,expected=0,partner='checker_a'):
    db.execute("INSERT INTO interop_holds VALUES(?,?,?,?,?,?)",(name,name,partner,ref,state,expires))
    if booking is not None: db.execute("INSERT INTO rental_bookings VALUES(?,?)",(name,booking))
    if payment is not None: db.execute("INSERT INTO rental_booking_options VALUES(?,?)",(name,payment))
    assert db.execute(sql,(1000,)).fetchone()[0]==expected,name
    db.rollback()
check('historical','reserved','cancelled')
check('unpaid','reserved','cancelled','unpaid')
check('live-booking','reserved','confirmed',expected=1)
check('missing-booking','reserved',None,expected=1)
check('paid','reserved','cancelled','paid',expected=1)
check('unknown-ref','reserved','cancelled',ref='other',expected=1)
check('active-hold','awaiting_payment',None,expires=2000,expected=1)
check('expired-hold','awaiting_payment',None,expires=500)
check('released','cancelled','cancelled')
check('released-linked-live','cancelled','recorded',expected=1)
check('other-partner','reserved','confirmed',partner='hotel')
print('PASS historical checker drain: 11 cases, no remote data')
