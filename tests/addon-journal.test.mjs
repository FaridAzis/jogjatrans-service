import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const schema=readFileSync(new URL('../db/phase2-addon-journal.sql',import.meta.url),'utf8');
function fixture(db) {
  db.exec("CREATE TABLE IF NOT EXISTS rental_bookings (booking_id TEXT PRIMARY KEY,access_token TEXT NOT NULL,status TEXT NOT NULL); INSERT OR IGNORE INTO rental_bookings VALUES ('RT-fixture','fixture-token','confirmed');");
  db.exec(schema);
}
function insert(db,provider='hotel',offer='offer-1',ref='JT-fixture',key='hold-key-hotel'){
  return db.prepare("INSERT INTO rental_addon_orders (booking_id,provider,external_ref,request_hash,offer_json,hold_key,updated_at) VALUES ('RT-fixture',?,?,?,?,?,'fixture') ON CONFLICT DO NOTHING").run(provider,ref,'a'.repeat(64),offer,key);
}
const state=db=>db.prepare("SELECT * FROM rental_addon_orders WHERE booking_id='RT-fixture' AND provider='hotel'").get();
const change=(db,expected,next,hold,voucher=null)=>db.prepare("UPDATE rental_addon_orders SET state=?,hold_id=?,voucher_code=?,revision=revision+1 WHERE booking_id='RT-fixture' AND provider='hotel' AND revision=?").run(next,hold,voucher,expected);

test('durable journal keeps one order per provider and one common external reference',()=>{
  const folder=mkdtempSync(join(tmpdir(),'addon-journal-'));const path=join(folder,'db.sqlite');
  let db=new DatabaseSync(path);
  try{
    fixture(db);
    assert.equal(insert(db).changes,1);
    assert.equal(insert(db,'hotel','another-offer').changes,0);
    assert.equal(state(db).offer_json,'offer-1');
    assert.equal(insert(db,'wisata','ticket-offer','JT-fixture','hold-key-wisata').changes,1);
    assert.equal(db.prepare('SELECT COUNT(DISTINCT external_ref) AS n FROM rental_addon_orders').get().n,1);
    assert.equal(change(db,0,'held','provider-hold').changes,1);
    db.close();
    db=new DatabaseSync(path);
    assert.equal(state(db).hold_id,'provider-hold');
    assert.equal(state(db).state,'held');
    assert.equal(state(db).revision,1);
  }finally{db.close();rmSync(folder,{recursive:true,force:true});}
});
test('CAS prevents concurrent confirm and release and protects reserved voucher',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    fixture(db);insert(db);change(db,0,'held','provider-hold');
    assert.equal(change(db,1,'confirming','provider-hold').changes,1);
    assert.equal(change(db,1,'releasing','provider-hold').changes,0);
    assert.throws(()=>change(db,2,'releasing','provider-hold'));
    assert.throws(()=>change(db,2,'reserved','provider-hold'));
    assert.equal(change(db,2,'reserved','provider-hold','voucher-1').changes,1);
    assert.throws(()=>change(db,3,'cancelled','provider-hold'));
    assert.throws(()=>db.prepare("UPDATE rental_addon_orders SET hold_id='other',revision=revision+1").run());
    assert.equal(state(db).voucher_code,'voucher-1');
  }finally{db.close();}
});
test('release intent cannot become confirm intent, and expiry is terminal',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    fixture(db);insert(db);change(db,0,'held','hold-1');
    assert.equal(change(db,1,'releasing','hold-1').changes,1);
    assert.throws(()=>change(db,2,'confirming','hold-1'));
    assert.equal(change(db,2,'expired','hold-1').changes,1);
    assert.throws(()=>change(db,3,'held','hold-1'));
  }finally{db.close();}
});

test('origin refund ledger rejects noneligible lines, wrong amount and duplicate credit',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec("CREATE TABLE rental_origin_orders(booking_id TEXT PRIMARY KEY,payment_state TEXT,state TEXT,owner TEXT); CREATE TABLE rental_origin_items(booking_id TEXT,item_id TEXT,state TEXT,hold_id TEXT,offer_json TEXT,PRIMARY KEY(booking_id,item_id));");
  const migration=readFileSync(new URL('../db/origin-refunds.sql',import.meta.url),'utf8');
  db.exec(migration);db.exec(migration);
  db.prepare('INSERT INTO rental_origin_orders VALUES(?,?,?,?)').run('RT-QA','paid','PARTIAL',null);
  const item=db.prepare('INSERT INTO rental_origin_items VALUES(?,?,?,?,?)');
  item.run('RT-QA','failed','CONFIRM_FAILED','H-FAILED',JSON.stringify({total_price:40000}));
  item.run('RT-QA','confirmed','CONFIRMED','H-CONFIRMED',JSON.stringify({total_price:70000}));
  item.run('RT-QA','unknown','CONFIRM_UNKNOWN','H-UNKNOWN',JSON.stringify({total_price:50000}));
  const insert=db.prepare('INSERT INTO rental_origin_refunds(booking_id,item_id,amount,reference) VALUES(?,?,?,?)');
  assert.throws(()=>insert.run('RT-QA','failed',40000,'REF-1'));
  db.prepare("UPDATE rental_origin_orders SET state='REFUND_VERIFYING',owner='QA'").run();
  assert.throws(()=>insert.run('RT-QA','failed',40001,'REF-1'));
  assert.throws(()=>insert.run('RT-QA','confirmed',70000,'REF-2'));
  assert.throws(()=>insert.run('RT-QA','unknown',50000,'REF-3'));
  assert.equal(insert.run('RT-QA','failed',40000,'REF-1').changes,1);
  assert.throws(()=>insert.run('RT-QA','failed',40000,'REF-4'));
  assert.equal(db.prepare('SELECT SUM(amount) AS n FROM rental_origin_refunds').get().n,40000);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rental_origin_refunds').get().n,1);
  assert.equal(db.prepare("SELECT state FROM rental_origin_items WHERE item_id='confirmed'").get().state,'CONFIRMED');
 }finally{db.close();}
});
