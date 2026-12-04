import {observeWorkerRecoveryGate} from './pm030-postrotation-baseline.mjs';
// Read-only post-rotation rebaseline. No deployment, flag, secret, inventory or transaction mutations.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
import {createHash} from 'node:crypto';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',previous:'8da98aa2-938a-44b4-a69f-c975a4906074',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'fb5fb5aceec586a171aba58b93593d859d28d231',previous:'050cd542-3eaf-46f8-ae54-5bd4fc4a0456',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED','INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_LOCAL_FIXTURE_ONLY']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;

const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={checkedAtUtc:new Date().toISOString(),scope:'POST_ROTATION_CLOSED_STAGING_REBASELINE',result:'PENDING',providers:[],closure:[],cases:[]};
async function cf(path,method='GET',body){
 assert.ok(method==='GET'||(method==='POST'&&/^\/d1\/database\/[a-f0-9-]+\/query$/.test(path)&&isAllowedJournalQuery(body)),'Read-only Cloudflare guard');
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Object.assign(new Error('Cloudflare read failed'),{auditStatus:r.status});const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 step.observed={activeVersionCount:v?.length??0,activeTrafficPercent:Number.isInteger(v?.[0]?.percentage)?v[0].percentage:null};
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
async function inspect(s,version,opened=false,requireActive=true){
 step.check='active-worker-version';
 if(requireActive){
  const observed=await active(s);
  step.observed={activeVersion:/^[a-f0-9-]{36}$/.test(observed??'')?observed:null,expectedVersion:version};
  assert.equal(observed,version,'Unexpected active version; stop without further changes');
 }
 delete step.observed;
 step.check='worker-version-metadata';
 const versionMeta=await cf('/workers/scripts/'+s.name+'/versions/'+version);
 assert.equal(versionMeta.id,version,'Version identity mismatch');
 const b=versionMeta.resources?.bindings;
 assert.ok(Array.isArray(b),'Version-specific bindings missing');
 step.observed={bindingCount:b.length,d1BindingCount:b.filter(x=>x.type==='d1').length,serviceBindingCount:b.filter(x=>x.type==='service').length};
 step.check='worker-d1-binding';
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db),'Worker D1 binding differs');
 step.check='worker-peer-service-binding';
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer),'Worker service binding differs');
 step.check='worker-binding-types';
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)),'Unexpected Worker binding type');
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 delete step.observed;
 step.check='worker-closed-flags';
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging','Worker booking event scope differs');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','INTEROP_CROSS_TEST_APPROVED','INTEROP_LOCAL_FIXTURE_ONLY','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED'])assert.ok(opened&&Object.hasOwn(workerOverrides(s),key)?vars[key]===workerOverrides(s)[key]:key===canonical?vars[key]==='false':vars[key]===undefined||vars[key]==='false','Unexpected staging gate: '+key);
 step.check='worker-staging-peer-urls';
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 step.check='worker-empty-cron';
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){
  const expected=opened?{...s.vars,...workerOverrides(s)}:s.vars;
  const changed=Object.keys({...expected,...vars}).filter(key=>vars[key]!==expected[key]);
  step.check='worker-plain-binding-preservation';
  assert.ok(changed.length===0,'Staging plain bindings changed: '+changed.filter(key=>/^[A-Z][A-Z0-9_]{0,80}$/.test(key)).sort().join(','));
  step.check='worker-secret-name-preservation';
  same(secretNames,s.secretNames,'Staging secret names changed');
 }
 return {vars,secretNames};
}
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app';
const previous='dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe';
const sha='50442e84425a71079462715dd6e714895264b90f';
const vercelToken=process.env.VERCEL_STAGING_TOKEN;

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let vercelCheck;
const vercelErrorCodes=new Set(['forbidden','unauthorized','not_found','project_not_found','team_not_found','rate_limited','invalid_token','token_expired','bad_request']);
async function api(path,{operation,...opts}={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const check={check:operation??'other-vercel-request',method:opts.method??'GET'};
 vercelCheck=check;
 assert.equal(check.method,'GET','Read-only Vercel preflight');
 let r;
 try{
  r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+vercelToken,Accept:'application/json',...opts.headers}});
 }catch(error){
  check.kind=['TimeoutError','AbortError'].includes(error?.name)?'timeout':'transport-or-redirect';
  throw Error('Vercel request did not complete');
 }
 check.httpStatus=r.status;
 let data;
 try{
  const raw=await r.text();
  data=raw?JSON.parse(raw):{};
 }catch{
  check.kind=r.ok?'invalid-response':'http';
  throw Error('Vercel response did not contain expected JSON');
 }
 if(!r.ok){
  check.kind='http';
  const code=data?.error?.code;
  if(vercelErrorCodes.has(code))check.apiCode=code;
  throw Error('Vercel request rejected');
 }
 return data;
}
function verifyVercel(check,passed,setting){
 vercelCheck={check,kind:'assertion',...(setting?{setting}:{})};
 assert.ok(passed,'Vercel project validation failed');
}
async function getDeployment(id){return api('/v13/deployments/'+encodeURIComponent(id),{operation:'deployment'});}
async function verifyProject(opened=false){
 const p=await api('/v9/projects/'+project,{operation:'project'});
 verifyVercel('project-id',p?.id===project);
 verifyVercel('project-name',p?.name===name);
 verifyVercel('project-team',p?.accountId===team);
 const d=await api('/v9/projects/'+project+'/domains',{operation:'domains'});
 verifyVercel('domains-shape',Array.isArray(d?.domains)&&!d.pagination?.next);
 verifyVercel('staging-domain',d.domains.some(x=>x.name===host));
 verifyVercel('allowed-domains',d.domains.every(x=>typeof x.name==='string'&&(x.name===host||(x.name.startsWith(name+'-')&&x.name.endsWith('.vercel.app')))));
 const env=await api('/v10/projects/'+project+'/env?decrypt=false',{operation:'environment-metadata'});
 verifyVercel('environment-shape',Array.isArray(env?.envs));
 const selected=env.envs.filter(x=>x.target?.includes('production'));
 evidence.wisataEnvironmentVisibility={stagingTargetRows:selected.length,
  hiddenRows:Number.isSafeInteger(env.hiddenProductionEnvCount)?env.hiddenProductionEnvCount:null};
 const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_STAGING_DIAGNOSTICS:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',BASKET_CANCEL_ENABLED:'false',BASKET_REVIEW_RETRY_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',BASKET_RECOVERY_ENABLED:'false'};
 for(const [key,value] of Object.entries(required)){
  const rows=selected.filter(x=>x.key===key);
  verifyVercel('configuration-count',rows.length===1,key);
  verifyVercel('configuration-type',rows[0].type==='plain',key);
  verifyVercel('configuration-value',rows[0].value===(opened&&Object.hasOwn(overrides,key)?overrides[key]:value),key);
 }
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS','BOOKING_EVENT_FEED_KEYS',reader])verifyVercel('protected-binding',selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))verifyVercel('fault-and-webhook-flags',item.type==='plain'&&['','false'].includes(item.value));
 const windows=selected.filter(x=>windowKeys.includes(x.key));
 verifyVercel('reader-window-shape',windows.length===2&&windows.every(x=>x.type==='plain'));
 verifyInactiveWindow(obj(windows));
 vercelCheck=undefined;
 return selected;
}
function files(dir,base=''){
 return readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
  const f=base?base+'/'+x.name:x.name,p=join(dir,x.name);
  assert.ok(!x.isSymbolicLink()&&!x.name.startsWith('.env')&&!f.startsWith('.git/')&&!f.endsWith('.sqlite')&&!f.endsWith('.db'),'Unexpected package entry');
  return x.isDirectory()?files(p,f):[{file:f,bytes:readFileSync(p)}];
 });
}


