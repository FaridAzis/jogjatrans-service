import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {closedStaging as version} from './pm030-postrotation-baseline.mjs';

const cases=[
  ['STY','E1',['TRN','WIS']],['WIS','E1',['STY','TRN']],
  ['STY','E6',['TRN','WIS']],['TRN','E6',['STY','WIS']],['WIS','E6',['STY','TRN']],
];
const sourceSha={STY:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',TRN:'fb5fb5aceec586a171aba58b93593d859d28d231',WIS:'50442e84425a71079462715dd6e714895264b90f'};
const roomIds=['R0801','R0802'];
const fixtureVehicles=['HONDA_VARIO_125','NMAX','SCOOPY'];
const iso=t=>typeof t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(t)&&Number.isFinite(Date.parse(t));
const rupiah=n=>Number.isSafeInteger(n)&&n>=0;

export function prepareCases(audit,availability,now) {
  assert.equal(audit.result,'PASS_READONLY_FIXTURE_AUDIT');
  assert.ok(Number.isFinite(now)&&iso(audit.observedAt)&&now-Date.parse(audit.observedAt)>=0&&now-Date.parse(audit.observedAt)<=24*3600000,'Fresh protected fixture audit required');
  assert.equal(availability.rolloutArtifact,15686614588);
  const stay=audit.providers.find(p=>p.provider==='STY'),trans=audit.providers.find(p=>p.provider==='TRN'),wisata=audit.providers.find(p=>p.provider==='WIS');
  assert.equal(stay.version,version.STY);
  assert.equal(trans.version,version.TRN);
  assert.equal(stay.hotel,'H08');
  assert.deepEqual(stay.rows.map(r=>r.resourceId).sort(),roomIds);
  assert.ok(stay.rows.every(r=>r.overlapping===0&&r.capacity>=1),'Stay audited dates have overlapping commitments');
  assert.ok(wisata.fixtureId===66&&wisata.markedIsolated&&wisata.eligible&&wisata.overlapping===0&&wisata.capacity===1);
  const vehicles=fixtureVehicles.filter(id=>{
    const rows=trans.rows.filter(r=>r.resourceId===id);
    return rows.length===1&&rows[0].overlapping===0&&rows[0].otherHistory===0;
  });
  assert.ok(vehicles.length>=2,'Two non-overlapping staged rental models with no unrelated history required');
  const rows=new Map(availability.observations.map(x=>[x.check,x.result]));
  const lodging=rows.get('STY-fixture'),rental=rows.get('TRN-fixture'),ticket=rows.get('WIS-fixture');
  assert.ok(lodging?.selectable&&rental?.selectable&&ticket?.selectable,'Public inventory evidence missing');
  const dates=ticket.availability.filter(t=>t.remaining===1&&t.date>=audit.inventoryWindow.start&&t.date<audit.inventoryWindow.end&&Date.parse(t.date)>now)
    .map(t=>t.date).filter(date=>lodging.windows.some(w=>w.date===date&&w.rooms.every(r=>r.selectable))&&rental.windows.some(w=>w.date===date&&w.availableModels>=2)).sort();
  assert.ok(new Set(dates).size===dates.length&&dates.length>=2,'Two matching staged dates required');
  return {scope:'Staging fixture candidates only; no approval, reservation or mutation',versions:version,isolatedDestination:66,rooms:roomIds,vehicleCandidates:vehicles,dates,
  fixtureReview:{
    stay:{hotel:stay.hotel,rooms:stay.rows.map(({resourceId,otherHistory})=>({resourceId,otherHistory})),
      restriction:'Use only a fresh approved date; never touch an existing booking.'},
    transport:{primary:vehicles.slice(0,2),reserve:vehicles.slice(2)},
    wisata:{fixtureId:wisata.fixtureId,capacity:wisata.capacity},
  },cases:cases.map(([origin,scenario,peers])=>({
    origin,scenario,peers,addonLines:scenario==='E1'?4:null,requiresIndependentOutage:scenario==='E6',
  })),gates:{ownerSlotApproval:'REQUIRED',freshInventoryAndCredentials:'REQUIRED',recoveryCancelRefundRollback:'REQUIRED',mutatingRun:'NOT_QUEUED'}};
}

export function validateCaseProof(record) {
  const spec=cases.find(([origin,scenario])=>origin===record?.origin&&scenario===record?.scenario);
  assert.ok(spec&&iso(record.observedAt));
  assert.match(record.correlationId,new RegExp('^'+spec[0]+'-[A-Z0-9][A-Z0-9-]{5,95}$'));
  assert.equal(record.closedBaselineVersion,version[spec[0]]);
  const candidate=record.origin==='TRN'&&record.scenario==='E6'?
    '7bcdd8fb3205613b549c3307e9d3b46a77c2796a':sourceSha[spec[0]];
  assert.equal(record.runtimeSourceSha,candidate);
  assert.match(record.runtimeVersion,spec[0]==='WIS'?/^dpl_[A-Za-z0-9]+$/:/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  assert.ok(rupiah(record.primaryTotal)&&record.primaryTotal>0&&Array.isArray(record.addons)&&record.addons.length>0);
  assert.ok(record.allHoldsValidBeforePayment===true&&record.exactPriceAccepted===true&&record.paymentAttempts===1);
  assert.equal(record.paymentReference,'PAY-'+record.correlationId);
  assert.equal(record.replayedPaymentReference,record.paymentReference);
  const counts=Object.fromEntries(spec[2].map(p=>[p,0]));
  for(const item of record.addons){
    assert.ok(Object.hasOwn(counts,item.provider)&&rupiah(item.total)&&item.total>0);
    assert.ok(item.voucherIssued===true&&item.confirmations===1&&item.stockRestored===true&&item.journalTerminal===true);
    assert.equal(item.paymentReference,record.paymentReference);
    assert.equal(item.refund,item.expectedRefund);
    assert.ok(rupiah(item.refund)&&item.refund<=item.total);
    if(item.provider==='TRN')assert.equal(item.refund,Math.floor(item.total*90/100));
    counts[item.provider]++;
  }
  for(const count of Object.values(counts))assert.ok(count<=3);
  if(record.scenario==='E1')assert.ok(Object.values(counts).every(count=>count===2));
  else assert.ok([record.scopedPeerOutageObserved,record.unknownConfirmationObserved,record.scheduledRecoveryVerified,record.reconciledWithSameReference].every(flag=>flag===true));
  const total=record.primaryTotal+record.addons.reduce((sum,item)=>sum+item.total,0);
  assert.ok(rupiah(total));
  assert.equal(record.paymentTotal,total);
  assert.equal(record.allocatedTotal,total);
  assert.ok(rupiah(record.primaryRefund)&&record.primaryRefund<=record.primaryTotal);
  assert.equal(record.primaryRefund,record.expectedPrimaryRefund);
  if(record.origin==='TRN')assert.equal(record.primaryRefund,Math.floor(record.primaryTotal*90/100));
  assert.equal(record.totalRefund,record.primaryRefund+record.addons.reduce((sum,item)=>sum+item.refund,0));
  assert.ok([record.primaryStockRestored,record.terminal,record.rollbackVerified].every(flag=>flag===true)&&record.duplicateConfirmations===0);
  return {origin:record.origin,scenario:record.scenario,correlationId:record.correlationId,evidenceChecks:'PASS_SCHEMA_AND_BUSINESS_ASSERTIONS_ONLY'};
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  const [auditFile,availabilityFile]=process.argv.slice(2);
  assert.ok(auditFile&&availabilityFile,'Supply the protected ownership and public preflight JSON artifacts');
  const read=file=>JSON.parse(readFileSync(file,'utf8'));
  const plan=prepareCases(read(auditFile),read(availabilityFile),Date.now());
  writeFileSync('pm030-internal-case-candidates.json',JSON.stringify(plan,null,2)+'\n');
}
