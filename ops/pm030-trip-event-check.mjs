// PM030 event-feed verification, isolated staging. Never sends POST or prints tokens/event payloads.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const targets=[
 {provider:'hotel',origin:'https://jogjastay-interop-02.jogjawisata.workers.dev',secret:'TRIP_EVENT_STAY_TOKEN',baseline:100},
 {provider:'transport',origin:'https://jogjatrans-interop-02.jogjawisata.workers.dev',secret:'TRIP_EVENT_TRANS_TOKEN',baseline:33},
 {provider:'wisata',origin:'https://jogjawisata-interop-staging.vercel.app',secret:'TRIP_EVENT_WISATA_TOKEN',baseline:57}
];
const BASE=1000000000000;
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const reservations=new Set(['awaiting_payment','reserved','released','expired','cancelled']);
const payments=new Set(['unpaid','paid','failed','refunded','partially_refunded','not_applicable']);
const fields=new Set(['schemaVersion','eventId','sequence','provider','type','resourceId','quantity','visitDate','endDate','previousDate','status','previousStatus','paymentState','occurredAt']);
function validPage(page,provider,after,limit){
 assert.ok(page&&typeof page==='object'&&!Array.isArray(page));
 assert.ok(Object.keys(page).every(k=>['events','nextCursor','hasMore'].includes(k)));
 assert.ok(Array.isArray(page.events)&&page.events.length<=limit&&typeof page.hasMore==='boolean'&&(!page.hasMore||page.events.length>0));
 let cursor=after;
 for(const e of page.events){
  assert.ok(e&&typeof e==='object'&&!Array.isArray(e)&&Object.keys(e).every(k=>fields.has(k)));
  assert.ok(e.schemaVersion==='1'&&e.provider===provider&&Number.isSafeInteger(e.sequence)&&e.sequence>BASE&&e.sequence>cursor&&e.eventId===provider+':'+e.sequence);
  assert.ok(['booking.created','booking.changed'].includes(e.type)&&typeof e.resourceId==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(e.resourceId));
  assert.ok(Number.isSafeInteger(e.quantity)&&e.quantity>=1&&validDate(e.visitDate)&&reservations.has(e.status));
  for(const k of ['endDate','previousDate'])if(e[k]!=null)assert.ok(validDate(e[k]));
  if(e.endDate)assert.ok(e.endDate>=e.visitDate);
  if(e.previousStatus!=null)assert.ok(reservations.has(e.previousStatus));
  if(e.paymentState!=null)assert.ok(payments.has(e.paymentState));
  assert.ok(typeof e.occurredAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(e.occurredAt)&&Number.isFinite(Date.parse(e.occurredAt))&&new Date(e.occurredAt).toISOString()===e.occurredAt);
  cursor=e.sequence;
 }
 assert.equal(page.nextCursor,cursor);
 return {count:page.events.length,nextCursor:cursor,hasMore:page.hasMore};
}
async function verifyJournal(provider, baseline, readPage){
 const limit=20;
 let cursor=0;
 let count=0;
 // Allow a terminal empty page for providers that signal continuation on a full page.
 for(let index=0;index<=Math.ceil(baseline/limit);index++){
  const page=await readPage(cursor,limit);
  const valid=validPage(page,provider,cursor,limit);
  for(const [offset,event] of page.events.entries())assert.equal(event.sequence,BASE+count+offset+1);
  cursor=valid.nextCursor;
  count+=valid.count;
  assert.ok(count<=baseline);
  if(!valid.hasMore){
   assert.equal(count,baseline);
   assert.equal(cursor,BASE+baseline);
   return {count,terminalCursor:cursor};
  }
 }
 assert.fail('Canonical journal did not terminate within the baseline page budget');
}
async function selfTest(){
 const e={schemaVersion:'1',eventId:'hotel:'+(BASE+1),sequence:BASE+1,provider:'hotel',type:'booking.created',resourceId:'fixture-1',quantity:1,visitDate:'2027-04-16',status:'reserved',paymentState:'paid',occurredAt:'2026-12-02T00:00:00.000Z'};
 const p={events:[e],nextCursor:e.sequence,hasMore:false};
 assert.equal(validPage(p,'hotel',0,2).count,1);
 assert.equal(validPage({events:[],nextCursor:e.sequence,hasMore:false},'hotel',e.sequence,2).count,0);
 for(const bad of [{...p,nextCursor:0},{...p,events:[{...e,schemaVersion:undefined}]},{...p,events:[{...e,provider:'wisata'}]},{...p,events:[{...e,sequence:1,eventId:'hotel:1'}]},{...p,events:[{...e,customerEmail:'synthetic@example.test'}]},{...p,events:[{...e,occurredAt:'2026-12-02T00:00:00Z'}]},{...p,events:[e,e]},{events:[],nextCursor:0,hasMore:true},{...p,events:[{...e,paymentState:'unknown'}]}]){
  assert.throws(()=>validPage(bad,'hotel',0,2));
 }
 const eventAt=sequence=>({...e,sequence,eventId:'hotel:'+sequence});
 const events=Array.from({length:21},(_,index)=>eventAt(BASE+index+1));
 function reader(journal){
  return async (after,limit)=>{
   const window=journal.filter(event=>event.sequence>after);
   const page=window.slice(0,limit);
   return {events:page,nextCursor:page.at(-1)?.sequence??after,hasMore:window.length>limit};
  };
 }
 assert.deepEqual(await verifyJournal('hotel',21,reader(events)),{count:21,terminalCursor:BASE+21});
 await assert.rejects(verifyJournal('hotel',21,reader(events.slice(1))),{code:'ERR_ASSERTION'});
 await assert.rejects(verifyJournal('hotel',21,reader(events.slice(0,-1))),{code:'ERR_ASSERTION'});
 await assert.rejects(verifyJournal('hotel',21,reader([...events,eventAt(BASE+22)])),{code:'ERR_ASSERTION'});
 console.log('PASS_EVENT_CHECKER_SELFTEST: schema, cursor, data minimization and full journal integrity');
}
async function request(target,path,token){
 const url=new URL(path,target.origin);assert.equal(url.origin,target.origin);assert.ok(['/api/v1/interop/booking-events','/api/v1/interop/capabilities'].includes(url.pathname));if(mode==='--live')assert.ok(Date.now()<Date.parse(process.env.EVENT_WINDOW_END_UTC??''),'Approved UTC window expired');
 const r=await fetch(url,{method:'GET',redirect:'manual',cache:'no-store',headers:{Accept:'application/json','User-Agent':'JogjaTrip-PM030-event-verifier',...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(20000)});
 // Never include response bodies in logs/artifacts; even unexpected errors may contain sensitive data.
 if(r.status!==200){await r.body?.cancel();return {status:r.status};}
 const stream=r.body?.getReader();assert.ok(stream);
 let size=0;const chunks=[];
 try{for(;;){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;assert.ok(size<=128000);chunks.push(Buffer.from(value));}}finally{await stream.cancel().catch(()=>{});stream.releaseLock();}
 return {status:r.status,page:JSON.parse(Buffer.concat(chunks).toString('utf8'))};
}
const feed='/api/v1/interop/booking-events';
const mode=process.argv[2]??'--self-test';
if(mode==='--self-test'){await selfTest();}
else{
 const report={scope:'GET-only isolated staging event feed; no reservation or configuration mutations',mode,checks:[],result:'PENDING'};
 let stage='preflight';
 try{
  assert.ok(['--public','--live','--closed'].includes(mode));
  let tokens=[];
  if(mode!=='--public'){
   assert.equal(process.env.PM030_EVENT_GET_APPROVED,'true');
   const start=Date.parse(process.env.EVENT_WINDOW_START_UTC??''),end=Date.parse(process.env.EVENT_WINDOW_END_UTC??'');
   assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end-start<=7200000,'Approved bounded UTC window required');
   if(mode==='--live')assert.ok(start<=Date.now()&&end-Date.now()>=120000,'Approved UTC window is inactive or ending');
   else assert.ok(Date.now()>=end,'Approved UTC window has not ended');
   tokens=targets.map(t=>process.env[t.secret]??'');
   assert.ok(tokens.every(v=>/^[\x21-\x7e]{32,256}$/.test(v))&&new Set(tokens).size===3,'Three distinct approved event credentials required');
  }
  const bogus='jtr_event_probe_'+randomBytes(32).toString('hex');
  for(const [i,t] of targets.entries()){
   async function status(label,path,token,expected){
    stage=t.provider+':'+label;const r=await request(t,path,token);report.checks.push({provider:t.provider,check:label,http:r.status,expected,pass:r.status===expected});assert.equal(r.status,expected);return r.page;
   }
   await status('anonymous',feed+'?after=0&limit=2',null,401);
   await status('unrecognized-token',feed+'?after=0&limit=2',bogus,401);
   if(mode==='--public')continue;
   if(mode==='--closed'){
    await status('dedicated-reader-after-expiry',feed+'?after=0&limit=2',tokens[i],401);
    continue;
   }
   // Never transmit an actual credential to a different provider. Unknown-token denial is tested above.
   await status('reader-not-booking-auth','/api/v1/interop/capabilities',tokens[i],401);
   await status('invalid-cursor',feed+'?after=-1&limit=2',tokens[i],400);
   const first=await status('canonical-first-page',feed+'?after=0&limit=2',tokens[i],200);
   stage=t.provider+':validate-canonical-page';
   const p=validPage(first,t.provider,0,2);assert.ok(p.count>0,'No canonical fixture events; not an acceptance pass');
   const replay=await status('same-cursor-replay',feed+'?after=0&limit=2',tokens[i],200);
   stage=t.provider+':validate-replay';validPage(replay,t.provider,0,2);assert.deepEqual(replay.events.slice(0,first.events.length),first.events);
   const next=await status('next-page',feed+'?after='+p.nextCursor+'&limit=2',tokens[i],200);
   stage=t.provider+':validate-next-page';const n=validPage(next,t.provider,p.nextCursor,2);
   if(p.hasMore)assert.ok(n.count>0);
   report.checks.push({provider:t.provider,check:'canonical-schema-pagination-replay',pass:true,firstPageCount:p.count,nextPageCount:n.count,canonicalBand:true});
   const journal=await verifyJournal(t.provider,t.baseline,async (after,limit)=>{
    const page=await status('canonical-journal-page',feed+'?after='+after+'&limit='+limit,tokens[i],200);
    stage=t.provider+':canonical-journal-integrity';
    return page;
   });
   report.checks.push({provider:t.provider,check:'canonical-journal-baseline',pass:true,...journal});
  }
  report.result={
   '--public':'PASS_EVENT_PUBLIC_DENIAL',
   '--live':'PASS_EVENT_AUTH_CANONICAL_GET',
   '--closed':'PASS_EVENT_READER_DENIED_AFTER_EXPIRY'
  }[mode];
 }catch(e){report.result='FAIL_EVENT_CHECK';report.failure={stage,name:e?.name==='AssertionError'?'AssertionError':'Error',code:e?.code==='ERR_ASSERTION'?'ERR_ASSERTION':null};process.exitCode=1;}
 finally{writeFileSync('pm030-trip-event-check.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));}
}
