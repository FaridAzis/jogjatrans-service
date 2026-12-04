import assert from 'node:assert/strict';
import test from 'node:test';
import {runTransE6, waitForTransPartnerRuntime} from './pm030-trans-e6-staging.mjs';
import {withE6WorkerSchedule} from './pm030-e6-worker-scheduler.mjs';
import {wisataRecoveryState} from './pm030-wisata-e6-cron.mjs';
import {runE6Phase} from './pm030-e6-phase.mjs';
import {verifyE6Staging} from './pm030-verify-e6-staging.mjs';
import {approvedFixtures} from './pm030-catalog-event-readonly.mjs';
import {collectBookingRows,prepareCatalogFixtureManifest,readWorkerRecovery,verifyWisataRecoveryQueue} from './pm030-sync-inbox-observer.mjs';

test('Trans E6 waits for both runtime partner configurations and rejects the wrong checkout gate',async()=>{
 const report={};
 let reads=0;
 let pauses=0;
 await waitForTransPartnerRuntime({read:async()=>++reads===1?{}:{directBookingProviders:['hotel','wisata']},
  pause:async()=>{pauses++;},report});
 assert.deepEqual(report.runtimePartnerConfiguration,{hotel:true,wisata:true,originCheckout:false});
 assert.equal(reads,2);
 assert.equal(pauses,1);
 await assert.rejects(waitForTransPartnerRuntime({read:async()=>({directBookingProviders:['hotel','wisata']}),
  pause:async()=>{},report,requiresCheckout:true}),/did not match the approved phase/);
});

test('Trans E6 lifecycle keeps one payment and verifies the 90 percent rental refund',async()=>{
 const id='RT-01ABCDEF23',date='2027-02-27',endDate='2027-02-28',token='synthetic-lookup-token-only';
 const root='/rentals/bookings/'+id, reference='PAY-TRN-'+id;
 const initial={status:'UNKNOWN',order:{paymentReference:reference,paymentState:'paid',totalPrice:130,pendingAllocation:20},
  addons:[{provider:'hotel',state:'CONFIRMED',totalPrice:10,itemId:'L1',voucherCode:'H'},
   {provider:'wisata',state:'CONFIRM_UNKNOWN',totalPrice:20,itemId:'L2',errorCode:'OUTCOME_UNKNOWN'}]};
 const final={status:'CONFIRMED',order:{...initial.order,allocatedTotal:130,pendingAllocation:0},
  addons:[initial.addons[0],{...initial.addons[1],state:'CONFIRMED',voucherCode:'W'}]};
 let checkoutCalls=0,recoveryReads=0,cancelCalls=0,cancelled=false;
 let hotelCapabilities={ready:true},hotelRegion='diy:kabupaten-sleman';
 const trans=async (path,{body,headers}={})=>{
  if(path.startsWith('/rentals/vehicles?'))return {vehicles:[{id:'SCOOPY',unitsAvailable:cancelled?2:1}]};
  assert.equal(headers['X-Booking-Token'],token);
  if(path===root)return {bookingId:id,customerName:'PM030-TRN-E6-7',vehicleId:'SCOOPY',startDate:date,endDate,totalPrice:100};
  if(path===root+'/options'){
   if(body.directAction==='capabilities')return body.provider==='hotel'?hotelCapabilities:{ready:true};
   assert.equal(body.region,body.provider==='hotel'?'Sleman':'Bantul');
   return {offers:[{resourceId:body.provider==='hotel'?'R0802':'66',offerKey:(body.provider==='hotel'?'a':'b').repeat(64),
    totalPrice:body.provider==='hotel'?10:20,startDate:body.startDate,endDate:body.endDate,
    regionId:body.provider==='hotel'?hotelRegion:'diy:kabupaten-bantul',quantity:1,currency:'IDR',simulation:true}]};
  }
  if(path===root+'/origin-checkout'){
   if(!body)return checkoutCalls===0?{status:'NONE'}:final;
   assert.equal(body.method,'simulated_prepaid');
   assert.equal(body.addons.length,2);
   checkoutCalls++;
   if(checkoutCalls===1)return initial;
   assert.ok(recoveryReads>=2,'Checkout replay must wait for scheduled recovery');
   return final;
  }
  assert.equal(path,root+'/origin-cancel-all');
  cancelCalls++;cancelled=true;
  return {status:'CANCELLED',order:{primaryCancellation:{refundAmount:90},refundedTotal:120},
    addons:final.addons.map(line=>({...line,state:'CANCELLED',refund:{amount:line.totalPrice}}))};
 };
 const execute=()=>runTransE6({trans,stay:async()=>[{roomId:'R0802',unitsAvailable:cancelled?4:3}],
   wisata:async path=>path==='/destinations/66'?{id:66,description:'Isolated PM030 batch fixture',region:'kabupaten-bantul'}:{remaining:cancelled?1:0},
   fixture:{id,date,endDate,vehicleId:'SCOOPY',roomStock:4,rentalStock:2,ticketStock:1},
   bookingToken:token,run:'7',readPayment:async()=>({reference,amount:130,paidBy:'origin:'+reference,paidAt:'2026-12-04T14:00:00Z',heldLines:2}),
   readRecovery:async booking=>{
    assert.equal(booking,id);
    return {state:recoveryReads++?'done':'pending',attempts:recoveryReads-1,deadlineMs:1000};
   },beforeDeadline:()=>true,evidence:{}});
 hotelCapabilities={};
 await assert.rejects(execute(),/Provider capabilities are not ready/);
 hotelCapabilities={ready:false};
 await assert.rejects(execute(),/Provider capabilities are not ready/);
 hotelCapabilities={ready:true};
 hotelRegion='diy:kabupaten-bantul';
 await assert.rejects(execute(),/diy:kabupaten-sleman/);
 assert.equal(checkoutCalls,0);
 hotelRegion='diy:kabupaten-sleman';
 const evidence=await execute();
 assert.equal(evidence.result,'PASS_TRN_E6_HTTP_FLOW');
 assert.equal(evidence.scheduledRecoveryAttempts,1);
 assert.equal(evidence.paymentReplayAfterRecovery,true);
 assert.equal(checkoutCalls,2);
 assert.equal(cancelCalls,2);
 assert.ok(!JSON.stringify(evidence).includes(token));
});

