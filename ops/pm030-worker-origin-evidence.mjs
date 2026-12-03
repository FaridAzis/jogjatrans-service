import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ids=['STY','TRN','WIS'];
const pairs=ids.flatMap(from=>ids.filter(to=>to!==from).map(to=>[from,to]));
const utc=value=>{
 assert.ok(typeof value==='string'&&value.endsWith('Z')&&Number.isFinite(Date.parse(value)));
 return Date.parse(value);
};
export function verifyWorkerOrigin(receipts,telemetry,manifest){
 assert.equal(manifest.scope,'INTERNAL_PROVIDER_INBOX_READ_ONLY');
 const start=utc(manifest.startUtc),end=utc(manifest.endUtc);
 assert.ok(end>start&&end<=Date.now());
 const evidence=[];
 for(const [from,to] of pairs){
  const direction=from+'>'+to;
  const expected=manifest.expected[direction];
  assert.match(expected.eventId,/^(?:hotel|transport|wisata):\d+$/);
  const expectedTime=utc(expected.committedAt);
  assert.ok(expectedTime>=start&&expectedTime<=end);
  const delivered=receipts.filter(row=>row.from===from&&row.to===to&&row.ok&&
   row.events.some(event=>event.id===expected.eventId&&utc(event.committedAt)===expectedTime))
   .map(row=>utc(row.observedAt)).filter(time=>time>=expectedTime&&time<=end).sort((a,b)=>a-b)[0];
  assert.ok(delivered,'Missing actual staging receipt '+direction);
  const samples=telemetry.filter(row=>row.from===from&&row.to===to&&row.ok&&row.state&&
   utc(row.observedAt)>=start&&utc(row.observedAt)<=end).sort((a,b)=>utc(a.observedAt)-utc(b.observedAt));
  const current=samples.find(row=>row.state.syncState==='current'&&row.state.failures===0&&
   row.state.lastSuccessMs>=expectedTime&&row.state.lastSuccessMs<=utc(row.observedAt)&&row.state.lastAttemptMs<=row.state.lastSuccessMs);
  assert.ok(current,'Missing successful scheduler state '+direction);
  const failure=samples.find(row=>row.state.syncState==='failed'&&row.state.failures>0&&row.state.lastAttemptMs>=start&&row.state.lastAttemptMs<=utc(row.observedAt));
  const recovered=failure?samples.find(row=>utc(row.observedAt)>utc(failure.observedAt)&&row.state.syncState==='current'&&row.state.failures===0&&
   row.state.lastSuccessMs>failure.state.lastAttemptMs&&row.state.lastSuccessMs<=utc(row.observedAt)):null;
  if(expected.recoveryRequired===true)assert.ok(failure&&recovered,'Missing observed failure and subsequent scheduler recovery '+direction);
  evidence.push({from,to,eventId:expected.eventId,deliveryUpperBoundMs:delivered-expectedTime,
   lastAttemptAt:new Date(current.state.lastAttemptMs).toISOString(),recoveryObserved:!!recovered});
 }
 return {result:'PASS_INTERNAL_WORKER_ORIGIN_EVIDENCE',evidence};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [inbox,telemetry,manifest]=process.argv.slice(2);
 assert.ok(inbox&&telemetry&&manifest,'Supply actual staging inbox NDJSON, scheduler NDJSON and pinned ledger JSON');
 const lines=file=>readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
 console.log(JSON.stringify(verifyWorkerOrigin(lines(inbox),lines(telemetry),JSON.parse(readFileSync(manifest,'utf8'))),null,2));
}
