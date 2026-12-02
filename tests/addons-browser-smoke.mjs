// Browser behavior test with candidate JogjaTrans shell and mocked API writes.
// No real reservations, payment captures, customer data, or external provider transactions.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const base=process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const code='CODE-private-22chars-x'; // test-only token, never persisted
const bookingId='RT-AAAAAAAAAA';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:1280,height:860},locale:'id-ID',timezoneId:'Asia/Jakarta'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
let saved=null,bookingCount=0,optionCount=0,priceOverride=null,stockOverride=null;
const json=(data,status=200)=>({status,contentType:'application/json',body:JSON.stringify(data)});
const vehicle={id:'BRIO',name:'Honda Brio',type:'mobil',category:'city-car',seats:5,
  transmission:'Automatic',description:'City car harian',
  dailyPrice:300000,driverDailyPrice:150000,
  available:true,unitsAvailable:5,days:2,totalPrice:600000};

// Test the candidate HTML shell together with the candidate JavaScript, not the old deployed navigation.
await page.route(url=>url.origin===new URL(base).origin&&url.pathname==='/reservasi',route=>route.fulfill({
  status:200,contentType:'text/html; charset=utf-8',
  body:readFileSync('web/v2.html','utf8')
}));
await page.route('**/static/v2.js*',route=>route.fulfill({
  status:200,contentType:'application/javascript; charset=utf-8',
  body:readFileSync('web/v2.js','utf8')
}));
await page.route(url=>url.origin===new URL(base).origin&&/^\/api\/v1\/rentals\/vehicles(?:\/[^/]+)?$/.test(url.pathname),route=>{
  const path=new URL(route.request().url()).pathname;
  return route.fulfill(json(path.endsWith('/BRIO')?vehicle:{vehicles:[{...vehicle,totalPrice:priceOverride??vehicle.totalPrice,available:stockOverride??vehicle.available}]}));
});
await page.route(url=>url.origin===new URL(base).origin&&/^\/api\/v1\/rentals\/bookings(?:\/[^/]+\/options)?$/.test(url.pathname),async route=>{
  try {
  const req=route.request(),url=new URL(req.url());
  console.log('MOCK API',req.method(),url.pathname,'has token',Boolean(req.headers()['x-booking-token']));
  if(req.method()!=='POST')throw Error('Unexpected booking API request');
  if(url.pathname.endsWith('/options')){
    optionCount++;
    assert.equal(req.headers()['x-booking-token'],code);
    saved=JSON.parse(req.postData());
    assert.equal(saved.region,'Sleman');
    assert.equal(saved.hotelId,'HOTEL-1');
    assert.deepEqual(saved.wisataIds,[101]);
    return route.fulfill(json({
      bookingId,paymentMethod:saved.paymentMethod,paymentState:'unpaid',
      addonInterests:{region:'Sleman',hotelId:'HOTEL-1',hotelName:'Hotel Contoh Seturan',
        wisata:[{id:101,name:'Wisata Contoh Sleman'}]}
    }));
  }
  bookingCount++;
  const input=JSON.parse(req.postData());
  assert.equal(input.paymentMethod,'transfer_on_pickup');
  assert.equal(input.expectedTotalPrice,600000);
  return route.fulfill(json({bookingId,accessToken:code,vehicleName:'Honda Brio',
    vehicleId:'BRIO',days:2,totalPrice:600000,
    startDate:input.startDate,endDate:input.endDate,
    paymentMethod:input.paymentMethod,paymentState:'unpaid'},201));
  } catch (error) {
    console.error('MOCK API FAILURE:',error.stack||error.message);
    await route.fulfill(json({message:'Mock assertion failure: '+error.message},500));
  }
});
await page.route('**/api/v1/integrations/hotels*',route=>
  route.fulfill(json({city:'Sleman',total:1,hotels:[
    {hotelId:'HOTEL-1',name:'Hotel Contoh Seturan',city:'Sleman',area:'Seturan'}]})));
