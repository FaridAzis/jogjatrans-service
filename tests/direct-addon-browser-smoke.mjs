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
let originMode=process.env.LOCAL_QA_ORIGIN_UI==='true',originResult=null,originWrites=0,catalogRevision=0,reconcileCalls=0,confirmedResult=null;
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
   const b=JSON.parse(req.postData());return route.fulfill(json({bookingId:'RT-AAAAAAAAAA',accessToken:code,vehicleName:vehicle.name,days:2,totalPrice:vehicle.totalPrice,startDate:b.startDate,endDate:b.endDate,paymentMethod:b.paymentMethod,paymentState:'unpaid',directBookingProviders:['hotel','wisata'],...(originMode?{originCheckout:true}:{})},201));
 }
 if(originMode&&path.endsWith('/catalog-revisions')){
   assert.equal(req.headers()['x-booking-token'],code);
   return route.fulfill(json({enabled:true,revisions:{hotel:catalogRevision,wisata:0}}));
 }
 if(originMode&&path.endsWith('/origin-checkout')){
   assert.equal(req.headers()['x-booking-token'],code);
   if(req.method()==='GET')return route.fulfill(json(originResult||{status:'NONE',order:null,addons:[]}));
   originWrites++;const b=JSON.parse(req.postData());assert.equal(b.consent,true);assert.equal(b.method,'simulated_prepaid');assert.equal(b.email,'qa@example.test');assert.equal(b.addons.length,3);
   const total=600000+b.addons.reduce((n,x)=>n+x.expectedTotalPrice,0);
   confirmedResult={status:'CONFIRMED',order:{rentalTotal:600000,totalPrice:total,allocatedTotal:total,pendingAllocation:0,paymentState:'paid',paymentReference:'PAY-ORIGIN-QA'},addons:b.addons.map((x,i)=>({provider:x.provider,name:x.provider,state:'CONFIRMED',paymentState:'paid',totalPrice:x.expectedTotalPrice,voucherCode:'V-QA-'+i}))};
   originResult={...confirmedResult,status:'PARTIAL',order:{...confirmedResult.order,allocatedTotal:total-confirmedResult.addons[0].totalPrice,pendingAllocation:confirmedResult.addons[0].totalPrice,recoveryAvailable:true},addons:confirmedResult.addons.map((a,i)=>i===0?{...a,state:'UNKNOWN',paymentState:'pending_confirmation',voucherCode:null}:a)};
   // Committed payment, response lost; the GET status initially remains unresolved.
   return route.fulfill(json({code:'UNKNOWN',message:'Response lost'},503));
 }
 if(originMode&&path.endsWith('/origin-reconcile')){
   assert.equal(req.headers()['x-booking-token'],code);assert.equal(req.method(),'POST');
   reconcileCalls++;if(reconcileCalls===1)return route.fulfill(json({code:'PROVIDER_UNAVAILABLE',message:'Provider belum dapat dihubungi'},503));
   originResult=confirmedResult;return route.fulfill(json(originResult));
 }
 if(originMode&&path==='/api/v1/rentals/lookup')return route.fulfill(json({bookingId:'RT-AAAAAAAAAA',vehicleName:vehicle.name,startDate:day(20),endDate:day(21),totalPrice:600000,status:'recorded',paymentState:'paid',paymentChannel:'origin_simulated',originBasket:originResult}));
 if(originMode&&path==='/cek-booking')return route.fulfill({contentType:'text/html',body:readFileSync('web/v2.html','utf8')});
 if(path.endsWith('/options')){
   assert.equal(req.headers()['x-booking-token'],code);
   const b=JSON.parse(req.postData());
   if(originMode){if(b.directAction==='capabilities')return route.fulfill(json({ready:true}));if(b.directAction==='offers'){searches++;return route.fulfill(json({offers:[{...offer,offerKey:(b.provider==='hotel'?'a':searches===2?'b':'c').repeat(64),name:b.provider==='hotel'?'Kamar fixture':'Tiket fixture',startDate:b.startDate,endDate:b.endDate,totalPrice:b.provider==='hotel'?120000:40000}]}));}throw Error('Legacy mutation in origin mode');}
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
 if(originMode){
 const hotel=page.locator('[data-origin-provider="hotel"]'),wisata=page.locator('[data-origin-provider="wisata"]');
 for(const panel of [hotel,wisata,wisata]){
   await panel.locator('[data-origin-search]').click();
   await panel.locator('[data-origin-offer] option').nth(1).waitFor({state:'attached'});
   await panel.locator('[data-origin-offer]').selectOption({index:1});await panel.locator('[data-origin-add]').click();
 }
 assert.equal(await page.locator('#originItems [data-origin-remove]').count(),3);
 assert.equal(await page.locator('#originPay').isDisabled(),true);assert.equal(originWrites,0);
 await page.screenshot({path:'transport-origin-selection.png',fullPage:true});
 await page.locator('#originEmail').fill('qa@example.test');await page.locator('#originConsent').check();
 catalogRevision=1;
 await page.locator('#originPay').click();
 await page.getByText('Katalog mitra berubah. Cari dan pilih ulang layanan sebelum membayar.',{exact:true}).waitFor();
 assert.equal(originWrites,0);assert.equal(await page.locator('#originItems [data-origin-remove]').count(),0);
 assert.equal(await page.locator('#originConsent').isChecked(),false);
 assert.equal(await page.locator('#originPay').isDisabled(),true);
 await page.screenshot({path:'transport-origin-review.png',fullPage:true});
 searches=0;
 for(const panel of [hotel,wisata,wisata]){
   await panel.locator('[data-origin-search]').click();
   await panel.locator('[data-origin-offer] option').nth(1).waitFor({state:'attached'});
   await panel.locator('[data-origin-offer]').selectOption({index:1});await panel.locator('[data-origin-add]').click();
 }
 await page.locator('#originConsent').check();
 await page.locator('#originPay').click();
 await page.getByRole('heading',{name:'Pembayaran tercatat · layanan belum lengkap'}).waitFor();
 assert.equal(originWrites,1);assert.equal(reconcileCalls,0);
 assert.doesNotMatch(await page.locator('#rentalPartnerOffers').innerText(),/V-QA-0/);
 await page.screenshot({path:'transport-origin-unknown-confirmation.png',fullPage:true});
 const recover=page.locator('[data-origin-reconcile]');await recover.click();
 await page.waitForFunction(()=>!document.querySelector('[data-origin-reconcile]')?.disabled);
 assert.equal(reconcileCalls,1);assert.equal(originWrites,1);
 await page.screenshot({path:'transport-origin-provider-unavailable.png',fullPage:true});
 await recover.click();await page.getByRole('heading',{name:'Seluruh layanan terkonfirmasi'}).waitFor();
 assert.equal(reconcileCalls,2);assert.equal(await recover.count(),0);
 assert.equal(originWrites,1);assert.match(await page.locator('#rentalPartnerOffers').innerText(),/PAY-ORIGIN-QA/);
 assert.match(await page.locator('#rentalPartnerOffers').innerText(),/V-QA-2/);
 await page.screenshot({path:'transport-origin-receipt.png',fullPage:true});
 await page.goto(base+'/cek-booking');await page.locator('#lookupForm [name=bookingId]').fill('RT-AAAAAAAAAA');await page.locator('#lookupForm [name=customerPhone]').fill('080000000000');await page.locator('#lookupForm button[type=submit]').click();
 await page.getByText('Lunas (simulasi JogjaTrans)',{exact:true}).waitFor();await page.getByRole('heading',{name:'Seluruh layanan terkonfirmasi'}).waitFor();
 await page.screenshot({path:'transport-origin-invoice.png',fullPage:true});
 assert.equal(originWrites,1);assert.deepEqual(errors,[]);console.log('PASS rental origin UI: multiple add-ons, consent, one payment, unknown confirmation, failed and successful recovery, and read-only invoice lookup. All responses are local fixtures.');
 }else{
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
 await page.screenshot({path:'transport-origin-provider-readiness-gate.png',fullPage:true});
 await hotel.locator('[data-direct-consent]').check();
 await hotel.locator('[data-direct-hold]').click();
 await hotel.locator('[data-direct-confirm]').waitFor({state:'visible'});
 await hotel.locator('[data-direct-confirm]').click();
 await hotel.getByText(/Bukti pemesanan: HB-FIXTURE-ONLY/).waitFor();
 assert.equal(searches,1);assert.equal(holdCalls,1);assert.equal(confirmCalls,1);
 assert.equal(await hotel.locator('[data-direct-release]').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('PASS direct add-on browser: readiness gate, visible price, consent before hold, confirmation/voucher and no release after confirm. No live requests.');
 }
}catch(e){console.error(e);await page.screenshot({path:'direct-addon-browser-failure.png',fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await browser.close();}
