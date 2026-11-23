import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const css=readFileSync('web/v2.css','utf8');
const begin=js.indexOf('  // INTEROP_V9:');
const end=js.indexOf('\n  function login(){',begin);
const app=js.slice(begin,end);

test('JogjaTrans is transport-first; Itinerary remains the bundle aggregator',()=>{
  assert.ok(begin>0&&end>begin);
  assert.match(app,/Pilih kendaraan\.<br><em>Lengkapi perjalananmu/);
  assert.match(app,/tab:relatedVehicleId\?'hotel':'transport'/);
  assert.match(app,/selectTab\(relatedVehicleId\?'hotel':'transport'\);renderPlan\(\);void refresh\(\)/);
  assert.match(app,/Bundling paket utuh ditangani aplikasi Itinerary Yogyakarta/);
  assert.ok(app.indexOf('data-interop-tab="transport"')<app.indexOf('data-interop-tab="hotel"'));
});

test('Three real service APIs, add-ons linked without fabricated transactions',()=>{
  assert.match(app,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(app,/\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(app,/\/api\/v1\/rentals\/vehicles\?/);
  assert.match(app,/selectedHotel/);
  assert.match(app,/selectedWisata/);
  assert.match(app,/selectedTransport/);
  assert.match(app,/tidak membuat reservasi/);
  assert.doesNotMatch(app,/localStorage|sessionStorage/);
});

test('Empty hotel API response is visible and retryable, not disguised as no hotels in the region',()=>{
  assert.match(app,/state\.status\[spec\.type\]=state\[collectionKey\]\.length\?'ready':'empty'/);
  assert.match(app,/berhasil dihubungi, tetapi tidak mengembalikan pilihan/);
  assert.match(app,/state\.status\[type\]==='empty'/);
  assert.match(app,/id="interopRetry"/);
  assert.match(css,/\.interop-source-empty/);
});

test('Scoped UI and tab collection use correct selectors',()=>{
  assert.match(app,/const tabButtons=\$\$\('\[data-interop-tab\]'\)/);
  assert.doesNotMatch(app,/(?<!\$)\$\('[^']+'\)\.forEach\(/);
  assert.match(css,/\.interop-plan\{position:sticky/);
  assert.ok(js.includes('async function dashboard(){'));
});
