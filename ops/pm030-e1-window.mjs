// Temporary protected E1 transaction window on reviewed isolated staging.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {verifyE1Closure} from './pm030-verify-e1-closure.mjs';
import {closedStaging,readerWindowKeys as windowKeys,verifyInactiveReaderWindow as verifyInactiveWindow,compareInboxBaseline} from './pm030-postrotation-baseline.mjs';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
import {createHash,randomBytes} from 'node:crypto';
import {runWisata,client as stagingClient,observeWisataRecovery} from './pm030-staging-e1.mjs';
import {verifyWisataRecoveryQueue} from './pm030-sync-inbox-observer.mjs';
import {wisataRecoveryState} from './pm030-wisata-e6-cron.mjs';
import {runTransE6, waitForTransPartnerRuntime} from './pm030-trans-e6-staging.mjs';
import {verifyE6Staging} from './pm030-verify-e6-staging.mjs';
import {runE6Phase} from './pm030-e6-phase.mjs';
const wisataE6=process.argv[2]==='--e6';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',previous:closedStaging.STY,main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'fb5fb5aceec586a171aba58b93593d859d28d231',previous:closedStaging.TRN,main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED','INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_LOCAL_FIXTURE_ONLY','RENTAL_ORIGIN_STAGING_E6_ENABLED']}
];
if(wisataE6)specs[1].sha='7bcdd8fb3205613b549c3307e9d3b46a77c2796a';
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;

