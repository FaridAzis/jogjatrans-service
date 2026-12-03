// Recover only the exact previously closed staging versions after the approved window expired. No activation, secret writes, data writes, or force rollback.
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
const evidence={scope:'EXPIRED_CANONICAL_WINDOW_RECOVERY_STAGING_ONLY',sourceRun:47094956393,sourceArtifact:15730246571,result:'PENDING',providers:[],closure:[]};

let cfDiagnostic;
async function cf(path,method='GET',body){
 const safeGet=method==='GET'&&!body&&(/^\/workers\/scripts\/(?:jogjastay-interop-02|jogjatrans-interop-02)\/(?:deployments|settings|schedules|versions\/[0-9a-f-]{36})$/.test(path)||/^\/d1\/database\?name=jogja(?:stay|trans)-interop-02-demo-db$/.test(path));
 const safeQuery=method==='POST'&&/^\/d1\/database\/[0-9a-f-]{36}\/query$/.test(path)&&(/^SELECT COUNT\(\*\) AS n FROM (?:bookings|lodging_holds|lodging_simulated_payments|lodging_cancellations|rental_bookings|interop_holds|interop_simulated_payments|interop_cancellations)$/.test(body?.sql??'')||body?.sql===journalSql)&&Array.isArray(body?.params)&&body.params.length===0&&specs.some(s=>path==='/d1/database/'+s.db+'/query');
 // No configuration mutations allowed in this verifier.
 assert.ok(safeGet||safeQuery,'Verification is strictly read-only; no deployment mutation');
 cfDiagnostic={method,operation:path.includes('/query')?'aggregate-read':path.includes('/deployments')?'deployment':path.includes('/versions/')?'version':path.includes('/schedules')?'schedules':path.includes('/settings')?'settings':'database-identity'};
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 cfDiagnostic.httpStatus=r.status;
 let j;try{j=await r.json();}catch{throw Error('Invalid Cloudflare JSON response');}
 if(!r.ok||!j.success){cfDiagnostic.apiCodes=(j.errors??[]).map(e=>e.code).filter(Number.isSafeInteger);throw Error('Cloudflare request rejected');}
 cfDiagnostic=undefined;return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
async function inspect(s,version,opened=false){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const versionMeta=await cf('/workers/scripts/'+s.name+'/versions/'+version);
 assert.ok(versionMeta.id===version,'Version identity mismatch');
 const b=versionMeta.resources?.bindings;
 assert.ok(Array.isArray(b),'Version-specific bindings missing');
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db),'D1 binding mismatch');
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer),'Service binding mismatch');
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)),'Unexpected binding type');
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','INTEROP_CROSS_TEST_APPROVED','INTEROP_LOCAL_FIXTURE_ONLY','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED'])assert.ok(key===canonical?(opened?vars[key]==='true':vars[key]==='false'):(vars[key]===undefined||vars[key]==='false'),'Unexpected staging gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){
  same(vars,opened?{...s.vars,...overrides}:s.vars,'Staging plain bindings changed');
  same(secretNames,s.secretNames,'Staging secret names changed');
 }
 return {vars,secretNames};
}
async function counts(s){
 assert.ok(s.db&&!deny.has(s.db));
 const out={};
 for(const table of s.tables){const r=await cf('/d1/database/'+s.db+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});const n=r[0]?.results?.[0]?.n;assert.ok(Number.isSafeInteger(n)&&n>=0);out[table]=n;}
 return out;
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
 if(process.env.PM030_PREFLIGHT_ONLY==='true')assert.equal(check.method,'GET','Read-only Vercel preflight');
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
  verifyVercel('configuration-value',rows[0].value===(key===canonical&&opened?'true':value),key);
 }
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS','BOOKING_EVENT_FEED_KEYS',reader])verifyVercel('protected-binding',selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))verifyVercel('fault-and-webhook-flags',item.type==='plain'&&['','false'].includes(item.value));
 const windows=selected.filter(x=>windowKeys.includes(x.key));
 verifyVercel('reader-window-shape',windows.length===2&&windows.every(x=>x.type==='plain'));
 if(opened)same(obj(windows),Object.fromEntries(windowKeys.map(key=>[key,overrides[key]])),'Wrong active read-only window');
 else verifyInactiveWindow(obj(windows));
 vercelCheck=undefined;
 return selected;
}
const reader='BOOKING_EVENT_ITINERARY_READER_TOKEN';
const windowKeys=['BOOKING_EVENT_ITINERARY_READER_START_AT','BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT'];
const envPath='/v10/projects/'+project+'/env';
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const journalSql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
const readerSecrets=['TRIP_EVENT_STAY_TOKEN','TRIP_EVENT_TRANS_TOKEN','TRIP_EVENT_WISATA_TOKEN'];
const run=process.env.GITHUB_RUN_ID;
const label=s=>'PM030 canonical GET-only '+s.sha+' '+run;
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
const mutable=[canonical,...windowKeys];
const request=JSON.parse(readFileSync('ops/pm030-event-window-request.json','utf8'));
const start=Date.parse(request.startUtc),end=Date.parse(request.endUtc);
const overrides={[canonical]:'true',[windowKeys[0]]:String(start/1000),[windowKeys[1]]:String(end/1000)};
let stage='protected-inputs',wisataId,originalWisataEnv,wisataChanged=false,wisataJournalBefore;
const attempted=[];
async function probe(base,path,headers={}){
 const r=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store',headers:{Accept:'application/json',...headers}});
 return {status:r.status,body:await r.json()};
}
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
async function wisataJournal(){
 const r=await fetch('https://'+tursoHost+'/v2/pipeline',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+process.env.TURSO_STAGING_AUTH_TOKEN,'Content-Type':'application/json'},
  body:JSON.stringify({requests:[{type:'execute',stmt:{sql:journalSql,args:[],want_rows:true}},{type:'close'}]})});
 assert.ok(r.ok,'Turso read-only aggregate HTTP '+r.status);
 const data=await r.json();
 assert.ok(data.baton===null&&data.results?.length===2&&data.results.every(x=>x.type==='ok'));
 const result=data.results[0].response.result;
 assert.ok(result.affected_row_count===0&&result.rows.length===1&&result.rows[0].every(v=>v.type==='integer'));
 const [n,upper]=result.rows[0];
 return journal(Number(n.value),Number(upper.value),57);
}
async function alias(expected,expectedSha){
 const d=await getDeployment(host);
 assert.ok(deploymentId(d)===expected&&deploymentProjectMatches(d)&&d.readyState==='READY'&&d.meta?.githubCommitSha===expectedSha,'Unexpected staging alias');
 return d;
}
async function closedIngress(base,secret){
 assert.equal((await probe(base,'/api/v1/health')).status,200);
 const feedPath='/api/v1/interop/booking-events?after=0&limit=2';
 assert.equal((await probe(base,feedPath,{Authorization:'Bearer '+secret})).status,401);
}
async function runChecker(mode){
 const env={PATH:process.env.PATH,PM030_EVENT_GET_APPROVED:'true',EVENT_WINDOW_START_UTC:request.startUtc,EVENT_WINDOW_END_UTC:request.endUtc,
  ...Object.fromEntries(readerSecrets.map(key=>[key,process.env[key]]))};
 const checkerReport='pm030-trip-event-check.json';
 rmSync(checkerReport,{force:true});
 try{await promisify(execFile)(process.execPath,['ops/pm030-trip-event-check.mjs',mode],{env,timeout:360000,maxBuffer:1024*1024});}
 finally{
  if(existsSync(checkerReport))writeFileSync(mode==='--live'?'pm030-canonical-live-get.json':'pm030-canonical-closed-get.json',readFileSync(checkerReport));
 }
}

