import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
test('rental booking outbox records committed changes only and contains no PII',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(readFileSync('db/schema.sql','utf8'));
 db.exec(readFileSync('db/schema.sql','utf8'));
 const insert=()=>db.prepare("INSERT INTO rental_bookings(booking_id,access_token,idempotency_key,request_fingerprint,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run('PRIVATE-ID','PRIVATE-TOKEN','PRIVATE-KEY','PRIVATE-FINGERPRINT','MOTOR-QA','2027-01-01','2027-01-02',0,'Private name','081234567890',2,100000,'2026-11-29');
 const events=()=>db.prepare('SELECT * FROM booking_event_outbox ORDER BY sequence').all();
 db.exec('BEGIN');insert();db.exec('ROLLBACK');assert.equal(events().length,0);
 insert();db.exec("INSERT INTO rental_booking_options(booking_id,updated_at) VALUES('PRIVATE-ID','2026-11-29')");
 db.exec("UPDATE rental_booking_options SET payment_status='paid' WHERE booking_id='PRIVATE-ID'");
 db.exec("UPDATE rental_booking_options SET payment_status='paid' WHERE booking_id='PRIVATE-ID'");
 db.exec("UPDATE rental_bookings SET status='cancelled' WHERE booking_id='PRIVATE-ID'");
 assert.equal(events().length,3);
 assert.deepEqual(events().map(x=>x.payment_state),['unpaid','paid','paid']);
 assert.equal(events()[2].status,'cancelled');assert.equal(events()[0].quantity,1);
 for(const s of ['PRIVATE-ID','PRIVATE-TOKEN','PRIVATE-KEY','PRIVATE-FINGERPRINT','Private name','081234567890'])assert.ok(!JSON.stringify(events()).includes(s));
 }finally{db.close();}
});

test('mutable stock override catalogue events are transactional and independent',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync('db/schema.sql','utf8'));
  db.exec(readFileSync('db/catalog-events.sql','utf8'));
  const rows=()=>db.prepare('SELECT * FROM catalog_event_outbox ORDER BY sequence').all();
  db.exec("BEGIN; INSERT INTO rental_stock_overrides VALUES('MOTOR-QA',2,'qa'); ROLLBACK;");
  assert.equal(rows().length,0);
  db.exec("INSERT INTO rental_stock_overrides VALUES('MOTOR-QA',2,'qa');");
  db.exec("UPDATE rental_stock_overrides SET stock=3 WHERE vehicle_id='MOTOR-QA';");
  db.exec("UPDATE rental_stock_overrides SET updated_at='later' WHERE vehicle_id='MOTOR-QA';");
  db.exec("DELETE FROM rental_stock_overrides WHERE vehicle_id='MOTOR-QA';");
  assert.deepEqual(rows().map(r=>[r.event_type,r.resource_id,r.price_changed,r.capacity_changed]),
    Array.from({length:3},()=>['catalog.changed','MOTOR-QA',0,1]));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM booking_event_outbox').get().n,0);
 }finally{db.close();}
});

test('booking inbox rejects conflicting immutable event and rolls back whole page',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync('db/schema.sql','utf8'));
  const source=readFileSync('src/booking_events.rs','utf8');
  const conflict=source.match(/let conflict="(DO UPDATE SET payload=CASE[^"]+)";/)?.[1];
  assert.ok(conflict,'runtime must use atomic conflict guard');
  const insert=db.prepare('INSERT INTO booking_event_inbox(scope,provider,sequence,payload) VALUES(?,?,?,?) ON CONFLICT(scope,provider,sequence) '+conflict);
  const put=(seq,payload)=>insert.run('staging','hotel',seq,payload);
  put(2,'{"status":"reserved"}');
  put(2,'{"status":"reserved"}');
  db.exec('BEGIN');
  try{put(1,'{"status":"awaiting_payment"}');assert.throws(()=>put(2,'{"status":"cancelled"}'));db.exec('ROLLBACK');}
  catch(e){db.exec('ROLLBACK');throw e;}
  assert.equal(db.prepare('SELECT COUNT(*) n FROM booking_event_inbox').get().n,1);
  assert.equal(db.prepare('SELECT payload FROM booking_event_inbox').get().payload,'{"status":"reserved"}');
 }finally{db.close();}
});

test('scheduler lease is scoped, durable, and excludes simultaneous pulls',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync('db/schema.sql','utf8'));
  const source=readFileSync('src/booking_events.rs','utf8');
  const sql=source.match(/db.prepare\("(INSERT INTO booking_event_sync_state[\s\S]+?RETURNING failures)"\)/)?.[1];
  assert.ok(sql);
  const claim=db.prepare(sql);
  assert.equal(claim.get('staging','hotel','lease-a',1000,121000).failures,0);
  assert.equal(claim.get('staging','hotel','lease-b',1001,121001),undefined);
  assert.equal(claim.get('production','hotel','lease-c',1001,121001).failures,0);
  assert.equal(claim.get('staging','hotel','lease-d',121000,241000).failures,0);
  assert.equal(db.prepare("SELECT lease_id FROM booking_event_sync_state WHERE scope='staging'").get().lease_id,'lease-d');
 }finally{db.close();}
});

test('canonical hold journal distinguishes release, expiry, confirm and partial refund atomically',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(readFileSync('db/schema.sql','utf8'));
 
 const hold=(id)=>db.prepare("INSERT INTO interop_holds(hold_id,partner_id,idempotency_key,request_fingerprint,external_ref,offer_id,vehicle_id,start_date,end_date,with_driver,rental_days,total_price,expires_at_ms,booking_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,0,1,100,9999999999999,?,'2026-11-30','2026-11-30')").run(id,'hotel',id,'fp',id,'offer','MOTOR-QA','2027-01-01','2027-01-01',id+'-booking');
 const cancel=()=>db.prepare("INSERT INTO interop_cancellations(partner_id,idem_key,hold_id,fingerprint,refund_amount,payment_state,created_at) VALUES('hotel','cancel','confirm','fp',50,'partially_refunded','2026-11-30')").run();
 const events=()=>db.prepare('SELECT status,previous_status,payment_state FROM canonical_booking_event_outbox ORDER BY sequence').all().map(x=>[x.status,x.previous_status,x.payment_state]);
 db.exec('BEGIN');hold('rolled-back');db.exec('ROLLBACK');assert.deepEqual(events(),[]);
 for(const id of ['release','expire','confirm'])hold(id);
 const update=db.prepare('UPDATE interop_holds SET state=? WHERE hold_id=?');
 update.run('cancelled','release');update.run('expired','expire');update.run('reserved','confirm');update.run('reserved','confirm');
 db.exec('BEGIN');cancel();db.exec('ROLLBACK');assert.equal(events().length,6);
 cancel();update.run('cancelled','confirm');
 assert.deepEqual(events(),[
 ['awaiting_payment',null,'unpaid'],['awaiting_payment',null,'unpaid'],['awaiting_payment',null,'unpaid'],
 ['released','awaiting_payment','unpaid'],['expired','awaiting_payment','unpaid'],['reserved','awaiting_payment','unpaid'],
 ['cancelled','reserved','partially_refunded']]);
 }finally{db.close();}
});