await page.route('**/api/v1/integrations/wisata*',route=>
  route.fulfill(json({city:'Sleman',total:1,destinations:[
    {destinationId:101,name:'Wisata Contoh Sleman',city:'Sleman'}]})));

try{
  await page.goto(base+'/reservasi?vehicle=BRIO&startDate=2026-02-30&endDate=2026-02-30',{waitUntil:'domcontentloaded',timeout:30000});
  const dates=page.locator('#bookingForm [name=startDate]');
  await dates.waitFor({timeout:15000});
  assert.notEqual(await dates.inputValue(),'2026-02-30');
  assert.ok(await dates.inputValue(),'Invalid calendar date must fall back to a valid date');
  assert.equal(await page.locator('.booking-intro h1').innerText(),'Reservasi kendaraan');
  assert.equal(await page.locator('.page-intro').count(),0,'Booking page no longer uses the large decorative banner');
  await page.locator('#bookingForm [name=customerName]').fill('Penguji Antarmuka');
  await page.locator('#bookingForm [name=customerPhone]').fill('081234567890');
  await page.locator('#bookingForm [name=paymentMethod]').selectOption('transfer_on_pickup');
  await page.locator('#submitBooking').isEnabled();
  await page.waitForFunction(()=>!document.querySelector('#submitBooking')?.disabled);
  priceOverride=650000;
  await page.locator('#submitBooking').click();
  await page.waitForFunction(()=>document.querySelector('#bookingMessage')?.textContent.includes('Harga berubah'));
  assert.equal(bookingCount,0,'No booking at stale price');
  stockOverride=false;
  await page.locator('#submitBooking').click();
  await page.waitForFunction(()=>document.querySelector('#bookingMessage')?.textContent.includes('Kendaraan tidak tersedia'));
  assert.equal(bookingCount,0,'No booking at stale stock');
  stockOverride=true;priceOverride=null;
  await page.locator('#bookingForm [name=endDate]').dispatchEvent('change');
  await page.waitForFunction(()=>!document.querySelector('#submitBooking')?.disabled);
  await page.locator('#submitBooking').click();
  await page.locator('#rentalPartnerOffers').waitFor({timeout:15000});
  assert.equal(await page.locator('.booking-receipt-grid .booking-reference').isVisible(),true);
  assert.equal(await page.locator('.booking-receipt-grid .booking-receipt-details').isVisible(),true);
  assert.equal(await page.locator('.booking-next-step').isVisible(),true);
  assert.equal(await page.locator('.booking-payment-edit').isVisible(),true);
  // Booking code is the only displayed credential. Phone enables read-only status lookup.
  assert.equal(await page.locator('#resultToken').count(),0,'Private add-on token must not appear on confirmation');
  assert.match(await page.locator('.success-pane').innerText(),/kode booking dan nomor HP pemesan/i);
  for (const target of ['resultBookingId']) {
    await page.locator('#toast').evaluate(el=>{el.textContent='';});
    await page.locator('[data-copy="'+target+'"]').click();
    await page.waitForFunction(()=>
      /Kode tersalin|Pilih dan salin kode secara manual/.test(
        document.querySelector('#toast')?.textContent||''
      ),null,{timeout:5000});
  }
  for(const selector of ['[data-bundling-nav]','[data-bundling-link]']){
    const link=page.locator(selector);
    const target=new URL(await link.getAttribute('href'));
    assert.equal(target.origin,'https://jogjatrip-itinerary.azzahraghania110.workers.dev');
    if(selector==='[data-bundling-link]'){
      assert.equal(target.searchParams.get('from'),'jogjatrans');
      assert.equal(target.searchParams.get('vehicleId'),'BRIO');
      assert.match(target.searchParams.get('startDate'),/^\d{4}-\d{2}-\d{2}$/);
      assert.match(target.searchParams.get('endDate'),/^\d{4}-\d{2}-\d{2}$/);
      assert.equal(target.searchParams.get('withDriver'),'false');
      assert.deepEqual([...target.searchParams.keys()].sort(),['endDate','from','startDate','vehicleId','withDriver']);
    }else assert.equal(target.href,'https://jogjatrip-itinerary.azzahraghania110.workers.dev/');
    assert.equal(await link.getAttribute('target'),'_blank');
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  }
  await page.locator('#partnerOfferRegion').selectOption({label:'Sleman'});
  const hotelAdd=page.locator('#partnerOfferHotelList .rental-offer-pick');
  const wisataAdd=page.locator('#partnerOfferWisataList .rental-offer-pick');
  await hotelAdd.waitFor({timeout:15000});
  await wisataAdd.waitFor({timeout:15000});
  await hotelAdd.click();
  await wisataAdd.click();
  assert.match(await page.locator('#partnerOfferSelected').innerText(),/Hotel Contoh Seturan/);
  assert.match(await page.locator('#partnerOfferSelected').innerText(),/Wisata Contoh Sleman/);
  const hotelHref=await page.locator('#partnerOfferHotelContinue').getAttribute('href');
  const wisataHref=await page.locator('#partnerOfferWisataContinue a').getAttribute('href');
  const hotelURL=new URL(hotelHref),wisataURL=new URL(wisataHref);
  const hotelHost=new URL(base).hostname==='jogjatrans-interop-02.jogjawisata.workers.dev'
    ? 'jogjastay-interop-02.jogjawisata.workers.dev' : 'jogjastay-hotel-service.jogjawisata.workers.dev';
  assert.equal(hotelURL.hostname,hotelHost);
  assert.equal(hotelURL.searchParams.get('hotelId'),'HOTEL-1');
  assert.match(hotelURL.searchParams.get('checkIn')||'',/^\d{4}-\d{2}-\d{2}$/);
  assert.match(hotelURL.searchParams.get('checkOut')||'',/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(hotelURL.searchParams.get('checkOut')>hotelURL.searchParams.get('checkIn'));
  assert.equal(wisataURL.hostname,'jogjawisata-service.vercel.app');
  assert.equal(wisataURL.searchParams.get('destinationId'),'101');
  assert.equal(wisataURL.hash,'#/wisata/101','Open destination detail, not the provider home');
  assert.equal(wisataURL.searchParams.get('visitDate'),hotelURL.searchParams.get('checkIn'));
  assert.equal(hotelURL.searchParams.get('region'),'Sleman');
  assert.equal(wisataURL.searchParams.get('region'),'Sleman');
  for(const link of [hotelURL,wisataURL]) {
    assert.ok(!/bookingId|accessToken|customerPhone|phone|token/i.test(link.search),'No private booking data in provider URL');
  }
  await page.locator('#partnerOfferSave').click();
  await page.waitForFunction(()=>{
    const status=document.querySelector('#partnerOfferSaveFeedback')?.textContent||'';
    return status.includes('Tersimpan')||status.includes('Tidak tersimpan');
  },null,{timeout:15000});
  const savedFeedback=await page.locator('#partnerOfferSaveFeedback').innerText();
  console.log('DEBUG Add-on save feedback:',savedFeedback,'POST count:',optionCount,'selected:',saved);
  assert.match(savedFeedback,/Tersimpan/,savedFeedback);
  assert.equal(bookingCount,1,'Only one mocked rental booking');
  assert.equal(optionCount,1,'Only one authenticated add-on save');
  assert.deepEqual(saved.wisataIds,[101]);
  assert.deepEqual(errors,[],'No runtime JavaScript errors');
  console.log('LULUS Browser: booking rental (mock), pilih Hotel dan Wisata, simpan add-on ke booking (mock), metode pembayaran tercatat.');
  console.log('LULUS Browser: tidak ada transaksi ke provider atau database produksi.');
}catch(e){
  console.error('GAGAL Browser:',e.stack||e.message,'runtime errors:',errors);
  await page.screenshot({path:'addons-browser-failure.png',fullPage:true}).catch(()=>{});
  process.exitCode=1;
}finally{await browser.close();}