test('E6 closes a failed prepayment case and stops after unknown checkout or failed rollback',async()=>{
 const events=[];
 const rollback=async()=>{events.push('rollback');return {restored:true,providers:[]};};
 const safe=await runE6Phase({provider:'WIS',rollback,diagnose:()=> 'operation-failed',execute:async report=>{
  report.restored=true;
  events.push('cleanup');
  throw Object.assign(new Error('raw private detail'),{httpStatus:503,apiCode:'DIRECT_BOOKING_NOT_READY'});
 }});
 assert.deepEqual(events,['cleanup','rollback']);
 assert.equal(safe.safeToContinue,true);
 assert.equal(safe.passed,false);
 assert.equal(safe.report.httpStatus,503);
 assert.equal(safe.report.failedCheck,'operation-failed');
 assert.ok(!JSON.stringify(safe).includes('raw private detail'));
 const uncertain=await runE6Phase({provider:'WIS',rollback,execute:async report=>{
  report.checkoutStarted=true;
  throw new Error('unknown settlement');
 }});
 assert.equal(uncertain.safeToContinue,false);
 const unclosed=await runE6Phase({provider:'TRN',execute:async report=>Object.assign(report,{result:'PASS_TRN_E6_HTTP_FLOW',restored:true}),rollback:async()=>({restored:false,providers:[]})});
 assert.equal(unclosed.safeToContinue,false);
 assert.equal(unclosed.report.result,'FAIL_E6_ROLLBACK');
});

