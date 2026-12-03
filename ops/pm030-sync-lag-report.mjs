// Read a separately authorized observer's NDJSON and independent authoritative expected-event ledger.
// Offline reporting only: no network, credentials, scheduler activation, or database writes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const apps=['STY','TRN','WIS','TRP'],dayMs=86400000,maxGapMs=300000,pmTargetMs=120000;
const parseTime=s=>{assert.ok(typeof s==='string'&&s.endsWith('Z')&&Number.isFinite(Date.parse(s)),'UTC timestamp required');return Date.parse(s);};
const opaque=id=>typeof id==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(id);
const parse=async p=>(await readFile(p,'utf8')).split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l));
export function report(probes,expected,start,end,scope='joint'){
 assert.ok(['joint','internal'].includes(scope));
 const selected=scope==='internal'?apps.filter(app=>app!=='TRP'):apps;
 const started=parseTime(start),ended=parseTime(end);
 assert.ok(ended-started===dayMs&&ended<=Date.now(),'Supply elapsed 24-hour UTC interval');
 const dirs=new Map(selected.flatMap(from=>selected.filter(to=>to!==from).map(to=>[from+'→'+to,{from,to,probes:[],events:new Map(),expected:new Map(),reobservations:0,duplicateRows:0}])));
 for(const {from,to,id,committedAt} of expected??[]){
  const d=dirs.get(from+'→'+to),c=parseTime(committedAt);
  assert.ok(d&&opaque(id)&&c>=started&&c<=ended,'Invalid authoritative expected event');
  assert.ok(!d.expected.has(id)||d.expected.get(id)===c,'Conflicting expected timestamp');
  d.expected.set(id,c);
 }
 for(const {from,to,observedAt,ok,events,cursor} of probes){
  const d=dirs.get(from+'→'+to),o=parseTime(observedAt);
  assert.ok(d&&o>=started&&o<=ended&&typeof ok==='boolean'&&Array.isArray(events),'Invalid direction probe');
  assert.ok(ok||events.length===0,'Failed probe cannot confirm delivery');
  assert.ok(cursor===undefined||(ok&&Number.isSafeInteger(cursor)&&cursor>=0),'Invalid receiver cursor');
  d.probes.push({o,ok,cursor});
  const pageIds=new Set();
  for(const {id,committedAt} of events){
   const c=parseTime(committedAt);
   assert.ok(opaque(id)&&c<=o,'Invalid event observation');
   if(c<started)continue;
   const prior=d.events.get(id);assert.ok(!prior||prior.c===c,'Conflicting event timestamp');
   if(pageIds.has(id)){d.duplicateRows++;continue;}
   pageIds.add(id);
   if(prior)d.reobservations++;
   if(!prior||o<prior.o)d.events.set(id,{c,o});
  }
 }
 const rows=[...dirs].map(([direction,d])=>{
  const gap=times=>{const t=[started,...times.sort((a,b)=>a-b),ended];return Math.max(...t.slice(1).map((x,i)=>x-t[i]));};
  const largestGapMs=gap(d.probes.map(x=>x.o)),largestSuccessfulGapMs=gap(d.probes.filter(x=>x.ok).map(x=>x.o));
  const missing=[],unexpected=[],lags=[];
  for(const [id,c] of d.expected){const v=d.events.get(id);if(!v){missing.push(id);continue;}assert.equal(v.c,c,'Authoritative/receiver commit timestamp mismatch, cursor projections, two-minute target and duplicate rows');lags.push(v.o-c);}
  for(const id of d.events.keys())if(!d.expected.has(id))unexpected.push(id);
  lags.sort((a,b)=>a-b);
  const p95Ms=lags.length?lags[Math.ceil(lags.length*.95)-1]:null;
  const failedProbes=d.probes.filter(x=>!x.ok).length;
  const cursors=d.probes.filter(x=>x.cursor!==undefined).sort((a,b)=>a.o-b.o);
  const cursorRegressions=cursors.slice(1).filter((x,i)=>x.cursor<cursors[i].cursor).length;
  const cursorSummary={samples:cursors.length,first:cursors[0]?.cursor??null,last:cursors.at(-1)?.cursor??null,regressions:cursorRegressions};
  const measuredOnly=d.from==='WIS'||d.to==='WIS';
  return {direction,observations:d.probes.length,failedProbes,errorRate:d.probes.length?failedProbes/d.probes.length:null,cursorSummary,duplicateRowsInProbe:d.duplicateRows,reobservations:d.reobservations,largestGapMs,largestSuccessfulGapMs,expectedEvents:d.expected.size,uniqueDeliveredEvents:d.events.size,matchedEvents:lags.length,missingEventIds:missing,unexpectedEventIds:unexpected,p95Ms,pmTargetMs,pmLagAssessment:p95Ms===null?'NO_SAMPLE':p95Ms<=pmTargetMs?'WITHIN_2_MIN':'EXCEEDS_2_MIN',lagAssessment:measuredOnly?'WISATA_ACTUAL_LAG_REVIEW':p95Ms===null?'NO_SAMPLE':p95Ms<=maxGapMs?'WITHIN_5_MIN':'EXCEEDS_5_MIN',complete:expected!==null&&d.expected.size>0&&missing.length===0&&unexpected.length===0&&cursorRegressions===0&&d.duplicateRows===0&&largestGapMs<=maxGapMs&&largestSuccessfulGapMs<=maxGapMs&&(measuredOnly||p95Ms<=maxGapMs)};
 });
 return {start,end,providerScope:scope,scope:'Offline observation evidence only; separate outage recovery, source provenance, Wisata lag review and PM acceptance remain mandatory',expectedLedgerSupplied:expected!==null,complete:rows.every(r=>r.complete),directions:rows};
}
function selfTest(){
 const start='2026-01-01T00:00:00.000Z',end='2026-01-02T00:00:00.000Z',base=Date.parse(start),at=m=>new Date(base+m*60000).toISOString();
 const expected=[],probes=[];
 for(const from of apps)for(const to of apps.filter(x=>x!==from)){
  const id=from+'-'+to+'-fixture';
  expected.push({from,to,id,committedAt:at(1)});
  for(let m=0;m<=1440;m++)probes.push({from,to,observedAt:at(m),ok:true,events:m===2||m===3?[{id,committedAt:at(1)}]:[]});
 }
 const good=report(probes,expected,start,end);assert.equal(good.complete,true);assert.equal(good.directions.length,12);assert.ok(good.directions.every(r=>r.matchedEvents===1&&r.p95Ms===60000));
 assert.equal(report(probes,null,start,end).complete,false);
 const missing=report(probes.map(p=>p.from==='STY'&&p.to==='TRN'?{...p,events:[]}:p),expected,start,end);assert.equal(missing.complete,false);assert.equal(missing.directions[0].missingEventIds.length,1);
 const outage=report(probes.map(p=>p.from==='STY'&&p.to==='TRN'&&Date.parse(p.observedAt)>=base+10*60000&&Date.parse(p.observedAt)<=base+20*60000?{...p,ok:false,events:[]}:p),expected,start,end);assert.equal(outage.complete,false);assert.ok(outage.directions[0].largestSuccessfulGapMs>maxGapMs);
 const mismatch=expected.map((x,i)=>i===0?{...x,committedAt:at(0)}:x);assert.throws(()=>report(probes,mismatch,start,end));
 const marked=probes.map(p=>p.from==='STY'&&p.to==='TRN'?{...p,cursor:Math.floor((Date.parse(p.observedAt)-base)/60000)}:p);
 const withCursors=report(marked,expected,start,end).directions[0];
 assert.deepEqual(withCursors.cursorSummary,{samples:1441,first:0,last:1440,regressions:0});
 assert.equal(withCursors.reobservations,1);assert.equal(withCursors.errorRate,0);
 assert.equal(withCursors.pmLagAssessment,'WITHIN_2_MIN');
 const slow=report(probes.map(p=>p.from==='STY'&&p.to==='TRN'?{...p,events:p.observedAt===at(4)?[{id:'STY-TRN-fixture',committedAt:at(1)}]:[]}:p),expected,start,end);
 assert.equal(slow.directions[0].pmLagAssessment,'EXCEEDS_2_MIN');
 assert.equal(slow.directions[0].lagAssessment,'WITHIN_5_MIN');
 const duplicate=report(probes.map(p=>p.from==='STY'&&p.to==='TRN'&&p.events.length?{...p,events:[...p.events,...p.events]}:p),expected,start,end);
 assert.equal(duplicate.complete,false);assert.equal(duplicate.directions[0].duplicateRowsInProbe,2);
 assert.equal(report(marked.map(p=>p.from==='STY'&&p.to==='TRN'&&p.observedAt===at(10)?{...p,cursor:0}:p),expected,start,end).complete,false);
 console.log('PASS_OFFLINE_SYNC_REPORT_SELFTEST: 12 directions, deduplication, missing ledger, missing events, prolonged failed probes, timestamp mismatch, cursor projections, two-minute target and duplicate rows');
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
if(process.argv[2]==='--self-test')selfTest();
else{
 const [path,start,end,ledger,scope]=process.argv.slice(2);
 assert.ok(path&&start&&end,'Usage: pm030-sync-lag-report.mjs probes.ndjson startUTC endUTC expected.ndjson [joint|internal]');
 const r=report(await parse(path),ledger?await parse(ledger):null,start,end,scope);
 console.log(JSON.stringify(r,null,2));if(!r.complete)process.exitCode=1;
}

}
