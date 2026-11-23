// Phone booking status UI regression. Live shell + mocked reads, no customer data or writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const base=process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:1280,height:860},locale:'id-ID'});
const errors=[];let checked=0,legacy=0;
page.on('pageerror',e=>errors.push(e.message));
const json=(body,status=200)=>({status,contentType:'application/json',body:JSON.stringify(body)});
const expectedCode='RT-AAAAAAAAAA';
const masked={
 bookingId:expectedCode,vehicleName:'Honda Brio',startDate:'2026-12-01',endDate:'2026-12-03',
 totalPrice:600000,status:'confirmed',paymentMethod:'transfer_on_pickup',paymentState:'unpaid',
 addonInterests:{hotelName:'Hotel Contoh',wisata:[{id:101,name:'Wisata Contoh'}]}
};
await page.route('**/static/v2.js*',route=>route.fulfill({
 status:200,contentType:'application/javascript; charset=utf-8',
 body:readFileSync('web/v2.js','utf8')
}));
await page.route('**/api/v1/rentals/lookup',route=>{
 checked++;
 assert.equal(route.request().method(),'POST');
 assert.equal(new URL(route.request().url()).search,'','Phone must not go into URL');
 const input=JSON.parse(route.request().postData());
 assert.equal(input.bookingId,expectedCode);
 assert.equal(input.customerPhone,'+62 812 3456 7890');
 assert.equal(route.request().headers()['x-booking-token'],undefined);
 return route.fulfill(json(masked));
});
await page.route('**/api/v1/transport/bookings/TR-*',route=>{
 legacy++;
 assert.equal(route.request().headers()['x-booking-token'],'previous-private-token');
 return route.fulfill(json({bookingId:'TR-BBBBBBBBBB',optionId:'CAR',
   travelDate:'2026-12-01',totalPrice:180000,status:'recorded'}));
});
try{
 await page.goto(base+'/cek-booking',{waitUntil:'domcontentloaded',timeout:30000});
 const form=page.locator('#lookupForm');
 const booking=form.locator('[name=bookingId]');
 await booking.fill(expectedCode);
 assert.equal(await page.locator('#lookupPhoneField').isVisible(),true);
 assert.equal(await page.locator('#lookupLegacyField').isVisible(),false);
 await form.locator('[name=customerPhone]').fill('+62 812 3456 7890');
 await form.locator('button[type=submit]').click();
 await page.getByText('Reservasi ditemukan.').waitFor({timeout:10000});
 const summary=await page.locator('#lookupResult').innerText();
 assert.match(summary,/Honda Brio/);
 assert.match(summary,/Hotel Contoh/);
 assert.match(summary,/Wisata Contoh/);
 assert.doesNotMatch(summary,/\+62 812|private-token|Penguji/i);
 assert.equal(checked,1);
 // Legacy transport lookup stays available for historic bookings.
 await booking.fill('TR-BBBBBBBBBB');
 assert.equal(await page.locator('#lookupPhoneField').isVisible(),false);
 assert.equal(await page.locator('#lookupLegacyField').isVisible(),true);
 await form.locator('[name=accessToken]').fill('previous-private-token');
 await form.locator('button[type=submit]').click();
 await page.getByText('Reservasi ditemukan.').waitFor({timeout:10000});
 assert.equal(legacy,1);
 assert.deepEqual(errors,[],'No uncaught browser errors');
 console.log('LULUS: RT booking + phone uses POST without token; TR retains legacy token; private fields hidden.');
 console.log('LULUS: All API replies mocked; no production booking or customer record touched.');
}catch(e){
 console.error('GAGAL phone lookup browser:',e.stack||e.message,'JS errors:',errors);
 await page.screenshot({path:'phone-lookup-browser-failure.png',fullPage:true}).catch(()=>{});
 process.exitCode=1;
}finally{await browser.close();}