test('E6 evidence keeps a verified Wisata result even when Trans fails',()=>{
 const restored={restored:true,runtimeRestored:true,schedulerRestored:true};
 const wisata={...restored,scenario:'E6',provider:'WIS',result:'PASS_E6_HTTP_FLOW',checkoutStarted:true,scheduledRecoveryAttempts:1,cronInvocations:1,
  correlationId:'WIS-WJ-AABBCCDD', reference:'PAY-WIS-WJ-AABBCCDD',total:500,refund:500};
 const trans={scenario:'E6',provider:'TRN',result:'FAIL_TRANS_E6_PREPAYMENT_RESTORED',restored:true,runtimeRestored:true,checkoutStarted:false};
 const journals=Object.fromEntries(['jogjastay-interop-02','jogjatrans-interop-02','wisata'].map(id=>[id,{before:2,after:3,preserved:true}]));
 const cursors=Object.fromEntries(['STY>TRN','STY>WIS','TRN>STY','TRN>WIS','WIS>STY','WIS>TRN'].map(id=>[id,1000000000001]));
 const batch={scope:'INTERNAL_E6_ISOLATED_STAGING',approvalVerified:true,approvedRun:'https://github.com/FaridAzis/jogjatrans-service/actions/runs/1',environment:'interop-staging',
  cases:[{...restored,provider:'STY',result:'PASS_E6_HTTP_FLOW',evidenceRun:47313268386},wisata,trans],
  phases:[{provider:'WIS',restored:true,journals,cursors},{provider:'TRN',restored:true}],result:'FAIL_STAGING_E6_RUNTIME_RESTORED_OR_UNCHANGED'};
 const proof=verifyE6Staging(batch);
 assert.deepEqual(proof.cases.map(row=>row.result),['PASS','PASS','INCOMPLETE']);
 assert.equal(proof.result,'PARTIAL_E6_EVIDENCE');
 assert.throws(()=>verifyE6Staging({...batch,result:'PASS_STAGING_E6_ALL_ORIGINS'}));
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

test('booking observer preserves sanitized Wisata 401 evidence for both inbound directions',async t=>{
 const keys=['PM030_INBOX_MONITOR_APPROVED','TURSO_STAGING_AUTH_TOKEN','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN'];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
 process.env.PM030_INBOX_MONITOR_APPROVED='true';
 process.env.TURSO_STAGING_AUTH_TOKEN='synthetic-test-credential';
 delete process.env.CLOUDFLARE_ACCOUNT_ID;
 delete process.env.CLOUDFLARE_API_TOKEN;
 t.mock.method(globalThis,'fetch',async()=>new Response('private response body',{status:401}));
 const now=Date.now();
 const rows=await collectBookingRows(new Date(now-1000).toISOString(),now+30000);
 assert.equal(rows.length,6);
 assert.deepEqual(rows.filter(row=>row.to==='WIS').map(({from,ok,failure})=>({from,ok,failure})),[
  {from:'STY',ok:false,failure:{storage:'TURSO',httpStatus:401}},
  {from:'TRN',ok:false,failure:{storage:'TURSO',httpStatus:401}},
 ]);
 assert.doesNotMatch(JSON.stringify(rows),/private response body|synthetic-test-credential/);
});

test('catalog evidence rejects a syntactically valid resource outside the approved fixture set',async()=>{
 const start=Date.parse('2026-12-04T03:00:00Z'),end=start+7200000;
 const approval={scope:'INTERNAL_CATALOG_SYNTHETIC_HTTPS',startUtc:new Date(start).toISOString(),endUtc:new Date(end).toISOString(),after:{STY:0,TRN:0,WIS:0}};
 const manifest=await prepareCatalogFixtureManifest(approval,async(_code,resourceId)=>[{resourceId,sequence:1,type:'catalog.changed',committedAt:new Date(start+1000).toISOString()}],start+2000);
 manifest.fixtures.WIS.resourceId='67';
 assert.throws(()=>approvedFixtures(manifest,start,end),/Unexpected catalog fixture for WIS/);
});

test('E6 worker recovery requires a pinned version before accessing D1',async t=>{
 const original=process.env.PM030_E6_RECOVERY_READ_APPROVED;
 process.env.PM030_E6_RECOVERY_READ_APPROVED='true';
 t.after(()=>{if(original===undefined)delete process.env.PM030_E6_RECOVERY_READ_APPROVED;else process.env.PM030_E6_RECOVERY_READ_APPROVED=original;});
 await assert.rejects(readWorkerRecovery('TRN','RT-01ABCDEF23','unreviewed'),/Pin the reviewed temporary Worker version/);
});

test('Trans E6 pre-check rejects unrelated recovery work before paying',async t=>{
 const keys=['PM030_E6_RECOVERY_READ_APPROVED','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN'];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
 process.env.PM030_E6_RECOVERY_READ_APPROVED='true';
 process.env.CLOUDFLARE_ACCOUNT_ID='synthetic-account';
 process.env.CLOUDFLARE_API_TOKEN='synthetic-token';
 const version='12345678-1234-1234-1234-1234567890ab',db='87654321-4321-4321-4321-ba0987654321';
 const active=[{versions:[{version_id:version,percentage:100}]}];
 let unrelated=0;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const path=new URL(url).pathname;
  let result;
  if(path.endsWith('/d1/database'))result=[{uuid:db,name:'jogjatrans-interop-02-demo-db'}];
  else if(path.endsWith('/deployments'))result=active;
  else if(path.endsWith('/versions/'+version))result={id:version,resources:{bindings:[{type:'d1',name:'DB',id:db},{type:'plain_text',name:'BOOKING_EVENT_SCOPE',text:'staging'}]}};
  else{
   assert.ok(path.endsWith('/'+db+'/query'));
   const {sql}=JSON.parse(options.body);
   assert.match(sql,/^SELECT /);
   result=[{success:true,results:sql.includes('COUNT(*)')?[{n:unrelated}]:[]}];
  }
  return Response.json({success:true,result});
 });
 await readWorkerRecovery('TRN','RT-01ABCDEF23',version,{beforeCheckout:true});
 unrelated=1;
 await assert.rejects(readWorkerRecovery('TRN','RT-01ABCDEF23',version,{beforeCheckout:true}),/Another staging recovery job exists/);
});

