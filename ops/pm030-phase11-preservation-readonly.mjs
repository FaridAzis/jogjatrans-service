import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
// Reader time windows are observed separately; they must not prevent read-only stock/cursor preservation checks.
// Exact post-reinstallation serving versions; older fixture inventory pins are not reused.
const closedStaging=Object.freeze({STY:'378995dc-b219-44b5-b842-32ac31c71547',TRN:'cac63e2f-c92b-4afb-92b5-66235e841008',WIS:'dpl_GyHaBQk5W1tv8fYHrYibTfozW6Sy'});

const workers=[
 {name:'jogjastay-interop-02',version:closedStaging.STY,sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',service:'TRANSPORT_SERVICE',peer:'jogjatrans-interop-02'},
 {name:'jogjatrans-interop-02',version:closedStaging.TRN,sha:'fb5fb5aceec586a171aba58b93593d859d28d231',service:'HOTEL_SERVICE',peer:'jogjastay-interop-02'},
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
const evidence={
 scope:'PM030_PHASE11_POSTDEPLOY_PRESERVATION_READ_ONLY',
 readerWindows:{},
 baseline:{fixtureRun:47301186105,artifact:15824532754,utc:'2026-12-04T08:59:14Z',inventoryWindow:{start,end}},
 observedAt:new Date().toISOString(),versions:closedStaging,inventory:{},cursors:{},
 authorization:'NO_LIVE_GET_OR_CONFIG_OR_MUTATIONS',result:'PENDING'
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
 return {state,preConfigWindowReady:state==='FUTURE'};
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
 check='worker-staging-flags';
 const value=key=>config.find(b=>b.name===key&&b.type==='plain_text')?.text;
 assert.equal(value('BOOKING_EVENT_SCOPE'),'staging');
 check='worker-reader-window-observation';
 evidence.readerWindows[spec.name]=inspectReaderWindow(config);
 // Reader epoch shape is a separate Window A readiness gate: do not conflate with inventory preservation.
 // Canonical remains explicitly enforced OFF; this read-only audit cannot grant LIVE or config approval.
 for(const flag of flags)assert.ok(value(flag)===undefined||value(flag)==='false');
 if(spec===workers[1])assert.equal(value('INTEROP_CANCEL_REFUND_PERCENT'),'90');
 check='worker-cron-off';
 const schedules=await cloudflare(path+'/schedules');
 assert.deepEqual(Array.isArray(schedules)?schedules:schedules.schedules,[]);
 check='worker-protected-binding-names';
 const bindings=config.filter(b=>b.type==='secret_text').map(b=>b.name);
 assert.ok(bindings.includes('BOOKING_EVENT_FEED_KEYS')&&bindings.includes('BOOKING_EVENT_ITINERARY_READER_TOKEN'),'Required protected reader/peer bindings absent');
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
 assert.ok((d.id??d.uid)===closedStaging.WIS&&d.readyState==='READY','WIS active alias or readiness changed');
 const {envs}=await request(base+'/v10/projects/'+project+'/env?decrypt=false&'+query,env.VERCEL_STAGING_TOKEN);
 const plain=(k,v)=>{const rows=envs.filter(x=>x.key===k&&x.target?.includes('production'));assert.ok(rows.length===1&&rows[0].type==='plain'&&rows[0].value===v);};
 plain('TURSO_DATABASE_URL','libsql://'+turso);
 plain('WISATA_STAGING_ONLY','true');
 plain('BOOKING_EVENT_SCOPE','staging');
 for(const flag of [...flags,'ADDON_ENABLED','BASKET_CANCEL_ENABLED','BASKET_RECOVERY_ENABLED','INTEROP_CORRELATION_ENABLED'])plain(flag,'false');
 const protectedKeys=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_ITINERARY_READER_TOKEN','PARTNER_KEYS','TURSO_AUTH_TOKEN'];
 for(const key of protectedKeys)assert.ok(envs.some(x=>x.key===key&&x.target?.includes('production')&&x.type!=='plain'),'Required protected WIS binding absent');
 const mustPrecedeDeploy=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','ADDON_ENABLED','BASKET_CANCEL_ENABLED','BASKET_RECOVERY_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_CANCEL_ENABLED'];
 for(const key of mustPrecedeDeploy){const v=envs.find(x=>x.key===key&&x.target?.includes('production'));
  assert.ok(v&&Number.isSafeInteger(v.updatedAt)&&v.updatedAt<=d.createdAt,'WIS flag modified after serving deployment: '+key);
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
  sdb=await probe('STY active worker and peer-map',()=>workerIdentity(workers[0]));
  if(sdb)await probe('STY inventory comparison',async()=>{
   check='STY-inventory-select';
   const rows=validateRows(await d1(sdb,stayQuery,[end,start]),['R0801','R0802']);
   check='STY-inventory-compare';
   evidence.inventory.STY={preserved:JSON.stringify(rows)===JSON.stringify(expectedInventory.STY)};
   if(!evidence.inventory.STY.preserved)evidence.inventory.STY.aggregates=rows;
   assert.deepEqual(rows,expectedInventory.STY,'STY inventory changed');
  });
  tdb=await probe('TRN active worker and peer-map',()=>workerIdentity(workers[1]));
  if(tdb)await probe('TRN inventory comparison',async()=>{
   check='TRN-inventory-select';
   const rows=validateRows(await d1(tdb,transQuery,[end,start,...transportIds]),transportIds);
   check='TRN-inventory-compare';
   evidence.inventory.TRN={preserved:JSON.stringify(rows)===JSON.stringify(expectedInventory.TRN)};
   if(!evidence.inventory.TRN.preserved)evidence.inventory.TRN.aggregates=rows;
   assert.deepEqual(rows,expectedInventory.TRN,'TRN inventory changed');
  });
  await probe('WIS active alias and frozen environment',async()=>{
   check='WIS-alias-and-flags';
   await wisataIdentity();
  });
  await probe('WIS inventory comparison',async()=>{
   check='WIS-inventory-select';
   const row=await wisataInventory();
   check='WIS-inventory-compare';
   evidence.inventory.WIS={preserved:JSON.stringify(row)===JSON.stringify(expectedInventory.WIS)};
   if(!evidence.inventory.WIS.preserved)evidence.inventory.WIS.aggregates=row;
   assert.deepEqual(row,expectedInventory.WIS,'WIS inventory changed');
  });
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
  evidence.failures=failures;
  evidence.result=failures.length===0&&Object.keys(evidence.inventory).length===3&&Object.keys(evidence.cursors).length===6&&evidence.wisataFrozenMetadataVerified===true?'PASS_POSTDEPLOY_INVENTORY_AND_SIX_CURSORS':'BLOCKED_POSTDEPLOY_PRESERVATION';
  if(evidence.result!=='PASS_POSTDEPLOY_INVENTORY_AND_SIX_CURSORS')process.exitCode=1;
 }catch(error){
  evidence.result='BLOCKED_PROTECTED_AUDIT';
  evidence.failures=[...failures,{stage,check,errorType:error?.name??'Error'}];
  process.exitCode=1;
 }finally{
  evidence.completedAt=new Date().toISOString();
  writeFileSync('pm030-phase11-preservation.json',JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({result:evidence.result,failures:evidence.failures,inventory:evidence.inventory,cursors:evidence.cursors,readerWindows:evidence.readerWindows}));
 }
}
if(process.argv.includes('--self-test')){
 assert.equal(Object.keys(expectedCursors).length,6);
 assert.ok(Object.values(expectedCursors).every(v=>Number.isSafeInteger(v)&&v>1000000000000));
 assert.deepEqual(Object.keys(expectedInventory).sort(),['STY','TRN','WIS']);
 assert.ok([stayQuery,transQuery,wisataQuery,cursorSql].every(x=>/^SELECT\b/i.test(x)&&!x.includes(';')),'Only fixed SELECT statements allowed');
 const mk=(a,b)=>[{name:'BOOKING_EVENT_ITINERARY_READER_START_AT',type:'plain_text',text:a},{name:'BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT',type:'plain_text',text:b}];
 assert.equal(inspectReaderWindow([]).state,'NOT_CONFIGURED');
 assert.equal(inspectReaderWindow(mk('1796405400','1796409000')).state,'EXPIRED');
 assert.equal(inspectReaderWindow(mk('not-epoch','1796409000')).state,'MALFORMED');
 assert.equal(inspectReaderWindow(mk('1796409000','1796405400')).state,'INVALID_RANGE');
 assert.equal(inspectReaderWindow([mk('1796405400','1796409000')[0]]).state,'PARTIAL');
 console.log('PASS: offline query whitelist and complete six-cursor baseline');
}else await main();
