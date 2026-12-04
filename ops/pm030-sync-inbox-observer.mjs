import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {approvedFixtures,catalogResource} from './pm030-catalog-event-readonly.mjs';
import {closedStaging,compareInboxBaseline} from './pm030-postrotation-baseline.mjs';
const providers={STY:'hotel',TRN:'transport',WIS:'wisata'};
const receiverByName={STY:'jogjastay-interop-02',TRN:'jogjatrans-interop-02'};
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const blockedD1s=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const cutoff=1_000_000_000_000;
const iso=value=>typeof value==='string'&&value.endsWith('Z')&&Number.isFinite(Date.parse(value));
const sqlCursor="SELECT COALESCE(MAX(sequence),0) AS cursor FROM booking_event_inbox WHERE scope='staging' AND provider=? AND sequence>?";
const sqlEvents="SELECT sequence,json_extract(payload,'$.occurredAt') AS committedAt FROM booking_event_inbox WHERE scope='staging' AND provider=? AND sequence>? AND julianday(json_extract(payload,'$.occurredAt'))>=julianday(?) ORDER BY sequence LIMIT 1001";
const bookingOutbox="SELECT sequence,occurred_at AS committedAt FROM canonical_booking_event_outbox WHERE julianday(occurred_at)>=julianday(?) AND julianday(occurred_at)<julianday(?) ORDER BY sequence LIMIT 1001";
const catalogOutbox="SELECT sequence,event_type AS type,occurred_at AS committedAt FROM catalog_event_outbox WHERE julianday(occurred_at)>=julianday(?) AND julianday(occurred_at)<julianday(?) ORDER BY sequence LIMIT 1001";
const catalogInbox="SELECT sequence,json_extract(payload,'$.eventId') AS eventId,json_extract(payload,'$.type') AS type,json_extract(payload,'$.occurredAt') AS committedAt,received_at AS receivedAt FROM catalog_event_inbox WHERE scope='staging' AND provider=? AND julianday(json_extract(payload,'$.occurredAt'))>=julianday(?) AND julianday(json_extract(payload,'$.occurredAt'))<julianday(?) ORDER BY sequence LIMIT 1001";
const catalogLatest="SELECT sequence,event_type AS type,occurred_at AS committedAt FROM catalog_event_outbox ORDER BY sequence DESC LIMIT 20";
const catalogCursor="SELECT COALESCE(MAX(sequence),0) AS cursor FROM catalog_event_outbox";
const catalogBySequence="SELECT sequence,json_extract(payload,'$.eventId') AS eventId,json_extract(payload,'$.type') AS type,json_extract(payload,'$.occurredAt') AS committedAt,received_at AS receivedAt FROM catalog_event_inbox WHERE scope='staging' AND provider=? AND sequence>=? AND sequence<=? ORDER BY sequence LIMIT 1001";
const catalogOutboxIdentity="SELECT sequence,event_type AS type,occurred_at AS committedAt,resource_id AS resourceId FROM catalog_event_outbox WHERE sequence=?";
const catalogFixtureRange="SELECT sequence,event_type AS type,occurred_at AS committedAt,resource_id AS resourceId FROM catalog_event_outbox WHERE resource_id=? AND sequence>? AND julianday(occurred_at)>=julianday(?) AND julianday(occurred_at)<julianday(?) ORDER BY sequence LIMIT 2";
const wisataRecoverySql="SELECT state,attempts,next_attempt_ms AS nextAttemptMs,deadline_ms AS deadlineMs FROM basket_recovery WHERE booking_code=?";
const syncTelemetrySql="SELECT provider, failures, next_attempt_ms AS nextAttemptMs, last_attempt_ms AS lastAttemptMs, last_success_ms AS lastSuccessMs, sync_state AS syncState FROM booking_event_sync_state WHERE scope='staging' AND provider=?";
const stayRecoverySql="SELECT state,attempts,next_attempt_ms AS nextAttemptMs,deadline_ms AS deadlineMs FROM hotel_origin_recovery WHERE booking_id=?";
const transRecoverySql="SELECT state,attempts,next_attempt_ms AS nextAttemptMs,deadline_ms AS deadlineMs FROM rental_origin_recovery WHERE booking_id=?";
// The scheduler first marks unlocked, confirmed rows done without peer calls.
// Permit that local bookkeeping only for audited, already cancelled fixtures.
const otherStayRecoverySql=`SELECT COUNT(*) AS n FROM hotel_origin_recovery r WHERE r.state='pending' AND r.booking_id<>?
 AND NOT EXISTS (SELECT 1 FROM hotel_origin_orders o JOIN bookings b ON b.id=o.booking_id
 WHERE o.booking_id=r.booking_id AND r.booking_id IN ('HB-38C45BD81A34610A','HB-4A40B4A74CFFE912','HB-C8B7F73B1EF6703E','HB-E3E8A1D160E21DDE')
 AND r.lease_until_ms<=? AND o.state='CONFIRMED' AND o.owner IS NULL AND b.status='cancelled'
 AND b.guest_name LIKE 'PM030-%' AND b.guest_email LIKE '%@example.test')`;
