import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const rust=readFileSync('src/lib.rs','utf8');
const extras=readFileSync('src/rental_extras.rs','utf8');
const js=readFileSync('web/v2.js','utf8');
const schema=readFileSync('db/schema.sql','utf8');
const openapi=JSON.parse(readFileSync('web/openapi.json','utf8'));

test('short private access code keeps full UUID v4 randomness and legacy tokens',()=>{
  assert.match(rust,/let id=Uuid::new_v4\(\)/);
  assert.match(rust,/let bytes=id\.as_bytes\(\)/);
  assert.match(rust,/token=String::with_capacity\(22\)/);
  assert.match(rust,/bytes\.chunks\(3\)/);
  assert.match(rust,/token\.push\(chars/);
  assert.doesNotMatch(rust,/gen_token\(\).*\[\.\.1[02468]\]/);
  assert.match(rust,/X-Booking-Token/);
});
test('the original rental schema remains intact with an additive options table',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(schema);
  const old=db.prepare("PRAGMA table_info(rental_bookings)").all().map(x=>x.name);
  assert.ok(old.includes('booking_id')&&old.includes('request_fingerprint'));
  const cols=db.prepare("PRAGMA table_info(rental_booking_options)").all().map(x=>x.name);
  for(const c of ['booking_id','payment_method','payment_status','paid_at','paid_by','addon_region','addon_hotel_id','addon_wisata']){
    assert.ok(cols.includes(c),c);
  }
  db.exec(schema);
  db.close();
});
test('rentals can persist payment choices without partner booking or fake paid status',()=>{
  assert.match(rust,/ensure_rental_payment\(&db,&row\.booking_id,payment_method\)/);
  assert.match(rust,/rental_booking_public\(&db,&row,true\)/);
  assert.match(extras,/rental_save_options/);
  assert.match(extras,/X-Booking-Token/);
  assert.match(extras,/HOTEL_API_BASE_URL/);
  assert.match(extras,/WISATA_API_BASE_URL/);
  assert.match(extras,/payment_status='unpaid'/);
  assert.doesNotMatch(extras,/payment_status='paid'.*INSERT INTO/);
  assert.match(extras,/staff_authorized\(&db,&token\)/);
  assert.match(extras,/status='confirmed'/);
  assert.match(extras,/paid_by/);
  assert.match(rust,/\/api\/v1\/rentals\/bookings\/:id\/options/);
  assert.match(rust,/\/api\/v1\/staff\/bookings\/:id\/payment/);
});
test('post-booking add-ons are selectable and saved to the authenticated booking',()=>{
  assert.match(js,/const button=document\.createElement\('button'\)/);
  assert.match(js,/button\.textContent=picked\?'Hapus':'Tambah'/);
  assert.match(js,/selectedWisata\.length>=3/);
  assert.match(js,/id="partnerOfferSave"/);
  assert.match(js,/id="partnerOfferSelected"/);
  assert.match(js,/\/api\/v1\/rentals\/bookings\/'\+encodeURIComponent\(bookingId\)\+'\/options'/);
  assert.match(js,/headers:\{'X-Booking-Token':accessToken\}/);
  assert.match(js,/\$\$\('\[data-copy\]',root\)\.forEach/);
  assert.doesNotMatch(js,/(?<!\$)\$\('\[data-copy\]',root\)\.forEach/);
  assert.match(js,/paymentMethod:values\.paymentMethod/);
  assert.match(js,/data-mark-paid/);
});
test('API docs cover manual payments and add-on persistence',()=>{
  assert.ok(openapi.paths['/api/v1/rentals/bookings/{id}/options']);
  assert.ok(openapi.paths['/api/v1/staff/bookings/{id}/payment']);
  assert.deepEqual(openapi.paths['/api/v1/rentals/bookings'].post.requestBody.content['application/json'].schema.properties.paymentMethod.enum,
    ['cash_on_pickup','transfer_on_pickup','qris_on_pickup']);
});
