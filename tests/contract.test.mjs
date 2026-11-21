import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync('src/lib.rs', 'utf8');
const schema = readFileSync('db/schema.sql', 'utf8');
const page = readFileSync('web/index.html', 'utf8');
const js = readFileSync('web/app.js', 'utf8');
test('endpoint parity dengan Go MVP', () => {
  for(const route of ['/health','/api/v1/regions','/api/v1/transport/options','/api/v1/transport/options/:id','/api/v1/transport/bookings','/api/v1/transport/bookings/:id','/api/v1/integrations/hotels','/api/v1/integrations/wisata']){
    assert.ok(source.includes(`"${route}"`), `missing route ${route}`);
  }
});
test('database reservasi bertahan dan terlindungi idempotency',()=>{
  assert.match(schema,/idempotency_key TEXT NOT NULL UNIQUE/);
  assert.match(schema,/access_token TEXT NOT NULL/);
  assert.match(schema,/CREATE INDEX IF NOT EXISTS/);
  assert.match(source,/ON CONFLICT\(idempotency_key\) DO NOTHING/);
});
test('tampilan mempertahankan interop dan status demo',()=>{
  for(const id of ['hotelRegion','partnerHotel','wisataRegion','partnerWisata','usePartnerRoute','booking','bookingLookup']) {
    assert.ok(page.includes(`id="${id}"`));
  }
  assert.ok(page.includes('Backend: Rust'));
  assert.ok(js.includes('/api/v1/integrations/hotels'));
  assert.ok(js.includes('/api/v1/integrations/wisata'));
  assert.ok(js.includes('/api/v1/transport/bookings'));
});
