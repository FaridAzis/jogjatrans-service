import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedFixtures,auditDirection} from './pm030-catalog-event-readonly.mjs';
import {verifyCatalogStaging} from './pm030-catalog-staging-evidence.mjs';
import {verifyIndependence} from './pm030-formal-independence-evidence.mjs';
import {validateWindow,observeWindow} from './pm030-monitor-24h.mjs';
import {observeScheduledRecovery} from './pm030-staging-e1.mjs';
import {projectSyncState} from './pm030-sync-inbox-observer.mjs';
import {verifyWorkerOrigin} from './pm030-worker-origin-evidence.mjs';
import {report} from './pm030-sync-lag-report.mjs';

const names={STY:'hotel',TRN:'transport',WIS:'wisata'};
const ids=Object.keys(names);
const paths=ids.flatMap(from=>ids.filter(to=>to!==from).map(to=>[from,to]));
const start=Date.parse('2026-12-01T03:00:00.000Z'),day=86400000;
const at=(delta=0)=>new Date(start+delta).toISOString();

test('catalog HTTPS checker refuses an unrelated fixture even if sequence is valid',async()=>{
 const fixture={after:4,sequence:5,eventId:'hotel:catalog:5',resourceId:'isolated-66',type:'catalog.changed',occurredAt:at(1000)};
 function reader(resourceId){
  return async(url,token,status)=>{
   const after=Number(new URL(url).searchParams.get('after'));
   if(after<0){assert.equal(status,400);return;}
   const event={...fixture,resourceId,provider:'hotel',priceChanged:true,capacityChanged:false};
   return after===4?{hasMore:false,nextCursor:5,events:[event]}:{hasMore:false,nextCursor:after,events:[]};
  };
 }
 assert.equal((await auditDirection({sender:'STY',receiver:'WIS'},'local',reader('isolated-66'),fixture)).fixture.eventId,fixture.eventId);
 assert.equal((await auditDirection({sender:'STY',receiver:'WIS'},'local',reader('another-resource'),fixture)).result,'FAIL_AUTHENTICATED_FEED_READ');
});

test('catalog correlation requires all six routes and unchanged receipt after replay',()=>{
 const fixtures=Object.fromEntries(ids.map(id=>[id,{after:4,sequence:5,eventId:names[id]+':catalog:5',resourceId:'isolated-'+id,type:'catalog.changed',occurredAt:at(1000)}]));
 const manifest={scope:'INTERNAL_CATALOG_SYNTHETIC_HTTPS',startUtc:at(),endUtc:at(7200000),fixtures};
 assert.deepEqual(approvedFixtures(manifest,start,start+7200000),fixtures);
 const checks=['invalid-cursor','authenticated-schema','replay-consistent-prefix','next-page-monotonic','exact-approved-catalog-fixture'].map(key=>({key,pass:true}));
 const https={result:'PASS_SIX_FEED_READS',observedAt:at(1200),results:paths.map(([sender,receiver])=>({sender,receiver,checks,result:'PASS_AUTHENTICATED_FEED_READ',fixture:fixtures[sender]}))};
 const first={scope:manifest.scope,observedAt:at(1900),complete:true,directions:paths.map(([from,to])=>({from,to,eventId:fixtures[from].eventId,
  result:'PASS_PERSISTED_DELIVERY',published:1,received:1,matched:1,missing:[],unexpected:[],p95ReceiptLagMs:500,receivedAt:at(1500)}))};
 const replay=structuredClone(first);replay.observedAt=at(3000);
 assert.equal(verifyCatalogStaging(manifest,https,first,replay).receipts.length,6);
 replay.directions[0].received=2;
 assert.throws(()=>verifyCatalogStaging(manifest,https,first,replay));
});

test('collector skips missing time and reporter demands measured coverage',async()=>{
 const request={scope:'INTERNAL_PROVIDER_INBOX_READ_ONLY',startUtc:at(),endUtc:at(day)};
 assert.deepEqual(validateWindow(request,start+1000),{start,end:start+day});
 assert.throws(()=>validateWindow(request,start+120000));
 let now=start;
 const rows=[];
 const count=await observeWindow({startUtc:at(),start,end:start+day},
  async()=>paths.map(([from,to])=>({from,to,ok:true,observedAt:new Date(now).toISOString(),events:[]})),
  async measured=>rows.push(...measured),{clock:()=>now,delay:async ms=>{now+=ms;}});
 assert.equal(count,1440);
 assert.equal(now,start+day);
 assert.equal(report(rows,[],at(),at(day),'internal').complete,false);
 assert.equal(report(rows,[],at(),at(day),'internal').directions.length,6);
});

