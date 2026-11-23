import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const html=readFileSync('web/v2.html','utf8');
const start=js.indexOf('  // PARTNER_OFFERS_V10');
const end=js.indexOf('\n  function login(){',start);
const page=js.slice(start,end);

test('after rental booking, optional Hotel and Wisata offer panels are shown',()=>{
  assert.match(js,/function loadPostRentalOffers\(root\)/);
  assert.match(js,/loadPostRentalOffers\(root\);/);
  assert.match(js,/id="rentalPartnerOffers"/);
  assert.match(js,/id="partnerOfferRegion"/);
  assert.match(js,/api\('\/api\/v1\/rentals\/bookings',\{method:'POST'/);
});
test('post-booking partner offers are read-only, without personal data sent to partners',()=>{
  const begin=js.indexOf('  function loadPostRentalOffers(root){');
  const finish=js.indexOf('  async function booking(){',begin);
  const offers=js.slice(begin,finish);
  assert.ok(begin>0&&finish>begin);
  assert.doesNotMatch(offers,/accessToken|customerPhone|bookingId|method:'POST'/);
  assert.match(offers,/Promise\.allSettled\(urls\.map/);
  assert.match(offers,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(offers,/\/api\/v1\/integrations\/wisata\?region=/);
});
test('direct /layanan is simplified to service offers, with no itinerary composition',()=>{
  assert.match(page,/Penawaran tambahan/);
  assert.doesNotMatch(page,/interopCopy|interopPlanItems|selectedWisata/);
  assert.doesNotMatch(html,/data-nav="layanan"/);
  assert.match(page,/id="interopHotelResults"/);
  assert.match(page,/id="interopWisataResults"/);
});
