import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const css=readFileSync('web/v2.css','utf8');
const rust=readFileSync('src/lib.rs','utf8');
const start=js.indexOf('  // INTEROP_V8:'),end=js.indexOf('\n  function login(){',start);
const services=start<0||end<0?'':js.slice(start,end);

test('V8 membuka tiga sumber API yang sudah ada tanpa mengganti backend',()=>{
  assert.ok(services.length>10000);
  assert.match(services,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(services,/\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(services,/\/api\/v1\/rentals\/vehicles\?/);
  assert.match(rust,/async fn live_hotels/);
  assert.match(rust,/async fn live_wisata/);
  assert.match(rust,/async fn rental_catalog/);
});

test('V8 punya menu layanan, pencarian, rencana gabungan dan copy',()=>{
  assert.match(services,/data-interop-tab="hotel"/);
  assert.match(services,/data-interop-tab="wisata"/);
  assert.match(services,/data-interop-tab="transport"/);
  assert.match(services,/selectedHotel/);
  assert.match(services,/selectedWisata/);
  assert.match(services,/selectedTransport/);
  assert.match(services,/navigator\.clipboard\.writeText/);
  assert.match(services,/interopCopyFallback/);
  assert.match(services,/state\.selectedWisata\.length<3/);
});

test('V8 menghindari bug forEach selector tunggal di tab',()=>{
  assert.match(services,/const tabButtons=\$\$\('\[data-interop-tab\]'\)/);
  assert.doesNotMatch(services,/(?<!\$)\$\('[^']+'\)\.forEach\(/);
  assert.match(services,/thisSeq!==sequence/);
  assert.match(services,/state\.status\[spec\.type\]='error'/);
});

test('V8 tidak menyamar sebagai booking hotel/wisata dan tidak menyimpan data pribadi',()=>{
  assert.doesNotMatch(services,/fetch\([^\n]+method:\s*['"]POST/);
  assert.match(services,/tidak membuat reservasi/);
  assert.match(services,/berdasarkan <strong>kabupaten\/kota<\/strong>/);
  assert.doesNotMatch(services,/localStorage|sessionStorage/);
  assert.match(services,/safe\(item\.name\)/);
});

test('CSS V8 scoped dan responsif, tanpa pengaruh ke dashboard staf',()=>{
  assert.match(css,/\.interop-workspace\{/);
  assert.match(css,/@media\(max-width:560px\)/);
  assert.match(css,/\.interop-option\.is-selected/);
  assert.ok(js.includes('async function dashboard(){'));
  assert.ok(js.includes("const tabButtons=$$('#dashboardRoot [data-staff-tab]');"));
});