test('source-specific scheduler success requires genuine staged inbox evidence and recovery state',()=>{
 const eventIds=Object.fromEntries(paths.map(([from,to])=>[from+'>'+to,{eventId:names[from]+':300',committedAt:at(1000),recoveryRequired:from==='STY'&&to==='TRN'}]));
 const manifest={scope:'INTERNAL_PROVIDER_INBOX_READ_ONLY',startUtc:at(),endUtc:at(day),expected:eventIds};
 const inbox=paths.map(([from,to])=>({from,to,ok:true,observedAt:at(5000),events:[{id:eventIds[from+'>'+to].eventId,committedAt:at(1000)}]}));
 const state=paths.map(([from,to])=>({from,to,ok:true,observedAt:at(5000),state:projectSyncState({
  provider:names[from],syncState:'current',failures:0,lastAttemptMs:start+3000,lastSuccessMs:start+4500,nextAttemptMs:start+10000,
 },names[from])}));
 assert.throws(()=>verifyWorkerOrigin(inbox,state,manifest));
 state.push({from:'STY',to:'TRN',ok:true,observedAt:at(2500),state:{syncState:'failed',failures:1,lastAttemptMs:start+2000}});
 assert.equal(verifyWorkerOrigin(inbox,state,manifest).evidence.length,6);
 assert.throws(()=>verifyWorkerOrigin(inbox.slice(1),state,manifest));
});

test('scheduler completion keeps same payment, hold identities, voucher and full allocation',async()=>{
 const initial={status:'UNKNOWN',order:{paymentState:'paid',paymentReference:'PAY',pendingAllocation:100},addons:[
  {itemId:'L1',holdId:'H1',provider:'wisata',state:'CONFIRM_UNKNOWN',errorCode:'OUTCOME_UNKNOWN',totalPrice:100},
  {itemId:'L2',holdId:'H2',provider:'hotel',state:'CONFIRMED',voucherCode:'V2'},
 ]};
 const view={status:'CONFIRMED',order:{paymentReference:'PAY',allocatedTotal:240,totalPrice:240,pendingAllocation:0},
  addons:[{itemId:'L1',holdId:'H1',voucherCode:'V1'},initial.addons[1]]};
 const options={initial,read:async()=>view,state:async()=>({state:'done',attempts:1,deadlineMs:10}),beforeDeadline:()=>true,expectedUnknownPeer:'wisata'};
 assert.equal((await observeScheduledRecovery(options)).attempts,1);
 view.addons[0].holdId='substituted';
 await assert.rejects(observeScheduledRecovery(options));
});

test('PR-16 blocks reused disposable or pre-isolation bookings',()=>{
 const cases=['TRIP_OFF','PEER_OFF','MONITOR_OFF'].map((kind,index)=>{
  const isolated=['TRP','WIS','MON'][index];
  const ids={STY:'HB-'+String(index).repeat(16),TRN:'RT-'+String(index).repeat(10),WIS:'WJ-'+String(index).repeat(8)};
  return {kind,isolated,isolation:{origin:'staging',proven:true,evidenceId:'fixture-id',baselineVersion:'v1'},recovery:{healthy:true,version:'v1'},
   confirmedUnavailableAt:at(1),restoredAt:at(3),bookings:Object.entries(ids).filter(([provider])=>provider!==isolated).map(([provider,id])=>({
    provider,id,ownerReadVerified:true,receiptVerified:true,stockRestored:true,policy:provider==='TRN'?'pickup':'native_simulated',observedAt:at(2),
   }))};
 });
 const evidence={scope:'PR16_APPROVED_ISOLATED_STAGING',approvalVerified:true,approvedRun:'https://github.com/owner/repo/actions/runs/123',cases};
 assert.equal(verifyIndependence(evidence).verifiedBookingRecords,8);
 evidence.cases[0].bookings[0].observedAt=at(0);
 assert.throws(()=>verifyIndependence(evidence));
});