const reader='BOOKING_EVENT_ITINERARY_READER_TOKEN';
const windowKeys=['BOOKING_EVENT_ITINERARY_READER_START_AT','BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT'];
const envPath='/v10/projects/'+project+'/env';
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const journalSql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
const prefixSql='SELECT * FROM canonical_booking_event_outbox WHERE sequence<=? ORDER BY sequence LIMIT 5001';
const cursorOffset=1_000_000_000_000;
function isAllowedJournalQuery(body){
 const params=body?.params;
 return Array.isArray(params)&&((body.sql===journalSql&&params.length===0)||
  (body.sql===prefixSql&&params.length===1&&Number.isSafeInteger(params[0])&&params[0]>=0));
}
const run=process.env.GITHUB_RUN_ID;
const label=s=>'PM030 acceptance staging '+s.sha+' '+run;
const deploymentId=d=>d.id??d.uid;
// Vercel deployment responses may represent project identity at either location.
// Require at least one identity, and reject conflicting or foreign identities.
const deploymentProjectMatches=d=>{
 const ids=[d.projectId,d.project?.id].filter(v=>v!==undefined&&v!==null);
 return ids.length>0&&ids.every(id=>id===project);
};
const same=(a,b,message)=>assert.ok(isDeepStrictEqual(a,b),message);
const obj=rows=>Object.fromEntries(rows.map(v=>[v.key,v.value]));
const snapshot=rows=>rows.map(v=>[v.id,v.key,v.type,v.target,v.type==='plain'?v.value:null,mutable.includes(v.key)?null:v.updatedAt])
 .sort((a,b)=>a[0].localeCompare(b[0]));
