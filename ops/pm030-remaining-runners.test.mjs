import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyIndependence} from './pm030-formal-independence-evidence.mjs';
import {validateWindow,observeWindow} from './pm030-monitor-24h.mjs';
import {observeScheduledRecovery} from './pm030-staging-e1.mjs';
import {projectSyncState} from './pm030-sync-inbox-observer.mjs';
import {verifyWorkerOrigin} from './pm030-worker-origin-evidence.mjs';
import {verifyE6Staging} from './pm030-verify-e6-staging.mjs';
import {report} from './pm030-sync-lag-report.mjs';

const names={STY:'hotel',TRN:'transport',WIS:'wisata'};
const ids=Object.keys(names);
const paths=ids.flatMap(from=>ids.filter(to=>to!==from).map(to=>[from,to]));
const start=Date.parse('2026-12-01T03:00:00.000Z'),day=86400000;
const at=(delta=0)=>new Date(start+delta).toISOString();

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
 const eventIds=Object.fromEntries(paths.map(([from,to])=>[from+'>'+to,{eventId:names[from]+':1000000000300',committedAt:at(1000),recoveryRequired:from==='STY'&&to==='TRN'}]));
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

test('E6 staging evidence requires each reviewed provider, its refund rule and restored baseline',()=>{
  const providers=[
    ['STY','8da98aa2-938a-44b4-a69f-c975a4906074','5cd4353bd4e95522d01a4eaf3cedab68a3a0399a','WIS'],
    ['TRN','050cd542-3eaf-46f8-ae54-5bd4fc4a0456','fb5fb5aceec586a171aba58b93593d859d28d231','STY'],
    ['WIS','dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe','50442e84425a71079462715dd6e714895264b90f','TRN'],
  ];
  const batch={scope:'INTERNAL_E6_ISOLATED_STAGING',approvedRun:'https://github.com/FaridAzis/jogjatrans-service/actions/runs/123',
    environment:'interop-staging',approvalVerified:true,cases:providers.map(([origin,version,sha,peer])=>{
      const correlationId=origin+'-SYNTHETIC',paymentReference='PAY-'+correlationId;
      const primaryRefund=origin==='TRN'?90:100;
      const addonRefund=peer==='TRN'?90:100;
      return {origin,scenario:'E6',correlationId,paymentReference,observedAt:at(2000),closedBaselineVersion:version,
        runtimeSourceSha:sha,runtimeVersion:version,restoredVersion:version,schedulerRestored:true,faultRemoved:true,
        unrelatedRecoveryRows:0,schedulerAttempts:1,primaryTotal:100,paymentTotal:200,allocatedTotal:200,
        primaryRefund,expectedPrimaryRefund:primaryRefund,totalRefund:primaryRefund+addonRefund,
        allHoldsValidBeforePayment:true,exactPriceAccepted:true,paymentAttempts:1,replayedPaymentReference:paymentReference,
        scopedPeerOutageObserved:true,unknownConfirmationObserved:true,scheduledRecoveryVerified:true,reconciledWithSameReference:true,
        primaryStockRestored:true,terminal:true,rollbackVerified:true,duplicateConfirmations:0,
        addons:[{provider:peer,total:100,voucherIssued:true,confirmations:1,stockRestored:true,journalTerminal:true,
          paymentReference,refund:addonRefund,expectedRefund:addonRefund}]};
    })};
  assert.equal(verifyE6Staging(batch).cases.length,3);
  for(const change of [copy=>copy.cases[1].restoredVersion='v-wrong',
    copy=>copy.cases[0].unrelatedRecoveryRows=1,copy=>copy.cases[2].schedulerAttempts=0,
    copy=>copy.cases[1].primaryRefund=100]){
    const altered=structuredClone(batch);
    change(altered);
    assert.throws(()=>verifyE6Staging(altered));
  }
});
