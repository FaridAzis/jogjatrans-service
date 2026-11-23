import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const css=readFileSync('web/v2.css','utf8');
test('V6 shows inventory above booking verification and compact currency',()=>{
  const dashboard=js.indexOf('async function dashboard()');
  const inventory=js.indexOf('id="staffInventory"',dashboard);
  const booking=js.indexOf('Verifikasi reservasi',dashboard);
  assert.ok(dashboard>=0 && inventory>dashboard && booking>inventory);
  assert.ok(js.includes('href="#staffInventory"'));
  assert.ok(css.includes('.staff-inventory-panel{margin:0 0 24px'));
  assert.ok(css.includes('.stat-card strong{font-size:clamp'));
});
test('V6 adds 5 curated images and keeps attribution/fallback',()=>{
  for(const id of ['HONDA_ADV_160','HONDA_FORZA_250','YAMAHA_XMAX_250','YAMAHA_NMAX_TURBO','VESPA_GTS_300'])
    assert.ok(js.includes(id+':{file:'),id);
  assert.ok(js.includes('photo.source'));
  assert.ok(js.includes('photoIllustration(model)'));
  assert.ok(js.includes('foto terverifikasi belum tersedia'));
});