const otherTransRecoverySql=`SELECT COUNT(*) AS n FROM rental_origin_recovery r WHERE r.state='pending' AND r.booking_id<>?
 AND NOT EXISTS (SELECT 1 FROM rental_origin_orders o JOIN rental_bookings b USING(booking_id)
 WHERE o.booking_id=r.booking_id AND r.booking_id IN ('RT-7388B81E21','RT-761CD8F46D')
 AND r.lease_until_ms<=? AND o.state='CONFIRMED' AND o.owner IS NULL AND b.status='cancelled'
 AND b.customer_name LIKE 'PM030-TRN-%' AND b.customer_phone='080000000000')`;
const otherWisataRecoverySql=`SELECT COUNT(*) AS n FROM basket_recovery r WHERE r.state='pending' AND r.booking_code<>?
 AND NOT EXISTS (SELECT 1 FROM basket_orders o JOIN bookings b ON b.code=o.booking_code
 WHERE o.booking_code=r.booking_code AND r.booking_code IN ('WJ-BZOZADT6','WJ-P7PF6KS1','WJ-T0E1YA4O','WJ-XTIWEPMJ')
 AND r.lease_until_ms<=? AND o.state='CONFIRMED' AND o.owner IS NULL AND b.status='REFUNDED'
 AND b.name LIKE 'PM030-WIS-%' AND b.email LIKE '%@example.test')`;
const expiringInteropLogsSql="SELECT COUNT(*) AS n FROM interop_log WHERE created_at<?";
const approvedSql=new Set([sqlCursor,sqlEvents,bookingOutbox,catalogOutbox,catalogInbox,catalogLatest,catalogCursor,catalogBySequence,catalogOutboxIdentity,catalogFixtureRange,wisataRecoverySql,syncTelemetrySql,stayRecoverySql,transRecoverySql,otherStayRecoverySql,otherTransRecoverySql,otherWisataRecoverySql,expiringInteropLogsSql]);

export function projectReceiptRows(from,to,observedAt,cursor,rows,start) {
 assert.ok(Object.hasOwn(providers,from)&&Object.hasOwn(providers,to)&&from!==to);
 assert.ok(iso(observedAt)&&iso(start)&&Number.isSafeInteger(cursor)&&(cursor===0||cursor>cutoff));
 assert.ok(Array.isArray(rows)&&rows.length<=1000,'Inbox observation exceeds bounded page limit');
 let previous=cutoff;
 const events=rows.map(r=>{
  assert.ok(Number.isSafeInteger(r.sequence)&&r.sequence>previous&&r.sequence<=cursor);
  assert.ok(iso(r.committedAt)&&Date.parse(r.committedAt)>=Date.parse(start)&&Date.parse(r.committedAt)<=Date.parse(observedAt));
  previous=r.sequence;
  return {id:providers[from]+':'+r.sequence,committedAt:r.committedAt};
 });
 return {from,to,observedAt,ok:true,cursor,events};
}

