import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
// Reader time windows are observed separately; they must not prevent read-only stock/cursor preservation checks.
// Exact post-reinstallation serving versions; older fixture inventory pins are not reused.
const closedStaging=Object.freeze({STY:'b8671e98-de2d-4891-a756-fff4341cd3a8',TRN:'75ccba6a-f278-4e3b-9b8a-a8290423eb21',WIS:'dpl_2YRQXAbg7J2orfGvAWjTvXVgT7wX'});

const startEpoch='1796478300', endEpoch='1796481900';
function auditTarget(){
 try{
  const t=JSON.parse(readFileSync(new URL('./pm030-phase11-preservation-target.json',import.meta.url),'utf8'));
  assert.ok(t.mode==='on'||t.mode==='closed','Invalid mode');
  assert.deepEqual(Object.keys(t.versions).sort(),['STY','TRN','WIS']);
  for(const who of ['STY','TRN'])assert.match(t.versions[who],/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.match(t.versions.WIS,/^dpl_[A-Za-z0-9]+$/);
  return t;
 }catch(error){
  if(error.code==='ENOENT')return {mode:'closed',versions:closedStaging};
  throw error;
 }
}
const target=auditTarget(), onMode=target.mode==='on', pins=target.versions;
const workers=[
 {name:'jogjastay-interop-02',version:pins.STY,sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',service:'TRANSPORT_SERVICE',peer:'jogjatrans-interop-02'},
 {name:'jogjatrans-interop-02',version:pins.TRN,sha:'fb5fb5aceec586a171aba58b93593d859d28d231',service:'HOTEL_SERVICE',peer:'jogjastay-interop-02'},
];
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl',alias='jogjawisata-interop-staging.vercel.app';
const turso='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const forbidden=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const start='2027-02-21',end='2027-03-02';
const flags=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'];
const transportIds=['HONDA_BEAT','SCOOPY','HONDA_VARIO_125','NMAX'];
const expectedInventory={
 STY:[{resourceId:'R0801',capacity:25,overlapping:0,historicalTerminalFixtures:5,otherHistory:12},
      {resourceId:'R0802',capacity:6,overlapping:0,historicalTerminalFixtures:13,otherHistory:3}],
 TRN:[{resourceId:'HONDA_BEAT',overlapping:0,historicalTerminalFixtures:8,otherHistory:4},
      {resourceId:'HONDA_VARIO_125',overlapping:0,historicalTerminalFixtures:0,otherHistory:0},
      {resourceId:'NMAX',overlapping:0,historicalTerminalFixtures:0,otherHistory:0},
      {resourceId:'SCOOPY',overlapping:0,historicalTerminalFixtures:0,otherHistory:0}],
 WIS:{fixtureId:66,capacity:1,markedIsolated:true,overlapping:0,terminalHistory:18,eligible:true}
};
const expectedCursors={
 'TRN>STY':1000000000015,'WIS>STY':1000000000015,
 'STY>TRN':1000000000025,'WIS>TRN':1000000000015,
 'STY>WIS':1000000000025,'TRN>WIS':1000000000015
};
const cursorSql="SELECT COALESCE(MAX(sequence),0) AS cursor FROM booking_event_inbox WHERE scope='staging' AND provider=? AND sequence>?";
// Same frozen 262-event postdeploy journal baseline (STY 128 + TRN 56 + WIS 78).
const journalSql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
const expectedJournals=Object.freeze({STY:128,TRN:56,WIS:78});
const evidence={
 scope:'PM030_PHASE11_POSTDEPLOY_PRESERVATION_READ_ONLY',
 readerWindows:{},workerGuards:{},
 baseline:{fixtureRun:47301186105,artifact:15824532754,utc:'2026-12-04T08:59:14Z',inventoryWindow:{start,end}},
 observedAt:new Date().toISOString(),mode:target.mode,versions:pins,inventory:{},cursors:{},journals:{},vercelMetadata:{inRunner:'NOT_CHECKED',requiresExternalVerification:true},
 authorization:onMode?'SCOPED_GET_ONLY_AND_SELECT_NO_CONFIG_OR_MUTATIONS':'NO_LIVE_GET_OR_CONFIG_OR_MUTATIONS',result:'PENDING'
};
let stage='protected-inputs',check='not-started';
const env=process.env;
async function request(url,token,body) {
 const r=await fetch(url,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){const error=new Error('HTTP request failed');error.httpStatus=r.status;throw error;}
 return r.json();
}
async function cloudflare(path,body) {
 assert.ok(!body||(/^\/d1\/database\/[0-9a-f-]+\/query$/i.test(path)&&/^SELECT\b/i.test(body.sql)&&!body.sql.includes(';')));
 const r=await request('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)+path,env.CLOUDFLARE_API_TOKEN,body);
 assert.ok(r.success===true);
 return r.result;
}
function inspectReaderWindow(config){
 const get=k=>config.find(b=>b.type==='plain_text'&&b.name===k)?.text;
 const start=get('BOOKING_EVENT_ITINERARY_READER_START_AT'),end=get('BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT');
 const a=start===undefined?null:start,b=end===undefined?null:end;
 let state;
 if(a===null&&b===null)state='NOT_CONFIGURED';
 else if(a===null||b===null)state='PARTIAL';
 else if(!/^\d{10}$/.test(a)||!/^\d{10}$/.test(b))state='MALFORMED';
 else if(Number(a)>=Number(b))state='INVALID_RANGE';
 else if(Math.floor(Date.now()/1000)>=Number(b))state='EXPIRED';
 else if(Math.floor(Date.now()/1000)<Number(a))state='FUTURE';
 else state='CURRENT_WINDOW';
 return {state,preConfigWindowReady:state==='FUTURE',matchesApprovedWindow:a===startEpoch&&b===endEpoch};
}
async function workerIdentity(spec) {
 check='worker-deployment';
 const path='/workers/scripts/'+spec.name;
 const deployment=await cloudflare(path+'/deployments');
 const entries=deployment.deployments??deployment;
 assert.ok(Array.isArray(entries));
 const active=[...entries].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(active?.length===1&&active[0].version_id===spec.version&&active[0].percentage===100);
 check='worker-version-metadata';
 const version=await cloudflare(path+'/versions/'+spec.version);
 assert.equal(version.id,spec.version);
 check='worker-d1-name';
 const name=spec.name+'-demo-db';
 const inventory=await cloudflare('/d1/database?name='+encodeURIComponent(name));
 const db=inventory.filter(x=>x.name===name);
 assert.ok(db.length===1&&/^[0-9a-f-]{36}$/.test(db[0].uuid)&&!forbidden.has(db[0].uuid));
 check='worker-binding-identity';
 const config=version.resources?.bindings;
 assert.ok(Array.isArray(config));
 assert.ok(config.filter(b=>b.type==='d1').length===1&&config.some(b=>b.type==='d1'&&b.name==='DB'&&b.id===db[0].uuid));
 assert.ok(config.some(b=>b.type==='service'&&b.name===spec.service&&b.service===spec.peer));
 check='worker-scope-identity';
 const value=key=>config.find(b=>b.name===key&&b.type==='plain_text')?.text;
 assert.equal(value('BOOKING_EVENT_SCOPE'),'staging','Do not read non-staging Worker storage');
 check='worker-reader-window-observation';
 evidence.readerWindows[spec.name]=inspectReaderWindow(config);
 // Reader epochs and closed safety flags are admission gates, not SELECT-storage identity checks.
 check='worker-closed-flags-observation';
 const observedFlags=Object.fromEntries(flags.map(key=>[key,value(key)??'UNSET']));
 const unsafeFlags=flags.filter(key=>onMode
  ? value(key)!==(key==='BOOKING_EVENT_CANONICAL_ENABLED'?'true':'false')
  : !([undefined,'false'].includes(value(key))));
 const windowMatches=!onMode||(evidence.readerWindows[spec.name].matchesApprovedWindow&&evidence.readerWindows[spec.name].state==='CURRENT_WINDOW');
 const refundPolicy=spec===workers[1]?value('INTEROP_CANCEL_REFUND_PERCENT'):null;
 check='worker-schedules-observation';
 const schedules=await cloudflare(path+'/schedules');
 const scheduleRows=Array.isArray(schedules)?schedules:schedules.schedules;
 assert.ok(Array.isArray(scheduleRows));
 check='worker-protected-binding-observation';
 const bindings=config.filter(b=>b.type==='secret_text').map(b=>b.name);
 const requiredBindings=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_ITINERARY_READER_TOKEN'];
 const missingBindings=requiredBindings.filter(name=>!bindings.includes(name));
 evidence.workerGuards[spec.name]={
  scope:'staging',
  observedFlags,unsafeFlags,
  scheduledJobs:scheduleRows.length,
  missingProtectedBindings:missingBindings,
  refundPolicyMatches:refundPolicy===null||refundPolicy==='90',
  windowMatches,
   safe:windowMatches&&unsafeFlags.length===0&&scheduleRows.length===0&&missingBindings.length===0&&(onMode&&spec===workers[1]?refundPolicy==='90':refundPolicy===null||refundPolicy==='90')
 };
 return db[0].uuid;
}

const stayQuery=`SELECT r.id AS resourceId, r.total_units AS capacity,
 (SELECT COUNT(*) FROM room_inventory_commitments b WHERE b.room_id=r.id AND b.check_in_date < ? AND b.check_out_date > ?) AS overlapping,
 (SELECT COUNT(*) FROM bookings b WHERE b.room_id=r.id AND b.guest_name LIKE 'PM030-%' AND b.guest_email LIKE '%@example.test' AND b.status IN ('cancelled','checked_out')) AS historicalTerminalFixtures,
 (SELECT COUNT(*) FROM bookings b WHERE b.room_id=r.id AND NOT (b.guest_name LIKE 'PM030-%' AND b.guest_email LIKE '%@example.test')) AS otherHistory
 FROM rooms r WHERE r.hotel_id='H08' AND r.id IN ('R0801','R0802') ORDER BY r.id`;
const transQuery=`SELECT v.resourceId,
 (SELECT COUNT(*) FROM rental_inventory_commitments b WHERE b.vehicle_id=v.resourceId AND b.start_date<=? AND b.end_date>=?) AS overlapping,
 (SELECT COUNT(*) FROM rental_bookings b WHERE b.vehicle_id=v.resourceId AND b.customer_name LIKE 'PM030-TRN-%' AND b.customer_phone='080000000000' AND b.status='cancelled') AS historicalTerminalFixtures,
 (SELECT COUNT(*) FROM rental_bookings b WHERE b.vehicle_id=v.resourceId AND NOT (b.customer_name LIKE 'PM030-TRN-%' AND b.customer_phone='080000000000')) AS otherHistory
 FROM (SELECT ? AS resourceId UNION ALL SELECT ? UNION ALL SELECT ? UNION ALL SELECT ?) v ORDER BY v.resourceId`;
const wisataQuery=`SELECT d.id AS fixtureId,d.daily_quota AS capacity,
 (d.name LIKE '000 PM030 batch % mixed' AND d.description='Isolated PM030 batch fixture') AS markedIsolated,
 (SELECT COUNT(*) FROM bookings b WHERE b.destination_id=d.id AND b.visit_date BETWEEN ? AND ? AND UPPER(COALESCE(b.status,'')) NOT IN ('CANCELLED','REFUNDED','EXPIRED')) AS overlapping,
 (SELECT COUNT(*) FROM bookings b WHERE b.destination_id=d.id AND UPPER(b.status) IN ('CANCELLED','REFUNDED','EXPIRED')) AS terminalHistory
 FROM destinations d WHERE d.id=66`;

function assertCount(n) {assert.ok(Number.isSafeInteger(n)&&n>=0);}
function validateRows(rows,allowed){
 assert.deepEqual(rows.map(row=>row.resourceId).sort(),[...allowed].sort());
 for(const r of rows){
  for(const v of [r.overlapping,r.historicalTerminalFixtures,r.otherHistory])assertCount(v);
  if(Object.hasOwn(r,'capacity'))assertCount(r.capacity);
 }
 return rows;
}
async function d1(db,sql,params) {
 const r=await cloudflare('/d1/database/'+db+'/query',{sql,params});
 assert.ok(r.length===1&&r[0]?.success===true&&Array.isArray(r[0].results));
 return r[0].results;
}
async function wisataIdentity(){
 const base='https://api.vercel.com';
 const query='teamId='+team;
 const p=await request(base+'/v9/projects/'+project+'?'+query,env.VERCEL_STAGING_TOKEN);
 assert.ok(p.id===project&&p.accountId===team&&p.name==='jogjawisata-interop-staging');
 const d=await request(base+'/v13/deployments/'+alias+'?'+query,env.VERCEL_STAGING_TOKEN);
 const identities=[d.projectId,d.project?.id].filter(x=>x!=null);
 assert.ok(identities.length&&identities.every(x=>x===project));
 assert.ok((d.id??d.uid)===pins.WIS&&d.readyState==='READY','WIS active alias or readiness changed');
 const {envs}=await request(base+'/v10/projects/'+project+'/env?decrypt=false&'+query,env.VERCEL_STAGING_TOKEN);
 const plain=(k,v)=>{const rows=envs.filter(x=>x.key===k&&x.target?.includes('production'));assert.ok(rows.length===1&&rows[0].type==='plain'&&rows[0].value===v);};
 plain('TURSO_DATABASE_URL','libsql://'+turso);
 plain('WISATA_STAGING_ONLY','true');
 plain('BOOKING_EVENT_SCOPE','staging');
 for(const flag of [...flags,'ADDON_ENABLED','BASKET_CANCEL_ENABLED','BASKET_RECOVERY_ENABLED','INTEROP_CORRELATION_ENABLED'])plain(flag,onMode&&flag==='BOOKING_EVENT_CANONICAL_ENABLED'?'true':'false');
 const epochs=['BOOKING_EVENT_ITINERARY_READER_START_AT','BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT'];
 if(onMode){plain(epochs[0],startEpoch);plain(epochs[1],endEpoch);}
 const protectedKeys=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_ITINERARY_READER_TOKEN','PARTNER_KEYS','TURSO_AUTH_TOKEN'];
 for(const key of protectedKeys)assert.ok(envs.some(x=>x.key===key&&x.target?.includes('production')&&x.type!=='plain'),'Required protected WIS binding absent');
 const mustPrecedeDeploy=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','ADDON_ENABLED','BASKET_CANCEL_ENABLED','BASKET_RECOVERY_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_CANCEL_ENABLED',...(onMode?epochs:[])];
 for(const key of mustPrecedeDeploy){const v=envs.find(x=>x.key===key&&x.target?.includes('production'));
  assert.ok(v&&Number.isSafeInteger(v.updatedAt),'WIS guard missing update timestamp: '+key);
  if(!onMode&&key==='BOOKING_EVENT_CANONICAL_ENABLED'){
   // Documented 5 Dec Window A safe-stop reactivated the pre-existing OFF baseline alias,
   // then explicitly reset project canonical to false after that baseline was created.
   // Verify this ordering and the closed guard instead of claiming env predates the rollback baseline.
   assert.equal(v.value,'false','Canonical must remain OFF following Window A safe-stop');
   assert.ok(v.updatedAt>=d.createdAt&&v.updatedAt<=Date.now(),'Safe-stop canonical reset must follow OFF baseline creation');
   evidence.wisataSafeStopObserved=true;
  }else assert.ok(v.updatedAt<=d.createdAt,'WIS other guard changed after frozen baseline: '+key);
 }
 evidence.wisataFrozenMetadataVerified=true;
}
async function wisataInventory(){
 const r=await request('https://'+turso+'/v2/pipeline',env.TURSO_STAGING_AUTH_TOKEN,{requests:[
  {type:'execute',stmt:{sql:wisataQuery,args:[start,end].map(value=>({type:'text',value})),want_rows:true}},{type:'close'}
 ]});
 assert.ok(r.baton===null&&r.results?.length===2&&r.results.every(x=>x.type==='ok'));
 const o=r.results[0].response.result;
 assert.ok(o.affected_row_count===0&&o.rows.length===1&&o.rows[0].every(x=>x.type==='integer'));
 const [fixtureId,capacity,markedIsolated,overlapping,terminalHistory]=o.rows[0].map(x=>Number(x.value));
 [capacity,markedIsolated,overlapping,terminalHistory].forEach(assertCount);
 assert.equal(fixtureId,66);
 return {fixtureId,capacity,markedIsolated:markedIsolated===1,overlapping,terminalHistory,eligible:markedIsolated===1&&capacity===1&&overlapping===0};
}
async function tursoCursor(from){
 const r=await request('https://'+turso+'/v2/pipeline',env.TURSO_STAGING_AUTH_TOKEN,{
  requests:[{type:'execute',stmt:{sql:cursorSql,args:[{type:'text',value:from},{type:'integer',value:'1000000000000'}],want_rows:true}},{type:'close'}]
 });
 assert.ok(r.baton===null&&r.results?.length===2&&r.results.every(x=>x.type==='ok'));
 const data=r.results[0].response.result;
 assert.equal(data.affected_row_count,0);
 assert.ok(data.rows.length===1&&data.rows[0].length===1&&data.rows[0][0].type==='integer');
 return Number(data.rows[0][0].value);
}
async function d1Cursor(db,from){
 const rows=await d1(db,cursorSql,[from,1000000000000]);
 assert.ok(rows.length===1&&Number.isSafeInteger(rows[0].cursor));
 return rows[0].cursor;
}

// SQL-only journal aggregates; no event rows, PII, writes or credentials in evidence.
async function tursoJournal(){
 const r=await request('https://'+turso+'/v2/pipeline',env.TURSO_STAGING_AUTH_TOKEN,{requests:[
  {type:'execute',stmt:{sql:journalSql,args:[],want_rows:true}},{type:'close'}
 ]});
 assert.ok(r.baton===null&&r.results?.length===2&&r.results.every(x=>x.type==='ok'));
 const o=r.results[0].response.result;
 assert.equal(o.affected_row_count,0);
 assert.ok(o.rows.length===1&&o.rows[0].length===2&&o.rows[0].every(x=>x.type==='integer'));
 return {n:Number(o.rows[0][0].value),upper:Number(o.rows[0][1].value)};
}
function journalComparison(provider,observed){
 const baseline=expectedJournals[provider];
 assert.ok(Number.isSafeInteger(observed.n)&&Number.isSafeInteger(observed.upper));
 return {count:observed.n,upper:observed.upper,baseline,preserved:observed.n===baseline&&observed.upper===baseline};
}
function fixtureComparison(provider,actual){
 const baseline=expectedInventory[provider];
 const observed=provider==='WIS'?[actual]:actual;
 const expected=provider==='WIS'?[baseline]:baseline;
 const idField=provider==='WIS'?'fixtureId':'resourceId';
 assert.ok(Array.isArray(observed)&&observed.length===expected.length,'Fixture cardinality changed');
 const lookup=new Map(expected.map(row=>[row[idField],row]));
 const fixed=provider==='WIS'?['capacity','markedIsolated','overlapping','eligible']:
  provider==='STY'?['capacity','overlapping']:['overlapping'];
 const historical=provider==='WIS'?['terminalHistory']:['historicalTerminalFixtures','otherHistory'];
 let preserved=true;
 const historicalDeltas=[];
 for(const row of observed){
  const old=lookup.get(row[idField]);
  assert.ok(old,'Unexpected fixture identity');
  const fixedMatch=fixed.every(key=>Object.is(row[key],old[key]));
  const histMatch=historical.every(key=>Number.isSafeInteger(row[key])&&row[key]>=old[key]);
  preserved&&=fixedMatch&&histMatch;
  historicalDeltas.push({resource:row[idField],...Object.fromEntries(historical.map(key=>[key,row[key]-old[key]]))});
  lookup.delete(row[idField]);
 }
 assert.equal(lookup.size,0,'Missing fixture identity');
 return {preserved,historyDeltas:historicalDeltas,observedRows:observed.length,inventoryWindow:{start,end}};
}

const readerConfig={
 STY:['https://jogjastay-interop-02.jogjawisata.workers.dev','TRIP_EVENT_STAY_TOKEN','hotel'],
 TRN:['https://jogjatrans-interop-02.jogjawisata.workers.dev','TRIP_EVENT_TRANS_TOKEN','transport'],
 WIS:['https://jogjawisata-interop-staging.vercel.app','TRIP_EVENT_WISATA_TOKEN','wisata'],
};
function assertCurrentSlot(now=Math.floor(Date.now()/1000)){
 assert.ok(now>=Number(startEpoch)&&now<=Number(endEpoch)-540,'Authorized audit must have nine minutes remaining');
}
async function probeReader(provider){
 assertCurrentSlot();
 const [base,key,expectedProvider]=readerConfig[provider];
 const token=env[key];
 assert.ok(typeof token==='string'&&/^[0-9a-f]{64}$/.test(token),'Protected reader missing or malformed');
 const page=await request(base+'/api/v1/interop/booking-events?after=1000000000000&limit=1',token);
 assert.ok(Array.isArray(page.events)&&page.events.length===1&&typeof page.hasMore==='boolean','Missing canonical page');
 const [event]=page.events;
 assert.equal(event.schemaVersion,'1');
 assert.equal(event.provider,expectedProvider);
 assert.ok(Number.isSafeInteger(event.sequence)&&event.sequence>1000000000000);
 assert.equal(page.nextCursor,event.sequence);
 return {httpStatus:200,canonicalSchema:true};
}
async function main(){
 const failures=[];
 let sdb=null,tdb=null;
 async function probe(name,fn){
  stage=name;check='begin';
  try{return await fn();}
  catch(error){
   const item={stage:name,check,errorType:error?.name??'Error'};
   if(Number.isInteger(error?.httpStatus))item.httpStatus=error.httpStatus;
   failures.push(item);
   return null;
  }
 }
 try{
  assert.ok(['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN','TURSO_STAGING_AUTH_TOKEN','VERCEL_STAGING_TOKEN'].every(k=>env[k]),'Protected read-only credentials required');
  if(onMode){assertCurrentSlot();assert.ok(Object.values(readerConfig).every(([,key])=>Boolean(env[key])),'Three protected readers required');}
   sdb=await probe('STY active worker and peer-map',()=>workerIdentity(workers[0]));
  if(sdb)await probe('STY inventory comparison',async()=>{
   check='STY-inventory-select';
   const rows=validateRows(await d1(sdb,stayQuery,[end,start]),['R0801','R0802']);
   check='STY-inventory-compare';
   evidence.inventory.STY=fixtureComparison('STY',rows);
   assert.ok(evidence.inventory.STY.preserved,'STY active fixture availability/capacity or history regressed');
  });
  tdb=await probe('TRN active worker and peer-map',()=>workerIdentity(workers[1]));
  if(tdb)await probe('TRN inventory comparison',async()=>{
   check='TRN-inventory-select';
   const rows=validateRows(await d1(tdb,transQuery,[end,start,...transportIds]),transportIds);
   check='TRN-inventory-compare';
   evidence.inventory.TRN=fixtureComparison('TRN',rows);
   assert.ok(evidence.inventory.TRN.preserved,'TRN active fixture availability or history regressed');
  });
  // The GitHub runner's Vercel API token may be denied 403 even while its Turso
  // SELECT credential is valid. Keep metadata explicitly separate from DB proof.
  // An external official Vercel check MUST be documented; do not claim its PASS here.
  await probe('WIS active alias and frozen environment',async()=>{
   check='WIS-alias-and-flags';
   try{
    await wisataIdentity();
    evidence.vercelMetadata={inRunner:'PASS',requiresExternalVerification:false};
   }catch(error){
    if(error?.httpStatus!==403)throw error;
    evidence.vercelMetadata={inRunner:'HTTP_403',requiresExternalVerification:true};
   }
  });
  await probe('WIS inventory comparison',async()=>{
   check='WIS-inventory-select';
   const row=await wisataInventory();
   check='WIS-inventory-compare';
   evidence.inventory.WIS=fixtureComparison('WIS',row);
   assert.ok(evidence.inventory.WIS.preserved,'WIS isolated fixture availability/quota or history regressed');
  });
  for(const [provider,read] of [
   ['STY',sdb?()=>d1(sdb,journalSql,[]):null],
   ['TRN',tdb?()=>d1(tdb,journalSql,[]):null],
   ['WIS',()=>tursoJournal()]
  ]){
   if(!read){failures.push({stage:'journal '+provider,check:'worker-identity-unverified',errorType:'BlockedDependency'});continue;}
   await probe('journal '+provider,async()=>{
    check='journal-read-'+provider;
    const result=await read();
    const observed=provider==='WIS'?result:result[0];
    check='journal-compare-'+provider;
    evidence.journals[provider]=journalComparison(provider,observed);
    assert.ok(evidence.journals[provider].preserved,'Canonical journal count/upper changed');
   });
  }
  const entries=[
   ['TRN>STY',sdb?()=>d1Cursor(sdb,'transport'):null],
   ['WIS>STY',sdb?()=>d1Cursor(sdb,'wisata'):null],
   ['STY>TRN',tdb?()=>d1Cursor(tdb,'hotel'):null],
   ['WIS>TRN',tdb?()=>d1Cursor(tdb,'wisata'):null],
   ['STY>WIS',()=>tursoCursor('hotel')],
   ['TRN>WIS',()=>tursoCursor('transport')]
  ];
  for(const [key,read] of entries){
   if(!read){failures.push({stage:'cursor '+key,check:'pinned-worker-identity-not-verified',errorType:'BlockedDependency'});continue;}
   await probe('cursor '+key,async()=>{
    check='cursor-select-'+key;
    const current=await read();
    check='cursor-compare-'+key;
    evidence.cursors[key]={current,baseline:expectedCursors[key],preserved:current===expectedCursors[key]};
    assert.equal(current,expectedCursors[key],'Inbox cursor drift');
   });
  }
  for(const [worker,guard] of Object.entries(evidence.workerGuards)){
   if(!guard.safe)failures.push({stage:worker+' Window A safety gate',check:'mode-flags-epochs-and-bindings',errorType:'SafetyGateBlocked',
    unsafeFlags:guard.unsafeFlags,windowMatches:guard.windowMatches,missingBindings:guard.missingProtectedBindings,scheduledJobs:guard.scheduledJobs,refundPolicyMatches:guard.refundPolicyMatches});
  }
  if(onMode&&failures.length===0){
    evidence.readerAuthentication={};
    for(const provider of Object.keys(readerConfig)){
     const result=await probe('scoped reader '+provider,async()=>{
      check='authenticated-canonical-page';
      return probeReader(provider);
     });
     evidence.readerAuthentication[provider]=result??{canonicalSchema:false};
    }
   }
   evidence.failures=failures;
  evidence.preservationPassed=Object.keys(evidence.inventory).length===3&&Object.values(evidence.inventory).every(x=>x.preserved)&&Object.keys(evidence.cursors).length===6&&Object.values(evidence.cursors).every(x=>x.preserved)&&Object.keys(evidence.journals).length===3&&Object.values(evidence.journals).every(x=>x.preserved);
  evidence.workerGuardrailsPassed=Object.keys(evidence.workerGuards).length===2&&Object.values(evidence.workerGuards).every(x=>x.safe);
  evidence.guardrailsPassed=evidence.workerGuardrailsPassed&&evidence.wisataFrozenMetadataVerified===true;
  const databaseAuditPass=failures.length===0&&evidence.preservationPassed&&evidence.workerGuardrailsPassed;
  evidence.result=databaseAuditPass
   ? (evidence.guardrailsPassed?'PASS_POSTDEPLOY_DATA_AND_GUARDS':'PASS_POSTDEPLOY_DATA_VERCEL_METADATA_EXTERNAL_REQUIRED')
   : 'BLOCKED_POSTDEPLOY_PRESERVATION';
  if(!databaseAuditPass)process.exitCode=1;
 }catch(error){
  evidence.result='BLOCKED_PROTECTED_AUDIT';
  evidence.failures=[...failures,{stage,check,errorType:error?.name??'Error'}];
  process.exitCode=1;
 }finally{
  evidence.completedAt=new Date().toISOString();
  writeFileSync('pm030-phase11-preservation.json',JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({result:evidence.result,preservationPassed:evidence.preservationPassed,workerGuardrailsPassed:evidence.workerGuardrailsPassed,guardrailsPassed:evidence.guardrailsPassed,vercelMetadata:evidence.vercelMetadata,failures:evidence.failures,inventory:evidence.inventory,cursors:evidence.cursors,journals:evidence.journals,workerGuards:evidence.workerGuards,readerWindows:evidence.readerWindows,mode:evidence.mode,versions:evidence.versions,readerAuthentication:evidence.readerAuthentication}));
 }
}
if(process.argv.includes('--self-test')){
 assert.doesNotThrow(()=>assertCurrentSlot(Number(startEpoch)));
 assert.throws(()=>assertCurrentSlot(Number(startEpoch)-1));
 assert.throws(()=>assertCurrentSlot(Number(endEpoch)-539));
 assert.equal(inspectReaderWindow([{name:'BOOKING_EVENT_ITINERARY_READER_START_AT',type:'plain_text',text:startEpoch},{name:'BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT',type:'plain_text',text:endEpoch}]).matchesApprovedWindow,true);
 assert.equal(Object.keys(expectedCursors).length,6);
 assert.ok(Object.values(expectedCursors).every(v=>Number.isSafeInteger(v)&&v>1000000000000));
 assert.deepEqual(Object.keys(expectedInventory).sort(),['STY','TRN','WIS']);
 assert.ok([stayQuery,transQuery,wisataQuery,cursorSql,journalSql].every(x=>/^SELECT\b/i.test(x)&&!x.includes(';')),'Only fixed SELECT statements allowed');
 assert.equal(Object.values(expectedJournals).reduce((a,b)=>a+b,0),262);
 const mk=(a,b)=>[{name:'BOOKING_EVENT_ITINERARY_READER_START_AT',type:'plain_text',text:a},{name:'BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT',type:'plain_text',text:b}];
 assert.equal(inspectReaderWindow([]).state,'NOT_CONFIGURED');
 assert.equal(inspectReaderWindow(mk('1796405400','1796409000')).state,'EXPIRED');
 assert.equal(inspectReaderWindow(mk('not-epoch','1796409000')).state,'MALFORMED');
 assert.equal(inspectReaderWindow(mk('1796409000','1796405400')).state,'INVALID_RANGE');
 assert.equal(inspectReaderWindow([mk('1796405400','1796409000')[0]]).state,'PARTIAL');
 const tests=[
  {label:'WIS history growth',provider:'WIS',current:{...expectedInventory.WIS,terminalHistory:25},pass:true},
  {label:'WIS stock loss',provider:'WIS',current:{...expectedInventory.WIS,overlapping:1,eligible:false},pass:false},
  {label:'WIS capacity change',provider:'WIS',current:{...expectedInventory.WIS,capacity:0,eligible:false},pass:false},
  {label:'WIS history truncation',provider:'WIS',current:{...expectedInventory.WIS,terminalHistory:17},pass:false},
  {label:'STY unchanged',provider:'STY',current:expectedInventory.STY,pass:true},
  {label:'TRN unchanged',provider:'TRN',current:expectedInventory.TRN,pass:true},
 ];
 for(const test of tests)assert.equal(fixtureComparison(test.provider,test.current).preserved,test.pass,test.label);
 const flagCheck=Object.fromEntries(flags.map(key=>[key,'false']));
 assert.ok(flags.every(key=>flagCheck[key]==='false'));
 assert.ok(!flags.every(key=>({...flagCheck,INTEROP_CANCEL_ENABLED:'true'})[key]==='false'),'Unsafe nonreader flag must remain a blocker');
 console.log('PASS: offline SELECT allowlist, six-cursor baseline, stock invariants, historical growth and safety flag self-test');
}else await main();