test('Wisata E6 rejects pending recovery work and expiring logs before checkout',async t=>{
 const keys=['PM030_WISATA_E6_CRON_APPROVED','TURSO_STAGING_AUTH_TOKEN'];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
 process.env.PM030_WISATA_E6_CRON_APPROVED='true';
 process.env.TURSO_STAGING_AUTH_TOKEN='synthetic-token';
 let unrelated=0,expiring=0;
 const retentionDeadline=Date.now()+30*60000;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(new URL(url).pathname,'/v2/pipeline');
  const [query,close]=JSON.parse(options.body).requests;
  assert.equal(close.type,'close');
  assert.match(query.stmt.sql,/^SELECT /);
  const aggregate=query.stmt.sql.includes('COUNT(*)');
  const count=query.stmt.sql.includes('FROM interop_log')?expiring:unrelated;
  const result={affected_row_count:0,cols:aggregate?[{name:'n'}]:[],
   rows:aggregate?[[{type:'integer',value:String(count)}]]:[]};
  return Response.json({baton:null,results:[{type:'ok',response:{result}},{type:'ok'}]});
 });
 const admission={beforeCheckout:true,retentionDeadline};
 await verifyWisataRecoveryQueue('WJ-ABCDEFGH',admission);
 expiring=1;
 await assert.rejects(verifyWisataRecoveryQueue('WJ-ABCDEFGH',admission),/could delete staging history/);
 unrelated=1;
 await assert.rejects(verifyWisataRecoveryQueue('WJ-ABCDEFGH',admission),/Another staging recovery job exists/);
});

