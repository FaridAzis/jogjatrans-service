import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const js=readFileSync('web/v2.js','utf8');
const begin=js.indexOf('  // PARTNER_OFFERS_V10');
const end=js.indexOf('\n  function login(){',begin);
const offers=js.slice(begin,end);

test('Hotel catalog is rendered directly from Hotel results, never a mismatched state key',()=>{
  assert.ok(begin>0&&end>begin);
  assert.match(offers,/const hotelList=\$\('#interopHotelResults'\)/);
  assert.match(offers,/const rows=hotels\.value\.hotels\.filter/);
  assert.match(offers,/showOffers\(hotelList,rows,'hotel'\)/);
  assert.doesNotMatch(offers,/state\.hotel|state\.hotels|collectionKey/);
});
test('Hotel and Wisata have distinct display collections and independent status',()=>{
  assert.match(offers,/const hotelList=\$\('#interopHotelResults'\),wisataList=\$\('#interopWisataResults'\)/);
  assert.match(offers,/hotelStatus\.textContent=rows\.length\+' hotel'/);
  assert.match(offers,/wisataStatus\.textContent=rows\.length\+' destinasi'/);
  assert.match(offers,/Promise\.allSettled/);
});
