import assert from 'node:assert/strict';
import test from 'node:test';
import {runTransE6} from './pm030-trans-e6-staging.mjs';
import {prepareCatalogFixtureManifest} from './pm030-sync-inbox-observer.mjs';

test('Trans E6 lifecycle keeps one payment and verifies the 90 percent rental refund',async()=>{
 const id='RT-01ABCDEF23',date='2027-02-27',endDate='2027-02-28',token='synthetic-lookup-token-only';
 const root='/rentals/bookings/'+id, reference='PAY-TRN-'+id;
 const initial={status:'UNKNOWN',order:{paymentReference:reference,paymentState:'paid',totalPrice:130,pendingAllocation:20},
  addons:[{provider:'hotel',state:'CONFIRMED',totalPrice:10,itemId:'L1',voucherCode:'H'},
   {provider:'wisata',state:'CONFIRM_UNKNOWN',totalPrice:20,itemId:'L2',errorCode:'OUTCOME_UNKNOWN'}]};
 const final={status:'CONFIRMED',order:{...initial.order,allocatedTotal:130,pendingAllocation:0},
  addons:[initial.addons[0],{...initial.addons[1],state:'CONFIRMED',voucherCode:'W'}]};
 let checkoutCalls=0,recoveryReads=0,cancelCalls=0,cancelled=false;
 const trans=async (path,{body,headers}={})=>{
  if(path.startsWith('/rentals/vehicles?'))return {vehicles:[{id:'SCOOPY',unitsAvailable:cancelled?2:1}]};
  assert.equal(headers['X-Booking-Token'],token);
  if(path===root)return {bookingId:id,customerName:'PM030-TRN-E6-7',vehicleId:'SCOOPY',startDate:date,endDate,totalPrice:100};
  if(path===root+'/options')return {offers:[{resourceId:body.provider==='hotel'?'R0802':'66',offerKey:body.provider,totalPrice:body.provider==='hotel'?10:20}]};
  if(path===root+'/origin-checkout'){
   if(!body)return checkoutCalls===0?{status:'NONE'}:final;
   assert.equal(body.method,'simulated_prepaid');
   assert.equal(body.addons.length,2);
   checkoutCalls++;
   return initial;
  }
  assert.equal(path,root+'/origin-cancel-all');
  cancelCalls++;cancelled=true;
  return {status:'CANCELLED',order:{primaryCancellation:{refundAmount:90},refundedTotal:120},
    addons:final.addons.map(line=>({...line,state:'CANCELLED',refund:{amount:line.totalPrice}}))};
 };
 const evidence=await runTransE6({trans,stay:async()=>[{roomId:'R0802',unitsAvailable:cancelled?4:3}],
   wisata:async()=>({remaining:cancelled?1:0}),fixture:{id,date,endDate,vehicleId:'SCOOPY',roomStock:4,rentalStock:2,ticketStock:1},
   bookingToken:token,run:'7',readRecovery:async booking=>{
    assert.equal(booking,id);
    return {state:recoveryReads++?'done':'pending',attempts:recoveryReads-1,deadlineMs:1000};
   },beforeDeadline:()=>true,evidence:{}});
 assert.equal(evidence.result,'PASS_TRN_E6_HTTP_FLOW');
 assert.equal(evidence.scheduledRecoveryAttempts,1);
 assert.equal(checkoutCalls,2);
 assert.equal(cancelCalls,2);
 assert.ok(!JSON.stringify(evidence).includes(token));
});

test('catalog fixture preparation rejects multiple outbox events for one approved resource',async()=>{
 const start=Date.parse('2026-12-04T03:00:00Z'),at=ms=>new Date(start+ms).toISOString();
 const approval={scope:'INTERNAL_CATALOG_SYNTHETIC_HTTPS',startUtc:at(0),endUtc:at(7200000),after:{STY:10,TRN:20,WIS:30}};
 const row=(resourceId,after)=>({resourceId,sequence:after+1,type:'catalog.changed',committedAt:at(1000)});
 const manifest=await prepareCatalogFixtureManifest(approval,async(_code,id,after)=>[row(id,after)],start+2000);
 assert.equal(manifest.fixtures.TRN.eventId,'transport:catalog:21');
 assert.equal(manifest.fixtures.WIS.resourceId,'66');
 await assert.rejects(prepareCatalogFixtureManifest(approval,async(_code,id,after)=>[row(id,after),row(id,after)],start+2000),/exactly one/);
});

test('independence execution restores isolation even when the native booking driver fails',async()=>{
 const {runIndependenceCase}=await import('./pm030-independence-staging.mjs');
 const visits=[];
 await assert.rejects(runIndependenceCase({
  kind:'PEER_OFF',isolated:'TRN',run:'7',date:'2027-02-27',endDate:'2027-02-28',
  clients:{STY:async path=>{visits.push(path);throw new Error('controlled fixture error');},WIS:async()=>assert.fail('unexpected Wisata request')},
  requireRemainingTime:()=>{},
  verifyIsolation:async code=>{
   assert.equal(code,'TRN');
   return {proven:true,origin:'staging',evidenceId:'isolated-fixture-7',baselineVersion:'worker-v1'};
  },
  restore:async code=>{
   visits.push('restore-'+code);
   return {healthy:true,version:'worker-v1'};
  },
 }),/controlled fixture error/);
 assert.deepEqual(visits,['/rooms?checkIn=2027-02-27&checkOut=2027-02-28','restore-TRN']);
});
