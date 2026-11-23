import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const html=readFileSync('web/v2.html','utf8');
const css=readFileSync('web/v2.css','utf8');
const begin=js.indexOf('  // PARTNER_OFFERS_V10');
const end=js.indexOf('\n  function login(){',begin);
const offers=js.slice(begin,end);

test('Transport rental is primary and bundling belongs to Itinerary',()=>{
  assert.ok(begin>0&&end>begin);
  assert.match(offers,/Temukan hotel dan tempat wisata/);
  assert.match(offers,/Hotel dan wisata memiliki pemesanan serta pembayaran masing-masing/);
  assert.doesNotMatch(offers,/Salin pilihan layanan|Pilih kendaraan perjalanan|data-interop-tab/);
  assert.doesNotMatch(html,/data-nav="layanan"/);
  assert.match(html,/data-nav="mobil"/);
});
test('Hotel and Wisata read real provider APIs with independently handled failures',()=>{
  assert.match(offers,/loadHotelWithRecovery\('/);
  assert.match(offers,/api\('\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(offers,/Promise\.allSettled/);
  assert.match(offers,/Tidak terhubung/);
  assert.match(offers,/no-store/);
});
test('scoped responsive UI leaves staff dashboard intact',()=>{
  assert.match(css,/\.rental-partner-grid/);
  assert.match(css,/@media\(max-width:660px\)/);
  assert.match(js,/async function dashboard\(\)/);
});
