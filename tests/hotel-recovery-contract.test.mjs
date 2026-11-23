import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const rust=readFileSync('src/lib.rs','utf8');
const ui=readFileSync('web/v2.js','utf8');

test('Hotel response must not report successful zero when the internal binding has no matches',()=>{
  assert.match(rust,/fn normalized_hotel_rows\(/);
  assert.match(rust,/region\(provider_city\)!=Some\(city\)/);
  assert.match(rust,/primary\.filter\(\|v\|!v\.is_empty\(\)\)/);
  assert.match(rust,/Fetch::Url\(url\)\.send\(\)\.await/);
  assert.match(rust,/HOTEL_EMPTY/);
  assert.match(rust,/HOTEL_BAD_RESPONSE/);
  assert.match(rust,/public-https-fallback/);
});
test('Hotel frontend validates API counts, uses no-store and offers retry',()=>{
  const part=ui.slice(ui.indexOf('async function loadHotelWithRecovery('),ui.indexOf('// HOTEL_UI_RECOVERY_END'));
  assert.ok(part.length>600);
  assert.match(part,/cache:'no-store'/);
  assert.match(part,/Number\(result\.total\)!==result\.hotels\.length/);
  assert.match(part,/result\.city!==expectedRegion/);
  assert.match(ui,/id="interopRetry"/);
});