async function request(url,token,body) {
 const r=await fetch(url,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),headers:{
  Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})
 },...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){
  await r.body?.cancel();
  throw Object.assign(new Error('Observer request failed'),{httpStatus:r.status});
 }
 return r.json();
}
async function d1Reader(code,expectedVersion) {
 const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env;
 assert.ok(account&&token);
 const worker=receiverByName[code],name=worker+'-demo-db';
 const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
 async function cf(path,body) {
  const r=await request(root+path,token,body);
  assert.equal(r.success,true);
  return r.result;
 }
 const rows=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);
 assert.ok(rows.length===1&&/^[a-f0-9-]{36}$/.test(rows[0].uuid)&&!blockedD1s.has(rows[0].uuid));
 const db=rows[0].uuid;
 const script='/workers/scripts/'+worker;
 const deployments=await cf(script+'/deployments');
 const active=[...(deployments.deployments??deployments)]
  .sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(active?.length===1&&active[0].percentage===100);
 const versionPin=expectedVersion??(process.env.PM030_PIN_POSTROTATION_BASELINE==='true'?closedStaging[code]:null);
 if(versionPin)assert.equal(active[0].version_id,versionPin);
 const version=await cf(script+'/versions/'+active[0].version_id);
 assert.equal(version.id,active[0].version_id);
 const bindings=version.resources?.bindings;
 assert.ok(Array.isArray(bindings));
 assert.ok(bindings.filter(b=>b.type==='d1').length===1&&bindings.some(b=>b.type==='d1'&&b.name==='DB'&&b.id===db));
 assert.ok(bindings.some(b=>b.type==='plain_text'&&b.name==='BOOKING_EVENT_SCOPE'&&b.text==='staging'));
 return async(sql,params)=>{
  assert.ok(approvedSql.has(sql));
  const r=await cf('/d1/database/'+db+'/query',{sql,params});
  assert.ok(r.length===1&&r[0]?.success===true);
  return r[0].results;
 };
}

async function wisataReader() {
 const {TURSO_STAGING_AUTH_TOKEN:token}=process.env;
 assert.ok(token);
 return async(sql,params)=>{
  assert.ok(approvedSql.has(sql));
  const r=await request('https://'+tursoHost+'/v2/pipeline',token,{requests:[
   {type:'execute',stmt:{sql,args:params.map(v=>typeof v==='number'?{type:'integer',value:String(v)}:{type:'text',value:v}),want_rows:true}},{type:'close'}
  ]});
  assert.ok(r.baton===null&&r.results?.length===2&&r.results.every(x=>x.type==='ok'));
  const o=r.results[0].response.result;
  assert.equal(o.affected_row_count,0);
  return o.rows.map(row=>Object.fromEntries(o.cols.map((col,i)=>[col.name,row[i].type==='integer'?Number(row[i].value):row[i].value])));
 };
}

export async function readWisataRecovery(bookingCode){
 assert.match(bookingCode,/^WJ-[A-Z0-9]{8}$/);
 const read=await wisataReader();
 const rows=await read(wisataRecoverySql,[bookingCode]);
 assert.equal(rows.length,1);
 return rows[0];
}

export async function collectBookingRows(startUtc,end){
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true','Operator authorization required');
 assert.ok(iso(startUtc)&&Number.isFinite(end)&&Date.parse(startUtc)<=Date.now()&&end>=Date.now());

 const ticks=await Promise.all(Object.keys(providers).map(async to=>{
  const reader=to==='WIS'?wisataReader():d1Reader(to);
  return Promise.all(Object.entries(providers).filter(([from])=>from!==to).map(async([from,peer])=>{
   try{
    const read=await reader;
    const latest=await read(sqlCursor,[peer,cutoff]);
    assert.ok(latest.length===1);
    const events=await read(sqlEvents,[peer,cutoff,startUtc]);
    const observedAt=new Date().toISOString();
    if(Date.parse(observedAt)>end)return null;
    // The MAX is read first. A concurrent new receipt above it is sampled on the next tick.
    return projectReceiptRows(from,to,observedAt,latest[0].cursor,events.filter(e=>e.sequence<=latest[0].cursor),startUtc);
   }catch(error){
    const observedAt=new Date().toISOString();
    const httpStatus=Number.isInteger(error?.httpStatus)?error.httpStatus:null;
    return Date.parse(observedAt)<=end?{from,to,observedAt,ok:false,events:[],failure:{storage:to==='WIS'?'TURSO':'D1',httpStatus}}:null;
   }
  }));
 }));
 return ticks.flat().filter(Boolean);
}

