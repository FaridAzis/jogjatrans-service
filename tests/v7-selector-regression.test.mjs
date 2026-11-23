import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Dashboard admin menggunakan selector jamak untuk setiap daftar',()=>{
  const js=readFileSync('web/v2.js','utf8');
  assert.ok(js.includes("$$('#dashboardRoot [data-staff-tab]').forEach("));
  assert.ok(js.includes("const tabButtons=$$('#dashboardRoot [data-staff-tab]');"));
  assert.ok(js.includes("$$('#staffBookingsList [data-booking-status]').forEach("));
});
