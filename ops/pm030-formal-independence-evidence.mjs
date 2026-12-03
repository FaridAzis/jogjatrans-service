import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const apps=['STY','TRN','WIS','TRP','MON'];
const cases=['TRIP_OFF','PEER_OFF','MONITOR_OFF'];
const booking={STY:/^HB-[A-F0-9]{16}$/,TRN:/^RT-[A-F0-9]{10}$/,WIS:/^WJ-[A-Z0-9]{8}$/};
const stamp=s=>{assert.ok(typeof s==='string'&&s.endsWith('Z'));const t=Date.parse(s);assert.ok(Number.isFinite(t));return t;};

export function verifyIndependence(evidence) {
 assert.equal(evidence.scope,'PR16_APPROVED_ISOLATED_STAGING');
 assert.equal(evidence.approvalVerified,true);
 assert.match(evidence.approvedRun,/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+$/);
 assert.equal(evidence.cases.length,cases.length);
 const ids=new Set();
 for(const kind of cases){
  const rows=evidence.cases.filter(row=>row.kind===kind);
  assert.equal(rows.length,1);
  const row=rows[0],before=stamp(row.confirmedUnavailableAt),after=stamp(row.restoredAt);
  assert.ok(after>before);
  if(kind==='TRIP_OFF')assert.equal(row.isolated,'TRP');
  if(kind==='MONITOR_OFF')assert.equal(row.isolated,'MON');
  if(kind==='PEER_OFF')assert.ok(Object.hasOwn(booking,row.isolated));
  assert.equal(row.isolation.proven,true);
  assert.equal(row.isolation.origin,'staging');
  assert.match(row.isolation.evidenceId,/^[A-Za-z0-9_.:-]{8,128}$/);
  assert.match(row.isolation.baselineVersion,/^[A-Za-z0-9_-]{1,128}$/);
  assert.equal(row.recovery.healthy,true);
  assert.equal(row.recovery.version,row.isolation.baselineVersion);
  assert.ok(apps.includes(row.isolated));
  const expected=Object.keys(booking).filter(provider=>provider!==row.isolated);
  assert.deepEqual(row.bookings.map(item=>item.provider).sort(),expected.sort());
  for(const item of row.bookings){
   assert.match(item.id,booking[item.provider]);
   assert.ok(!ids.has(item.id));ids.add(item.id);
   assert.ok(stamp(item.observedAt)>=before&&stamp(item.observedAt)<=after);
   assert.equal(item.ownerReadVerified,true);
   assert.equal(item.receiptVerified,true);
   assert.equal(item.policy,item.provider==='TRN'?'pickup':'native_simulated');
   assert.equal(item.stockRestored,true);
  }
 }
 return {scope:evidence.scope,approvedRun:evidence.approvedRun,result:'PASS_PR16_EVIDENCE_SCHEMA',cases:cases.length,verifiedBookingRecords:ids.size};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [file]=process.argv.slice(2);
 assert.ok(file,'Supply the collected PR-16 staging evidence JSON');
 console.log(JSON.stringify(verifyIndependence(JSON.parse(readFileSync(file,'utf8'))),null,2));
}