export async function verifyWisataRecoveryQueue(id,{beforeCheckout=false,retentionDeadline}={}){
 assert.equal(process.env.PM030_WISATA_E6_CRON_APPROVED,'true');
 assert.match(id,/^WJ-[A-Z0-9]{8}$/);
 const read=await wisataReader();
 const [own,other]=await Promise.all([read(wisataRecoverySql,[id]),read(otherWisataRecoverySql,[id,Date.now()])]);
 assert.equal(other[0]?.n,0,'Another staging recovery job exists; leave scheduler untouched');
 assert.equal(own.length,beforeCheckout?0:1);
 if(beforeCheckout||retentionDeadline!==undefined)await verifyRecoveryRetention(read,retentionDeadline);
 return own[0];
}

export async function readWorkerRecovery(code,id,expectedVersion,{beforeCheckout=false}={}){
 assert.equal(process.env.PM030_E6_RECOVERY_READ_APPROVED,'true');
 assert.ok(['STY','TRN'].includes(code));
 assert.match(id,code==='STY'?/^HB-[A-F0-9]{16}$/:/^RT-[A-F0-9]{10}$/);
 assert.match(expectedVersion,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,'Pin the reviewed temporary Worker version');
 const read=await d1Reader(code,expectedVersion);
 const [own,other]=await Promise.all([
  read(code==='STY'?stayRecoverySql:transRecoverySql,[id]),
  read(code==='STY'?otherStayRecoverySql:otherTransRecoverySql,[id,Date.now()]),
 ]);
 assert.equal(other[0]?.n,0,'Another staging recovery job exists; leave scheduler untouched');
 assert.equal(own.length,beforeCheckout?0:1);
 return own[0];
}

async function verifyRecoveryRetention(read,deadline){
 assert.ok(Number.isSafeInteger(deadline)&&deadline>Date.now()&&deadline-Date.now()<=7200000);
 // Include a full hour beyond the transaction window for cron propagation.
 const cutoff=new Date(deadline+3600000-90*86400000).toISOString();
 const rows=await read(expiringInteropLogsSql,[cutoff]);
 assert.deepEqual(rows,[{n:0}],'Interop log retention could delete staging history during this window');
}

export async function verifyWorkerRecoveryRetention(code,expectedVersion,deadline){
 assert.equal(process.env.PM030_E6_RECOVERY_READ_APPROVED,'true');
 assert.ok(['STY','TRN'].includes(code));
 const read=await d1Reader(code,expectedVersion);
 await verifyRecoveryRetention(read,deadline);
}

export function projectSyncState(row,peer){
 if(!row)return null;
 assert.equal(row.provider,peer);
 assert.ok(['current','lagging','failed'].includes(row.syncState));
 assert.ok(Number.isSafeInteger(row.failures)&&row.failures>=0);
 for(const key of ['nextAttemptMs','lastAttemptMs','lastSuccessMs'])
  assert.ok(row[key]===null||(Number.isSafeInteger(row[key])&&row[key]>=0));
 return {syncState:row.syncState,failures:row.failures,nextAttemptMs:row.nextAttemptMs,lastAttemptMs:row.lastAttemptMs,lastSuccessMs:row.lastSuccessMs};
}

export async function collectSyncTelemetry(){
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true');
 const rows=await Promise.all(Object.keys(providers).map(async to=>{
  const reader=await (to==='WIS'?wisataReader():d1Reader(to)).catch(()=>null);
  return Promise.all(Object.entries(providers).filter(([from])=>from!==to).map(async ([from,peer])=>{
   try{
    assert.ok(reader);
    const state=await reader(syncTelemetrySql,[peer]);
    assert.ok(state.length<=1);
    return {from,to,observedAt:new Date().toISOString(),ok:true,state:projectSyncState(state[0],peer)};
   }catch{return {from,to,observedAt:new Date().toISOString(),ok:false,state:null};}
  }));
 }));
 return rows.flat();
}

