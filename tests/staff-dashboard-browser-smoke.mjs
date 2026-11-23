// Dashboard behavior smoke: real browser, mocked staff APIs. Never changes production records.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const base=process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:1280,height:860},locale:'id-ID'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',dialog=>dialog.accept());
const json=(data,status=200)=>({status,contentType:'application/json',body:JSON.stringify(data)});
let recent=[],paymentCalls=0,statusCalls=0;
const confirmed={
  bookingId:'RT-AAAAAAAAAA',status:'confirmed',customerName:'Penguji Staf',
  customerPhone:'081234567890',vehicleId:'BRIO',
  startDate:'2026-12-01',endDate:'2026-12-03',totalPrice:600000,
  paymentMethod:'transfer_on_pickup',paymentState:'unpaid',
  addonHotelName:'Hotel Contoh',addonWisata:[{id:101,name:'Wisata Contoh'}]
};
await page.route('**/static/v2.js*',route=>route.fulfill({
  status:200,contentType:'application/javascript; charset=utf-8',
  body:readFileSync('web/v2.js','utf8')
}));
await page.route('**/api/v1/staff/summary*',route=>route.fulfill(json({
  username:'Penguji',rentalBookings:recent.length,activeBookings:recent.length,
  activeBookingValue:600000,confirmedBookingValue:600000,
  vehicleModels:1,recent
})));
await page.route('**/api/v1/staff/inventory*',route=>route.fulfill(json({
  totalModels:0,totalUnits:0,bookedUnits:0,availableUnits:0,vehicles:[]
})));
await page.route('**/api/v1/staff/bookings/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname.endsWith('/payment')){
    paymentCalls++;
    assert.equal(route.request().method(),'POST');
    assert.deepEqual(JSON.parse(route.request().postData()),{status:'paid'});
    return route.fulfill(json({bookingId:confirmed.bookingId,paymentState:'paid'}));
  }
  statusCalls++;
  return route.fulfill(json({message:'Unexpected staff write'},500));
});

try{
  // Regression 1: empty list has no data-mark-paid / data-save elements.
  await page.goto(base+'/staff',{waitUntil:'domcontentloaded',timeout:30000});
  await page.locator('#staffTabBookings').waitFor({timeout:15000});
  assert.equal(await page.getByText('Dashboard gagal dimuat.').count(),0);
  assert.equal(await page.locator('#dashboardRoot [data-mark-paid]').count(),0);
  assert.equal(await page.locator('#dashboardRoot [data-save]').count(),0);
  await page.locator('#staffTabInventory').click();
  await page.locator('#inventoryInfo').getAttribute('role');
  assert.equal(await page.locator('#staffInventory').isVisible(),true);
  await page.locator('#staffTabBookings').click();

  // Regression 2: populated list attaches both payment and status handlers.
  recent=[confirmed];
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#dashboardRoot [data-mark-paid]').waitFor({timeout:15000});
  assert.equal(await page.locator('#dashboardRoot [data-save]').count(),1);
  await page.locator('#dashboardRoot [data-save]').click();
  await page.getByText('Pilih status baru sebelum menyimpan perubahan.').waitFor();
  await page.locator('#dashboardRoot [data-mark-paid]').click();
  assert.equal(paymentCalls,0,'Opening a payment review must never write');
  assert.equal(await page.locator('.staff-payment-review').isVisible(),true);
  assert.equal(await page.locator('[data-payment-confirm]').isDisabled(),true);
  const review=await page.locator('.staff-payment-review').innerText();
  assert.match(review,/600.000/);
  assert.match(review,/Transfer/);
  // Cancelling must not write to the real API either.
  await page.locator('[data-payment-cancel]').click();
  assert.equal(paymentCalls,0);
  assert.equal(await page.locator('.staff-payment-review').isVisible(),false);
  await page.locator('#dashboardRoot [data-mark-paid]').click();
  await page.locator('[data-payment-checked]').check();
  assert.equal(await page.locator('[data-payment-confirm]').isEnabled(),true);
  await page.locator('[data-payment-confirm]').click();
  await page.waitForFunction(()=>document.querySelector('#toast')?.textContent?.includes('Pembayaran berhasil diverifikasi'),null,{timeout:10000});
  assert.equal(paymentCalls,1,'Payment write must be mocked and invoked once');
  assert.equal(statusCalls,0,'No unwanted status changes');
  assert.deepEqual(errors,[],'No uncaught browser JavaScript errors');
  console.log('LULUS Dashboard Staf: empty list, tabs, confirmed booking, status click, mocked payment verification.');
  console.log('LULUS No real staff API writes, no production payment changes.');
}catch(error){
  console.error('GAGAL Dashboard Staf:',error.stack||error.message,'JS errors:',errors);
  await page.screenshot({path:'staff-browser-failure.png',fullPage:true}).catch(()=>{});
  process.exitCode=1;
}finally{
  await browser.close();
}
