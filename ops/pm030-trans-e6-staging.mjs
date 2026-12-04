import assert from 'node:assert/strict';
import {observeScheduledRecovery} from './pm030-staging-e1.mjs';
import {readWorkerRecovery} from './pm030-sync-inbox-observer.mjs';
import {withE6WorkerSchedule} from './pm030-e6-worker-scheduler.mjs';

// The protected rollout owns booking creation, deployment and cleanup of any
// unpaid fixture. This lifecycle only settles the approved, pre-armed booking.
// Use the owner-scoped GET to confirm the live Worker sees both partner configurations.
export async function waitForTransPartnerRuntime({read,pause,report,requiresCheckout=false}){
 for(let attempt=0;attempt<6;attempt++){
  const booking=await read();
  const providers=booking.directBookingProviders;
  report.runtimePartnerConfiguration={
   hotel:Array.isArray(providers)&&providers.includes('hotel'),
   wisata:Array.isArray(providers)&&providers.includes('wisata'),
   originCheckout:booking.originCheckout===true,
  };
  const {hotel,wisata,originCheckout}=report.runtimePartnerConfiguration;
  if(hotel&&wisata&&originCheckout===requiresCheckout)return;
  if(attempt<5)await pause(2000);
 }
 throw new Error('Trans live runtime partner configuration did not match the approved phase');
}