async function tick(file,authorization){
 const now=Date.now();
 const {startUtc,endUtc,scope}=JSON.parse(readFileSync(authorization,'utf8'));
 assert.ok(scope==='INTERNAL_PROVIDER_INBOX_READ_ONLY'&&iso(startUtc)&&iso(endUtc),'An approved staging monitor window is required');
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.ok(end-start===86400000&&start<=now&&now<end-45000,'Require an open 24-hour window and enough time to complete the cycle');
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true','Operator authorization required');
 const rows=await collectBookingRows(startUtc,end);
 if(rows.length)appendFileSync(file,rows.map(row=>JSON.stringify(row)+'\n').join(''),{mode:0o600});
 logBookingRows(rows,'six internal directions only');
}

async function bookingBaseline(file,prior){
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true','Operator authorization required');
 const now=Date.now();
 const rows=await collectBookingRows(new Date(now-86400000).toISOString(),now+65000);
 const scope='INTERNAL_BOOKING_INBOX_BASELINE_SINGLE_PROBE';
 writeFileSync(file,JSON.stringify({scope,observedAt:new Date().toISOString(),rows},null,2)+'\n',{mode:0o600});
 logBookingRows(rows,scope);
 if(prior){
  if(rows.length!==6||rows.some(row=>!row.ok))return;
  const cursors=compareInboxBaseline(JSON.parse(readFileSync(prior,'utf8')),{scope,rows});
  console.log(JSON.stringify({result:'PASS_SIX_INBOX_CURSORS',cursors}));
 }
}

function logBookingRows(rows,scope){
 const failures=rows.filter(row=>!row.ok).map(({from,to,failure})=>({from,to,...failure}));
 console.log(JSON.stringify({scope,observed:rows.length,failed:failures.length,...(failures.length?{failures}:{})}));
 if(rows.length!==6||failures.length)process.exitCode=1;
}

const catalogTypes=new Set(['catalog.created','catalog.changed','catalog.deleted']);
function utcMillis(stamp){
 assert.equal(typeof stamp,'string');
 const normalized=/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/.test(stamp)?stamp.replace(' ','T')+'Z':stamp;
 assert.match(normalized,/(?:Z|[+-]\d\d:\d\d)$/);
 const ms=Date.parse(normalized);
 assert.ok(Number.isFinite(ms));
 return ms;
}

export function projectBookingLedger(from,rows,start,end){
 assert.ok(Object.hasOwn(providers,from)&&Array.isArray(rows)&&rows.length<=1000,'Unrecognized provider or outbox query exceeds the bounded evidence limit');
 let previous=0;
 return rows.flatMap(({sequence,committedAt})=>{
  assert.ok(Number.isSafeInteger(sequence)&&sequence>previous&&Number.isSafeInteger(cutoff+sequence),'Unexpected outbox ordering');
  const time=utcMillis(committedAt);
  assert.ok(time>=start&&time<end,'Outbox event outside the approved observation interval');
  previous=sequence;
  return Object.keys(providers).filter(to=>to!==from).map(to=>({from,to,
   id:providers[from]+':'+(cutoff+sequence),committedAt:new Date(time).toISOString()}));
 });
}

export async function collectBookingSourceLedger(record){
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true');
 const {scope,startUtc,endUtc}=record;
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.equal(scope,'INTERNAL_PROVIDER_INBOX_READ_ONLY');
 assert.ok(iso(startUtc)&&iso(endUtc)&&end-start===86400000&&end<=Date.now(),'An elapsed approved 24-hour window is required');
 const events=await Promise.all(Object.keys(providers).map(async from=>{
  const read=await (from==='WIS'?wisataReader():d1Reader(from));
  return projectBookingLedger(from,await read(bookingOutbox,[startUtc,endUtc]),start,end);
 }));
 return events.flat();
}

