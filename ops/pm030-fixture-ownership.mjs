import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {verifyBaseline} from './pm030-internal-readonly-preflight.mjs';
import {closedStaging,verifyInactiveReaderWindow} from './pm030-postrotation-baseline.mjs';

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
const evidence={scope:'Exact closed staging controls and aggregate fixture SQL SELECT only; no customer rows, holds, or mutations',observedAt:new Date().toISOString(),inventoryWindow:{start,end},providers:[]};
let stage='protected-inputs';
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
async function workerIdentity(spec) {
 const path='/workers/scripts/'+spec.name;
 const deployment=await cloudflare(path+'/deployments');
 const entries=deployment.deployments??deployment;
 assert.ok(Array.isArray(entries));
 const active=[...entries].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(active?.length===1&&active[0].version_id===spec.version&&active[0].percentage===100);
 const version=await cloudflare(path+'/versions/'+spec.version);
 assert.equal(version.id,spec.version);
 const name=spec.name+'-demo-db';
 const inventory=await cloudflare('/d1/database?name='+encodeURIComponent(name));
 const db=inventory.filter(x=>x.name===name);
 assert.ok(db.length===1&&/^[0-9a-f-]{36}$/.test(db[0].uuid)&&!forbidden.has(db[0].uuid));
 const config=version.resources?.bindings;
 assert.ok(Array.isArray(config));
 assert.ok(config.filter(b=>b.type==='d1').length===1&&config.some(b=>b.type==='d1'&&b.name==='DB'&&b.id===db[0].uuid));
 assert.ok(config.some(b=>b.type==='service'&&b.name===spec.service&&b.service===spec.peer));
 const value=key=>config.find(b=>b.name===key&&b.type==='plain_text')?.text;
 assert.equal(value('BOOKING_EVENT_SCOPE'),'staging');
 verifyInactiveReaderWindow(Object.fromEntries(config.filter(entry=>entry.type==='plain_text').map(entry=>[entry.name,entry.text])));
 for(const flag of flags)assert.ok(value(flag)===undefined||value(flag)==='false');
 if(spec===workers[1])assert.equal(value('INTEROP_CANCEL_REFUND_PERCENT'),'90');
 const schedules=await cloudflare(path+'/schedules');
 assert.deepEqual(Array.isArray(schedules)?schedules:schedules.schedules,[]);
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
 assert.ok((d.id??d.uid)===closedStaging.WIS&&d.readyState==='READY'&&d.meta?.githubCommitSha==='50442e84425a71079462715dd6e714895264b90f');
 const {envs}=await request(base+'/v10/projects/'+project+'/env?decrypt=false&'+query,env.VERCEL_STAGING_TOKEN);
 const plain=(k,v)=>{const rows=envs.filter(x=>x.key===k&&x.target?.includes('production'));assert.ok(rows.length===1&&rows[0].type==='plain'&&rows[0].value===v);};
 plain('TURSO_DATABASE_URL','libsql://'+turso);
 plain('WISATA_STAGING_ONLY','true');
 plain('BOOKING_EVENT_SCOPE','staging');
 for(const flag of flags)plain(flag,'false');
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
try{
 const metadataMode=process.argv.includes('--reuse-wisata-readonly-evidence');
 assert.ok(['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN','TURSO_STAGING_AUTH_TOKEN'].every(k=>env[k]));
 if(!metadataMode)assert.ok(env.VERCEL_STAGING_TOKEN);
 verifyBaseline(JSON.parse(readFileSync('prior-rollout/pm030-final-staging-rollout.json','utf8')));
 stage='stay-runtime-and-inventory';
 const stayRows=validateRows(await d1(await workerIdentity(workers[0]),stayQuery,[end,start]),['R0801','R0802']);
 evidence.providers.push({provider:'STY',hotel:'H08',version:workers[0].version,rows:stayRows,ownership:'HISTORICAL_USE_DOES_NOT_RESERVE_RESOURCE'});
 stage='trans-runtime-and-inventory';
 const transRows=validateRows(await d1(await workerIdentity(workers[1]),transQuery,[end,start,...transportIds]),transportIds);
 evidence.providers.push({provider:'TRN',version:workers[1].version,rows:transRows,shortlist:transRows.filter(r=>r.overlapping===0).map(r=>r.resourceId),ownership:'SHARED_CATALOG_MODELS_REQUIRE_ISOLATED_SLOT'});
 stage='wisata-runtime-and-inventory';
 if(metadataMode){
  const existing=JSON.parse(readFileSync('ops/evidence/pm030-wisata-rebaseline-evidence.json','utf8'));
  assert.equal(existing.scope,'WISATA_POST_ROTATION_READ_ONLY');
  assert.equal(existing.result,'PASS');
  assert.equal(existing.deployment,closedStaging.WIS);
  evidence.wisataDeploymentProof='PINNED_OPERATOR_AUDIT_REUSED_READ_ONLY';
 }else{
  await wisataIdentity();
  evidence.wisataDeploymentProof='LIVE_VERCEL_ACCESS';
 }
 evidence.providers.push({provider:'WIS',...await wisataInventory()});
 evidence.result='PASS_READONLY_FIXTURE_AUDIT';
 evidence.mutationEligible=false;
}catch(error){
 evidence.result='FAIL_READONLY_FIXTURE_AUDIT';evidence.failedStage=stage;
 if(Number.isInteger(error?.httpStatus))evidence.httpStatus=error.httpStatus;
 process.exitCode=1;
}finally{
 writeFileSync('pm030-fixture-ownership.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify({result:evidence.result,failedStage:evidence.failedStage,httpStatus:evidence.httpStatus,mutationEligible:evidence.mutationEligible}));
}
