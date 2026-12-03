// Canonical GET-only window on the exact reviewed isolated staging targets.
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
const evidence={scope:'CANONICAL_GET_ONLY_ISOLATED_STAGING',result:'PENDING',providers:[],closure:[]};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
async function inspect(s,version,opened=false){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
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
function windowOpen(maxLate=600000){
 const now=Date.now();
 assert.ok(start<=now&&now<=start+maxLate&&end-now>=15*60000,'Activation window is not open or the start deadline passed');
}
async function waitUntil(target){
 while(Date.now()<target)await sleep(Math.min(30000,target-Date.now()));
}
async function activateWorker(s){
 await inspect(s,s.previous);
 windowOpen();
 same(await workerJournal(s),s.beforeJournal,'Journal changed before activation');
 attempted.push(s);
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,
  d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],
  services:[{binding:s.binding,service:s.peer}],vars:{...s.vars,...overrides},triggers:{crons:[]}};
 if(s.name===S)cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const config='wrangler.pm030-canonical.jsonc';
 writeFileSync(join(s.folder,config),JSON.stringify(cfg),{mode:0o600,flag:'wx'});
 await promisify(execFile)(resolve(s.folder,'node_modules/.bin/wrangler'),['deploy','--config',config,'--keep-vars','--message',label(s)],{
  cwd:s.folder,timeout:180000,maxBuffer:4*1024*1024,env:{PATH:process.env.PATH,HOME:process.env.HOME,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},
 });
 const version=await active(s);
 assert.equal((await cf('/workers/scripts/'+s.name+'/versions/'+version)).annotations?.['workers/message'],label(s));
 s.item.openedVersion=version;
 await inspect(s,version,true);
}
async function restoreWorker(s){
 const version=await active(s);
 if(version!==s.previous){
  assert.equal((await cf('/workers/scripts/'+s.name+'/versions/'+version)).annotations?.['workers/message'],label(s),'Unexpected concurrent version');
  await cf('/workers/scripts/'+s.name+'/deployments','POST',{strategy:'percentage',versions:[{version_id:s.previous,percentage:100}]});
 }
 await inspect(s,s.previous);
 same(await workerJournal(s),s.beforeJournal,'Journal changed during read-only window');
 same(await counts(s),s.beforeCounts,'Transaction counts changed during read-only window');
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
 windowOpen();
 wisataChanged=true;
 for(const key of [...windowKeys,canonical]){
  const row=originalWisataEnv.find(item=>item.key===key);
  await patchPlain(row,overrides[key]);
 }
 await verifyProject(true);
 const candidate=await api('/v13/deployments',{method:'POST',operation:'deploy-isolated-wisata',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:'isolated-staging-canonical-get-only',pm030Run:run},
 })});
 wisataId=deploymentId(candidate);
 assert.match(wisataId??'',/^dpl_[a-z0-9]+$/i);
 evidence.wisataOpenedDeployment=wisataId;
 for(let i=0;i<65&&Date.now()<end-10*60000;i++){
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
   assert.ok(deploymentProjectMatches(current)&&current.meta?.pm030Run===run&&current.meta?.pm030Scope==='isolated-staging-canonical-get-only');
   await api('/v2/deployments/'+previous+'/aliases',{method:'POST',operation:'restore-staging-alias',headers:{'Content-Type':'application/json'},body:JSON.stringify({alias:host})});
  }
  if(wisataId){
   const candidate=await getDeployment(wisataId);
   assert.ok(deploymentProjectMatches(candidate)&&candidate.meta?.pm030Run===run);
   if(['QUEUED','INITIALIZING','BUILDING'].includes(candidate.readyState))
    await api('/v12/deployments/'+wisataId+'/cancel',{method:'PATCH',operation:'cancel-unfinished-staging-candidate'});
  }
 }catch{failures.push('alias');}
 for(const key of mutable){
  try{
   const old=originalWisataEnv.find(item=>item.key===key);
   const rows=(await readProjectEnv()).filter(item=>item.key===key);
   assert.ok(rows.length===1&&rows[0].id===old.id&&[old.value,overrides[key]].includes(rows[0].value));
   if(rows[0].value!==old.value)await patchPlain(rows[0],old.value);
  }catch{failures.push(key);}
 }
 assert.equal(failures.length,0,'Staging restoration needs operator review');
 for(let i=0;i<15;i++){
  if(deploymentId(await getDeployment(host))===previous)break;
  await sleep(2000);
 }
 await alias(previous,sha);
 same(snapshot(await verifyProject()),snapshot(originalWisataEnv),'Restored staging configuration differs');
 same(await wisataJournal(),wisataJournalBefore,'Journal changed during read-only window');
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
async function execute(){
 assert.match(run??'',/^\d{1,20}$/);
 assert.equal(process.env.PM030_JOINT_GET_WINDOW_APPROVED,'true');
 const utc=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().replace('.000Z','Z')===value;
 assert.ok(utc(request.startUtc)&&utc(request.endUtc)&&end>start&&end-start<=7200000&&Date.now()<=start+600000&&start-Date.now()<=2*3600000);
 assert.equal(request.scope,evidence.scope);
 const secrets=readerSecrets.map(key=>process.env[key]??'');
 assert.ok(account&&token&&vercelToken&&process.env.TURSO_STAGING_AUTH_TOKEN&&secrets.every(x=>/^[a-f0-9]{64}$/.test(x))&&new Set(secrets).size===3);
 Object.assign(evidence,{startUtc:request.startUtc,endUtc:request.endUtc});
 stage='verify-closed-baselines';
 for(const [i,s] of specs.entries()){
  const dbName=s.name+'-demo-db';
  const matches=(await cf('/d1/database?name='+encodeURIComponent(dbName))).filter(item=>item.name===dbName);
  assert.ok(matches.length===1&&/^[a-f0-9-]{36}$/.test(matches[0].uuid)&&!deny.has(matches[0].uuid));
  s.db=matches[0].uuid;
  Object.assign(s,await inspect(s,s.previous));
  assert.ok(s.secretNames.includes(reader)&&s.secretNames.includes('BOOKING_EVENT_FEED_KEYS'));
  verifyInactiveWindow(s.vars);
  s.beforeJournal=await workerJournal(s);s.beforeCounts=await counts(s);
  assert.equal(s.beforeJournal.count,i===0?100:33);
  s.item={provider:s.name,baselineVersion:s.previous,journal:s.beforeJournal};evidence.providers.push(s.item);
 }
 await alias(previous,sha);
 originalWisataEnv=await verifyProject();
 wisataJournalBefore=await wisataJournal();
 assert.equal(wisataJournalBefore.count,57);
 evidence.wisataJournal=wisataJournalBefore;
 stage='stage-reviewed-wisata-files';
 const refs=await prepareWisataFiles();
 stage='wait-for-agreed-window';
 console.log('Staging baselines verified. Waiting for approved UTC window.');
 await waitUntil(start);
 windowOpen();
 stage='activate-staging-canonical';
 const activated=await Promise.allSettled([...specs.map(activateWorker),activateWisata(refs)]);
 evidence.activationResults=activated.map((result,index)=>({provider:index<specs.length?specs[index].name:'jogjawisata-interop-staging',ok:result.status==='fulfilled'}));
 assert.ok(activated.every(result=>result.status==='fulfilled'),'One or more staging targets did not activate');
 stage='authenticated-canonical-get';
 await runChecker('--live');
 stage='wait-for-expiry';
 console.log('Authenticated GET passed. Canonical staging access will close at the approved expiry.');
 await waitUntil(end);
}
let executionPassed=false;
try{
 await execute();
 executionPassed=true;
}catch(error){
 evidence.failedStage=stage;
 evidence.failureType=error?.name==='AssertionError'?'AssertionError':'Error';
 if(vercelCheck)evidence.vercelDiagnostic=vercelCheck;
}finally{
 const closing=await Promise.allSettled([
  ...attempted.map(async s=>{
   await restoreWorker(s);
   await closedIngress(origin(s.name),process.env[readerSecrets[specs.indexOf(s)]]);
   return s.name;
  }),
  ...(wisataChanged?[restoreWisata().then(async()=>{
   await closedIngress(W,process.env[readerSecrets[2]]);
   return name;
  })]:[]),
 ]);
 evidence.closure=closing.map((result,index)=>({provider:index<attempted.length?attempted[index].name:name,restored:result.status==='fulfilled'}));
 let verifiedClosed=closing.every(result=>result.status==='fulfilled');
 if(executionPassed&&verifiedClosed){
  try{await runChecker('--closed');}
  catch{verifiedClosed=false;evidence.failedStage='verify-denial-after-expiry';}
 }
 evidence.result=executionPassed&&verifiedClosed?'PASS_CANONICAL_WINDOW_AND_CLOSURE':verifiedClosed?'FAIL_WINDOW_NO_UNVERIFIED_RESTORE':'FAIL_WINDOW_RESTORE_REQUIRES_REVIEW';
 if(evidence.result!=='PASS_CANONICAL_WINDOW_AND_CLOSURE')process.exitCode=1;
 writeFileSync('pm030-canonical-window.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}
