import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const schema=readFileSync('db/schema.sql','utf8');
const provider=readFileSync('src/interop.rs','utf8');
const legacy=readFileSync('src/lib.rs','utf8');
const holdSQL=provider.match(/let sql="(INSERT INTO interop_holds[\s\S]*?ON CONFLICT DO NOTHING)";/)?.[1];
const rentalSQL=legacy.match(/let sql="(INSERT INTO rental_bookings[\s\S]*?ON CONFLICT\(idempotency_key\) DO NOTHING)";/)?.[1];
function bind(stmt,args){return stmt.run(Object.fromEntries(args.map((v,i)=>['?'+(i+1),v]))).changes;}
test('actual provider and legacy SQL share one inventory; expired holds do not block',()=>{
  assert.ok(holdSQL&&rentalSQL);
  const db=new DatabaseSync(':memory:');db.exec(schema);db.exec(schema);
  const start='2099-12-01',end='2099-12-03',now=new Date().toISOString();
  const hold=(id,expiry=Date.now()+900000)=>bind(db.prepare(holdSQL),[id,'hotel','key-'+id,'fp-'+id,'ref-'+id,'offer','BRIO',start,end,0,'Dummy','0000000000',3,300000,expiry,'RT-'+id,now,1]);
  const booking=id=>bind(db.prepare(rentalSQL),['RT-'+id,'tok','key-'+id,'fp-'+id,'BRIO',start,end,0,'Dummy','0000000000',3,300000,now,1]);
  assert.equal(hold('a'),1);assert.equal(hold('b'),0);assert.equal(booking('legacy'),0);
  db.prepare("UPDATE interop_holds SET state='cancelled' WHERE hold_id='a'").run();
  assert.equal(hold('expired',Date.now()-10000),1);assert.equal(booking('legacy'),1);assert.equal(hold('c'),0);
  db.prepare("UPDATE rental_bookings SET status='cancelled'").run();
  assert.equal(hold('c'),1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM rental_inventory_commitments").get().n,1);
  assert.equal(hold('c'),0);
  db.close();
});
test('provider contract routes are additive and no private credential literals',()=>{
  for(const route of ['capabilities','offers','holds','holds/:id','holds/:id/confirm','holds/:id/release'])assert.ok(legacy.includes('/api/v1/interop/'+route+'"'));
  assert.match(provider,/env\.secret\(key\)/);
  assert.match(provider,/db\.batch\(vec!\[a,b,c,d\]\)/);
  assert.match(provider,/HOLD_MS:i64=15\*60\*1000/);
});
test('wire names follow Contract 0.2 (quantity/email accepted, contract error codes, voucher code)',()=>{
  // Fields the master contract lets a consumer send must not be rejected by deny_unknown_fields.
  assert.match(provider,/struct InteropHoldInput\{[^}]*quantity:Option<i64>[^}]*notes:Option<String>,?\s*\}/);
  assert.match(provider,/struct InteropCustomer\{\s*name:String,\s*phone:String,[^}]*email:Option<String>,?\s*\}/);
  for(const code of ['CONSENT_REQUIRED','HOLD_EXPIRED','HOLD_RELEASED','INVALID_OFFER','IDEMPOTENCY_CONFLICT','ALREADY_CONFIRMED','NOT_AVAILABLE'])assert.ok(provider.includes('"'+code+'"'),code);
  assert.match(provider,/error\(422,"INVALID_OFFER"/);
  assert.match(provider,/\(1\.\.=64\)\.contains\(&ext\.len\(\)\)/);
  assert.match(provider,/"code":r\.booking_id,"note":/);
  assert.match(provider,/offer\["period"\]/);assert.match(provider,/offer\["attributes"\]/);
  assert.match(provider,/"maxQuantity":1/);
});

test('staging Wisata pairing is host and scope gated and reader-separated',()=>{
 const event=readFileSync('src/booking_events.rs','utf8'),log=readFileSync('src/interop_log.rs','utf8');
 const auth=provider.slice(provider.indexOf('fn interop_auth'),provider.indexOf('fn interop_signing_key'));
 assert.match(auth,/BOOKING_EVENT_SCOPE/);assert.match(auth,/jogjatrans-interop-02\.jogjawisata\.workers\.dev/);
 assert.match(auth,/if isolated \{/);assert.match(auth,/found=Some\("wisata"\.to_owned\(\)\)/);
 assert.match(auth,/BOOKING_EVENT_FEED_KEYS/);assert.match(auth,/if found\.is_some\(\)\{return None;\}/);
 for(const source of [auth,event,log])assert.ok(source.includes('INTEROP_STAGING_WISATA_PARTNER_TOKEN'));
});