test('Worker E6 scheduler refuses log loss and restores closed cron after a failed case',async t=>{
 const keys=['PM030_E6_SCHEDULER_APPROVED','PM030_E6_RECOVERY_READ_APPROVED','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN'];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
 Object.assign(process.env,{PM030_E6_SCHEDULER_APPROVED:'true',PM030_E6_RECOVERY_READ_APPROVED:'true',
  CLOUDFLARE_ACCOUNT_ID:'f'.repeat(32),CLOUDFLARE_API_TOKEN:'synthetic-token'});
 const id='RT-01ABCDEF23',version='12345678-1234-1234-1234-1234567890ab',db='87654321-4321-4321-4321-ba0987654321';
 const deadline=Date.now()+30*60000;
 const flags={BOOKING_EVENT_SCOPE:'staging',RENTAL_ORIGIN_RECOVERY_ENABLED:'true',
  RENTAL_ORIGIN_STAGING_E6_ENABLED:'true',RENTAL_ORIGIN_STAGING_E6_BOOKING_ID:id,INTEROP_LOG_ENABLED:'true'};
 const bindings=[{type:'d1',name:'DB',id:db},...Object.entries(flags).map(([name,text])=>({type:'plain_text',name,text}))];
 const deployment=[{versions:[{version_id:version,percentage:100}]}];
 let schedules=[],expiring=1;
 const writes=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const path=new URL(url).pathname;
  let result;
  if(path.endsWith('/deployments'))result=deployment;
  else if(path.endsWith('/versions/'+version))result={id:version,resources:{bindings}};
  else if(path.endsWith('/d1/database'))result=[{uuid:db,name:'jogjatrans-interop-02-demo-db'}];
  else if(path.endsWith('/'+db+'/query')){
   const {sql,params}=JSON.parse(options.body);
   assert.match(sql,/^SELECT /);
   if(sql.includes('FROM interop_log')){
    assert.deepEqual(params,[new Date(deadline+3600000-90*86400000).toISOString()]);
    result=[{success:true,results:[{n:expiring}]}];
   }else result=[{success:true,results:sql.includes('COUNT(*)')?[{n:0}]:[]}];
  }else{
   assert.ok(path.endsWith('/workers/scripts/jogjatrans-interop-02/schedules'));
   if(options.method==='PUT'){
    schedules=JSON.parse(options.body);
    writes.push(schedules);
   }
   result=schedules;
  }
  return Response.json({success:true,result});
 });
 const evidence={};
 const options={provider:'TRN',id,version,deadline,evidence};
 await assert.rejects(withE6WorkerSchedule(options,()=>assert.fail('case must not run')),/could delete staging history/);
 assert.deepEqual(writes,[]);
 expiring=0;
 await assert.rejects(withE6WorkerSchedule(options,async()=>{
  assert.deepEqual(schedules,[{cron:'*/2 * * * *'}]);
  throw new Error('isolated case failure');
 }),/isolated case failure/);
 assert.deepEqual(writes,[[{cron:'*/2 * * * *'}],[]]);
 assert.equal(evidence.schedulerRestored,true);
});

test('Wisata E6 invokes recovery only for a due owned job on the pinned alias',async t=>{
 const keys=['PM030_WISATA_E6_CRON_APPROVED','TURSO_STAGING_AUTH_TOKEN'];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}});
 Object.assign(process.env,{PM030_WISATA_E6_CRON_APPROVED:'true',TURSO_STAGING_AUTH_TOKEN:'synthetic-token'});
 const deadline=Date.now()+30*60000,id='WJ-ABCDEFGH';
 const credential='a'.repeat(64);
 let attempts=0,aliasChecks=0,other=0;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/booking-events/cron')){
   assert.equal(new URL(url).origin,'https://jogjawisata-interop-staging.vercel.app');
   assert.equal(aliasChecks,1);
   assert.equal(options.headers.Authorization,'Bearer '+credential);
   attempts++;
   return Response.json({status:'disabled',recovery:{status:'ok',processed:1}});
  }
  const [request]=JSON.parse(options.body).requests;
  const sql=request.stmt.sql;
  assert.match(sql,/^SELECT /);
  const data=sql.includes('COUNT(*)')?{n:sql.includes('interop_log')?0:other}:
   {state:attempts?'done':'pending',attempts,nextAttemptMs:Date.now()-1000,deadlineMs:deadline};
  const result={affected_row_count:0,cols:Object.keys(data).map(name=>({name})),rows:[Object.values(data).map(value=>
   ({type:typeof value==='number'?'integer':'text',value:String(value)}))]};
  return Response.json({baton:null,results:[{type:'ok',response:{result}},{type:'ok'}]});
 });
 const evidence={};
 const state=wisataRecoveryState({id,deadline,credential,evidence,verifyAlias:async()=>{aliasChecks++;}});
 other=1;
 await assert.rejects(state(),/Another staging recovery job exists/);
 assert.equal(attempts,0);
 other=0;
 assert.equal((await state()).state,'done');
 assert.equal((await state()).attempts,1);
 assert.deepEqual(evidence,{cronInvocations:1});
});