export async function runTransE6({trans,stay,wisata,fixture,bookingToken,run,runtimeVersion,deadline,
 readPayment,readRecovery=id=>readWorkerRecovery('TRN',id,runtimeVersion),beforeDeadline,evidence}) {
 evidence.lastCheck='fixture';
 const {id,date,endDate,vehicleId,roomStock,rentalStock,ticketStock}=fixture;
 assert.match(id,/^RT-[A-F0-9]{10}$/);
 assert.match(run,/^\d{1,20}$/);
 assert.match(bookingToken,/^[A-Za-z0-9_-]{16,256}$/);
 assert.ok(['HONDA_VARIO_125','NMAX','SCOOPY'].includes(vehicleId));
 assert.match(date,/^\d{4}-\d{2}-\d{2}$/);
 assert.match(endDate,/^\d{4}-\d{2}-\d{2}$/);
 assert.ok(endDate>date&&[roomStock,rentalStock,ticketStock].every(n=>Number.isSafeInteger(n)&&n>0));
 assert.equal(ticketStock,1);

 const root='/rentals/bookings/'+id;
 const auth={'X-Booking-Token':bookingToken};
 const send=(suffix,body)=>trans(root+suffix,{method:'POST',headers:auth,body});
 const read=(suffix='')=>trans(root+suffix,{headers:auth});
 evidence.lastCheck='owned-booking-and-empty-checkout';
 const booking=await read();
 assert.equal(booking.bookingId,id);
 assert.equal(booking.customerName,'PM030-TRN-E6-'+run);
 assert.equal(booking.vehicleId,vehicleId);
 assert.equal(booking.startDate,date);
 assert.equal(booking.endDate,endDate);
 const primary=booking.totalPrice;
 assert.ok(Number.isSafeInteger(primary)&&primary>0);
 assert.equal((await read('/origin-checkout')).status,'NONE');

 async function stock(delta){
  const fleet='/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate,type:'motor',withDriver:'false'});
  const rooms='/rooms?'+new URLSearchParams({checkIn:date,checkOut:endDate});
  const ticket='/destinations/66/availability?'+new URLSearchParams({date,qty:'1'});
  const [vehicles,hotel,quota]=await Promise.all([trans(fleet),stay(rooms),wisata(ticket)]);
  assert.equal(vehicles.vehicles.find(row=>row.id===vehicleId)?.unitsAvailable??0,rentalStock-delta);
  assert.equal(hotel.find(row=>row.roomId==='R0802')?.unitsAvailable,roomStock-delta);
  assert.equal(quota.remaining,ticketStock-delta);
 }

 const choices=[];
 const destination=await wisata('/destinations/66');
 const region={'kota-yogyakarta':'Kota Yogyakarta','kabupaten-sleman':'Sleman','kabupaten-bantul':'Bantul',
  'kabupaten-gunungkidul':'Gunungkidul','kabupaten-kulon-progo':'Kulon Progo'}[destination.region];
 assert.ok(region&&Number(destination.id)===66&&destination.description==='Isolated PM030 batch fixture');
 evidence.peerAdmission={};
 for(const [provider,resourceId,last] of [['hotel','R0802',endDate],['wisata','66',date]]){
  evidence.lastCheck=provider+'-capabilities';
  const capabilities=await send('/options',{provider,directAction:'capabilities'});
  assert.equal(capabilities.ready,true,'Provider capabilities are not ready');
  evidence.lastCheck=provider+'-offer';
  const {offers}=await send('/options',{provider,directAction:'offers',region:provider==='hotel'?'Sleman':region,startDate:date,endDate:last,quantity:1});
  assert.ok(Array.isArray(offers),'Provider offer response is invalid');
  const choice=offers.filter(row=>row.resourceId===resourceId);
  evidence.peerAdmission[provider]={offers:offers.length,matchingFixtures:choice.length};
  assert.equal(choice.length,1,'One approved offer required per provider');
  const offer=choice[0];
  assert.match(offer.offerKey,/^[a-f0-9]{64}$/,'Invalid partner offer key');
  assert.equal(offer.startDate,date);
  assert.equal(offer.endDate,last);
  assert.equal(offer.regionId,provider==='hotel'?'diy:kabupaten-sleman':'diy:'+destination.region);
  assert.equal(offer.quantity,1);
  assert.equal(offer.currency,'IDR');
  assert.equal(offer.simulation,true);
  assert.ok(Number.isSafeInteger(offer.totalPrice)&&offer.totalPrice>0);

  choices.push({provider,offerKey:choice[0].offerKey,expectedTotalPrice:choice[0].totalPrice});
 }
 const payload={method:'simulated_prepaid',consent:true,email:'pm030-trn-e6-'+run+'@example.test',addons:choices};
 const checkout=()=>send('/origin-checkout',payload);
 const readStatus=()=>read('/origin-checkout');
 const reference='PAY-TRN-'+id;
 const expected=primary+choices.reduce((sum,item)=>sum+item.expectedTotalPrice,0);
 const cancel=()=>send('/origin-cancel-all',{consent:true,cancelAll:true});
 Object.assign(evidence,{bookingId:id,correlationId:reference.slice(4),result:'STARTED'});
 async function exercise(){
  assert.ok(beforeDeadline(Number.MAX_SAFE_INTEGER),'Insufficient time to settle the synthetic rental');
  evidence.lastCheck='checkout-and-unknown-confirmation';
  const initial=await checkout();
  assert.equal(initial.status,'UNKNOWN');
  assert.equal(initial.order?.paymentReference,reference);
  assert.equal(initial.order.totalPrice,expected);
  assert.equal(initial.order.paymentState,'paid');
  assert.equal(initial.addons.find(line=>line.provider==='hotel')?.state,'CONFIRMED');
  await stock(1);
  const payment=await readPayment(id);
  assert.equal(payment.reference,reference);
  assert.equal(payment.amount,expected);
  assert.equal(payment.paidBy,'origin:'+reference);
  assert.ok(typeof payment.paidAt==='string'&&Number.isFinite(Date.parse(payment.paidAt)));
  assert.equal(payment.heldLines,2);
  evidence.lastCheck='scheduled-recovery';
  const {view,attempts}=await observeScheduledRecovery({initial,read:readStatus,
   state:()=>readRecovery(id),beforeDeadline,expectedUnknownPeer:'wisata'});
  assert.equal(view.order.allocatedTotal,expected);
  assert.equal(view.order.paymentState,'paid');
  assert.equal(view.order.paymentReference,reference);
  assert.deepEqual(view.addons.map(line=>[line.provider,line.totalPrice]).sort(),
   choices.map(choice=>[choice.provider,choice.expectedTotalPrice]).sort());
  assert.ok(view.addons.every(line=>line.voucherCode));
  assert.equal(new Set(view.addons.map(line=>line.voucherCode)).size,2);
  // Replay only once the scheduler has resolved the confirmation outcome.
  evidence.lastCheck='confirmed-checkout-replay';
  const replay=await checkout();
  assert.equal(replay.status,'CONFIRMED');
  assert.equal(replay.order?.paymentReference,reference);
  assert.equal(replay.order.paymentState,'paid');
  assert.equal(replay.order.allocatedTotal,expected);
  const voucherSnapshot=lines=>lines.map(({itemId,voucherCode})=>[itemId,voucherCode]).sort();
  assert.deepEqual(voucherSnapshot(replay.addons),voucherSnapshot(view.addons));
  assert.deepEqual(await readPayment(id),payment,'Checkout replay changed the durable payment record');
  evidence.paymentReplayAfterRecovery=true;
  evidence.durablePayment={reference,amount:expected,heldLines:payment.heldLines,unchangedAfterReplay:true};
  evidence.lastCheck='refund-and-stock-restoration';
  const refunded=await cancel();
  assert.equal(refunded.status,'CANCELLED');
  assert.equal(refunded.order.primaryCancellation.refundAmount,Math.floor(primary*90/100));
  assert.equal(refunded.order.refundedTotal,Math.floor(primary*90/100)+expected-primary);
  assert.ok(refunded.addons.every(line=>line.state==='CANCELLED'&&line.refund?.amount===line.totalPrice));
  assert.deepEqual(await cancel(),refunded);
  await stock(0);
  Object.assign(evidence,{result:'PASS_TRN_E6_HTTP_FLOW',scheduledRecoveryAttempts:attempts,restored:true,
   reference,total:expected,refund:refunded.order.refundedTotal,primaryTotal:primary,primaryRefund:refunded.order.primaryCancellation.refundAmount});
 }
 try{
  evidence.lastCheck='temporary-scheduler-admission';
  if(runtimeVersion)await withE6WorkerSchedule({provider:'TRN',id,version:runtimeVersion,deadline,evidence},exercise);
  else await exercise();
 }catch(error){
  // Do not retry payment or release an ambiguous provider hold. Preserve its
  // journal for the protected workflow's owned recovery and rollback.
  evidence.result='FAIL_TRN_E6_HTTP_FLOW';
  evidence.requiresOwnedRecovery=true;
  throw error;
 }
 return evidence;
}