const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:wisataE6?'INTERNAL_E6_ISOLATED_STAGING':'INTERNAL_E1_ISOLATED_STAGING',result:'PENDING',providers:[],closure:[],cases:[]};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
async function inspect(s,version,opened=false,requireActive=true){
 if(requireActive)assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const versionMeta=await cf('/workers/scripts/'+s.name+'/versions/'+version);
 assert.equal(versionMeta.id,version,'Version identity mismatch');
 const b=versionMeta.resources?.bindings;
 assert.ok(Array.isArray(b),'Version-specific bindings missing');
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db),'Worker D1 binding differs');
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer),'Worker service binding differs');
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)),'Unexpected Worker binding type');
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 verifyInactiveWindow(vars);
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging','Worker booking event scope differs');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','INTEROP_CROSS_TEST_APPROVED','INTEROP_LOCAL_FIXTURE_ONLY','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED'])assert.ok(opened&&Object.hasOwn(openedWorkerVars(s),key)?vars[key]===openedWorkerVars(s)[key]:key===canonical?vars[key]==='false':vars[key]===undefined||vars[key]==='false','Unexpected staging gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){
  const expected=opened?{...s.vars,...openedWorkerVars(s)}:s.vars;
  const changed=Object.keys({...expected,...vars}).filter(key=>vars[key]!==expected[key]);
  assert.ok(changed.length===0,'Staging plain bindings changed: '+changed.filter(key=>/^[A-Z][A-Z0-9_]{0,80}$/.test(key)).sort().join(','));
  same(secretNames,s.secretNames,'Staging secret names changed');
 }
 return {vars,secretNames};
}
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app';
const previous=closedStaging.WIS;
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
  verifyVercel('configuration-value',rows[0].value===(opened&&Object.hasOwn(overrides,key)?overrides[key]:value),key);
 }
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS','BOOKING_EVENT_FEED_KEYS','INTEROP_LOG_READ_TOKEN',reader])verifyVercel('protected-binding',selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key))){
  if(opened&&wisataE6&&Object.hasOwn(temporaryWisata,item.key))continue;
  verifyVercel('fault-and-webhook-flags',item.type==='plain'&&['','false'].includes(item.value));
 }
 if(wisataE6){
  for(const key of e6TemporaryKeys){
   const rows=selected.filter(x=>x.key===key);
   const value=temporaryWisata[key];
   verifyVercel('isolated-recovery-binding',opened&&value!==undefined?rows.length===1&&rows[0].comment===tempComment&&
    (key==='CRON_SECRET'?['encrypted','sensitive','secret'].includes(rows[0].type):rows[0].type==='plain'&&rows[0].value===value):rows.length===0,key);
  }
 }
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
const envPath='/v10/projects/'+project+'/env';
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const journalSql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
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
const e1Overrides={ADDON_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',BASKET_CANCEL_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true'};
let overrides=e1Overrides,temporaryWisata={};
const e6TemporaryKeys=['WISATA_STAGING_E46_ENABLED','WISATA_STAGING_E46_RUN_TAG','CRON_SECRET'];
const tempComment='PM030 isolated Wisata E6 run '+run;
const mutable=[...Object.keys(e1Overrides),...(wisataE6?['BASKET_RECOVERY_ENABLED']:[])];
const workerOverrides=s=>s.name===S?{
 LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',TRANSPORT_SIMULATED_PAYMENT_ENABLED:'true',
 HOTEL_ORIGIN_CHECKOUT_ENABLED:'true',HOTEL_ORIGIN_CANCEL_ENABLED:'true',
 WISATA_INTEROP_CHECKOUT_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true',
}:{
 INTEROP_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',INTEROP_CANCEL_REFUND_PERCENT:'90',
};
const openedWorkerVars=s=>({...(!wisataE6?workerOverrides(s):s.name===S?{
 LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',
}:workerOverrides(s)),...s.e6Overrides});
let stage='protected-inputs',wisataId,originalWisataEnv,wisataChanged=false,wisataJournalBefore,wisataPrefix;
let closedCheck;
const attempted=[];
async function probe(base,path,headers={}){
 const r=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store',headers:{Accept:'application/json',...headers}});
 return {status:r.status,body:await r.json()};
}
// A closed rollout preserves the current bindings. Scheduling a future window is a separate operation.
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
async function wisataJournalQuery(sql,args=[]){
 const r=await fetch('https://'+tursoHost+'/v2/pipeline',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+process.env.TURSO_STAGING_AUTH_TOKEN,'Content-Type':'application/json'},
  body:JSON.stringify({requests:[{type:'execute',stmt:{sql,args:args.map(value=>({type:'integer',value:String(value)})),want_rows:true}},{type:'close'}]})});
 assert.ok(r.ok,'Turso read-only aggregate HTTP '+r.status);
 const data=await r.json();
 assert.ok(data.baton===null&&data.results?.length===2&&data.results.every(x=>x.type==='ok'));
 const result=data.results[0].response.result;
 assert.equal(result.affected_row_count,0);
 return result;
}
async function wisataJournal(){
 const result=await wisataJournalQuery(journalSql);
 assert.ok(result.affected_row_count===0&&result.rows.length===1&&result.rows[0].every(v=>v.type==='integer'));
 const [n,upper]=result.rows[0];
 return journal(Number(n.value),Number(upper.value),57);
}
const prefixSql='SELECT * FROM canonical_booking_event_outbox WHERE sequence<=? ORDER BY sequence LIMIT 5001';
async function journalPrefix(s,limit){
 assert.ok(Number.isSafeInteger(limit)&&limit>=0);
 const upper=limit-1_000_000_000_000;
 assert.ok(upper>=0);
 let rows;
 if(s){
  const result=await cf('/d1/database/'+s.db+'/query','POST',{sql:prefixSql,params:[upper]});
  assert.ok(result.length===1&&result[0].success!==false);
  rows=result[0].results;
 }else rows=(await wisataJournalQuery(prefixSql,[upper])).rows;
 assert.ok(Array.isArray(rows)&&rows.length<=5000,'Canonical journal capture exceeds the bounded read');
 return {count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
}
async function captureE6Journal(s,before){
 const historical=await journalPrefix(s,1_000_000_000_000+before.baseline);
 assert.equal(historical.count,before.baseline,'Original canonical journal prefix is incomplete');
 const prefix=await journalPrefix(s,before.upperCursor);
 assert.equal(prefix.count,before.count,'Canonical journal changed during initial capture');
 return prefix;
}
async function verifyJournalPreserved(s,before,prefix){
 const current=await (s?workerJournal(s):wisataJournal());
 assert.ok(current.count>=before.count&&current.upperCursor>=before.upperCursor,'Canonical journal counts or cursor regressed');
 same(await journalPrefix(s,before.upperCursor),prefix,'Canonical journal prefix changed');
 return {before:before.count,after:current.count,upperCursor:current.upperCursor,preserved:true};
}
async function verifyWorkerJournalForRollout(s){
 if(wisataE6)return verifyJournalPreserved(s,s.beforeJournal,s.journalPrefix);
 same(await workerJournal(s),s.beforeJournal,'Journal changed before rollout');
}
async function alias(expected,expectedSha){
 const d=await getDeployment(host);
 assert.ok(deploymentId(d)===expected&&deploymentProjectMatches(d)&&d.readyState==='READY'&&d.meta?.githubCommitSha===expectedSha,'Unexpected staging alias');
 return d;
}
let transactionEnd;
function requireTime(){
 assert.ok(transactionEnd-Date.now()>=15*60000,'Insufficient time remains for execution and cleanup');
}
async function stageWorker(s){
 await inspect(s,s.previous);
 requireTime();
 await verifyWorkerJournalForRollout(s);
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,keep_vars:false,
  d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],
  services:[{binding:s.binding,service:s.peer}],vars:{...s.vars,...openedWorkerVars(s)}};
 if(s.name===S)cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const config='wrangler.pm030-acceptance-'+(s.uploadCount=(s.uploadCount??0)+1)+'.jsonc';
 writeFileSync(join(s.folder,config),JSON.stringify(cfg),{mode:0o600,flag:'wx'});
 const uploaded=await promisify(execFile)(resolve(s.folder,'node_modules/.bin/wrangler'),['versions','upload','--config',config,'--message',label(s)],{
  cwd:s.folder,timeout:180000,maxBuffer:4*1024*1024,env:{PATH:process.env.PATH,HOME:process.env.HOME,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},
 });
 const version=uploaded.stdout.match(/(?:Worker )?Version ID:\s*([a-f0-9-]{36})/i)?.[1]
   ?? uploaded.stdout.match(/["']version_id["']\s*:\s*["']([a-f0-9-]{36})["']/i)?.[1];
 assert.match(version??'',/^[a-f0-9-]{36}$/,'Could not identify staged Worker version');
 assert.equal((await cf('/workers/scripts/'+s.name+'/versions/'+version)).annotations?.['workers/message'],label(s),'Unexpected staged Worker annotation');
 s.item.stagedVersion=version;
 await inspect(s,version,true,false);
 assert.equal(await active(s),s.previous,'Worker changed during upload');
 return version;
}
async function activateWorker(s,version){
 await inspect(s,s.previous);
 await inspect(s,version,true,false);
 requireTime();
 await verifyWorkerJournalForRollout(s);
 if(!attempted.includes(s))attempted.push(s);
 await cf('/workers/scripts/'+s.name+'/deployments','POST',{strategy:'percentage',versions:[{version_id:version,percentage:100}]});
 s.item.openedVersion=version;
 await inspect(s,version,true);
}
function activationDiagnostic(row,target){
 if(row.status==='fulfilled')return {target,ok:true};
 const message=row.reason?.message??'';
 const known=/^(Unexpected staging gate: [A-Z_]+|Unexpected peer URL: [A-Z_]+|Staging plain bindings changed: [A-Z0-9_,]*|Worker (?:service|D1|booking event scope) differs|Version-specific bindings missing|Unexpected Worker binding type|Staging secret names changed|Existing staging schedules must be closed|Could not identify staged Worker version|Unexpected staged Worker annotation|Worker changed during upload|Unexpected concurrent version|Version identity mismatch|Cloudflare HTTP [1-5][0-9][0-9])$/;
 return {target,ok:false,check:known.test(message)?message:row.reason?.name==='AssertionError'?'other-assertion':'operation-failed'};
}
async function restoreWorker(s){
 const version=await active(s);
 if(version!==s.previous){
  assert.equal((await cf('/workers/scripts/'+s.name+'/versions/'+version)).annotations?.['workers/message'],label(s),'Unexpected concurrent version');
  await cf('/workers/scripts/'+s.name+'/deployments','POST',{strategy:'percentage',versions:[{version_id:s.previous,percentage:100}]});
  for(let attempt=0;attempt<10;attempt++){
   const observed=await active(s);
   if(observed===s.previous)break;
   assert.equal(observed,version,'Unexpected concurrent version');
   await sleep(2000);
  }
 }
 await inspect(s,s.previous);
 if(wisataE6)await verifyJournalPreserved(s,s.beforeJournal,s.journalPrefix);
 else assert.ok((await workerJournal(s)).count>=s.beforeJournal.count,'Canonical journal lost records');
}
async function readProjectEnv(){
 const data=await api(envPath+'?decrypt=false',{operation:'environment-metadata'});
 assert.ok(Array.isArray(data.envs));
 return data.envs.filter(row=>row.target?.includes('production'));
}
async function patchPlain(row,value){
 assert.ok(mutable.includes(row.key)&&row.type==='plain'&&typeof value==='string');
 same(row.target,['production'],'Unexpected environment selection');
 await api('/v9/projects/'+project+'/env/'+encodeURIComponent(row.id),{
  method:'PATCH',operation:'bounded-staging-setting',headers:{'Content-Type':'application/json'},body:JSON.stringify({value}),
 });
}
async function prepareWisataFiles(){
 const source=files('wisata'),refs=[];
 assert.ok(source.some(f=>f.file==='app.py')&&source.some(f=>f.file==='public/index.html'));
 for(let i=0;i<source.length;i+=5){
  await Promise.all(source.slice(i,i+5).map(async ({file,bytes})=>{
   const digest=createHash('sha1').update(bytes).digest('hex');
   await api('/v2/now/files',{method:'POST',operation:'stage-reviewed-source',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:bytes});
   refs.push({file,sha:digest,size:bytes.length});
  }));
 }
 return refs.sort((a,b)=>a.file.localeCompare(b.file));
}
async function activateWisata(refs){
 await alias(previous,sha);
 same(snapshot(await verifyProject()),snapshot(originalWisataEnv),'Concurrent staging project settings change');
 requireTime();
 wisataChanged=true;
 for(const key of Object.keys(overrides)){
  const row=originalWisataEnv.find(item=>item.key===key);
  await patchPlain(row,overrides[key]);
 }
 for(const [key,value] of Object.entries(temporaryWisata)){
  assert.ok(!(await readProjectEnv()).some(row=>row.key===key));
  await api(envPath,{method:'POST',operation:'create-temporary-e6-binding',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({key,value,target:['production'],type:key==='CRON_SECRET'?'encrypted':'plain',comment:tempComment})});
 }
 await verifyProject(true);
 const candidate=await api('/v13/deployments',{method:'POST',operation:'deploy-isolated-wisata',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:'isolated-staging-acceptance',pm030Run:run},
 })});
 wisataId=deploymentId(candidate);
 assert.match(wisataId??'',/^dpl_[a-z0-9]+$/i);
 evidence.wisataOpenedDeployment=wisataId;
 for(let i=0;i<65&&Date.now()<transactionEnd-20*60000;i++){
  const current=await getDeployment(wisataId);
  assert.ok(deploymentProjectMatches(current)&&!['ERROR','CANCELED'].includes(current.readyState));
  if(current.readyState==='READY'&&deploymentId(await getDeployment(host))===wisataId)break;
  await sleep(6000);
 }
 await alias(wisataId,sha);
}
async function restoreWisata(){
 const failures=[];
 try{
  const current=await getDeployment(host);
  if(deploymentId(current)!==previous){
   assert.ok(deploymentProjectMatches(current)&&current.meta?.pm030Run===run&&current.meta?.pm030Scope==='isolated-staging-acceptance');
   await api('/v2/deployments/'+previous+'/aliases',{method:'POST',operation:'restore-staging-alias',headers:{'Content-Type':'application/json'},body:JSON.stringify({alias:host})});
  }
  if(wisataId){
   const candidate=await getDeployment(wisataId);
   assert.ok(deploymentProjectMatches(candidate)&&candidate.meta?.pm030Run===run);
   if(['QUEUED','INITIALIZING','BUILDING'].includes(candidate.readyState))
    await api('/v12/deployments/'+wisataId+'/cancel',{method:'PATCH',operation:'cancel-unfinished-staging-candidate'});
  }
 }catch{failures.push('alias');}
 for(const key of Object.keys(overrides)){
  try{
   const old=originalWisataEnv.find(item=>item.key===key);
   const rows=(await readProjectEnv()).filter(item=>item.key===key);
   assert.ok(rows.length===1&&rows[0].id===old.id&&[old.value,overrides[key]].includes(rows[0].value));
   if(rows[0].value!==old.value)await patchPlain(rows[0],old.value);
  }catch{failures.push(key);}
 }
 for(const key of Object.keys(temporaryWisata)){
  try{
   const rows=(await readProjectEnv()).filter(row=>row.key===key);
   if(!rows.length)continue;
   assert.ok(rows.length===1&&rows[0].comment===tempComment);
   same(rows[0].target,['production'],'Unexpected temporary binding target');
   await api('/v9/projects/'+project+'/env/'+encodeURIComponent(rows[0].id),{method:'DELETE',operation:'remove-owned-e6-binding'});
  }catch{failures.push(key);}
 }
 assert.equal(failures.length,0,'Staging restoration needs operator review');
 for(let i=0;i<15;i++){
  if(deploymentId(await getDeployment(host))===previous)break;
  await sleep(2000);
 }
 await alias(previous,sha);
 same(snapshot(await verifyProject()),snapshot(originalWisataEnv),'Restored staging configuration differs');
 if(wisataE6)await verifyJournalPreserved(null,wisataJournalBefore,wisataPrefix);
 else assert.ok((await wisataJournal()).count>=wisataJournalBefore.count,'Wisata canonical journal lost records');
}
async function assertHealth(base){
 assert.equal((await probe(base,'/api/v1/health')).status,200);
 assert.equal((await probe(base,'/api/v1/interop/booking-events?after=0&limit=1')).status,401);
}
async function runCase(provider,date,option,openedAt){
 requireTime();
 const output='pm030-'+(provider==='WIS'?'wis':'sty')+'-e1.json';
 rmSync(output,{force:true});
 const args=['ops/pm030-staging-e1.mjs',provider,'pm030-internal-case-candidates.json',date,...(option?[option]:[])];
 const env={PATH:process.env.PATH,GITHUB_RUN_ID:run,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,VERCEL_STAGING_TOKEN:vercelToken,PM030_TRANSACTION_APPROVED:'true',PM030_TRANSACTION_START_UTC:new Date(openedAt).toISOString(),
  PM030_TRANSACTION_END_UTC:new Date(transactionEnd).toISOString(),PM030_TRANSACTION_STAY_VERSION:specs[0].item.openedVersion,
  PM030_TRANSACTION_TRANS_VERSION:specs[1].item.openedVersion,PM030_TRANSACTION_WISATA_DEPLOYMENT:wisataId};
 try{await promisify(execFile)(process.execPath,args,{env,timeout:Math.min(20*60000,transactionEnd-Date.now()-30000),maxBuffer:1024*1024});}
 finally{
  if(existsSync(output))evidence.cases.push(JSON.parse(readFileSync(output,'utf8')));
 }
 const result=evidence.cases.at(-1);
 assert.ok(result?.provider===provider&&result.result==='PASS_E1_HTTP_FLOW'&&result.restored===true);
}
async function runWisataE6(report){
 requireTime();
 const plan=JSON.parse(readFileSync('pm030-internal-case-candidates.json','utf8'));
 const date='2027-02-27';
 assert.ok(plan.dates.includes(date)&&plan.isolatedDestination===66);
 const guest='PM030-WIS-E6-'+run;
 const call=stagingClient(W,transactionEnd);
 const wisata=(path,options)=>{
  if(path.endsWith('/checkout')&&options?.method==='POST')report.checkoutStarted=true;
  return call(path,options);
 };
 const readiness=await wisata('/readiness');
 assert.ok(readiness.ready&&readiness.durableStorage&&readiness.simulation);
 report.restored=false;
 await runWisata({wisata,date,identity:{name:guest,email:guest.toLowerCase()+'@example.test'},evidence:report,
  beforePayment:async id=>{
   requireTime();
   await verifyWisataRecoveryQueue(id,{beforeCheckout:true,retentionDeadline:transactionEnd});
  },
  recovery:(initial,read,id)=>observeWisataRecovery(initial,read,wisataRecoveryState({id,deadline:transactionEnd,
   credential:temporaryWisata.CRON_SECRET,evidence:report,verifyAlias:async()=>{await alias(wisataId,sha);}}),
   deadline=>Date.now()<Math.min(deadline,transactionEnd-300000))});
 assert.equal(report.restored,true);
 assert.ok(report.cronInvocations>0&&report.scheduledRecoveryAttempts>0);
 report.result='PASS_E6_HTTP_FLOW';
}
async function armWorker(s,id){
 const hotel=s.name===S;
 assert.match(id,hotel?/^HB-[A-F0-9]{16}$/:/^RT-[A-F0-9]{10}$/);
 await restoreWorker(s);
 const prefix=hotel?'HOTEL':'RENTAL';
 s.e6Overrides={
  [prefix+'_ORIGIN_STAGING_E6_ENABLED']:'true',
  [prefix+'_ORIGIN_STAGING_E6_BOOKING_ID']:id,
  [prefix+'_ORIGIN_RECOVERY_ENABLED']:'true',
  [prefix+'_ORIGIN_CHECKOUT_ENABLED']:'true',
  [prefix+'_ORIGIN_CANCEL_ENABLED']:'true',
  ...(!hotel?{INTEROP_CROSS_TEST_APPROVED:'true',HOTEL_DIRECT_BOOKING_ENABLED:'true',WISATA_DIRECT_BOOKING_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true'}:{}),
 };
 const version=await stageWorker(s);
 await activateWorker(s,version);
 return version;
}
const transPeerFlags={INTEROP_CROSS_TEST_APPROVED:'true',HOTEL_DIRECT_BOOKING_ENABLED:'true',WISATA_DIRECT_BOOKING_ENABLED:'true'};
async function checkTransPartnerAccess(s,trans,report){
 const id='RT-BF3BF6B12A';
 const results=await cf('/d1/database/'+s.db+'/query','POST',{sql:`SELECT b.booking_id AS id,b.access_token AS token
   FROM rental_bookings b JOIN rental_booking_options p USING(booking_id)
   WHERE b.booking_id=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.status='cancelled'
   AND p.payment_status='unpaid' AND p.paid_at IS NULL AND p.paid_by IS NULL`,params:[id,'PM030-TRN-E6-47315340703']});
 assert.ok(results.length===1&&results[0].success!==false&&results[0].results?.length===1);
 const [owned]=results[0].results;
 assert.equal(owned.id,id);
 assert.match(owned.token,/^[A-Za-z0-9_-]{16,256}$/);
 s.e6Overrides=transPeerFlags;
 report.lastCheck='trans-peer-version-staging';
 const version=await stageWorker(s);
 report.lastCheck='trans-peer-version-activation';
 await activateWorker(s,version);
 const path='/rentals/bookings/'+id;
 const headers={'X-Booking-Token':owned.token};
 report.lastCheck='trans-peer-runtime-configuration';
 await waitForTransPartnerRuntime({read:()=>trans(path,{headers}),pause:sleep,report});
 report.capabilities={};
 for(const provider of ['hotel','wisata']){
  report.lastCheck=provider+'-capabilities-before-fixture';
  const startedAt=new Date().toISOString();
  try{
   const result=await trans(path+'/options',{method:'POST',body:{provider,directAction:'capabilities'},headers});
   assert.equal(result.ready,true);
   report.capabilities[provider]=200;
  }catch(error){
   const [runtime,peerLog]=await Promise.allSettled([
    trans(path,{headers}),
    readTransPeerEvidence(provider,[startedAt,new Date().toISOString()]),
   ]);
   report.capabilityFailure={
    provider,
    runtimeRecognizesPartner:runtime.status==='fulfilled'&&Array.isArray(runtime.value.directBookingProviders)
     ?runtime.value.directBookingProviders.includes(provider):null,
    originCheckout:runtime.status==='fulfilled'?runtime.value.originCheckout===true:null,
    outboundCapabilities:peerLog.status==='fulfilled'?peerLog.value:null,
   };
   throw error;
  }
 }
 await restoreWorker(s);
 delete s.e6Overrides;
}
function checkE6Fixture(provider,dates){
 requireTime();
 const plan=JSON.parse(readFileSync('pm030-internal-case-candidates.json','utf8'));
 assert.ok(plan.cases.some(row=>row.origin===provider&&row.scenario==='E6')&&plan.isolatedDestination===66);
 assert.ok(dates.every(date=>plan.dates.includes(date)),'E6 fixture date not in admitted inventory');
}
function retainStayE6(){
 const prior=JSON.parse(readFileSync('verified-stay-e6/pm030-e6-window.json','utf8'));
 assert.equal(prior.scope,'INTERNAL_E6_ISOLATED_STAGING');
 assert.equal(prior.closure.length,3);
 assert.ok(prior.closure.every(row=>row.restored===true));
 const matches=prior.cases.filter(row=>row.provider==='STY'&&row.scenario==='E6');
 assert.equal(matches.length,1);
 const [proof]=matches;
 assert.equal(proof.result,'PASS_E6_HTTP_FLOW');
 assert.equal(proof.bookingId,'HB-46ECC6DFB7803F5E');
 assert.ok(proof.restored&&proof.runtimeRestored&&proof.schedulerRestored&&proof.scheduledRecoveryAttempts>0);
 evidence.cases.push({...proof,evidenceRun:47313268386});
}
async function runRentalE6(report){
 const s=specs[1],date='2027-02-25',endDate='2027-02-26',vehicleId='SCOOPY';
 checkE6Fixture('TRN',[date]);
 const trans=stagingClient(origin(T),transactionEnd),stay=stagingClient(origin(S),transactionEnd),wisata=stagingClient(W,transactionEnd);
 const name='PM030-TRN-E6-'+run,key=name+'-SCOOPY';
 const fleet='/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate,type:'motor',withDriver:'false'});
 const rooms='/rooms?'+new URLSearchParams({checkIn:date,checkOut:endDate});
 const ticket='/destinations/66/availability?'+new URLSearchParams({date,qty:'1'});
 const stock=async()=>{
  const [vehicles,hotel,quota]=await Promise.all([trans(fleet),stay(rooms),wisata(ticket)]);
  return {vehicle:vehicles.vehicles.find(row=>row.id===vehicleId),roomStock:hotel.find(row=>row.hotelId==='H08'&&row.roomId==='R0802')?.unitsAvailable,ticketStock:quota.remaining};
 };
 const {vehicle,roomStock,ticketStock}=await stock();
 const rentalStock=vehicle?.unitsAvailable;
 assert.ok([vehicle?.totalPrice,rentalStock,roomStock].every(n=>Number.isSafeInteger(n)&&n>0)&&ticketStock===1);
 await checkTransPartnerAccess(s,trans,report);
 const query=async(sql,params)=>{
  const rows=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});
  assert.ok(rows.length===1&&rows[0].success!==false&&Array.isArray(rows[0].results));
  return rows[0].results;
 };
 const own=()=>query("SELECT b.booking_id AS id,b.status,p.payment_status AS paymentStatus,p.paid_at AS paidAt FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.idempotency_key=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.vehicle_id=? AND b.start_date=? AND b.end_date=?",[key,name,vehicleId,date,endDate]);
 assert.deepEqual(await own(),[],'E6 fixture from this run already exists');
 let checkoutStarted=false;
 try{
  report.restored=false;
  const booking=await trans('/rentals/bookings',{method:'POST',status:201,headers:{'Idempotency-Key':key},body:{vehicleId,startDate:date,endDate,
   withDriver:false,customerName:name,customerPhone:'080000000000',paymentMethod:'cash_on_pickup',expectedTotalPrice:vehicle.totalPrice}});
  const [record]=await own();
  assert.ok(record?.id===booking.bookingId&&record.status==='recorded'&&!record.paidAt);
  report.bookingId=record.id;
  const version=await armWorker(s,record.id);
  report.runtimeVersion=version;
  report.lastCheck='trans-fixture-runtime-configuration';
  await waitForTransPartnerRuntime({read:()=>trans('/rentals/bookings/'+record.id,{headers:{'X-Booking-Token':booking.accessToken}}),
   pause:sleep,report,requiresCheckout:true});
  const runTransRequest=(path,options)=>{
  if(path.endsWith('/origin-checkout')&&options?.method==='POST')report.checkoutStarted=checkoutStarted=true;
   return trans(path,options);
  };
  await runTransE6({trans:runTransRequest,stay,wisata,fixture:{id:record.id,date,endDate,vehicleId,roomStock,rentalStock,ticketStock},
   bookingToken:booking.accessToken,run,runtimeVersion:version,deadline:transactionEnd,evidence:report,
   readPayment:async id=>{
    assert.equal(id,record.id);
    const rows=await query(`SELECT o.reference,o.total AS amount,p.paid_by AS paidBy,p.paid_at AS paidAt,
     (SELECT COUNT(DISTINCT i.hold_id) FROM rental_origin_items i WHERE i.booking_id=o.booking_id) AS heldLines
     FROM rental_origin_orders o JOIN rental_booking_options p USING(booking_id)
     WHERE o.booking_id=? AND o.payment_state='paid' AND p.payment_status='paid'`,[id]);
    assert.equal(rows.length,1,'Expected one persisted payment record for the owned fixture');
    return rows[0];
   },
   beforeDeadline:deadline=>Date.now()<Math.min(deadline,transactionEnd-300000)});
  assert.ok(report.restored&&report.schedulerRestored&&report.scheduledRecoveryAttempts>0);
 }catch(error){
  report.checkoutStarted=checkoutStarted;
  if(Number.isInteger(error?.httpStatus))report.httpStatus=error.httpStatus;
  if(error?.apiCode)report.apiCode=error.apiCode;
  if(!checkoutStarted){
   const rows=await own();
   assert.ok(rows.length<=1);
   if(rows.length){
    const [record]=rows;
    assert.ok(record.status==='recorded'&&!record.paidAt&&(record.paymentStatus===null||record.paymentStatus==='unpaid'));
    const removed=await query("UPDATE rental_bookings SET status='cancelled' WHERE booking_id=? AND idempotency_key=? AND customer_name=? AND status='recorded' AND NOT EXISTS(SELECT 1 FROM rental_booking_options p WHERE p.booking_id=rental_bookings.booking_id AND (p.payment_status<>'unpaid' OR p.paid_at IS NOT NULL OR p.paid_by IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM rental_origin_orders o WHERE o.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM interop_holds h WHERE h.booking_id=rental_bookings.booking_id) RETURNING booking_id",[record.id,key,name]);
    assert.equal(removed.length,1,'Exact unpaid E6 fixture requires review');
    const after=await stock();
    const closed=await own();
    report.restored=after.vehicle?.unitsAvailable===rentalStock&&after.roomStock===roomStock&&after.ticketStock===ticketStock&&
     closed.length===1&&closed[0].status==='cancelled'&&!closed[0].paidAt;
   }else report.restored=true;
  }
  if(!checkoutStarted&&report.restored){
   report.result='FAIL_TRANS_E6_PREPAYMENT_RESTORED';
   return false;
  }
  throw error;
 }
 return true;
}
async function verifyInboxCursor(){
 const read=path=>JSON.parse(readFileSync(path,'utf8'));
 const before=read('baseline/pm030-booking-inbox-baseline.json');
 await promisify(execFile)(process.execPath,['ops/pm030-sync-inbox-observer.mjs','--booking-baseline','pm030-after-closure-inbox.json'],
  {env:{...process.env,PM030_INBOX_MONITOR_APPROVED:'true'},timeout:180000,maxBuffer:2*1024*1024});
 const after=read('pm030-after-closure-inbox.json');
 evidence.inboxCursors=compareInboxBaseline(before,after);
 evidence.legacyInboxCursorsVerified=true;
}
async function revalidateClosed(){
 for(const spec of specs){
  await inspect(spec,spec.previous);
  await assertHealth(origin(spec.name));
 }
 await alias(previous,sha);
 same(snapshot(await verifyProject()),snapshot(originalWisataEnv),'Closed Wisata baseline drifted');
 await assertHealth(W);
 const journals={wisata:await verifyJournalPreserved(null,wisataJournalBefore,wisataPrefix)};
 for(const spec of specs)journals[spec.name]=await verifyJournalPreserved(spec,spec.beforeJournal,spec.journalPrefix);
 return journals;
}
async function revertE6Phase(){
 const targets=[...attempted.map(spec=>[spec.name,()=>restoreWorker(spec)]),
  ...(wisataChanged?[[name,restoreWisata]]:[])];
 const results=await Promise.allSettled(targets.map(([,restore])=>restore()));
 const providers=results.map((row,index)=>({provider:targets[index][0],restored:row.status==='fulfilled',...(row.status==='rejected'?{check:activationDiagnostic(row,targets[index][0]).check}:{})}));
 const restored=providers.every(row=>row.restored);
 if(!restored)return {restored:false,providers};
 const journals=await revalidateClosed();
 await verifyInboxCursor();
 attempted.length=0;
 wisataChanged=false;
 wisataId=undefined;
 delete specs[1].e6Overrides;
 return {restored:true,providers,journals,cursors:evidence.inboxCursors};
}
async function readTransPeerEvidence(provider,window){
 assert.ok(['hotel','wisata'].includes(provider));
 const result=await cf('/d1/database/'+specs[1].db+'/query','POST',{sql:`SELECT operation,http_status AS status,
  CASE WHEN error_code IN ('UNAUTHORIZED','INTEROP_NOT_CONFIGURED','OUTCOME_UNKNOWN','NOT_READY',
   'INVALID_OFFER','NOT_AVAILABLE','VALIDATION_ERROR') THEN error_code END AS code,COUNT(*) AS n
  FROM interop_log WHERE direction='outbound' AND target=? AND operation IN ('CAPABILITIES','OFFERS')
  AND julianday(created_at)>=julianday(?) AND julianday(created_at)<=julianday(?) GROUP BY operation,http_status,3`,
  params:[provider,...window]});
 assert.ok(result.length===1&&result[0].success!==false&&Array.isArray(result[0].results));
 return result[0].results;
}
async function readPreviousTransOfferEvidence(){
 const windows=[['2026-12-04T11:46:30Z','2026-12-04T11:47:38Z'],['2026-12-04T14:16:16Z','2026-12-04T14:18:44Z']];
 const reports=[];
 for(const window of windows)reports.push({window,observations:await readTransPeerEvidence('hotel',window)});
 return reports;
}
function retainWisataE6(){
 const prior=JSON.parse(readFileSync('verified-wisata-e6/pm030-e6-window.json','utf8'));
 assert.equal(prior.approvedRun,'https://github.com/FaridAzis/jogjatrans-service/actions/runs/47349133085');
 const verified=verifyE6Staging(prior);
 assert.equal(verified.result,'PARTIAL_E6_EVIDENCE');
 assert.ok(verified.cases.some(row=>row.provider==='WIS'&&row.result==='PASS'&&row.correlationId==='WIS-WJ-K74QOHLP'));
 const proof=prior.cases.find(row=>row.provider==='WIS');
 assert.equal(proof.refund,proof.total);
 evidence.cases.push({...proof,evidenceRun:47349133085});
 evidence.phases.push(prior.phases.find(row=>row.provider==='WIS'));
}
async function executeE6(refs,scope){
 retainStayE6();
 evidence.approvedRun='https://github.com/FaridAzis/jogjatrans-service/actions/runs/'+run;
 evidence.environment='interop-staging';
 evidence.approvalVerified=true;
 evidence.phases=[];
 if(scope.completedWisataRun)retainWisataE6();
 for(const provider of scope.order){
  stage='e6-'+provider.toLowerCase();
  const isWisata=provider==='WIS';
  if(!isWisata){
   evidence.previousTransOffer=await readPreviousTransOfferEvidence();
   assert.ok(['HOTEL_INTEROP_TOKEN','WISATA_INTEROP_TOKEN'].every(key=>specs[1].secretNames.includes(key)),'Existing Trans-to-peer credentials required');
  }
  overrides=isWisata?{...e1Overrides,BASKET_RECOVERY_ENABLED:'true'}:{INTEROP_CANCEL_ENABLED:'true'};
  temporaryWisata=isWisata?{WISATA_STAGING_E46_ENABLED:'true',WISATA_STAGING_E46_RUN_TAG:run,CRON_SECRET:randomBytes(32).toString('hex')}:{};
  const phase=await runE6Phase({provider,rollback:revertE6Phase,diagnose:error=>activationDiagnostic({status:'rejected',reason:error},provider).check,execute:async report=>{
   await revalidateClosed();
   const stay=specs[0];
   await activateWorker(stay,await stageWorker(stay));
   await activateWisata(refs);
   await (isWisata?runWisataE6(report):runRentalE6(report));
  }});
  evidence.phases.push({provider,...phase.closure});
  evidence.cases.push(phase.report);
  if(phase.passed&&isWisata)phase.report.schedulerRestored=true;
  assert.ok(phase.safeToContinue,'Stop E6 after an uncertain transaction or rollback');
 }
 assert.ok(evidence.cases.every(report=>['PASS_E6_HTTP_FLOW','PASS_TRN_E6_HTTP_FLOW'].includes(report.result)),'One or more E6 cases are incomplete');
}
async function execute(){
 assert.match(run??'',/^\d{1,20}$/);
 assert.equal(process.env[wisataE6?'PM030_WISATA_E6_CRON_APPROVED':'PM030_E1_WINDOW_APPROVED'],'true');
 if(wisataE6){
  assert.equal(process.env.PM030_E6_SCHEDULER_APPROVED,'true');
  assert.equal(process.env.PM030_E6_RECOVERY_READ_APPROVED,'true');
 }
 assert.ok(account&&token&&vercelToken&&process.env.TURSO_STAGING_AUTH_TOKEN);
 verifyE1Closure('canonical-evidence');
 evidence.closureRecoveryRun=47123794788;
 const scope=JSON.parse(readFileSync(wisataE6?'ops/pm030-e6-window-request.json':'ops/pm030-e1-window-request.json','utf8'));
 same(scope,wisataE6?{scope:'INTERNAL_E6_ISOLATED_STAGING',e1Run:47305087606,transPackageRun:47292746622,completedStayRun:47313268386,...(Object.hasOwn(scope,'completedWisataRun')?{completedWisataRun:47349133085,order:['TRN'],...(Object.hasOwn(scope,'previousTransRun')?{previousTransRun:47352153210}:{})}:{order:['WIS','TRN']}),
  stayDates:['2027-02-21','2027-02-23'],transDates:['2027-02-25','2027-02-26'],wisataDate:'2027-02-27'}:
  {scope:'INTERNAL_E1_ISOLATED_STAGING',canonicalRun:47094956393,canonicalRecoveryRun:47123794788,browserEvidenceRun:47045294161,
   stayDates:['2027-02-21','2027-02-23'],wisataDate:'2027-02-25'},'Unexpected acceptance scope');
 stage='verify-closed-baselines';
 for(const [i,s] of specs.entries()){
  const dbName=s.name+'-demo-db';
  closedCheck={provider:s.name,check:'staging-d1-binding'};
  const matches=(await cf('/d1/database?name='+encodeURIComponent(dbName))).filter(item=>item.name===dbName);
  assert.ok(matches.length===1&&/^[a-f0-9-]{36}$/.test(matches[0].uuid)&&!deny.has(matches[0].uuid));
  s.db=matches[0].uuid;
  closedCheck.check='closed-deployment-bindings-and-flags';
  Object.assign(s,await inspect(s,s.previous));
  assert.ok([reader,'BOOKING_EVENT_FEED_KEYS','INTEROP_LOG_READ_TOKEN'].every(name=>s.secretNames.includes(name)));
  verifyInactiveWindow(s.vars);
  closedCheck.check='canonical-journal';
  s.beforeJournal=await workerJournal(s);
  if(wisataE6)s.journalPrefix=await captureE6Journal(s,s.beforeJournal);
  else assert.equal(s.beforeJournal.count,i===0?100:33);
  s.item={provider:s.name,baselineVersion:s.previous,journal:s.beforeJournal};evidence.providers.push(s.item);
 }
 closedCheck=undefined;
 stage='verify-wisata-deployment-access';
 await alias(previous,sha);
 originalWisataEnv=await verifyProject();
 for(const key of ['ADDON_HOTEL_TOKEN','ADDON_TRANSPORT_TOKEN'])
  assert.ok(originalWisataEnv.some(row=>row.key===key&&['encrypted','sensitive','secret'].includes(row.type)));
 wisataJournalBefore=await wisataJournal();
 if(wisataE6)wisataPrefix=await captureE6Journal(null,wisataJournalBefore);
 if(!wisataE6)assert.equal(wisataJournalBefore.count,57);
 stage='verify-inbox-cursors-after-closure';
 await verifyInboxCursor();
 stage='stage-reviewed-wisata-files';
 const refs=await prepareWisataFiles();
 const openedAt=Date.now();
 transactionEnd=openedAt+(wisataE6?100:60)*60000;
 if(wisataE6){await executeE6(refs,scope);return;}
 stage='stage-worker-versions';
 const staged=await Promise.allSettled(specs.map(stageWorker));
 evidence.workerStaging=staged.map((row,i)=>activationDiagnostic(row,specs[i].name));
 assert.ok(staged.every(row=>row.status==='fulfilled'),'Worker staging checks failed before activation');
 stage='activate-isolated-e1';
 const activation=await Promise.allSettled(specs.map((s,i)=>activateWorker(s,staged[i].value)));
 evidence.activation=activation.map((row,i)=>activationDiagnostic(row,specs[i].name));
 assert.ok(activation.every(row=>row.status==='fulfilled'),'Worker activation failed');
 await activateWisata(refs);
 evidence.activation.push({target:name,ok:true});
 stage='stay-e1';
 const outcomes=[];
 try{await runCase('STY',...scope.stayDates,openedAt);outcomes.push(true);}
 catch{
  outcomes.push(false);
  const stayCase=evidence.cases.find(row=>row.provider==='STY');
  assert.ok(stayCase?.restored===true||stayCase?.result==='PRECONDITION_FAILED','Prior Stay case has uncertain cleanup');
 }
 stage='wisata-e1';
 await runCase('WIS',scope.wisataDate,null,openedAt);
 assert.ok(outcomes.every(Boolean),'Stay E1 failed even though cleanup was verified');
}
let passed=false;
try{await execute();passed=true;}
catch(error){
 evidence.failedStage=stage;
 evidence.failureType=error?.name==='AssertionError'?'AssertionError':'Error';
 if(closedCheck)evidence.closedCheck=closedCheck;
 if(vercelCheck)evidence.vercelDiagnostic=vercelCheck;
}finally{
 const restoreTargets=[
  ...attempted.map(s=>[s.name,async()=>{await restoreWorker(s);await assertHealth(origin(s.name));}]),
  ...(wisataChanged?[[name,async()=>{await restoreWisata();await assertHealth(W);}]]:[]),
 ];
 const closures=await Promise.allSettled(restoreTargets.map(([,restore])=>restore()));
 evidence.closure=closures.map((row,i)=>({provider:restoreTargets[i][0],restored:row.status==='fulfilled'}));
 if(wisataE6&&!restoreTargets.length&&evidence.phases?.at(-1)?.restored){
  evidence.closure=[...specs.map(spec=>spec.name),name].map(provider=>({provider,restored:true}));
 }
 const restored=closures.every(row=>row.status==='fulfilled');
 const label=wisataE6?'STAGING_E6':'STAGING_E1';
 evidence.result=passed&&restored?(wisataE6?'PASS_STAGING_E6_ALL_ORIGINS':'PASS_STAGING_E1_BOTH_ORIGINS'):
  restored?'FAIL_'+label+'_RUNTIME_RESTORED_OR_UNCHANGED':'FAIL_'+label+'_RESTORE_REQUIRES_REVIEW';
 if(!passed||!restored)process.exitCode=1;
 writeFileSync(wisataE6?'pm030-e6-window.json':'pm030-e1-window.json',JSON.stringify(evidence,null,2)+'\n');
 if(wisataE6){
  for(const report of evidence.cases.filter(row=>row.provider==='WIS'||row.provider==='TRN')){
   writeFileSync('pm030-e6-'+report.provider.toLowerCase()+'-case.json',JSON.stringify({case:report,
    closure:evidence.phases?.find(row=>row.provider===report.provider)},null,2)+'\n');
  }
 }
 console.log(JSON.stringify(evidence));
}
