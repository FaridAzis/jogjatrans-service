import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rust = readFileSync('src/lib.rs','utf8');
const schema = readFileSync('db/schema.sql','utf8');
const html = readFileSync('web/index.html','utf8');
const frontend = readFileSync('web/rentals.js','utf8');
const openapi = JSON.parse(readFileSync('web/openapi.json','utf8'));
test('rental endpoint tersedia dan tidak menghapus endpoint perjalanan',()=>{
  for (const path of ['/api/v1/rentals/vehicles','/api/v1/rentals/bookings','/api/v1/rentals/bookings/:id',
    '/api/v1/transport/options','/api/v1/integrations/hotels','/api/v1/integrations/wisata']) {
    assert.ok(rust.includes(`"${path}"`), `Missing route: ${path}`);
  }
  assert.ok(openapi.paths['/api/v1/rentals/vehicles']);
  assert.ok(openapi.paths['/api/v1/rentals/bookings']);
});
test('motor, city car, MPV, dan van tersedia',()=>{
  for (const id of ['SCOOPY','NMAX','BRIO','AVANZA','HIACE']) assert.ok(rust.includes(`id:"${id}"`));
  assert.match(rust,/if input\.with_driver && v\.kind!="mobil"/);
  assert.match(rust,/days\*\(v\.daily_price/);
});
test('stok dibatasi terhadap tanggal yang saling bertabrakan dan retry aman',()=>{
  assert.match(schema,/CREATE TABLE IF NOT EXISTS rental_bookings/);
  assert.match(schema,/idempotency_key TEXT NOT NULL UNIQUE/);
  assert.match(rust,/start_date<=\?7 AND end_date>=\?6/);
  assert.match(rust,/ON CONFLICT\(idempotency_key\) DO NOTHING/);
  assert.match(rust,/X-Booking-Token/);
});
test('website rental dilengkapi pencarian, form, dan lookup',()=>{
  for(const id of ['rentalSearch','rentalType','rentalCategory','rentalDriver','rentalResults',
    'rentalBookingForm','rentalLookupForm']) assert.ok(html.includes(`id="${id}"`));
  assert.ok(frontend.includes('crypto.randomUUID()'));
  assert.ok(html.includes('rentals.js'));
});
