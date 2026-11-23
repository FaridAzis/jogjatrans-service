import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8'),css=readFileSync('web/v2.css','utf8'),rust=readFileSync('src/lib.rs','utf8');
test('reservasi tampil sebelum inventaris dengan dua tab yang dapat dipilih',()=>{
  const p=js.indexOf('async function dashboard()'),r=js.indexOf('id="staffReservations"',p),i=js.indexOf('id="staffInventory"',p);
  assert.ok(p>=0&&r>p&&i>r);
  assert.ok(js.includes("activateStaffTab('bookings')"));
  assert.ok(js.includes("event.key==='ArrowRight'"));
  assert.ok(js.includes("$('#staffInventory').hidden=!isInventory"));
  assert.ok(js.includes("$('#staffReservations').hidden=isInventory"));
  assert.match(css,/\.staff-workspace-tabs/);
});
test('booking controls preserve status/WA and avoid unchanged/cancelled transitions',()=>{
  assert.match(js,/staff-booking-card/);
  assert.match(js,/Hubungi WhatsApp/);
  assert.match(js,/data-save=/);
  assert.match(js,/data-status=/);
  assert.match(js,/chosen===recent\.find/);
  assert.match(js,/confirm\('Batalkan reservasi/);
  assert.match(rust,/staff_authorized/);
});
test('image handling and backend inventory remain untouched',()=>{
  for(const x of ['photoIllustration(model)','photo.source','HONDA_ADV_160','HONDA_FORZA_250'])assert.ok(js.includes(x));
  assert.match(rust,/staff_inventory/);
  assert.match(rust,/staff_update_stock/);
});
