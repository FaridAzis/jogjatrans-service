// Read-only receipt evidence from the two exact synthetic Stay bookings.
// This does not replay the checkout or establish full browser journey acceptance.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
const S='https://jogjastay-interop-02.jogjawisata.workers.dev';
const email='pm030-sty-e35-46605608885@example.test';
const cases=[{label:'E3',id:'HB-7008938E39090262',state:'REVIEW_REQUIRED',refund:0},{label:'E5',id:'HB-4A40B4A74CFFE912',state:'CANCELLED',refund:755000}];
const results=[];
mkdirSync('pm030-stay-receipts',{recursive:true});
const browser=await chromium.launch({headless:true});
try{
 for(const c of cases){
  const ctx=await browser.newContext({viewport:{width:1440,height:1000},locale:'id-ID',timezoneId:'Asia/Jakarta',serviceWorkers:'block'});
  const result={case:c.label,bookingId:c.id,pass:false,blockedWrites:0,blockedExternal:0,timestamp:new Date().toISOString()};
  try{
   let ownedProof=false;
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(!['GET','HEAD'].includes(req.method())){result.blockedWrites++;return route.abort();}
    if(u.origin!==S){result.blockedExternal++;return route.abort();}
    if(u.pathname.startsWith('/api/v1/hotel-bookings/')){
     if(u.pathname!=='/api/v1/hotel-bookings/'+c.id||decodeURIComponent(req.headers()['x-booking-email']??'')!==email)return route.abort();
    }else if(/\/(?:auth|admin|staff|bookings|hotel-bookings|rental-bookings)(?:\/|$)/i.test(u.pathname)){return route.abort();}
    return route.continue();
   });
   const page=await ctx.newPage();
   await page.goto(S+'/',{waitUntil:'domcontentloaded',timeout:45000});
   await page.locator('#lookupId').fill(c.id);
   await page.locator('#lookupEmail').fill(email);
   const response=page.waitForResponse(r=>r.url()===S+'/api/v1/hotel-bookings/'+c.id&&r.request().method()==='GET',{timeout:30000});
   await page.locator('#lookupForm button[type=submit]').click();
   const r=await response;assert.equal(r.status(),200);
   const b=await r.json();assert.equal(b.bookingId,c.id);assert.equal(b.guestEmail,email);assert.equal(b.status,'cancelled');assert.equal(b.originBasket?.status,c.state);assert.equal(b.originBasket?.order?.refundedTotal,c.refund);
   if(c.label==='E3'){assert.equal(b.originBasket.order.paymentState,'unpaid');assert.equal(b.originBasket.addons[0].state,'RELEASED');}
   else {assert.equal(b.originBasket.order.canonical.paymentState,'partially_refunded');assert.equal(b.originBasket.addons[0].voucher,null);}
   ownedProof=true;
   await page.locator('#actOriginStatus').click({timeout:30000});
   const dialog=page.locator('.dialog.checkout-payment').last();
   await dialog.waitFor({state:'visible',timeout:30000});
   const t=await dialog.innerText();assert.ok(t.includes(c.state));assert.ok(t.includes(c.id));assert.ok(t.includes(c.label==='E3'?'Pesanan belum dibayar':'Refund simulasi: Rp755.000'));
   assert.ok(!t.includes('Voucher:'));
   result.recoveryButtonShown=await page.locator('#originReconcile').count()>0;
   await dialog.screenshot({path:'pm030-stay-receipts/'+c.label+'-desktop.png',timeout:30000});
   await page.setViewportSize({width:390,height:844});
   await dialog.screenshot({path:'pm030-stay-receipts/'+c.label+'-mobile.png',timeout:30000});
   result.pass=ownedProof&&result.blockedWrites===0;
  }catch(err){result.errorCategory=err.name;}
  finally{await ctx.close();results.push(result);console.log(JSON.stringify(result));}
 }
}finally{await browser.close();writeFileSync('pm030-stay-receipts/results.json',JSON.stringify({scope:'Read-only post-cancellation receipt evidence, not end-to-end browser checkout',results},null,2));}
assert.ok(results.length===2&&results.every(r=>r.pass),'Receipt evidence not fully verified');
