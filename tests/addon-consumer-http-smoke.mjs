// Real local Rust Worker + disposable D1; providers are loopback-only fixtures.
// Never send these transactions to a deployed Worker or real partner.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=new URL(process.env.BASE_URL||'http://127.0.0.1:8787');
const originQA=process.env.LOCAL_QA_ORIGIN==='true';
assert.equal(base.origin,originQA?'http://127.0.0.1:8788':'http://127.0.0.1:8787');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const tokenFor=p=>'local-fixture-only-'+p+'-consumer-token';
async function fixture(p,port){
 const entity=p==='hotel'?'lodging':'tourist_attraction',resource=p==='hotel'?'room-fixture':'1001';
 // Exercise a mixed-version rollout through the compiled Worker and local D1.
 const contract = p === 'wisata' ? '0.3.0' : '0.2.0';
 const offers=new Map(),holds=new Map(),keys=new Map();
 const count={post:0,created:0,confirm:0,release:0,getHold:0,cancel:0};
 let failNextHold=!originQA&&p==='hotel',rejectNext=false,ready=true,loseConfirm=false,expireConfirm=false,loseCancel=false,priceDrift=false;
 function snapshot(h){
   const {offer:o}=h;
   const reserved=h.state==='reserved';
   const voucher=reserved?{code:'V-'+h.id,totalPrice:o.totalPrice,currency:'IDR',
     ...(p==='hotel'?{roomId:o.resourceId}:{visitDate:o.startDate,quantity:o.quantity})}:null;
   return {provider:p,entityType:entity,holdId:h.id,externalRef:h.externalRef,offerId:o.offerId,
     resourceId:o.resourceId,startDate:o.startDate,endDate:o.endDate,quantity:o.quantity,
     totalPrice:o.totalPrice,currency:'IDR',priceType:'SIMULATED',simulation:true,
     reservationState:h.state,paymentState:h.refund?'partially_refunded':reserved&&(p==='wisata'||!!h.payment)?'paid':'unpaid',...(h.refund?{refundAmount:h.refund.amount}:{}),...(h.payment?{payment:h.payment}:{}),
     expiresAt:p==='wisata'&&h.state!=='awaiting_payment'?null:h.expiry,voucher};
 }
 const server=createServer(async(req,res)=>{
   const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
   try{
     if(req.headers.authorization!=='Bearer '+tokenFor(p))return send(401,{code:'UNAUTHORIZED'});
     const u=new URL(req.url,'http://127.0.0.1'),path=u.pathname.replace('/api/v1/interop','');
     if(req.method==='GET'&&path==='/capabilities')return send(200,{contract,provider:p,entityTypes:[entity],holds:true,durableStorage:ready,holdTtlMinutes:15,endDateExclusive:p==='hotel',...(originQA?{paymentSupported:true,paymentMode:'simulated',cancelSupported:true}:{})});
     if(req.method==='GET'&&path==='/offers'){
       const startDate=u.searchParams.get('startDate'),endDate=u.searchParams.get('endDate'),quantity=Number(u.searchParams.get('quantity'));
       const o={provider:p,entityType:entity,resourceId:resource,offerId:'offer-'+randomUUID(),name:p==='hotel'?'Kamar fixture':'Tiket fixture',
         regionId:u.searchParams.get('regionId'),startDate,endDate,period:{startDate,endDate},quantity,remaining:5,totalPrice:123000*quantity,
         currency:'IDR',priceType:'SIMULATED',simulation:true,expiresAt:new Date(Date.now()+300000).toISOString()};
       offers.set(o.offerId,o);return send(200,{provider:p,generatedAt:new Date().toISOString(),offers:[o]});
     }
     if(req.method==='POST'){
       count.post++;
       const key=req.headers['idempotency-key'];
       if(!/^[A-Za-z0-9_-]{16,100}$/.test(key||''))return send(400,{code:'IDEMPOTENCY_REQUIRED'});
       if(path==='/holds'){
         let raw='';for await(const chunk of req)raw+=chunk;const b=JSON.parse(raw);
         if(b.consent!==true)return send(400,{code:'CONSENT_REQUIRED'});
         assert.equal(b.customer.name,'Local Addon QA');
         if(p==='hotel'){assert.equal(b.customer.phone,'080000000000');assert.equal(b.customer.email,undefined);}
         else{assert.equal(b.customer.email,'fixture@example.invalid');assert.equal(b.customer.phone,undefined);}
         if(keys.has(key)){
           const old=keys.get(key);assert.equal(old.body,raw);return send(200,snapshot(old));
         }
         if(rejectNext){rejectNext=false;return send(409,{code:'NOT_AVAILABLE'});}
         const o=offers.get(b.offerId);if(!o)return send(422,{code:'INVALID_OFFER'});
         assert.equal(b.quantity,o.quantity);assert.match(b.externalRef,originQA?/^TRN-[A-Za-z0-9-]{4,52}-L[1-9]$/:/^JT-[a-f0-9]{32}$/);
         const heldOffer=priceDrift?{...o,totalPrice:o.totalPrice+1}:o;priceDrift=false;
         const h={id:'hold-'+randomUUID(),offer:heldOffer,externalRef:b.externalRef,body:raw,state:'awaiting_payment',expiry:new Date(Date.now()+900000).toISOString()};
         keys.set(key,h);holds.set(h.id,h);count.created++;
         if(failNextHold){failNextHold=false;return send(503,{code:'UNKNOWN_FIXTURE_OUTCOME'});}
         return send(201,snapshot(h));
       }
       const [,id,action]=path.match(/^\/holds\/([^/]+)\/(confirm|release|cancel)$/)||[];
       const h=holds.get(id);if(!h)return send(404,{code:'NOT_FOUND'});
       if(action==='cancel'){
         let raw='';for await(const chunk of req)raw+=chunk;
         const body=JSON.parse(raw);assert.equal(body.reason,'customer_request');assert.equal(body.refund.method,'simulated');
         if(h.refund){assert.equal(h.refund.key,key);assert.equal(h.refund.raw,raw);}
         else{assert.equal(h.state,'reserved');assert.ok(h.payment);h.refund={key,raw,amount:Math.floor(h.offer.totalPrice/2)};h.state='cancelled';count.cancel++;if(loseCancel){loseCancel=false;return send(503,{code:'UNKNOWN_FIXTURE_OUTCOME'});}}
         return send(200,{reservationState:'cancelled',paymentState:'partially_refunded',refundAmount:h.refund.amount});
       }
       if(action==='confirm'){
         if(expireConfirm&&h.state==='awaiting_payment'){expireConfirm=false;h.state='expired';return send(409,{code:'HOLD_EXPIRED'});}
         if(h.state==='cancelled')return send(409,{code:'HOLD_RELEASED'});
         if(h.state==='awaiting_payment'){if(originQA){let raw='';for await(const chunk of req)raw+=chunk;const {payment}=JSON.parse(raw);assert.equal(payment.method,'simulated');assert.equal(payment.amount,h.offer.totalPrice);h.payment=payment;}h.state='reserved';count.confirm++;if(loseConfirm){loseConfirm=false;return send(503,{code:'UNKNOWN_FIXTURE_OUTCOME'});}}
       }else{
         if(h.state==='reserved')return send(409,{code:'ALREADY_CONFIRMED'});
         if(h.state==='awaiting_payment'){h.state='cancelled';count.release++;}
       }
       return send(200,snapshot(h));
     }
     const h=holds.get(path.split('/').pop());
     if(h)count.getHold++;
     return h?send(200,snapshot(h)):send(404,{code:'NOT_FOUND'});
   }catch(e){console.error('Fixture assertion failed:',e.message);send(500,{code:'FIXTURE_FAILURE'});}
 });
 await new Promise((resolve,reject)=>server.listen(port,'127.0.0.1',resolve).on('error',reject));
 return {server,count,disable(){ready=false;},enable(){ready=true;},rejectNext(){rejectNext=true;},loseConfirm(){loseConfirm=true;},expireConfirm(){expireConfirm=true;},loseCancel(){loseCancel=true;},priceDrift(){priceDrift=true;},holds};
}
const h=await fixture('hotel',8790),w=await fixture('wisata',8791);
async function call(path,body,headers={}){
 const res=await fetch(new URL(path,base),{method:'POST',headers:{'Content-Type':'application/json',Origin:base.origin,...headers},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
 const raw=await res.text();let data;try{data=JSON.parse(raw);}catch{throw Error('Non-JSON response '+res.status);}
 return {status:res.status,data};
}
async function rental(offset=90){
 const from=day(offset),to=day(offset+1);
 const response=await fetch(new URL('/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:from,endDate:to,type:'motor',withDriver:'false'}),base));
 const {vehicles}=await response.json();const v=vehicles.find(x=>x.available&&x.unitsAvailable>0);
 const b=await call('/api/v1/rentals/bookings',{vehicleId:v.id,startDate:from,endDate:to,withDriver:false,
   customerName:'Local Addon QA',customerPhone:'080000000000',expectedTotalPrice:v.totalPrice},{'Idempotency-Key':randomUUID()});
 assert.equal(b.status,201,JSON.stringify(b.data));assert.deepEqual(b.data.directBookingProviders,['hotel','wisata']);
 return b.data;
}
const direct=(b,provider,directAction,extra={},headers={})=>call('/api/v1/rentals/bookings/'+b.bookingId+'/options',{provider,directAction,...extra},{'X-Booking-Token':b.accessToken,...headers});
const search=(b,p)=>direct(b,p,'offers',{region:'Sleman',startDate:b.startDate,endDate:p==='hotel'?b.endDate:b.startDate,quantity:p==='hotel'?1:2});
try{
 if(originQA){
 const b=await rental();assert.equal(b.originCheckout,true);
 const room=(await search(b,'hotel')).data.offers[0],ticket=(await search(b,'wisata')).data.offers[0],ticket2=(await search(b,'wisata')).data.offers[0];
 const payload={consent:true,method:'simulated_prepaid',email:'fixture@example.invalid',addons:[{provider:'hotel',offerKey:room.offerKey,expectedTotalPrice:room.totalPrice},{provider:'wisata',offerKey:ticket.offerKey,expectedTotalPrice:ticket.totalPrice},{provider:'wisata',offerKey:ticket2.offerKey,expectedTotalPrice:ticket2.totalPrice}]};
 const submit=(b,body,headers={})=>call('/api/v1/rentals/bookings/'+b.bookingId+'/origin-checkout',body,{'X-Booking-Token':b.accessToken,...headers});
 assert.equal((await submit(b,payload,{'X-Booking-Token':'wrong-token-long-enough'})).status,404);
 assert.equal((await submit(b,{...payload,consent:false})).status,400);
 const countBefore=h.count.post+w.count.post;
 for(const pickup of ['cash_on_pickup','transfer_on_pickup','qris_on_pickup']){const denied=await submit(b,{...payload,method:pickup});assert.equal(denied.status,400);}
 const beforePrepaid=await fetch(new URL('/api/v1/rentals/bookings/'+b.bookingId,base),{headers:{'X-Booking-Token':b.accessToken}}).then(r=>r.json());assert.equal(beforePrepaid.paymentState,'unpaid');assert.equal(beforePrepaid.paymentChannel,'pickup');assert.equal(beforePrepaid.paymentMethod,'cash_on_pickup');assert.equal(h.count.post+w.count.post,countBefore,'pickup method cannot create holds or charge');
 for(const provider of ['hotel','wisata']){
   const picks=Array.from({length:4},(_,i)=>({provider,offerKey:'distinct-'+i,expectedTotalPrice:100}));
   assert.equal((await submit(b,{...payload,addons:picks})).status,400,'four rows of one provider must be rejected');
 }
 assert.equal(h.count.post+w.count.post,countBefore,'oversize basket must not create holds');
 assert.equal((await direct(b,'hotel','hold',{offerKey:room.offerKey,consent:true})).status,409);
 w.loseConfirm();const first=await submit(b,payload);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.data.status,'CONFIRMED',JSON.stringify(first.data));
 assert.equal(first.data.order.method,'simulated_prepaid');assert.equal(first.data.order.paymentTiming,'prepaid');assert.equal(first.data.order.totalPrice,b.totalPrice+room.totalPrice+ticket.totalPrice+ticket2.totalPrice);assert.equal(first.data.order.allocatedTotal,first.data.order.totalPrice);assert.equal(first.data.order.pendingAllocation,0);assert.ok(first.data.addons.every(i=>i.voucherCode&&i.paymentState==='paid'));
 assert.equal(new Set([...h.holds.values(),...w.holds.values()].map(x=>x.payment.reference)).size,1);
 const before=h.count.post+w.count.post;assert.deepEqual((await submit(b,{...payload,addons:[...payload.addons].reverse()})).data,first.data);assert.equal(h.count.post+w.count.post,before);
 assert.equal((await submit(b,{...payload,addons:payload.addons.slice(0,1)})).status,409);assert.equal((await submit(b,{...payload,method:'cash_on_pickup'})).status,409);
 const lookup=await fetch(new URL('/api/v1/rentals/bookings/'+b.bookingId,base),{headers:{'X-Booking-Token':b.accessToken}}).then(r=>r.json());assert.equal(lookup.paymentState,'paid');assert.equal(lookup.paymentChannel,'origin_simulated');
 const cancelledLine=first.data.addons.find(i=>i.provider==='hotel');
 const cancel=(body,headers={})=>call('/api/v1/rentals/bookings/'+b.bookingId+'/origin-cancel',body,{'X-Booking-Token':b.accessToken,...headers});
 const cancelBody={consent:true,itemIds:[cancelledLine.itemId]};
 assert.equal((await cancel(cancelBody,{'X-Booking-Token':'wrong-token-long-enough'})).status,404);
 assert.equal((await cancel({...cancelBody,consent:false})).status,400);
 h.loseCancel();const pendingCancel=await cancel(cancelBody);
 assert.equal(pendingCancel.status,200,JSON.stringify(pendingCancel.data));assert.equal(pendingCancel.data.status,'CANCEL_PENDING');assert.equal(pendingCancel.data.order.refundedTotal,0);
 assert.equal(pendingCancel.data.addons.find(i=>i.itemId===cancelledLine.itemId).voucherCode,null);
 const doneCancel=await cancel(cancelBody);assert.equal(doneCancel.status,200,JSON.stringify(doneCancel.data));assert.equal(doneCancel.data.status,'PARTIALLY_FULFILLED');
 assert.equal(doneCancel.data.order.refundedTotal,Math.floor(cancelledLine.totalPrice/2));assert.equal(doneCancel.data.order.netPaid,doneCancel.data.order.allocatedTotal);assert.equal(doneCancel.data.order.pendingAllocation,0);
 assert.equal(doneCancel.data.addons.find(i=>i.itemId===cancelledLine.itemId).paymentState,'partially_refunded');
 assert.ok(doneCancel.data.addons.filter(i=>i.provider==='wisata').every(i=>i.voucherCode));
 assert.deepEqual((await cancel(cancelBody)).data,doneCancel.data);assert.equal(h.count.cancel,1);
 const cancelAll=()=>call('/api/v1/rentals/bookings/'+b.bookingId+'/origin-cancel-all',{consent:true,cancelAll:true},{'X-Booking-Token':b.accessToken});
 const complete=await cancelAll();assert.equal(complete.status,200,JSON.stringify(complete.data));assert.equal(complete.data.status,'CANCELLED');assert.equal(complete.data.orderStatus,'cancelled');assert.equal(complete.data.order.canonical.paymentState,'partially_refunded');assert.ok(complete.data.addons.every(i=>i.canonical.reservationState==='cancelled'&&i.canonical.refundState==='done'));
 assert.equal(complete.data.order.primaryCancellation.refundAmount,Math.floor(b.totalPrice/2));
 assert.equal(complete.data.order.pendingAllocation,0);assert.equal(complete.data.order.netPaid,complete.data.order.allocatedTotal);
 assert.ok(complete.data.addons.every(i=>i.state==='CANCELLED'&&!i.voucherCode));assert.equal(h.count.cancel,1);assert.equal(w.count.cancel,2);
 assert.deepEqual((await cancelAll()).data,complete.data);
 console.log('PASS actual Rust whole basket cancellation: primary policy, verified remote evidence, replay');
 console.log('PASS actual Rust origin cancellation: lost response, same key replay, verified partial settlement, owner guard, other vouchers preserved');
 const b2=await rental(),room2=(await search(b2,'hotel')).data.offers[0],w2=(await search(b2,'wisata')).data.offers[0];w.rejectNext();
 const second=await submit(b2,{...payload,addons:[{provider:'hotel',offerKey:room2.offerKey,expectedTotalPrice:room2.totalPrice},{provider:'wisata',offerKey:w2.offerKey,expectedTotalPrice:w2.totalPrice}]});
 assert.equal(second.status,200,JSON.stringify(second.data));assert.equal(second.data.status,'REVIEW_REQUIRED');assert.equal(second.data.order.paymentState,'unpaid');assert.equal(h.count.release,1);
 const unpaid=await fetch(new URL('/api/v1/rentals/bookings/'+b2.bookingId,base),{headers:{'X-Booking-Token':b2.accessToken}}).then(r=>r.json());assert.equal(unpaid.paymentState,'unpaid');
 const unpaidCancelBody={consent:true,cancelAll:true},unpaidCancelPath='/api/v1/rentals/bookings/'+b2.bookingId+'/origin-cancel-all';
 const unpaidCancel=(body=unpaidCancelBody,token=b2.accessToken)=>call(unpaidCancelPath,body,{'X-Booking-Token':token});
 assert.equal(second.data.order.cancelAllEligible,true);
 assert.equal((await unpaidCancel({...unpaidCancelBody,consent:false})).status,400);
 assert.equal((await unpaidCancel(unpaidCancelBody,'wrong-token-long-enough')).status,404);
 const unpaidPosts=h.count.post+w.count.post;
 const abandoned=await unpaidCancel();assert.equal(abandoned.status,200);assert.equal(abandoned.data.status,'CANCELLED');
 assert.equal(abandoned.data.order.canonical.paymentState,'unpaid');assert.equal(abandoned.data.order.canonical.cancellationState,'done');
 assert.equal(abandoned.data.order.refundedTotal,0);assert.equal(abandoned.data.order.netPaid,0);
 assert.deepEqual((await unpaidCancel()).data,abandoned.data);
 const abandonedLookup=await fetch(new URL('/api/v1/rentals/bookings/'+b2.bookingId,base),{headers:{'X-Booking-Token':b2.accessToken}}).then(r=>r.json());
 assert.equal(abandonedLookup.status,'cancelled');assert.equal(abandonedLookup.paymentState,'unpaid');
 assert.equal(h.count.post+w.count.post,unpaidPosts);
 const reconciledAbandoned=await call('/api/v1/rentals/bookings/'+b2.bookingId+'/origin-reconcile',{}, {'X-Booking-Token':b2.accessToken});
 assert.equal(reconciledAbandoned.data.status,'CANCELLED');
 console.log('PASS owner-authenticated unpaid abandonment, zero refund and replay');
 const b3=await rental(94),room3=(await search(b3,'hotel')).data.offers[0],ticket3=(await search(b3,'wisata')).data.offers[0];
 w.expireConfirm();
 const partial=await submit(b3,{...payload,addons:[{provider:'hotel',offerKey:room3.offerKey,expectedTotalPrice:room3.totalPrice},{provider:'wisata',offerKey:ticket3.offerKey,expectedTotalPrice:ticket3.totalPrice}]});
 assert.equal(partial.status,200,JSON.stringify(partial.data));assert.equal(partial.data.status,'PARTIAL',JSON.stringify(partial.data));assert.equal(partial.data.order.paymentState,'paid');
 const failed=partial.data.addons.find(i=>i.provider==='wisata'),confirmed=partial.data.addons.find(i=>i.provider==='hotel');
 assert.equal(failed.refundEligible,true);assert.equal(confirmed.state,'CONFIRMED');assert.ok(confirmed.voucherCode);
 const refund=(body,headers={})=>call('/api/v1/rentals/bookings/'+b3.bookingId+'/origin-refund',body,{'X-Booking-Token':b3.accessToken,...headers});
 const request={consent:true,itemIds:[failed.itemId]};
 assert.equal((await refund(request,{'X-Booking-Token':'invalid-token-long-enough'})).status,404);
 assert.equal((await refund({...request,consent:false})).status,400);
 assert.equal((await refund({...request,itemIds:[confirmed.itemId]})).status,409);
 const posts=h.count.post+w.count.post,gets=w.count.getHold;
 const providerHold=[...w.holds.values()].find(v=>v.state==='expired');assert.ok(providerHold);
 const oldAmount=providerHold.offer.totalPrice;providerHold.offer.totalPrice=oldAmount+1;
 assert.notEqual((await refund(request)).status,200,'Mismatched provider amount must not authorize refund');
 providerHold.offer.totalPrice=oldAmount;
 const refunded=await refund(request);
 assert.equal(refunded.status,200,JSON.stringify(refunded.data));assert.equal(refunded.data.status,'PARTIAL');
 assert.equal(refunded.data.order.refundedTotal,failed.totalPrice);
 assert.equal(refunded.data.order.netPaid,refunded.data.order.allocatedTotal);
 assert.equal(refunded.data.order.pendingAllocation,0);
 assert.equal(refunded.data.addons.find(i=>i.itemId===failed.itemId).paymentState,'refunded');
 assert.ok(refunded.data.addons.find(i=>i.itemId===failed.itemId).refund.reference);
 assert.equal(refunded.data.addons.find(i=>i.itemId===confirmed.itemId).voucherCode,confirmed.voucherCode);
 assert.equal(h.count.post+w.count.post,posts,'Refund must not mutate providers');
 assert.equal(w.count.getHold,gets+2,'Each new refund attempt must verify provider state');
 const replayGets=w.count.getHold;
 assert.deepEqual((await refund(request)).data,refunded.data);
 assert.equal(w.count.getHold,replayGets,'Refund replay must not read or write providers');
 const lookup3=await call('/api/v1/rentals/lookup',{bookingId:b3.bookingId,customerPhone:'080000000000'});
 assert.equal(lookup3.status,200);
 // Phone lookup is intentionally read-only; compare all durable receipt data
 // after removing only the authenticated cancellation action hints.
 const privateReceipt=structuredClone(refunded.data);
 assert.equal(privateReceipt.order.cancelAllEligible,true);
 assert.ok(Number.isSafeInteger(privateReceipt.order.primaryRefundEstimate));
 assert.ok(privateReceipt.addons.some(i=>i.cancelEligible===true));
 delete privateReceipt.order.cancelAllEligible;delete privateReceipt.order.primaryRefundEstimate;
 for(const item of privateReceipt.addons)delete item.cancelEligible;
 assert.deepEqual(lookup3.data.originBasket,privateReceipt);
 console.log('PASS Rust Worker/D1 partial refund: terminal fixture evidence, wrong amount rejected, exact refund, voucher preserved, owner guard and replay');
 const b4=await rental(98),room4=(await search(b4,'hotel')).data.offers[0],ticket4=(await search(b4,'wisata')).data.offers[0];
 h.expireConfirm();
 const allAttempted=await submit(b4,{...payload,addons:[{provider:'hotel',offerKey:room4.offerKey,expectedTotalPrice:room4.totalPrice},{provider:'wisata',offerKey:ticket4.offerKey,expectedTotalPrice:ticket4.totalPrice}]});
 assert.equal(allAttempted.status,200,JSON.stringify(allAttempted.data));
 assert.equal(allAttempted.data.status,'PARTIAL');assert.equal(allAttempted.data.addons.find(x=>x.provider==='hotel').state,'CONFIRM_FAILED');
 assert.equal(allAttempted.data.addons.find(x=>x.provider==='wisata').state,'CONFIRMED');
 const partialHeaders={'X-Booking-Token':b4.accessToken};
 const partialCancel=()=>call('/api/v1/rentals/bookings/'+b4.bookingId+'/origin-cancel-all',{consent:true,cancelAll:true},partialHeaders);
 assert.equal((await partialCancel()).status,409);
 const failed4=allAttempted.data.addons.find(x=>x.state==='CONFIRM_FAILED');
 const refund4=await call('/api/v1/rentals/bookings/'+b4.bookingId+'/origin-refund',{consent:true,itemIds:[failed4.itemId]},partialHeaders);
 assert.equal(refund4.status,200,JSON.stringify(refund4.data));
 const partialDone=await partialCancel();assert.equal(partialDone.status,200,JSON.stringify(partialDone.data));assert.equal(partialDone.data.status,'CANCELLED');assert.ok(!partialDone.data.order.cancelAllEligible);assert.equal(partialDone.data.order.pendingAllocation,0);
 assert.deepEqual((await partialCancel()).data,partialDone.data);
 const priceBooking=await rental(102);
 const priceOffer=(await search(priceBooking,'hotel')).data.offers[0];
 h.priceDrift();
 const beforePriceConfirm=h.count.confirm;
 const priceResult=await submit(priceBooking,{...payload,addons:[{provider:'hotel',offerKey:priceOffer.offerKey,expectedTotalPrice:priceOffer.totalPrice}]});
 assert.equal(priceResult.status,200,JSON.stringify(priceResult.data));
 assert.equal(priceResult.data.status,'REVIEW_REQUIRED');assert.equal(priceResult.data.order.paymentState,'unpaid');
 assert.equal(priceResult.data.addons[0].state,'RELEASED');assert.equal(priceResult.data.addons[0].errorCode,'OFFER_CHANGED');
 assert.equal(h.count.confirm,beforePriceConfirm);
 assert.equal(priceResult.data.addons[0].observedTotalPrice,priceOffer.totalPrice+1);
 const retry={...payload,addons:[],retryFrom:priceResult.data.order.reviewToken,reviewConsent:true};
 assert.ok(retry.retryFrom);
 assert.equal((await submit(priceBooking,{...retry,reviewConsent:false})).status,400);
 const reviewed=await submit(priceBooking,retry);
 assert.equal(reviewed.status,200,JSON.stringify(reviewed.data));
 assert.equal(reviewed.data.status,'CONFIRMED');assert.equal(reviewed.data.order.totalPrice,priceBooking.totalPrice);
 assert.deepEqual(reviewed.data.addons,[]);assert.equal(reviewed.data.order.correlationId,'TRN-'+priceBooking.bookingId+'-R2');
 assert.deepEqual((await submit(priceBooking,retry)).data,reviewed.data);
 assert.equal(h.count.confirm,beforePriceConfirm);
 console.log('PASS price change of one rupiah stops charge and releases exact unpaid hold');
 console.log('PASS actual Rust independent confirmation after failed paid line');
 console.log('PASS actual Rust Worker/D1 origin checkout with provider fixtures: multiple offers, one receipt, lost response GET, replay, owner guard and reverse release');
 }else{
 const b=await rental();
 assert.equal((await direct(b,'hotel','capabilities')).data.ready,true);
 assert.equal((await direct(b,'hotel','capabilities',{}, {'X-Booking-Token':'invalid-token-long-enough'})).status,404);
 assert.equal((await direct(b,'hotel','capabilities',{}, {Origin:'https://not-approved.example'})).status,403);
 w.disable();assert.equal((await direct(b,'wisata','capabilities')).status,503);w.enable();
 const offer=(await search(b,'hotel')).data.offers[0];assert.ok(offer?.offerKey);
 assert.equal(offer.totalPrice,123000);
 assert.equal((await direct(b,'hotel','hold',{offerKey:offer.offerKey,consent:false})).data.code,'CONSENT_REQUIRED');assert.equal(h.count.post,0);
 assert.equal((await direct(b,'hotel','hold',{offerKey:'a'.repeat(64),consent:true})).status,422);assert.equal(h.count.post,0);
 const payload={offerKey:offer.offerKey,consent:true};
 assert.equal((await direct(b,'hotel','hold',payload)).data.code,'ADDON_UNKNOWN');
 assert.equal(h.count.created,1);
 const pending=await direct(b,'hotel','status');assert.equal(pending.data.order.state,'creating');
 const held=await direct(b,'hotel','hold',payload);assert.equal(held.status,200,JSON.stringify(held.data));assert.equal(held.data.order.state,'held');
 assert.equal(h.count.created,1);
 const confirm=await direct(b,'hotel','confirm');assert.equal(confirm.status,200,JSON.stringify(confirm.data));assert.equal(confirm.data.order.state,'reserved');assert.equal(confirm.data.order.paymentState,'unpaid');
 assert.ok(confirm.data.order.voucherCode);assert.equal((await direct(b,'hotel','confirm')).data.order.voucherCode,confirm.data.order.voucherCode);assert.equal(h.count.confirm,1);
 assert.equal((await direct(b,'hotel','release')).status,409);assert.equal(h.count.release,0);
 const ticket=(await search(b,'wisata')).data.offers[0];assert.equal(ticket.totalPrice,246000);
 assert.equal((await direct(b,'wisata','hold',{offerKey:ticket.offerKey,consent:true})).status,400);assert.equal(w.count.post,0);
 const t=await direct(b,'wisata','hold',{offerKey:ticket.offerKey,consent:true,email:'fixture@example.invalid'});
 assert.equal(t.status,200,JSON.stringify(t.data));assert.equal(t.data.order.externalRef,confirm.data.order.externalRef);
 const release=await direct(b,'wisata','release');assert.equal(release.data.order.state,'cancelled');
 assert.equal((await direct(b,'wisata','release')).data.order.state,'cancelled');assert.equal(w.count.release,1);
 assert.equal((await direct(b,'wisata','confirm')).status,409);
 const b2=await rental(),ticket2=(await search(b2,'wisata')).data.offers[0];
 assert.equal((await direct(b2,'wisata','hold',{offerKey:ticket2.offerKey,consent:true,email:'fixture@example.invalid'})).status,200);
 const paid=await direct(b2,'wisata','confirm');assert.equal(paid.data.order.state,'reserved');assert.equal(paid.data.order.paymentState,'paid');
 const b3=await rental(),room3=(await search(b3,'hotel')).data.offers[0];h.rejectNext();
 const rejected=await direct(b3,'hotel','hold',{offerKey:room3.offerKey,consent:true});assert.equal(rejected.status,409,JSON.stringify(rejected.data));
 assert.equal((await direct(b3,'hotel','status')).data.order.state,'rejected');
 console.log('PASS local Worker/D1 + isolated provider fixtures: gate, booking token/origin, consent, price cache, unknown replay, shared reference, confirm/release, payment and rejection.');
 }
}finally{
 await Promise.all([h,w].map(f=>new Promise(resolve=>f.server.close(resolve))));
}

// When CI supplies the pinned Hotel candidate, replace the mock Hotel server
// with the real worker module and a disposable SQLite D1 adapter.
if(!originQA&&process.env.LOCAL_QA_HOTEL_SOURCE){
 const dir=resolve(process.env.LOCAL_QA_HOTEL_SOURCE);
 const {default:worker}=await import(pathToFileURL(resolve(dir,'src/worker.mjs')).href);
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(resolve(dir,'db/schema.sql'),'utf8'));
 db.exec(readFileSync(resolve(dir,'db/seed.sql'),'utf8'));
 db.prepare('INSERT INTO api_clients(name,token_hash,token_prefix) VALUES(?,?,?)')
   .run('transport-fixture',createHash('sha256').update(tokenFor('hotel')).digest('hex'),'local-test');
 const D1={prepare(sql){return{bind(...args){const s=db.prepare(sql);return{
   first:async()=>s.get(...args)||null,all:async()=>({results:s.all(...args)}),
   run:async()=>{const r=s.run(...args);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}
 };}};},async batch(stmts){db.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const env={DB:D1,LODGING_INTEROP_ENABLED:'true',LODGING_OFFER_SIGNING_KEY:'local-fixture-only-lodging-signing-key'};
 const server=createServer(async(req,res)=>{
   try{
     let body='';for await(const chunk of req)body+=chunk;
     const headers=new Headers();for(const [k,val] of Object.entries(req.headers)){if(typeof val==='string')headers.set(k,val);}
     const request=new Request('http://127.0.0.1:8790'+req.url,{method:req.method,headers,...(body?{body}:{})});
     const result=await worker.fetch(request,env,{waitUntil:p=>p.catch(()=>{})});
     res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
   }catch(e){console.error('Real Hotel fixture error:',e.message);res.writeHead(500,{'Content-Type':'application/json'});res.end('{"code":"FIXTURE_FAILURE"}');}
 });
 await new Promise((resolve,reject)=>server.listen(8790,'127.0.0.1',resolve).on('error',reject));
 try{
   const b=await rental();
   const found=await search(b,'hotel');assert.equal(found.status,200,JSON.stringify(found.data));assert.ok(found.data.offers.length);
   const offer=found.data.offers[0],payload={offerKey:offer.offerKey,consent:true};
   const held=await direct(b,'hotel','hold',payload);assert.equal(held.status,200,JSON.stringify(held.data));assert.equal(held.data.order.state,'held');
   const confirmed=await direct(b,'hotel','confirm');assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));assert.equal(confirmed.data.order.state,'reserved');
   assert.equal(confirmed.data.order.paymentState,'unpaid');assert.match(confirmed.data.order.voucherCode,/^HB-[A-F0-9]{16}$/);
   assert.equal((await direct(b,'hotel','confirm')).data.order.voucherCode,confirmed.data.order.voucherCode);
   const saved=db.prepare('SELECT * FROM lodging_holds WHERE external_ref=?').get(confirmed.data.order.externalRef);
   assert.equal(saved.state,'reserved');assert.equal(saved.customer_name,null);assert.equal(saved.customer_phone,null);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings WHERE id=?').get(confirmed.data.order.voucherCode).n,1);
   const lookup=await call('/api/v1/rentals/lookup',{bookingId:b.bookingId,customerPhone:'080000000000'});
   assert.equal(lookup.status,200,JSON.stringify(lookup.data));assert.equal(lookup.data.addonOrders[0].voucherCode,confirmed.data.order.voucherCode);
   assert.equal(lookup.data.accessToken,undefined);assert.equal(lookup.data.customerPhone,undefined);
   const b2=await rental(),offer2=(await search(b2,'hotel')).data.offers[0];
   const h2=await direct(b2,'hotel','hold',{offerKey:offer2.offerKey,consent:true});assert.equal(h2.status,200,JSON.stringify(h2.data));
   const released=await direct(b2,'hotel','release');assert.equal(released.data.order.state,'cancelled');
   assert.equal(db.prepare('SELECT state FROM lodging_holds WHERE external_ref=?').get(released.data.order.externalRef).state,'cancelled');
   console.log('PASS actual JogjaStay lodging source + actual Rust Worker HTTP: hold, confirm, replay, release, persisted voucher and masked lookup; disposable databases only.');
 }finally{await new Promise(resolve=>server.close(resolve));db.close();}
}
