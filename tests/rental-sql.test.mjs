import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync('db/schema.sql', 'utf8');

test('Rental: stok, bentrok tanggal, dan idempotency', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);

  // Execute the actual reservation statement, not a simplified copy of it.
  const rust=readFileSync('src/lib.rs','utf8');
  const sql=rust.match(/let sql="(INSERT INTO rental_bookings[\s\S]*?ON CONFLICT\(idempotency_key\) DO NOTHING)";/)?.[1];
  assert.ok(sql,'Rental SQL not found');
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
  db.prepare("UPDATE rental_bookings SET status='contacted' WHERE booking_id='RT-1'").run();
  db.prepare("UPDATE rental_bookings SET status='confirmed' WHERE booking_id='RT-2'").run();
  assert.equal(book(3,'2026-12-02','2026-12-04'),0);
  assert.equal(book(4,'2026-12-06','2026-12-08'),1);
  assert.equal(book(1,'2026-12-01','2026-12-03'),0);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM rental_bookings').get().n,
    3
  );

  db.close();
});