const canonical='BOOKING_EVENT_CANONICAL_ENABLED';
const overrides={ADDON_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',BASKET_CANCEL_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true'};
const mutable=Object.keys(overrides);
const workerOverrides=s=>s.name===S?{
 LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',TRANSPORT_SIMULATED_PAYMENT_ENABLED:'true',
 HOTEL_ORIGIN_CHECKOUT_ENABLED:'true',HOTEL_ORIGIN_CANCEL_ENABLED:'true',
 WISATA_INTEROP_CHECKOUT_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true',
}:{
 INTEROP_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',INTEROP_CANCEL_REFUND_PERCENT:'90',
};
let stage='protected-inputs',wisataId,originalWisataEnv,wisataChanged=false,wisataJournalBefore;
const attempted=[];
// A closed rollout preserves the current bindings. Scheduling a future window is a separate operation.
function verifyInactiveWindow(vars){
 const [start,end]=windowKeys.map(key=>vars[key]);
 if(start===undefined&&end===undefined)return;
 assert.ok([start,end].every(value=>/^\d{10}$/.test(value))&&Number(start)<Number(end)&&Number(end)*1000<=Date.now(),
  'A configured reader window has not ended or is invalid');
}
function journal(n,upper,baseline){
 assert.ok(Number.isSafeInteger(n)&&Number.isSafeInteger(upper)&&n>=baseline&&upper>=n,'Canonical journal below baseline');
 return {count:n,upperCursor:1_000_000_000_000+upper,baseline};
}
async function workerJournal(s){
 const result=await cf('/d1/database/'+s.db+'/query','POST',{sql:journalSql,params:[]});
 const row=result[0]?.results?.[0];
 assert.ok(result[0]?.success!==false&&row);
 return journal(row.n,row.upper,s.name===S?100:33);
}
async function wisataJournalQuery(sql,params=[]){
 assert.ok(isAllowedJournalQuery({sql,params}));
 const r=await fetch('https://'+tursoHost+'/v2/pipeline',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+process.env.TURSO_STAGING_AUTH_TOKEN,'Content-Type':'application/json'},
  body:JSON.stringify({requests:[{type:'execute',stmt:{sql,args:params.map(n=>({type:'integer',value:String(n)})),want_rows:true}},{type:'close'}]})});
 if(!r.ok)throw Object.assign(new Error('Turso read failed'),{auditStatus:r.status});
 const data=await r.json();
 assert.ok(data.baton===null&&data.results?.length===2&&data.results.every(x=>x.type==='ok'));
 const result=data.results[0].response.result;
 assert.equal(result.affected_row_count,0);
 return result.rows;
}
async function wisataJournal(){
 const rows=await wisataJournalQuery(journalSql);
 assert.ok(rows.length===1&&rows[0].every(v=>v.type==='integer'));
 const [n,upper]=rows[0];
 return journal(Number(n.value),Number(upper.value),57);
}
async function journalPrefixDigest(spec,cursor){
 const params=[cursor-cursorOffset];
 let rows;
 if(spec){
  const response=await cf('/d1/database/'+spec.db+'/query','POST',{sql:prefixSql,params});
  assert.ok(response.length===1&&response[0].success===true);
  rows=response[0].results;
 }else rows=await wisataJournalQuery(prefixSql,params);
 assert.ok(Array.isArray(rows)&&rows.length<=5000);
 return {count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
}
function checkPinnedJournal(observed,expectedCount){
 step.observed={count:observed.count,upperCursor:observed.upperCursor,expectedCount,expectedUpperCursor:cursorOffset+expectedCount};
 assert.equal(observed.count,expectedCount,'Journal differs from pinned E6 snapshot');
 assert.equal(observed.upperCursor,cursorOffset+expectedCount);
}
async function verifyJournalDuringAudit(spec,before,prefix,after){
 step.observed={beforeCount:before.count,afterCount:after.count,beforeUpperCursor:before.upperCursor,afterUpperCursor:after.upperCursor};
 same(after,before,'Journal changed during read-only audit');
 step.check='journal-prefix-integrity-during-audit';
 const observed=await journalPrefixDigest(spec,before.upperCursor);
 step.observed={expectedCount:prefix.count,count:observed.count,prefixDigestMatches:observed.sha256===prefix.sha256};
 same(observed,prefix,'Journal history changed during read-only audit');
 delete step.observed;
}
async function alias(expected,expectedSha){
 const d=await getDeployment(host);
 assert.ok(deploymentId(d)===expected&&deploymentProjectMatches(d)&&d.readyState==='READY'&&d.meta?.githubCommitSha===expectedSha,'Unexpected staging alias');
 return d;
}

const current=['3704bcef-0422-432b-84e0-e585a88460b8','4edfc2f3-959c-41ae-9c0d-074bd0878653'];
const newWisata='dpl_qWpsDn9wgC9GYCaMb1wyVBmZenDZ';
const step={name:'credentials',check:'protected-inputs'};
async function closedProbe(base){
 async function check(name,path,statuses){
  step.check=name;
  delete step.observed;
  delete step.httpStatus;
  // Only the status is needed. Do not retain a response payload in evidence.
  const response=await fetch(base+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store'});
  step.httpStatus=response.status;
  await response.body?.cancel();
  assert.ok(statuses.includes(response.status));
  delete step.httpStatus;
  return response.status;
 }
 return {
  health:await check('health','/api/v1/health',[200]),
  canonicalAnonymous:await check('canonical-anonymous','/api/v1/interop/booking-events',[401]),
  catalogAnonymous:await check('catalog-anonymous','/api/v1/interop/catalog-events?after=0&limit=1',[401]),
  logAnonymous:await check('interop-log-anonymous','/api/v1/interop/log?limit=1',[401,403]),
 };
}

try{
 assert.ok(account&&token&&vercelToken&&process.env.TURSO_STAGING_AUTH_TOKEN,'Protected credentials required');
 for(const [i,s] of specs.entries()){
  step.name=s.name;
  step.check='staging-d1-identity';
  const dbName=s.name+'-demo-db';
  const matches=(await cf('/d1/database?name='+encodeURIComponent(dbName))).filter(item=>item.name===dbName);
  step.observed={matchingDatabaseCount:matches.length};
  assert.ok(matches.length===1&&/^[a-f0-9-]{36}$/.test(matches[0].uuid)&&!deny.has(matches[0].uuid));
  s.db=matches[0].uuid;
  Object.assign(s,await inspect(s,s.previous,false,false));
  step.check='prior-reader-window';
  verifyInactiveWindow(s.vars);
  step.check='required-secret-names';
  assert.ok(s.secretNames.includes(reader)&&s.secretNames.includes('BOOKING_EVENT_FEED_KEYS')&&s.secretNames.includes('INTEROP_LOG_READ_TOKEN'));
  const currentMetadata=await inspect(s,current[i]);
  step.check='current-reader-window';
  verifyInactiveWindow(currentMetadata.vars);
  step.check='worker-recovery-fault-gate';
  const recoveryGate=observeWorkerRecoveryGate(s.vars,currentMetadata.vars);
  step.observed=recoveryGate;
  assert.ok(recoveryGate.fixtureBindingsMatchBaseline&&recoveryGate.baselineFaultFlagsOff&&recoveryGate.activeFaultFlagsOff,
   'Recovery selector differs from baseline or fault gate is enabled');
  delete step.observed;
  step.check='rental-refund-policy';
  if(s.name===T)assert.equal(currentMetadata.vars.INTEROP_CANCEL_REFUND_PERCENT,'90');

  step.check='baseline-interop-log-flag';
  assert.equal(s.vars.INTEROP_LOG_ENABLED,'false');
  step.check='worker-journal-baseline';
  const before=await workerJournal(s);
  checkPinnedJournal(before,i===0?128:56);
  step.check='worker-journal-initial-prefix';
  const prefix=await journalPrefixDigest(s,before.upperCursor);
  assert.equal(prefix.count,before.count);
  const probeResult=await closedProbe(origin(s.name));
  step.check='worker-journal-unchanged';
  await verifyJournalDuringAudit(s,before,prefix,await workerJournal(s));
  step.check='worker-active-version-unchanged';
  assert.equal(await active(s),current[i]);
  evidence.providers.push({provider:s.name,priorVersion:s.previous,closedVersion:current[i],sourceCommitFromReviewedPackage:s.sha,stagingStorage:dbName,journal:{...before,prefixDigest:prefix.sha256,prefixUnchangedDuringAudit:true},plainBindingsPreserved:true,secretNamesPreserved:true,readerWindowInactive:true,schedulesClosed:true,recoveryGate,...probeResult});
 }
 step.name='wisata';
 step.check='wisata-alias';
 await alias(newWisata,sha);
 step.check='wisata-project-configuration';
 const env=await verifyProject();
 step.check='wisata-protected-and-temporary-binding-names';
 assert.ok(env.some(row=>row.key==='INTEROP_LOG_READ_TOKEN'&&['encrypted','sensitive','secret'].includes(row.type)));
 assert.ok(!env.some(row=>['WISATA_STAGING_E46_ENABLED','WISATA_STAGING_E46_RUN_TAG','CRON_SECRET'].includes(row.key)),
  'Temporary Wisata recovery binding is still present');
 step.check='wisata-journal-baseline';
 const before=await wisataJournal();
 checkPinnedJournal(before,78);
 step.check='wisata-journal-initial-prefix';
 const prefix=await journalPrefixDigest(null,before.upperCursor);
 assert.equal(prefix.count,before.count);
 const probeResult=await closedProbe(W);
 step.check='wisata-journal-unchanged';
 await verifyJournalDuringAudit(null,before,prefix,await wisataJournal());
 step.check='wisata-alias-unchanged';
 await alias(newWisata,sha);
 evidence.providers.push({provider:name,priorVersion:previous,closedVersion:newWisata,sourceCommit:sha,stagingStorage:tursoHost,schedulesClosed:true,journal:{...before,prefixDigest:prefix.sha256,prefixUnchangedDuringAudit:true},stagingSettingsVerified:true,readerWindowInactive:true,...probeResult});
 evidence.result='PASS_POST_ROTATION_CLOSED_STAGING_REBASELINE';
}catch(error){
 evidence.result='FAIL_POST_ROTATION_CLOSED_STAGING_REBASELINE';
 evidence.failedStage=step.name;
 evidence.failedCheck=step.check;
 if(step.observed)evidence.observed=step.observed;
 const status=step.httpStatus??error?.auditStatus??(vercelCheck?.kind==='http'?vercelCheck.httpStatus:undefined);
 if(Number.isInteger(status))evidence.httpStatus=status;
 evidence.failureCategory=Number.isInteger(status)?'http-status':error?.name==='AssertionError'?'invariant':
  ['TimeoutError','AbortError'].includes(error?.name)?'timeout':'read-error';
 evidence.failureType=error?.name==='AssertionError'?'AssertionError':'Error';
 if(vercelCheck)evidence.vercelDiagnostic=vercelCheck;
 process.exitCode=1;
}
evidence.completedAtUtc=new Date().toISOString();
evidence.limitations=['Prefix digests verify this audit window only. Growth from the pinned E6 counts is rejected until independently reconciled.','Secret values not inspected; only binding names and metadata checked.','Dedicated reader post-expiry and six inbox cursors not revalidated by this script.','Provider positive Interop Log authentication 15/15 was independently reported from local terminal; this script tests anonymous denial only.'];
writeFileSync('pm030-postrotation-rebaseline.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
