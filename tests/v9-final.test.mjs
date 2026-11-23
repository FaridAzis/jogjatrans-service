import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const html=readFileSync('web/v2.html','utf8');
const start=js.indexOf('  // PARTNER_OFFERS_V10');
const end=js.indexOf('\n  function login(){',start);
const page=js.slice(start,end);

test('after rental booking, selectable Hotel and Wisata cards appear',()=>{
  assert.match(js,/function loadPostRentalOffers\(root,bookingId,accessToken,initialPayment,rentalStart,rentalEnd\)/);
  assert.match(js,/loadPostRentalOffers\(root,result\.bookingId,result\.accessToken,result\.paymentMethod,result\.startDate,result\.endDate\)/);
  assert.match(js,/id="rentalPartnerOffers"/);
  assert.match(js,/id="partnerOfferRegion"/);
  assert.match(js,/id="partnerOfferSave"/);
  assert.match(js,/api\('\/api\/v1\/rentals\/bookings',\{method:'POST'/);
});
test('partner APIs are GET only; selected interests are stored in own authenticated API',()=>{
  const begin=js.indexOf('  function loadPostRentalOffers(root,bookingId,accessToken,initialPayment,rentalStart,rentalEnd){');
  const finish=js.indexOf('  async function booking(){',begin);
  const code=js.slice(begin,finish);
  assert.ok(begin>0&&finish>begin);
  assert.match(code,/Promise\.allSettled\(links\.map/);
  assert.match(code,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(code,/\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(code,/\/api\/v1\/rentals\/bookings\/'\+encodeURIComponent\(bookingId\)\+'\/options'/);
  assert.match(code,/headers:\{'X-Booking-Token':accessToken\}/);
  assert.doesNotMatch(code,/localStorage|sessionStorage|customerPhone/);
});
test('standalone offers page is not an itinerary builder',()=>{
  assert.match(page,/Pilihan Hotel & Wisata/);
  assert.doesNotMatch(page,/interopCopy|interopPlanItems|selectedWisata/);
  assert.doesNotMatch(html,/data-nav="layanan"/);
  assert.match(page,/id="interopHotelResults"/);
  assert.match(page,/id="interopWisataResults"/);
});
