import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const T='https://jogjatrans-interop-02.jogjawisata.workers.dev',S='https://jogjastay-interop-02.jogjawisata.workers.dev';
const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PM030_VERIFIED_WINDOW,'trans-e2-unpaid');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10),date=day(105),end=day(106);
const e={stage:'availability',scope:'E2 actual sold-out then explicit cancellation, no paid refund policy',run,date,result:'PENDING',cleaned:false,blockerIds:[]};
const name='PM030-TRN-E2-'+run,blockers=[];let rental,vehicle,createAttempt=false;
async function call(base,path,method='GET',body,headers={}){
 assert.ok(base===T||base===S);assert.ok(path.startsWith('/api/v1/'));
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await r.json()}catch{}e.lastHttp={service:base===T?'trans':'stay',method,status:r.status,code:typeof data?.code==='string'?data.code:null};return {status:r.status,data};
}
async function ok(base,path,method='GET',body,headers){const r=await call(base,path,method,body,headers);assert.equal(r.status,200);return r.data;}
const rooms='/api/v1/rooms?checkIn='+date+'&checkOut='+end;
const vehicles='/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate:end,type:'motor',withDriver:'false'});
async function roomStock(){const r=await ok(S,rooms);const x=r.find(x=>x.hotelId==='H08'&&x.roomId==='R0802');assert.ok(x&&Number.isSafeInteger(x.unitsAvailable));return x.unitsAvailable;}
async function vehicleStock(){const r=await ok(T,vehicles);return r.vehicles.find(x=>x.id===vehicle.id)?.unitsAvailable;}
const path=()=>'/api/v1/rentals/bookings/'+rental.bookingId;
const auth=()=>({'X-Booking-Token':rental.accessToken});
async function view(){return ok(T,path()+'/origin-checkout','GET',undefined,auth());}
async function abandon(){
 const z=await view();if(z.status!=='CANCELLED'){assert.equal(z.status,'REVIEW_REQUIRED');assert.equal(z.order.paymentState,'unpaid');assert.equal(z.order.processing,false);const d=await ok(T,path()+'/origin-cancel-all','POST',{consent:true,cancelAll:true},auth());assert.equal(d.status,'CANCELLED');assert.equal(d.order.refundedTotal,0);assert.equal(d.order.canonical.paymentState,'unpaid');}
 const b=await ok(T,path(),'GET',undefined,auth());assert.equal(b.status,'cancelled');assert.equal(b.paymentState,'unpaid');assert.equal(await vehicleStock(),vehicle.unitsAvailable);
}
async function verifyBlock(b){const r=await ok(S,'/api/v1/hotel-bookings/'+b.id,'GET',undefined,{'X-Booking-Email':encodeURIComponent(b.email)});assert.equal(r.guestEmail,b.email);assert.equal(r.guestName,b.name);assert.equal(r.source,'website');return r;}
async function release(){
 for(const b of blockers){assert.ok(b.id,'Ambiguous blocker create');const r=await verifyBlock(b);if(r.status!=='cancelled'){assert.equal(r.payment.status,'unpaid');const x=await ok(S,'/api/v1/hotel-bookings/'+b.id,'DELETE',{reason:'Synthetic staging cleanup'},{'X-Booking-Email':encodeURIComponent(b.email)});assert.equal(x.refund.amount,0);}assert.equal((await verifyBlock(b)).status,'cancelled');}
 if(blockers.length)assert.equal(await roomStock(),6);
}
try{
 assert.equal(await roomStock(),6);const v=await ok(T,vehicles);vehicle=v.vehicles.find(x=>x.available&&x.unitsAvailable>=2);assert.ok(vehicle&&Number.isSafeInteger(vehicle.totalPrice));
 e.stage='create-rental';createAttempt=true;const made=await call(T,'/api/v1/rentals/bookings','POST',{vehicleId:vehicle.id,startDate:date,endDate:end,withDriver:false,customerName:name,customerPhone:'080000000000',expectedTotalPrice:vehicle.totalPrice},{'Idempotency-Key':'pm030-trn-e2-'+run});e.createResponse={status:made.status,bookingIdPresent:typeof made.data?.bookingId==='string',originCheckout:made.data?.originCheckout===true,hotelAdvertised:Array.isArray(made.data?.directBookingProviders)&&made.data.directBookingProviders.includes('hotel')};if(typeof made.data?.bookingId==='string'&&typeof made.data?.accessToken==='string'){rental=made.data;e.rentalId=rental.bookingId;}assert.ok([200,201].includes(made.status));assert.ok(rental);assert.match(rental.bookingId,/^RT-[A-F0-9]{10}$/);assert.equal(rental.originCheckout,true);assert.ok(e.createResponse.hotelAdvertised);
 e.stage='fetch-offers';const offers=await ok(T,path()+'/options','POST',{provider:'hotel',directAction:'offers',region:'Sleman',startDate:date,endDate:end,quantity:1},auth());const o=offers.offers.find(x=>x.resourceId==='R0802');assert.ok(o&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);
 e.stage='fill-hotel-stock';for(let i=1;i<=6;i++){const n=name+'-BLOCK-'+i,email=n.toLowerCase()+'@example.test',b={name:n,email};blockers.push(b);const r=await call(S,'/api/v1/hotel-bookings','POST',{hotelId:'H08',roomId:'R0802',guestName:n,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:n},{'Idempotency-Key':'pm030-trn-e2-'+run+'-block-'+i});assert.equal(r.status,201);b.id=r.data.bookingId;assert.match(b.id,/^HB-[A-F0-9]{16}$/);const own=await verifyBlock(b);assert.equal(own.payment.status,'unpaid');assert.equal(await roomStock(),6-i);}
 assert.equal(await roomStock(),0);
 e.stage='checkout-sold-out';const payload={consent:true,method:'cash_on_pickup',addons:[{provider:'hotel',offerKey:o.offerKey,expectedTotalPrice:o.totalPrice}]};
 const d=await ok(T,path()+'/origin-checkout','POST',payload,auth());assert.equal(d.status,'REVIEW_REQUIRED');assert.equal(d.order.paymentState,'unpaid');assert.equal(d.order.paymentReference,null);assert.equal(d.order.allocatedTotal,0);assert.equal(d.addons[0].state,'HOLD_FAILED');assert.equal(d.addons[0].errorCode,'NOT_AVAILABLE');assert.equal(d.order.cancelAllEligible,true);
 assert.deepEqual(await ok(T,path()+'/origin-checkout','POST',payload,auth()),d);
 const reject=await call(T,path()+'/origin-checkout','POST',{...payload,addons:[],retryFrom:d.order.reviewToken,reviewConsent:false},auth());assert.equal(reject.status,400);assert.equal(reject.data.code,'REVIEW_CONSENT_REQUIRED');assert.equal((await view()).order.paymentState,'unpaid');
 const bad=await call(T,path()+'/origin-cancel-all','POST',{consent:false,cancelAll:true},auth());assert.equal(bad.status,400);
 e.stage='cancel-unpaid';const cancel={consent:true,cancelAll:true};const z=await ok(T,path()+'/origin-cancel-all','POST',cancel,auth());assert.equal(z.status,'CANCELLED');assert.equal(z.order.refundedTotal,0);assert.equal(z.order.netPaid,0);assert.equal(z.order.canonical.paymentState,'unpaid');assert.deepEqual(await ok(T,path()+'/origin-cancel-all','POST',cancel,auth()),z);
 await abandon();await release();e.stage='complete';e.result='PASS_API_E2_ABANDON';e.rejectedAddonPrice=o.totalPrice;e.primaryTotal=vehicle.totalPrice;
}catch(error){e.failure={stage:e.stage,name:error.name,line:String(error.stack??'').split('\n').find(l=>l.includes('pm030-trans-e2-retry.mjs'))?.trim()??null};throw error;}finally{
 try{await release();if(rental)await abandon();else assert.equal(createAttempt,false,'Ambiguous rental create');e.cleaned=true;}finally{e.blockerIds=blockers.filter(x=>x.id).map(x=>x.id);writeFileSync('pm030-trans-e2-retry.json',JSON.stringify(e,null,2)+'\n');}
}
