import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

const syntheticPhone='080000000000';
const proof=(provider,id,policy,observedAt)=>({provider,id,policy,observedAt,ownerReadVerified:true,receiptVerified:true,stockRestored:true});

// Clients are the authenticated, pinned staging adapters supplied by the
// protected isolation window. The orchestrator does not deploy or shut down apps.
export async function runIndependenceCase({kind,isolated,run,date,endDate,clients,verifyIsolation,restore,
 cleanupTransUnpaid,requireRemainingTime}) {
 assert.match(run,/^\d{1,20}$/);
 assert.match(date,/^\d{4}-\d\d-\d\d$/);
 assert.match(endDate,/^\d{4}-\d\d-\d\d$/);
 assert.ok(endDate>date);
 const sequences={TRIP_OFF:['TRP'],PEER_OFF:['STY','TRN','WIS'],MONITOR_OFF:['MON']};
 assert.ok(Object.hasOwn(sequences,kind)&&sequences[kind].includes(isolated));
 for(const provider of ['STY','TRN','WIS'].filter(code=>code!==isolated)){
  assert.equal(typeof clients[provider],'function','Missing native client '+provider);
 }
 if(isolated!=='TRN')assert.equal(typeof cleanupTransUnpaid,'function','Missing guarded unpaid rental cleanup');
 requireRemainingTime();
 const initial=await verifyIsolation(isolated);
 assert.equal(initial.origin,'staging');
 assert.equal(initial.proven,true);
 assert.match(initial.evidenceId,/^[A-Za-z0-9_.:-]{8,128}$/);
 assert.match(initial.baselineVersion,/^[A-Za-z0-9_-]{1,128}$/);
 const confirmedUnavailableAt=new Date().toISOString();
 const bookings=[];
 let recovery;
 try{
  for(const [provider,execute] of Object.entries({STY:stayDirect,TRN:transDirect,WIS:wisataDirect})){
   if(provider===isolated)continue;
   requireRemainingTime();
   const live=await verifyIsolation(isolated);
   assert.equal(live.proven,true);
   assert.equal(live.origin,'staging');
   assert.equal(live.baselineVersion,initial.baselineVersion);
   const name='PM030-'+provider+'-'+kind+'-'+run;
   bookings.push(await execute(clients[provider],{name,date,endDate,cleanupTransUnpaid}));
  }
 }finally{
  recovery=await restore(isolated);
  assert.equal(recovery.healthy,true);
  assert.equal(recovery.version,initial.baselineVersion);
 }
 return {kind,isolated,isolation:initial,recovery,confirmedUnavailableAt,restoredAt:new Date().toISOString(),bookings};
}

async function stayDirect(call,{name,date,endDate}){
 const email=name.toLowerCase()+'@example.test';
 const availability=async()=>(await call('/rooms?'+new URLSearchParams({checkIn:date,checkOut:endDate}))).find(x=>x.hotelId==='H08'&&x.roomId==='R0802');
 const before=await availability();
 assert.ok(before?.unitsAvailable>0);
 const created=await call('/hotel-bookings',{method:'POST',status:201,headers:{'Idempotency-Key':name},
  body:{hotelId:'H08',roomId:'R0802',guestName:name,guestEmail:email,guestPhone:syntheticPhone,
   guests:1,checkIn:date,checkOut:endDate,lookupMode:'email',paymentMethod:'qris'}});
 assert.match(created.bookingId,/^HB-[A-F0-9]{16}$/);
 const path='/hotel-bookings/'+created.bookingId,headers={'X-Booking-Email':email};
 const own=async()=>{
  const row=await call(path,{headers});
  assert.equal(row.guestEmail,email);
  assert.equal(row.guestName,name);
  assert.equal(row.roomId,'R0802');
  return row;
 };
 let observedAt;
 try{
  assert.equal(created.totalPrice,before.totalPrice);
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable-1);
  assert.equal((await own()).payment.status,'unpaid');
  await call(path+'/pay',{method:'POST',headers,body:{method:'qris'}});
  const paid=await own();
  assert.equal(paid.payment.status,'paid');
  assert.equal(paid.payment.paidAmount,before.totalPrice);
  observedAt=new Date().toISOString();
 }finally{
  const current=await own();
  if(current.status!=='cancelled'){
   const cancelled=await call(path,{method:'DELETE',headers,body:{reason:'Synthetic PR-16 cleanup'}});
   if(current.payment.status==='paid')assert.equal(cancelled.refund.amount,before.totalPrice);
  }
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable);
 }
 return proof('STY',created.bookingId,'native_simulated',observedAt);
}

