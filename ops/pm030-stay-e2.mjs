// Actual Stay-origin E2, known isolated Wisata last-unit ticket fixture.
// Only a synthetic unpaid blocker and one synthetic primary room. No Trans writes.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFileSync,mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
const S='https://jogjastay-interop-02.jogjawisata.workers.dev',W='https://jogjawisata-interop-staging.vercel.app';
const run=process.env.RUN_ID;assert.match(run??'',/^\d+$/);
const name='PM030-STY-E2-'+run,email=name.toLowerCase()+'@example.test';
const wname=name+'-BLOCKER',wemail=wname.toLowerCase()+'@example.test';
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10),date=day(60),end=day(61);
const e={scope:'STY E2 real sold-out hold and explicit revised consent; browser receipt evidence; no Trans policy',checks:[],cleaned:false,result:'PENDING',createAttempts:0};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label)};
let token,code,id,stock,initialTotal,wAttempt=false;
async function call(base,path,method='GET',body,auth=false){
 assert.ok(base===S||base===W);
 assert.ok(base===S?/^\/(?:rooms\?checkIn=\d{4}-\d{2}-\d{2}&checkOut=\d{4}-\d{2}-\d{2}|interop\/origin\/wisata-offer\?destinationId=66&date=\d{4}-\d{2}-\d{2}&qty=1|hotel-bookings(?:\/HB-[A-F0-9]{16}(?:\/origin-checkout|\/origin-cancel-all)?)?)$/.test(path):/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?|auth\/register|bookings(?:\/WJ-[A-Z0-9]{8}\/cancel)?)$/.test(path));
 const r=await fetch(base+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(auth?(base===S?{'X-Booking-Email':encodeURIComponent(email)}:{Authorization:'Bearer '+token}):{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function quota(){const r=await call(W,'/destinations/66/availability?date='+date+'&qty=1');assert.equal(r.status,200);return r.data.remaining}
async function room(){const r=await call(S,'/rooms?checkIn='+date+'&checkOut='+end);assert.equal(r.status,200);const x=r.data.find(x=>x.hotelId==='H08'&&x.roomId==='R0801');assert.ok(x&&Number.isSafeInteger(x.unitsAvailable)&&Number.isSafeInteger(x.totalPrice));return x}
const p=()=>'/hotel-bookings/'+id;
async function ownedStay(path=''){const r=await call(S,p()+path,'GET',undefined,true);assert.equal(r.status,200);return r.data}
async function ownedWisata(){const r=await call(W,'/bookings','GET',undefined,true);assert.equal(r.status,200);assert.ok(Array.isArray(r.data)&&r.data.length<=1);for(const b of r.data)assert.ok(b.email===wemail&&b.name===wname&&Number(b.destination_id)===66&&b.qty===1&&b.visit_date===date&&b.source==='web'&&/^WJ-[A-Z0-9]{8}$/.test(b.code));return r.data}
async function screenshot(label,expected,contains){
 const browser=await chromium.launch({headless:true});let ctx;
 try{
  ctx=await browser.newContext({viewport:{width:1440,height:1000},locale:'id-ID',timezoneId:'Asia/Jakarta',serviceWorkers:'block'});
  let writes=0;
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(!['GET','HEAD'].includes(req.method())){writes++;return route.abort();}
   if(u.origin!==S)return route.abort();
   if(u.pathname.startsWith('/api/v1/hotel-bookings/')){
    if(u.pathname!=='/api/v1'+p()||decodeURIComponent(req.headers()['x-booking-email']??'')!==email)return route.abort();
   }else if(/\/(?:auth|admin|staff|bookings|hotel-bookings|rental-bookings)(?:\/|$)/i.test(u.pathname))return route.abort();
   return route.continue();
  });
  const page=await ctx.newPage();await page.goto(S+'/',{waitUntil:'domcontentloaded',timeout:45000});
  await page.locator('#lookupId').fill(id);await page.locator('#lookupEmail').fill(email);
  const response=page.waitForResponse(r=>r.url()===S+'/api/v1'+p()&&r.request().method()==='GET',{timeout:30000});
  await page.locator('#lookupForm button[type=submit]').click();
  const r=await response;assert.equal(r.status(),200);const b=await r.json();assert.equal(b.guestEmail,email);assert.equal(b.bookingId,id);assert.equal(b.originBasket?.status,expected);
  await page.locator('#actOriginStatus').click({timeout:30000});const dialog=page.locator('.dialog.checkout-payment').last();await dialog.waitFor({state:'visible',timeout:30000});
  assert.ok((await dialog.innerText()).includes(contains));assert.equal(writes,0);
  mkdirSync('pm030-stay-e2-browser',{recursive:true});await dialog.screenshot({path:'pm030-stay-e2-browser/'+label+'.png',timeout:30000});
 }finally{await ctx?.close();await browser.close()}
}
try{
 const rd=await call(W,'/readiness');check('durable isolated Wisata',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const d=await call(W,'/destinations/66');check('exact known quota-one fixture',d.status===200&&Number(d.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(d.data?.name??'')&&d.data.description==='Isolated PM030 batch fixture'&&d.data.daily_quota===1);
 assert.equal(await quota(),1);const r=await room();stock=r.unitsAvailable;initialTotal=r.totalPrice;assert.ok(stock>=1&&initialTotal>0);
 const offer=await call(S,'/interop/origin/wisata-offer?destinationId=66&date='+date+'&qty=1');const o=offer.data?.offer;
 assert.ok(offer.status===200&&o?.provider==='wisata'&&o.resourceId==='66'&&o.startDate===date&&o.endDate===date&&o.quantity===1&&Number.isSafeInteger(o.expectedTotalPrice)&&o.expectedTotalPrice>0);
 const u=await call(W,'/auth/register','POST',{name:wname,email:wemail,password:randomBytes(36).toString('base64url')});assert.equal(u.status,201);token=u.data?.token;assert.ok(typeof token==='string'&&u.data.user?.email===wemail&&u.data.user?.role==='user');assert.equal((await ownedWisata()).length,0);
 wAttempt=true;const block=await call(W,'/bookings','POST',{destination_id:66,visit_date:date,qty:1},true);assert.equal(block.status,201);code=block.data?.code;assert.match(code,/^WJ-[A-Z0-9]{8}$/);assert.equal((await ownedWisata())[0]?.status,'PENDING');
 check('last unit taken by real owned unpaid competing ticket after offer',await quota()===0);
 e.createAttempts++;const made=await call(S,'/hotel-bookings','POST',{hotelId:'H08',roomId:'R0801',guestName:name,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:name});
 assert.equal(made.status,201);id=made.data?.bookingId;assert.match(id,/^HB-[A-F0-9]{16}$/);e.case={id,blocker:code,date,stockBefore:stock,roomTotal:initialTotal,rejectedAddonTotal:o.expectedTotalPrice};
 const own=await ownedStay();assert.equal(own.guestEmail,email);assert.equal(own.guestName,name);assert.equal(own.source,'website');assert.equal(own.payment.status,'unpaid');assert.equal(made.data.totalPrice,initialTotal);
 const payload={method:'qris',consent:true,addons:[o]};
 const denied=await call(S,p()+'/origin-checkout','POST',payload,true),b=denied.data,l=b?.addons?.[0];
 e.diagnostic={http:denied.status,state:b?.status,line:l?.state,error:l?.errorCode};
 check('sold out distinguished from outage; no charge',denied.status===200&&b?.status==='REVIEW_REQUIRED'&&b.order?.paymentState==='unpaid'&&b.order.allocatedTotal===0&&l?.state==='HOLD_FAILED'&&l.errorCode==='NOT_AVAILABLE'&&typeof b.order.reviewToken==='string');
 const replay=await call(S,p()+'/origin-checkout','POST',payload,true);check('same failed checkout replay',replay.status===200&&JSON.stringify(replay.data)===JSON.stringify(b));
 const revise={method:'qris',consent:true,addons:[],retryFrom:b.order.reviewToken,reviewConsent:false};
 const reject=await call(S,p()+'/origin-checkout','POST',revise,true);
 check('removal cannot silently charge without fresh consent',reject.status===400&&reject.data?.code==='REVIEW_CONSENT_REQUIRED'&&(await ownedStay()).payment.status==='unpaid');
 await screenshot('E2-sold-out-review','REVIEW_REQUIRED','Tidak tersedia');check('browser displays actual sold-out review',true);
 const ok=await call(S,p()+'/origin-checkout','POST',{...revise,reviewConsent:true},true),z=ok.data;
 check('explicit consent removes sold-out line and pays only primary',ok.status===200&&z?.status==='CONFIRMED'&&z.order?.paymentState==='paid'&&z.order.totalPrice===initialTotal&&z.order.allocatedTotal===initialTotal&&z.order.pendingAllocation===0&&z.addons?.length===0&&z.order.paymentReference!==b.order.reviewToken);
 const again=await call(S,p()+'/origin-checkout','POST',{...revise,reviewConsent:true},true);check('revised checkout replay identical',again.status===200&&JSON.stringify(again.data)===JSON.stringify(z));
 assert.equal(await quota(),0);assert.equal((await room()).unitsAvailable,stock-1);
 await screenshot('E2-revised-paid','CONFIRMED','Seluruh layanan terkonfirmasi');check('browser revised total receipt',true);
 const cancel=await call(S,p()+'/origin-cancel-all','POST',{consent:true,cancelAll:true},true);
 check('revised primary cancellation exact full refund',cancel.status===200&&cancel.data?.status==='CANCELLED'&&cancel.data.order?.refundedTotal===initialTotal&&cancel.data.order?.pendingAllocation===0);
 e.result='PASS_API_BROWSER_RECEIPTS';
}finally{
 try{
  if(id){const b=await ownedStay();assert.equal(b.guestEmail,email);assert.equal(b.guestName,name);
   if(b.status!=='cancelled'){
    const v=await ownedStay('/origin-checkout');
    if(b.payment.status==='unpaid'&&(!v.order||v.status==='REVIEW_REQUIRED'&&!v.order.processing&&v.addons.every(l=>['HOLD_FAILED','RELEASED'].includes(l.state)))){const r=await call(S,p(),'DELETE',{reason:'Synthetic staging E2 cleanup'},true);assert.equal(r.status,200);}
    else if(b.payment.status==='paid'&&v.status==='CONFIRMED'&&v.addons.length===0){const r=await call(S,p()+'/origin-cancel-all','POST',{consent:true,cancelAll:true},true);assert.equal(r.status,200);assert.equal(r.data?.status,'CANCELLED');}
    else throw Error('Uncertain exact fixture: keep origin recovery available');
   }
   assert.equal((await ownedStay()).status,'cancelled');assert.equal((await room()).unitsAvailable,stock);
  }
 }finally{
  try{
   if(token){for(const b of await ownedWisata()){if(b.status==='PENDING'){const r=await call(W,'/bookings/'+b.code+'/cancel','POST',undefined,true);assert.equal(r.status,200);}}
    assert.ok((await ownedWisata()).every(b=>b.status==='EXPIRED'));assert.equal(await quota(),1);}
   e.cleaned=e.createAttempts===Number(!!id)&&(!wAttempt||!!code)&&(!id||((await ownedStay()).status==='cancelled'&&(await room()).unitsAvailable===stock));
  }finally{writeFileSync('pm030-stay-e2.json',JSON.stringify(e,null,2));console.log(JSON.stringify(e));}
 }
}
