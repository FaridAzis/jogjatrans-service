import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync('db/schema.sql', 'utf8');

test('Rental: stok, bentrok tanggal, dan idempotency', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);

  const sql = `INSERT INTO rental_bookings
    (booking_id,access_token,idempotency_key,request_fingerprint,
     vehicle_id,start_date,end_date,with_driver,customer_name,
     customer_phone,rental_days,total_price,status,created_at)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,
           'recorded',?13
    WHERE (
      SELECT COUNT(*) FROM rental_bookings
      WHERE vehicle_id=?5 AND status='recorded'
        AND start_date<=?7 AND end_date>=?6
    ) < ?14
    ON CONFLICT(idempotency_key) DO NOTHING`;

  const stmt = db.prepare(sql);
  const book = (id, start, end, stock=2) => {
    const values = [
      `RT-${id}`, 'test-token', `test-key-${id}`, `test-fp-${id}`,
      'BRIO', start, end, 0, 'Penguji', '081234567890',
      2, 600000, '2026-11-21T00:00:00Z', stock
    ];
    return stmt.run(Object.fromEntries(
      values.map((v,i) => [`?${i+1}`,v])
    )).changes;
  };

  assert.equal(book(1,'2026-12-01','2026-12-03'),1);
  assert.equal(book(2,'2026-12-03','2026-12-05'),1);
  assert.equal(book(3,'2026-12-02','2026-12-04'),0);
  assert.equal(book(4,'2026-12-06','2026-12-08'),1);
  assert.equal(book(1,'2026-12-01','2026-12-03'),0);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM rental_bookings').get().n,
    3
  );

  db.close();
});