async function transDirect(call,{name,date,endDate,cleanupTransUnpaid}){
 const fleet='/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate,type:'motor',withDriver:'false'});
 const availability=async()=>(await call(fleet)).vehicles.find(x=>x.id==='SCOOPY');
 const before=await availability();
 assert.ok(before?.unitsAvailable>0);
 const created=await call('/rentals/bookings',{method:'POST',status:201,headers:{'Idempotency-Key':name},
  body:{vehicleId:'SCOOPY',startDate:date,endDate,withDriver:false,customerName:name,customerPhone:syntheticPhone,
   expectedTotalPrice:before.totalPrice,paymentMethod:'cash_on_pickup'}});
 assert.match(created.bookingId,/^RT-[A-F0-9]{10}$/);
 const path='/rentals/bookings/'+created.bookingId,headers={'X-Booking-Token':created.accessToken};
 const own=async()=>{
  const row=await call(path,{headers});
  assert.equal(row.customerName,name);
  assert.equal(row.vehicleId,'SCOOPY');
  assert.equal(row.totalPrice,before.totalPrice);
  assert.equal(row.paymentState,'unpaid');
  assert.equal(row.paymentChannel,'pickup');
  return row;
 };
 let observedAt;
 try{
  await own();
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable-1);
  observedAt=new Date().toISOString();
 }finally{
  await own();
  // This cleanup adapter must guard on booking ID, idempotency key, exact
  // name and unpaid state, and refuse a booking with any checkout journal.
  await cleanupTransUnpaid({id:created.bookingId,idempotencyKey:name,customerName:name,vehicleId:'SCOOPY'});
  assert.equal((await own()).status,'cancelled');
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable);
 }
 return proof('TRN',created.bookingId,'pickup',observedAt);
}

async function wisataDirect(call,{name,date}){
 const email=name.toLowerCase()+'@example.test';
 const availability=async()=>(await call('/destinations/66/availability?'+new URLSearchParams({date,qty:'1'}))).remaining;
 assert.equal((await call('/destinations/66')).description,'Isolated PM030 batch fixture');
 assert.equal(await availability(),1);
 const registered=await call('/auth/register',{method:'POST',status:201,body:{name,email,password:randomBytes(32).toString('base64url')}});
 assert.equal(registered.user?.email,email);
 assert.equal(registered.user?.role,'user');
 assert.ok(registered.token);
 const headers={Authorization:'Bearer '+registered.token};
 const created=await call('/bookings',{method:'POST',status:201,headers,body:{destination_id:66,visit_date:date,qty:1}});
 assert.match(created.code,/^WJ-[A-Z0-9]{8}$/);
 const path='/bookings/'+created.code;
 const own=async()=>{
  const row=await call(path,{headers});
  assert.equal(row.code,created.code);
  assert.equal(row.email,email);
  assert.equal(Number(row.destination_id),66);
  assert.equal(row.total,created.total);
  return row;
 };
 let observedAt;
 try{
  assert.equal(created.status,'PENDING');
  assert.equal(await availability(),0);
  await call(path+'/pay',{method:'POST',headers,body:{method:'qris'}});
  const paid=await own();
  assert.equal(paid.status,'PAID');
  assert.ok(paid.paid_at);
  observedAt=new Date().toISOString();
 }finally{
  const row=await own();
  if(row.status==='PAID'){
   const refunded=await call(path+'/refund',{method:'POST',headers,body:{reason:'Synthetic PR-16 cleanup'}});
   assert.equal(refunded.refund_amount,created.total);
  }else if(row.status==='PENDING'){
   await call(path+'/cancel',{method:'POST',headers});
  }
  assert.equal(await availability(),1);
 }
 return proof('WIS',created.code,'native_simulated',observedAt);
}