export function compareCatalogDelivery(from,to,published,received,observedAt){
 assert.ok(Object.hasOwn(providers,from)&&Object.hasOwn(providers,to)&&from!==to);
 const publisher=new Map(),inbox=new Map(),maximum=utcMillis(observedAt);
 for(const [rows,out] of [[published,publisher],[received,inbox]]){
  assert.ok(Array.isArray(rows)&&rows.length<=1000,'Reduce observation interval to stay within row limit');
  for(const row of rows){
   assert.ok(Number.isSafeInteger(row.sequence)&&row.sequence>0&&!out.has(row.sequence)&&catalogTypes.has(row.type));
   out.set(row.sequence,{type:row.type,at:utcMillis(row.committedAt),eventId:row.eventId,arrival:row.receivedAt});
  }
 }
 const missing=[],unexpected=[],lags=[];
 for(const [sequence,event] of publisher){
  const receipt=inbox.get(sequence);
  if(!receipt){missing.push(sequence);continue;}
  assert.equal(receipt.eventId,providers[from]+':catalog:'+sequence);
  assert.equal(receipt.at,event.at);
  assert.equal(receipt.type,event.type);
  const arrival=utcMillis(receipt.arrival);
  // SQLite's default CURRENT_TIMESTAMP stores second precision.
  assert.ok(arrival>=Math.floor(event.at/1000)*1000&&arrival<=maximum);
  lags.push(Math.max(0,arrival-event.at));
 }
 for(const sequence of inbox.keys())if(!publisher.has(sequence))unexpected.push(sequence);
 lags.sort((a,b)=>a-b);
 const result=missing.length||unexpected.length?'INCOMPLETE_DELIVERY':published.length?'PASS_PERSISTED_DELIVERY':'NO_SOURCE_SAMPLE';
 return {from,to,published:published.length,received:received.length,matched:lags.length,missing,unexpected,
  p95ReceiptLagMs:lags.length?lags[Math.ceil(lags.length*.95)-1]:null,result};
}

