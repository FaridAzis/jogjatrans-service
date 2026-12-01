import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const rust=readFileSync('src/origin_checkout.rs','utf8');
const sql=n=>{const s=rust.split('const '+n+':&str=r#"')[1]?.split('"#;')[0];assert.ok(s,n);return s;};
function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const p of ['schema.sql','phase2-addon-journal.sql','origin-cancellations.sql','origin-primary-cancellations.sql','origin-recovery.sql','origin-review.sql','origin-atomic-payment.sql'])db.exec(readFileSync('db/'+p,'utf8'));
 db.exec("INSERT INTO rental_bookings VALUES('RT-TEST00001','token-1','key-1','fp','BRIO','2099-01-01','2099-01-02',0,'fixture','08000000000',2,100,'recorded','2026-01-01'); INSERT INTO rental_booking_options(booking_id,payment_method,updated_at) VALUES('RT-TEST00001','qris_on_pickup','2026-01-01'); INSERT INTO rental_origin_orders VALUES('RT-TEST00001','fp','PAY-TRN-TEST','qris_on_pickup',100,150,'REVIEW_REQUIRED','unpaid',NULL,1); INSERT INTO rental_origin_items(booking_id,item_id,offer_json,state) VALUES('RT-TEST00001','item','{}','HOLD_FAILED');");
 return db;
}
const id='RT-TEST00001';
function abandon(db,token='token-1'){
 db.exec('BEGIN IMMEDIATE');
 try{db.prepare(sql('UNPAID_CANCEL_ORDER_SQL')).run({'?1':id,'?2':token,'?3':2});db.prepare(sql('UNPAID_CANCEL_BOOKING_SQL')).run({'?1':id,'?2':token});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
}
function state(db){return db.prepare('SELECT o.state,b.status,p.payment_status,p.paid_at,p.paid_by FROM rental_origin_orders o JOIN rental_bookings b USING(booking_id) JOIN rental_booking_options p USING(booking_id)').get();}
test('actual SQL abandons unpaid order atomically, preserves journal, releases inventory, idempotent',()=>{
 const db=fixture();assert.equal(db.prepare('SELECT COUNT(*) n FROM rental_inventory_commitments').get().n,1);
 assert.ok(db.prepare(sql('UNPAID_CANCEL_ELIGIBLE_SQL')).get({'?1':id,'?2':'token-1'}));
 abandon(db);abandon(db);const s=state(db);assert.equal(s.state,'CANCELLED');assert.equal(s.status,'cancelled');assert.equal(s.payment_status,'unpaid');assert.equal(s.paid_at,null);assert.equal(db.prepare('SELECT COUNT(*) n FROM rental_origin_items').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM rental_origin_primary_cancellations').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM rental_inventory_commitments').get().n,0);db.close();
});
for(const [name,mutation,token] of [
 ['wrong owner','', 'wrong-token'],
 ['unknown hold',"UPDATE rental_origin_items SET state='HOLD_UNKNOWN'"],
 ['known held',"UPDATE rental_origin_items SET state='HELD',hold_id='LH-test'"],
 ['active owner',"UPDATE rental_origin_orders SET owner='in-flight'"],
 ['failed with hold',"UPDATE rental_origin_items SET hold_id='LH-test'"],
 ['release lacks proof',"UPDATE rental_origin_items SET state='RELEASED'"],
 ['recorded payment',"UPDATE rental_booking_options SET payment_status='paid'"],
 ['voucher exists',"UPDATE rental_origin_items SET voucher_code='proof'"]
]){
 test('reject '+name,()=>{const db=fixture();if(mutation)db.exec(mutation);abandon(db,token??'token-1');const s=state(db);assert.equal(s.state,'REVIEW_REQUIRED');assert.equal(s.status,'recorded');db.close();});
}
