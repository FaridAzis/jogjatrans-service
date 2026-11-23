import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const html=readFileSync('web/v2.html','utf8');
const a=js.indexOf('  // INTEROP_V8:'),b=js.indexOf('\n  function login(){',a);
const services=js.slice(a,b);

test('legacy partner API adapter stays compatible and read-only',()=>{
  assert.equal((services.match(/\{type:'hotel',url:/g)||[]).length,1);
  assert.equal((services.match(/\{type:'wisata',url:/g)||[]).length,1);
  assert.equal((services.match(/\{type:'transport',url:/g)||[]).length,1);
  assert.doesNotMatch(services,/method:'POST'/);
});

test('after successful rental, optional offers load automatically from Hotel and Wisata',()=>{
  assert.match(js,/function loadPostRentalOffers\(root\)/);
  assert.match(js,/loadPostRentalOffers\(root\);/);
  assert.match(js,/id="rentalPartnerOffers"/);
  assert.match(js,/id="partnerOfferRegion"/);
  assert.match(js,/api\('\/api\/v1\/rentals\/bookings',\{method:'POST'/);
  assert.match(js,/\/api\/v1\/integrations\/hotels\?city=/);
  assert.match(js,/\/api\/v1\/integrations\/wisata\?region=/);
  assert.match(js,/Promise\.allSettled\(urls\.map\(url=>api\(url,\{cache:'no-store'\}\)\)\)/);
});

test('no partner booking, payment or private token sent by offers',()=>{
  const begin=js.indexOf('  function loadPostRentalOffers(root){');
  const end=js.indexOf('  async function booking(){',begin);
  const offers=js.slice(begin,end);
  assert.ok(begin>0&&end>begin);
  assert.doesNotMatch(offers,/accessToken|customerPhone|bookingId|method:'POST'/);
  assert.doesNotMatch(offers,/localStorage|sessionStorage/);
  assert.match(js,/tidak menambah biaya maupun membuat reservasi Hotel\/Wisata/);
});

test('main navigation remains rental-first, without competing itinerary menu',()=>{
  assert.doesNotMatch(html,/data-nav="layanan"/);
  assert.match(html,/data-nav="mobil"/);
  assert.match(html,/data-nav="motor"/);
  assert.match(html,/data-nav="cek-booking"/);
  assert.match(js,/const collectionKey=spec\.type==='hotel'\?'hotels':spec\.type/);
});