async function catalog(file,authorization){
 const {startUtc,endUtc,scope}=JSON.parse(readFileSync(authorization,'utf8'));
 const observedAt=new Date().toISOString();
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.equal(scope,'INTERNAL_PROVIDER_CATALOG_INBOX_READ_ONLY');
 assert.ok(iso(startUtc)&&iso(endUtc)&&start<end&&end-start<=7200000&&end<=Date.parse(observedAt));
 assert.equal(process.env.PM030_CATALOG_INBOX_APPROVED,'true','Operator authorization required');
 const readers=Object.fromEntries(await Promise.all(Object.keys(providers).map(async code=>[
  code,await (code==='WIS'?wisataReader():d1Reader(code)).catch(()=>null),
 ])));
 const published=Object.fromEntries(await Promise.all(Object.keys(providers).map(async code=>[
  code,await readers[code]?.(catalogOutbox,[startUtc,endUtc]).catch(()=>null),
 ])));
 const directions=await Promise.all(Object.keys(providers).flatMap(to=>
  Object.keys(providers).filter(from=>from!==to).map(async from=>{
   try{
    assert.ok(readers[to]&&published[from]);
    const inbox=await readers[to](catalogInbox,[providers[from],startUtc,endUtc]);
    return compareCatalogDelivery(from,to,published[from],inbox,new Date().toISOString());
   }catch{return {from,to,result:'UNVERIFIED_QUERY_OR_EVIDENCE'};}
  })));
 const report={scope,observedAt,startUtc,endUtc,directions,
  complete:directions.every(row=>row.result==='PASS_PERSISTED_DELIVERY')};
 writeFileSync(file,JSON.stringify(report,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({complete:report.complete,directions:directions.map(({from,to,result})=>({from,to,result}))}));
 if(!report.complete)process.exitCode=1;
}

async function catalogBaseline(file){
 assert.equal(process.env.PM030_CATALOG_INBOX_APPROVED,'true','Operator authorization required');
 const observedAt=new Date().toISOString();
 const readers=Object.fromEntries(await Promise.all(Object.keys(providers).map(async code=>[
  code,await (code==='WIS'?wisataReader():d1Reader(code)).catch(()=>null),
 ])));
 const published=Object.fromEntries(await Promise.all(Object.keys(providers).map(async code=>[
  code,await readers[code]?.(catalogLatest,[]).catch(()=>null),
 ])));
 const directions=await Promise.all(Object.keys(providers).flatMap(to=>
  Object.keys(providers).filter(from=>from!==to).map(async from=>{
   try{
    assert.ok(readers[to]&&Array.isArray(published[from]));
    const sample=published[from];
    const sequences=sample.map(row=>row.sequence);
    const inbox=sample.length?await readers[to](catalogBySequence,[providers[from],Math.min(...sequences),Math.max(...sequences)]):[];
    return compareCatalogDelivery(from,to,sample,inbox,new Date().toISOString());
   }catch{return {from,to,result:'UNVERIFIED_QUERY_OR_EVIDENCE'};}
  })));
 const report={scope:'INTERNAL_PROVIDER_CATALOG_HISTORICAL_DELIVERY_READ_ONLY',observedAt,sampleLimitPerPublisher:20,
  qualification:'Historical persisted delivery, not authenticated HTTPS or a timed live test',directions,
  complete:directions.every(row=>row.result==='PASS_PERSISTED_DELIVERY')};
 writeFileSync(file,JSON.stringify(report,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({complete:report.complete,directions:directions.map(({from,to,result})=>({from,to,result}))}));
 if(!report.complete)process.exitCode=1;
}

export async function prepareCatalogFixtureManifest(approval,read,now=Date.now()){
 const {startUtc,endUtc,scope,after}=approval;
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.equal(scope,'INTERNAL_CATALOG_SYNTHETIC_HTTPS');
 assert.ok(iso(startUtc)&&iso(endUtc)&&start<=now&&end-now>=120000&&end-start<=7200000);
 assert.deepEqual(Object.keys(after).sort(),Object.keys(catalogResource).sort());
 const entries=await Promise.all(Object.entries(catalogResource).map(async ([code,resourceId])=>{
  const cursor=after[code];
  assert.ok(Number.isSafeInteger(cursor)&&cursor>=0,'Expected pre-fixture cursor for '+code);
  const rows=await read(code,resourceId,cursor,startUtc,endUtc);
  assert.equal(rows.length,1,'Expected exactly one approved fixture outbox event for '+code);
  const row=rows[0];
  assert.equal(row.resourceId,resourceId);
  return [code,{after:cursor,sequence:row.sequence,eventId:providers[code]+':catalog:'+row.sequence,
   resourceId,type:row.type,occurredAt:new Date(utcMillis(row.committedAt)).toISOString()}];
 }));
 const manifest={startUtc,endUtc,scope,fixtures:Object.fromEntries(entries)};
 approvedFixtures(manifest,start,end);
 return manifest;
}

async function writeCatalogFixtureManifest(file,authorization){
 assert.equal(process.env.PM030_CATALOG_INBOX_APPROVED,'true','Operator authorization required');
 const approval=JSON.parse(readFileSync(authorization,'utf8'));
 const manifest=await prepareCatalogFixtureManifest(approval,async (code,...args)=>{
  const read=await (code==='WIS'?wisataReader():d1Reader(code));
  return read(catalogFixtureRange,args);
 });
 writeFileSync(file,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
}

export async function captureCatalogStart(authorization,read,now=Date.now()){
 const {scope,startUtc,endUtc}=authorization;
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.equal(scope,'INTERNAL_CATALOG_SYNTHETIC_HTTPS');
 assert.ok(iso(startUtc)&&iso(endUtc)&&start<=now&&end-now>=120000&&end-start<=7200000);
 assert.ok(!Object.hasOwn(authorization,'after'),'Use a new approved window to capture source cursors');
 const cursors=await Promise.all(Object.keys(catalogResource).map(async provider=>{
  const rows=await read(provider);
  assert.ok(rows.length===1&&Number.isSafeInteger(rows[0].cursor)&&rows[0].cursor>=0,'Invalid staging catalog cursor for '+provider);
  return [provider,rows[0].cursor];
 }));
 return {scope,startUtc,endUtc,after:Object.fromEntries(cursors)};
}

async function writeCatalogStart(file,authorization){
 assert.equal(process.env.PM030_CATALOG_INBOX_APPROVED,'true');
 const record=JSON.parse(readFileSync(authorization,'utf8'));
 const proof=await captureCatalogStart(record,async provider=>{
  const read=await (provider==='WIS'?wisataReader():d1Reader(provider));
  return read(catalogCursor,[]);
 });
 writeFileSync(file,JSON.stringify(proof,null,2)+'\n',{flag:'wx',mode:0o600});
}

async function catalogExactFixtures(file,manifest){
 assert.equal(process.env.PM030_CATALOG_INBOX_APPROVED,'true');
 const request=JSON.parse(readFileSync(manifest,'utf8'));
 const start=Date.parse(request.startUtc),end=Date.parse(request.endUtc);
 assert.ok(start<=Date.now()&&end>start&&end-start<=7200000);
 const fixtures=approvedFixtures(request,start,end);
 const readers=Object.fromEntries(await Promise.all(Object.keys(providers).map(async code=>[
  code,await (code==='WIS'?wisataReader():d1Reader(code)).catch(()=>null),
 ])));
 const published=Object.fromEntries(await Promise.all(Object.entries(fixtures).map(async ([code,fixture])=>[
  code,await readers[code]?.(catalogOutboxIdentity,[fixture.sequence]).catch(()=>null),
 ])));
 const directions=await Promise.all(Object.keys(providers).flatMap(to=>
  Object.keys(providers).filter(from=>from!==to).map(async from=>{
   const fixture=fixtures[from];
   try{
    assert.ok(readers[to]&&Array.isArray(published[from]));
    const sample=published[from];
    assert.ok(sample.length===1&&sample[0].resourceId===fixture.resourceId&&sample[0].type===fixture.type&&
      utcMillis(sample[0].committedAt)===Date.parse(fixture.occurredAt));
    const inbox=await readers[to](catalogBySequence,[providers[from],fixture.sequence,fixture.sequence]);
    return {...compareCatalogDelivery(from,to,sample,inbox,new Date().toISOString()),eventId:fixture.eventId,
     receivedAt:inbox[0]?.receivedAt??null};
   }catch{return {from,to,eventId:fixture.eventId,result:'UNVERIFIED_QUERY_OR_EVIDENCE'};}
  })));
 const complete=directions.every(row=>row.result==='PASS_PERSISTED_DELIVERY');
 writeFileSync(file,JSON.stringify({scope:request.scope,observedAt:new Date().toISOString(),directions,complete},null,2)+'\n',{mode:0o600});
 if(!complete)process.exitCode=1;
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const args=process.argv.slice(2);
 const readCatalog=args[0]==='--catalog';
 const catalogSample=args[0]==='--catalog-baseline';
 const catalogFixture=args[0]==='--catalog-fixtures';
 const catalogPrepare=args[0]==='--prepare-catalog-fixtures';
 const catalogStart=args[0]==='--capture-catalog-start';
 const bookingSample=args[0]==='--booking-baseline';
 const [file,auth]=readCatalog||catalogSample||bookingSample||catalogFixture||catalogPrepare||catalogStart?args.slice(1):args;
 assert.ok(file&&(catalogSample||bookingSample||auth),'Usage: node pm030-sync-inbox-observer.mjs [--catalog|--catalog-baseline|--catalog-fixtures|--prepare-catalog-fixtures|--capture-catalog-start|--booking-baseline] evidence-file [approved-window.json]');
 if(catalogSample)await catalogBaseline(file);
 else if(catalogFixture)await catalogExactFixtures(file,auth);
 else if(catalogPrepare)await writeCatalogFixtureManifest(file,auth);
 else if(catalogStart)await writeCatalogStart(file,auth);
 else if(bookingSample)await bookingBaseline(file,auth);
 else await (readCatalog?catalog(file,auth):tick(file,auth));
}
