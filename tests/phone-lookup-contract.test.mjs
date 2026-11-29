import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const rust=readFileSync('src/lib.rs','utf8');
const js=readFileSync('web/v2.js','utf8');
const css=readFileSync('web/v2.css','utf8');
const schema=readFileSync('db/schema.sql','utf8');
const api=JSON.parse(readFileSync('web/openapi.json','utf8'));

test('booking and phone status lookup is read-only and excludes sensitive fields',()=>{
  assert.match(rust,/post_async\("\/api\/v1\/rentals\/lookup"/);
  assert.match(rust,/struct RentalPhoneLookupInput/);
  assert.match(rust,/normalized_rental_phone/);
  assert.match(rust,/staff_constant_equal\(v,&phone\)/);
  assert.match(rust,/Response::from_json\(&json!\(\{[\s\S]*?"bookingId":full\["bookingId"\]/);
  const start=rust.indexOf('    // Deliberately omit customer name, contact number, private token, and write credentials.');
  assert.ok(start>0);
  const end=rust.indexOf('\n}',start);
  const reply=rust.slice(start,end);
  assert.doesNotMatch(reply,/"customerName"|"customerPhone"|"accessToken"/);
  assert.match(reply,/"paymentState":full\["paymentState"\]/);
});

test('rate-limit SQL is additive, keeps existing booking table, and counts attempts',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(schema);
  assert.ok(db.prepare("PRAGMA table_info(rental_bookings)").all().some(row=>row.name==='customer_phone'));
  const cols=db.prepare("PRAGMA table_info(rental_lookup_limits)").all().map(x=>x.name);
  assert.deepEqual(cols,['request_key','window_id','attempts']);
  db.prepare('INSERT INTO rental_lookup_limits(request_key,window_id,attempts) VALUES(?1,?2,1)').run({'?1':'test-hash','?2':100});
  db.prepare('INSERT INTO rental_lookup_limits(request_key,window_id,attempts) VALUES(?1,?2,1) ON CONFLICT(request_key,window_id) DO UPDATE SET attempts=attempts+1').run({'?1':'test-hash','?2':100});
  const row=db.prepare('SELECT attempts FROM rental_lookup_limits WHERE request_key=?1 AND window_id=?2').get({'?1':'test-hash','?2':100});
  assert.equal(row.attempts,2);
  db.exec(schema);
  db.close();
  assert.match(rust,/if count>15/);
  assert.match(rust,/CF-Connecting-IP/);
});

test('rental UI requires booking and phone while retaining old transport lookup',()=>{
  assert.match(js,/id="lookupPhoneField"/);
  assert.match(js,/id="lookupLegacyField" hidden/);
  assert.match(js,/api\('\/api\/v1\/rentals\/lookup',\{method:'POST'/);
  assert.match(js,/customerPhone:proof/);
  assert.match(js,/headers:\{'X-Booking-Token':accessToken\}/);
  assert.match(css,/#lookupPhoneField\[hidden\]/);
  assert.doesNotMatch(js,/id="resultToken"/);
  assert.match(js,/loadPostRentalOffers\(root,result\.bookingId,result\.accessToken,result\.paymentMethod,result\.startDate,result\.endDate\)/);
  assert.match(js,/Kode booking/);
});

test('OpenAPI documents phone status read-only and legacy token endpoint',()=>{
  const op=api.paths['/api/v1/rentals/lookup'].post;
  assert.deepEqual(op.requestBody.content['application/json'].schema.required,['bookingId','customerPhone']);
  assert.ok(op.responses['429']);
  assert.ok(api.paths['/api/v1/rentals/bookings/{id}'].get);
  assert.ok(api.paths['/api/v1/rentals/bookings/{id}/options'].post);
});
