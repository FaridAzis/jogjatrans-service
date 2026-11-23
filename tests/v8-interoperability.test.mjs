import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const rust=readFileSync('src/lib.rs','utf8');
const start=js.indexOf('  // PARTNER_OFFERS_V10');
const end=js.indexOf('\n  function login(){',start);
const offers=js.slice(start,end);

test('partner offers preserve REST API integration and Rust backend',()=>{
  assert.ok(start>0&&end>start);
  assert.match(offers,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(offers,/\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(rust,/async fn live_hotels/);
  assert.match(rust,/async fn live_wisata/);
  assert.match(rust,/async fn rental_catalog/);
});
test('no itinerary composer, booking or credentials in provider offer page',()=>{
  assert.doesNotMatch(offers,/interopCopy|selectedHotel|selectedTransport|selectedWisata/);
  assert.doesNotMatch(offers,/method:'POST'|accessToken|customerPhone|localStorage|sessionStorage/);
  assert.match(offers,/Hotel dan wisata memiliki pemesanan serta pembayaran masing-masing/);
  assert.match(offers,/href="\/mobil"/);
});
test('provider data is rendered as DOM text, not as untrusted HTML',()=>{
  assert.match(offers,/title\.textContent=String\(item\.name\)/);
  assert.match(offers,/target\.replaceChildren\(list\)/);
  assert.match(offers,/if\(mine!==sequence\)return/);
});
