import assert from 'node:assert/strict';
import {mkdir,readFile,open,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {collectBookingRows,collectSyncTelemetry,collectBookingSourceLedger} from './pm030-sync-inbox-observer.mjs';
import {report} from './pm030-sync-lag-report.mjs';

const minute=60000,day=1440*minute;
const providerIds=['STY','TRN','WIS'];
const directions=providerIds.flatMap(from=>providerIds.filter(to=>to!==from).map(to=>from+'>'+to));
const parseRows=content=>content.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
export function validateWindow(record,now){
 assert.equal(record.scope,'INTERNAL_PROVIDER_INBOX_READ_ONLY');
 const start=Date.parse(record.startUtc),end=Date.parse(record.endUtc);
 assert.ok(Number.isFinite(start)&&end-start===day&&start<=now&&now-start<=minute,'Launch within the first minute of the approved 24h window');
 assert.equal(new Date(start).toISOString(),record.startUtc);
 assert.equal(new Date(end).toISOString(),record.endUtc);
 return {start,end};
}
export async function observeWindow({startUtc,start,end},collect,save,{clock=Date.now,delay=sleep}={}){
 let ticks=0;
 for(let deadline=start;deadline<=end-minute;deadline+=minute){
  const before=clock();
  if(before<deadline)await delay(deadline-before);
  if(clock()>end-45000)break;
  if(clock()>=deadline+minute)continue; // A late runner cannot backfill phantom probes.
  const observed=await collect(startUtc,end);
  if(observed.length){
   const keys=observed.map(row=>row.from+'>'+row.to);
   assert.ok(keys.every(key=>directions.includes(key))&&new Set(keys).size===keys.length);
   await save(observed);
  }
  if(observed.length)ticks++;
 }
 const remaining=end-clock();
 if(remaining>0)await delay(remaining);
 return ticks;
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [authorization,output,ledger]=process.argv.slice(2);
 assert.ok(authorization&&output&&ledger,'Usage: node pm030-monitor-24h.mjs approval.json new-output-dir expected.ndjson|--collect-source-ledger');
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true');
 const request=JSON.parse(await readFile(authorization,'utf8'));
 const bounds=validateWindow(request,Date.now());
 await mkdir(output,{mode:0o700});
 const outputPath=join(output,'probes.ndjson');
 const observed=await open(outputPath,'wx',0o600);
 const telemetry=await open(join(output,'sync-telemetry.ndjson'),'wx',0o600);
 let ticks;
 try{
  ticks=await observeWindow({...bounds,startUtc:request.startUtc},async(...args)=>{
   const result=await collectBookingRows(...args);
   if(Date.now()<bounds.end-45000){
    const state=(await collectSyncTelemetry()).filter(row=>Date.parse(row.observedAt)<=bounds.end);
    await telemetry.writeFile(state.map(row=>JSON.stringify(row)).join('\n')+'\n');
    await telemetry.sync();
   }
   return result;
  },async rows=>{
   await observed.writeFile(rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
   await observed.sync();
  });
 }finally{await Promise.all([observed.close(),telemetry.close()]);}
 const probes=parseRows(await readFile(outputPath,'utf8'));
 let authoritative;
 if(ledger==='--collect-source-ledger'){
  authoritative=await collectBookingSourceLedger(request);
  await writeFile(join(output,'source-ledger.ndjson'),authoritative.map(row=>JSON.stringify(row)+'\n').join(''),{flag:'wx',mode:0o600});
 }else authoritative=parseRows(await readFile(ledger,'utf8'));
 const final=report(probes,authoritative,request.startUtc,request.endUtc,'internal');
 await writeFile(join(output,'report.json'),JSON.stringify({...final,ticks},null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({complete:final.complete,ticks,directions:final.directions.length}));
 if(!final.complete)process.exitCode=1;
}