const openedVersions={
 'jogjastay-interop-02':'485f439c-cb1f-4dcf-9aad-1617f344eec3',
 'jogjatrans-interop-02':'ee77764e-2d58-4a48-8340-bcca3d752169'
};
function rollbackDecision(current,closed,opened){
 assert.ok(current===closed||current===opened,'Unexpected concurrent staging version');
 return current===opened;
}
function requireSource(rollout,window,live){
 assert.equal(rollout.result,'PASS_FINAL_STAGING_CLOSED');
 assert.equal(window.result,'FAIL_WINDOW_RESTORE_REQUIRES_REVIEW');
 assert.equal(window.startUtc,'2026-12-03T12:00:00Z');
 assert.equal(window.endUtc,'2026-12-03T14:00:00Z');
 assert.equal(window.activationResults.length,3);
 assert.ok(window.activationResults.every(x=>x.ok===true));
 assert.equal(live.result,'PASS_EVENT_AUTH_CANONICAL_GET');
 assert.ok(live.checks.length>0&&live.checks.every(x=>x.pass===true));
 assert.equal(window.closure.find(x=>x.provider==='jogjawisata-interop-staging')?.restored,true);
 for(const s of specs){
  const old=rollout.providers.find(x=>x.worker===s.name);
  const actual=window.providers.find(x=>x.provider===s.name);
  assert.equal(old.candidate,s.sha);
  assert.equal(old.closedVersion,s.previous);
  assert.equal(actual.baselineVersion,s.previous);
  assert.equal(actual.openedVersion,openedVersions[s.name]);
  same(actual.journal,old.journalAfter,'Historical journal evidence differs');
  same(old.countsBefore,old.countsAfter,'Historical transaction counts differ');
 }
 assert.equal(rollout.wisata.closedDeployment,previous);
 same(rollout.wisata.journalAfter,window.wisataJournal,'Historical Wisata journal evidence differs');
}
const read=p=>JSON.parse(readFileSync(p,'utf8'));
if(process.argv[2]==='--self-test'){
 assert.equal(rollbackDecision('closed','closed','opened'),false);
 assert.equal(rollbackDecision('opened','closed','opened'),true);
 assert.throws(()=>rollbackDecision('foreign','closed','opened'));
 assert.throws(()=>rollbackDecision(undefined,'closed','opened'));
 console.log('PASS_CLOSURE_RECOVERY_DECISION_SELFTEST');
}else{
 let ok=false;
 try{
  assert.equal(process.env.PM030_CLOSURE_RECOVERY_APPROVED,'true');
  assert.equal(process.env.PM030_PREFLIGHT_ONLY,'true');
  assert.ok(Date.now()>=end&&request.endUtc==='2026-12-03T14:00:00Z');
  assert.ok(account&&token&&vercelToken&&process.env.TURSO_STAGING_AUTH_TOKEN);
  const readerTokens=readerSecrets.map(k=>process.env[k]??'');
  assert.ok(readerTokens.every(x=>/^[\x21-\x7e]{32,256}$/.test(x))&&new Set(readerTokens).size===3);
  const rollout=read('prior-rollout/pm030-final-staging-rollout.json');
  const source=read('failed-window/pm030-canonical-window.json');
  requireSource(rollout,source,read('failed-window/pm030-canonical-live-get.json'));
  evidence.startUtc=source.startUtc;evidence.endUtc=source.endUtc;
  for(const [i,s] of specs.entries()){
   const item={provider:s.name,baselineVersion:s.previous,expectedOpenedVersion:openedVersions[s.name],restored:false};
   evidence.providers.push(item);cfDiagnostic=undefined;
   try{
    item.check='database-identity';
    const matches=(await cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))).filter(x=>x.name===s.name+'-demo-db');
    assert.ok(matches.length===1&&/^[a-f0-9-]{36}$/.test(matches[0].uuid)&&!deny.has(matches[0].uuid));
    s.db=matches[0].uuid;
    item.check='active-version';
    const current=await active(s);item.observedBefore=current;
    const needsRollback=rollbackDecision(current,s.previous,openedVersions[s.name]);
    assert.equal(needsRollback,false,'Active version is not the verified closed version');
    item.check='closed-version-identity';
    const closedMeta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);
    assert.ok(closedMeta.annotations?.['workers/message']?.includes(s.sha));
    item.check='active-version-identity';
    const liveMeta=await cf('/workers/scripts/'+s.name+'/versions/'+current);
    assert.ok(liveMeta.annotations?.['workers/message']?.includes(s.sha));
    if(needsRollback)assert.equal(liveMeta.annotations?.['workers/message'],'PM030 canonical GET-only '+s.sha+' 47094956393');
    item.check='active-version-bindings';
    const initial=await inspect(s,current,needsRollback);
    assert.ok(initial.secretNames.includes(reader)&&initial.secretNames.includes('BOOKING_EVENT_FEED_KEYS'));
    verifyInactiveWindow(initial.vars);
    item.check='compare-window-version-bindings';
    const openMeta=await cf('/workers/scripts/'+s.name+'/versions/'+openedVersions[s.name]);
    assert.ok(openMeta.id===openedVersions[s.name]&&Array.isArray(openMeta.resources?.bindings),'Window version bindings missing');
    assert.equal(openMeta.annotations?.['workers/message'],'PM030 canonical GET-only '+s.sha+' 47094956393');
    const openBindings=openMeta.resources.bindings;
    const names=rows=>rows.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
    same(names(openBindings),initial.secretNames,'Protected binding names changed');
    const plain=rows=>Object.fromEntries(rows.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
    same(plain(openBindings),{...initial.vars,...overrides},'Window binding delta differs');
    const shape=rows=>rows.filter(x=>x.type==='d1'||x.type==='service').map(x=>({type:x.type,name:x.name,id:x.id,service:x.service})).sort((a,b)=>a.name.localeCompare(b.name));
    same(shape(openBindings),shape((await cf('/workers/scripts/'+s.name+'/versions/'+s.previous)).resources.bindings),'Resource bindings changed');
    item.versionBindingComparison=true;
    item.interopLogReaderPresent=initial.secretNames.includes('INTEROP_LOG_READ_TOKEN');
    if(s.name===T)assert.equal(initial.vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
    const prior=rollout.providers.find(x=>x.worker===s.name);
    item.check='pre-rollback-data';
    same(await counts(s),prior.countsAfter,'Transaction counts changed');
    same(await workerJournal(s),prior.journalAfter,'Journal changed');
    item.rollbackRequested=false;
    item.check='verify-active-closed-version';
    for(let n=0;n<12;n++){if(await active(s)===s.previous)break;await sleep(2000);}
    item.observedAfter=await active(s);
    assert.equal(item.observedAfter,s.previous);
    item.check='verify-closed-bindings';
    const final=await inspect(s,s.previous);
    verifyInactiveWindow(final.vars);
    same(final.secretNames,initial.secretNames,'Protected binding names changed');
    if(s.name===T)assert.equal(final.vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
    item.check='verify-post-rollback-data';
    same(await counts(s),prior.countsAfter,'Transaction counts changed');
    const after=await workerJournal(s);same(after,prior.journalAfter,'Journal changed');
    item.journal=after;item.countsUnchanged=true;item.protectedBindingNamesUnchanged=true;
    item.check='health-and-reader-denial';
    await closedIngress(origin(s.name),readerTokens[i]);
    item.health=200;item.readerHttp=401;item.restored=true;item.check='complete';
   }catch(error){item.failureType=error?.name==='AssertionError'?'AssertionError':'Error';if(cfDiagnostic)item.cloudflareDiagnostic=cfDiagnostic;}
  }
  const item={provider:'jogjawisata-interop-staging',baselineVersion:previous,restored:false};evidence.providers.push(item);
  try{
   item.check='verify-closed-vercel-project';const env=await verifyProject();await alias(previous,sha);item.interopLogReaderPresent=env.some(x=>x.key==='INTEROP_LOG_READ_TOKEN'&&['encrypted','sensitive','secret'].includes(x.type));
   item.check='verify-wisata-journal';const j=await wisataJournal();same(j,rollout.wisata.journalAfter,'Wisata journal changed');item.journal=j;
   item.check='health-and-reader-denial';await closedIngress(W,readerTokens[2]);item.health=200;item.readerHttp=401;item.restored=true;item.check='complete';
  }catch(error){item.failureType=error?.name==='AssertionError'?'AssertionError':'Error';if(vercelCheck)item.vercelDiagnostic=vercelCheck;}
  evidence.closure=evidence.providers.map(x=>({provider:x.provider,restored:x.restored}));
  assert.ok(evidence.closure.length===3&&evidence.closure.every(x=>x.restored),'Closure not yet verified');
  await runChecker('--closed');
  assert.equal(read('pm030-canonical-closed-get.json').result,'PASS_EVENT_READER_DENIED_AFTER_EXPIRY');
  ok=true;
 }catch(error){evidence.failureType=error?.name==='AssertionError'?'AssertionError':'Error';}
 finally{
  evidence.result=ok?'PASS_CANONICAL_CLOSURE_RECOVERY':'FAIL_CANONICAL_CLOSURE_RECOVERY';
  evidence.noActivation=true;evidence.readOnlyVerification=true;
  writeFileSync('pm030-canonical-recovery.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
  if(!ok)process.exitCode=1;
 }
}
