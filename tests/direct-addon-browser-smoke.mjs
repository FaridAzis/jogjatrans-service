// Candidate browser, all API responses and assets are isolated from the internet.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const base='http://127.0.0.1:8789';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({locale:'id-ID',viewport:{width:1280,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const vehicle={id:'BRIO',name:'Honda Brio',type:'mobil',category:'city-car',seats:5,transmission:'Automatic',description:'Fixture',dailyPrice:300000,driverDailyPrice:150000,available:true,unitsAvailable:5,days:2,totalPrice:600000};
const code='fixture-only-private-token';
let holdCalls=0,confirmCalls=0,order=null,searches=0,capabilityWisata=0;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const offer={offerKey:'a'.repeat(64),name:'Kamar fixture',resourceId:'R-FIXTURE',startDate:day(20),endDate:day(22),quantity:1,totalPrice:120000,expiresAt:new Date(Date.now()+300000).toISOString()};
const json=(d,status=200)=>({status,contentType:'application/json',body:JSON.stringify(d)});
await page.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url()),path=url.pathname;
 if(url.origin!==base)return route.abort();
 if(path==='/reservasi')return route.fulfill({contentType:'text/html',body:readFileSync('web/v2.html','utf8')});
 if(path==='/static/v2.js')return route.fulfill({contentType:'application/javascript',body:readFileSync('web/v2.js','utf8')});
 if(path==='/static/v2.css')return route.fulfill({contentType:'text/css',body:readFileSync('web/v2.css','utf8')});
 if(path.startsWith('/api/v1/rentals/vehicles'))return route.fulfill(json(path.endsWith('/BRIO')?vehicle:{vehicles:[vehicle]}));
 if(path==='/api/v1/rentals/bookings'){
   const b=JSON.parse(req.postData());return route.fulfill(json({bookingId:'RT-AAAAAAAAAA',accessToken:code,vehicleName:vehicle.name,days:2,totalPrice:vehicle.totalPrice,startDate:b.startDate,endDate:b.endDate,paymentMethod:b.paymentMethod,paymentState:'unpaid',directBookingProviders:['hotel','wisata']},201));
 }
 if(path.endsWith('/options')){
   assert.equal(req.headers()['x-booking-token'],code);
   const b=JSON.parse(req.postData());
   if(b.directAction==='capabilities'){
     if(b.provider==='wisata'){capabilityWisata++;return route.fulfill(json({code:'DIRECT_BOOKING_NOT_READY',message:'Not ready'},503));}
     return route.fulfill(json({ready:true}));
   }
   assert.equal(b.provider,'hotel');
   if(b.directAction==='offers'){searches++;return route.fulfill(json({offers:[offer]}));}
   if(b.directAction==='status')return route.fulfill(json({order}));
   if(b.directAction==='hold'){
     holdCalls++;assert.equal(b.consent,true);assert.equal(b.offerKey,offer.offerKey);
     assert.equal(b.customerName,undefined);assert.equal(b.customerPhone,undefined);
     order={provider:'hotel',state:'held',offer,paymentState:'unpaid'};return route.fulfill(json({order}));
   }
   if(b.directAction==='confirm'){
     confirmCalls++;order={...order,state:'reserved',voucherCode:'HB-FIXTURE-ONLY'};return route.fulfill(json({order}));
   }
   return route.fulfill(json({code:'UNEXPECTED'},400));
 }
 return route.fulfill({status:404,body:''});
});
try{
 await page.goto(base+'/reservasi?vehicle=BRIO&startDate='+day(20)+'&endDate='+day(21),{waitUntil:'domcontentloaded'});
 await page.locator('#bookingForm [name=customerName]').fill('Local Browser QA');
 await page.locator('#bookingForm [name=customerPhone]').fill('080000000000');
 await page.waitForFunction(()=>!document.querySelector('#submitBooking')?.disabled);
 await page.locator('#submitBooking').click();
 const hotel=page.locator('[data-direct-provider="hotel"]');
 await hotel.waitFor({timeout:15000});
 await page.waitForFunction(()=>document.querySelector('[data-direct-provider="hotel"] [data-direct-search]')?.disabled===false);
 await hotel.locator('[data-direct-search]').click();
 await hotel.locator('[data-direct-offer] option[value="'+offer.offerKey+'"]').waitFor({state:'attached'});
 await hotel.locator('[data-direct-offer]').selectOption(offer.offerKey);
 assert.equal(await hotel.locator('[data-direct-hold]').isDisabled(),true);
 assert.equal(holdCalls,0);
 assert.equal(capabilityWisata,1);
 assert.equal(await page.locator('[data-direct-provider="wisata"]').count(),0);
 await hotel.locator('[data-direct-consent]').check();
 await hotel.locator('[data-direct-hold]').click();
 await hotel.locator('[data-direct-confirm]').waitFor({state:'visible'});
 await hotel.locator('[data-direct-confirm]').click();
 await hotel.getByText(/Voucher: HB-FIXTURE-ONLY/).waitFor();
 assert.equal(searches,1);assert.equal(holdCalls,1);assert.equal(confirmCalls,1);
 assert.equal(await hotel.locator('[data-direct-release]').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('PASS direct add-on browser: readiness gate, visible price, consent before hold, confirmation/voucher and no release after confirm. No live requests.');
}catch(e){console.error(e);await page.screenshot({path:'direct-addon-browser-failure.png',fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await browser.close();}
