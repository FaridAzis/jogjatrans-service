// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
import {createHash,randomBytes} from 'node:crypto';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',priorSha:'79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a',previous:'749563ab-3b93-4855-8260-055f102c9960',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'fb5fb5aceec586a171aba58b93593d859d28d231',priorSha:'3f27621ffe6bd172b4e9f2b2045c0053fda9d2f0',previous:'2b452d16-e6fe-4194-a306-d2137e8bf562',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED','INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_LOCAL_FIXTURE_ONLY']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;

const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Exact final candidates on isolated staging only; preserve GET-only pairing, no booking writes or transaction flag changes',result:'PENDING',providers:[]};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
async function inspect(s,version){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','INTEROP_CROSS_TEST_APPROVED','INTEROP_LOCAL_FIXTURE_ONLY','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED'])assert.ok(vars[key]===undefined||vars[key]==='false','Activation gate not closed: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){
  assert.ok(isDeepStrictEqual(vars,version===s.previous?s.vars:s.targetVars),'Staging plain bindings changed');
  const expected=version===s.previous?s.secretNames:[...s.secretNames,reader].sort();
  assert.ok(isDeepStrictEqual(secretNames,expected),'Staging secret names changed');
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
const previous='dpl_79prvGtb87XGmbrfQSaCVx6Bqis2';
const sha='50442e84425a71079462715dd6e714895264b90f';
const priorWisataSha='e92f389068f1ff1e229451b00fe1cff13e1e9b45';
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
async function verifyProject(){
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
  verifyVercel('configuration-value',rows[0].value===value,key);
 }
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS','BOOKING_EVENT_FEED_KEYS'])verifyVercel('protected-binding',selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))verifyVercel('fault-and-webhook-flags',item.type==='plain'&&['','false'].includes(item.value));
 const windows=selected.filter(x=>windowKeys.includes(x.key));
 verifyVercel('reader-window-shape',windows.length===0||(windows.length===2&&windows.every(x=>x.type==='plain')));
 vercelCheck={check:'inactive-reader-window',kind:'assertion'};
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
const bookingExpiry=String(Date.parse('2026-12-03T05:54:37Z')/1000);
const envPath='/v10/projects/'+project+'/env';
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const journalSql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
const readerSecrets=['TRIP_EVENT_STAY_TOKEN','TRIP_EVENT_TRANS_TOKEN','TRIP_EVENT_WISATA_TOKEN'];
const readerFingerprints=['TRIP_EVENT_STAY_SHA256','TRIP_EVENT_TRANS_SHA256','TRIP_EVENT_WISATA_SHA256'];
const bookingFingerprints=['TRIP_STAY_SHA256','TRIP_TRANS_SHA256','TRIP_WISATA_SHA256'];
const run=process.env.GITHUB_RUN_ID;
const sha256=value=>createHash('sha256').update(value).digest('hex');
const label=s=>'PM030 dedicated reader closed '+s.sha+' '+run;
const deploymentId=d=>d.id??d.uid;
// Vercel deployment responses may represent project identity at either location.
// Require at least one identity, and reject conflicting or foreign identities.
const deploymentProjectMatches=d=>{
 const ids=[d.projectId,d.project?.id].filter(v=>v!==undefined&&v!==null);
 return ids.length>0&&ids.every(id=>id===project);
};
const same=(a,b,message)=>assert.ok(isDeepStrictEqual(a,b),message);
const obj=rows=>Object.fromEntries(rows.map(v=>[v.key,v.value]));
const snapshot=rows=>rows.filter(v=>v.key!==reader).map(v=>[v.id,v.key,v.type,v.target,v.updatedAt]).sort((a,b)=>a[0].localeCompare(b[0]));
let stage='protected-inputs',wisataRequest=false,wisataId,secretId,originalWisataEnv;
const attempted=[];
const protectedSettings=['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN','VERCEL_STAGING_TOKEN','TURSO_STAGING_AUTH_TOKEN',...readerSecrets,...readerFingerprints,...bookingFingerprints];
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
function verifyBookingPair(vars,hash){
 assert.ok(vars.TRIP_STAGING_READONLY_SHA256===hash&&vars.TRIP_STAGING_READONLY_EXPIRES_AT===bookingExpiry,'Existing booking GET-only configuration differs');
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
async function checkRuntime(base,tok){
 const health=await probe(base,'/api/v1/health');
 assert.ok(health.status===200);
 const home=await fetch(base+'/',{redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store'});
 assert.equal(home.status,200);
 assert.equal(home.headers.get('x-content-type-options'),'nosniff');
 assert.equal(home.headers.get('x-frame-options'),'DENY');
 await home.body?.cancel();
 const feedPath='/api/v1/interop/booking-events?after=0&limit=2';
 const anonymous=await probe(base,feedPath);
 assert.equal(anonymous.status,401,'Anonymous feed request was not rejected');
 const wrong=await probe(base,feedPath,{Authorization:'Bearer '+randomBytes(32).toString('hex')});
 assert.equal(wrong.status,401,'Unrecognized reader credential was not rejected');
 const feed=await probe(base,feedPath,{Authorization:'Bearer '+tok});
 assert.equal(feed.status,401,'Dedicated reader unexpectedly works while canonical is closed');
 const caps=await probe(base,'/api/v1/interop/capabilities',{Authorization:'Bearer '+tok});
 assert.equal(caps.status,401,'Dedicated reader accepted outside its scope');
}
function deployWorker(s,secret){
 const dir=mkdtempSync(join(tmpdir(),'pm030-reader-'));
 try{
  const file=join(dir,'reader.json');
  writeFileSync(file,JSON.stringify({[reader]:secret}),{mode:0o600,flag:'wx'});
  const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,
   d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],
   services:[{binding:s.binding,service:s.peer}],vars:s.targetVars,triggers:{crons:[]}};
  if(s.name===S)cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
  const config='wrangler.pm030-rollout.jsonc';
  writeFileSync(join(s.folder,config),JSON.stringify(cfg),{mode:0o600,flag:'wx'});
  const r=spawnSync(resolve(s.folder,'node_modules/.bin/wrangler'),['deploy','--config',config,'--keep-vars','--secrets-file',file,'--message',label(s)],{
   cwd:s.folder,stdio:'ignore',timeout:180000,env:{PATH:process.env.PATH,HOME:process.env.HOME,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}});
  assert.equal(r.status,0,'Worker deployment failed');
 }finally{rmSync(dir,{force:true,recursive:true});}
}
async function rollbackWisata(){
 if(!wisataRequest&&!secretId)return;
 const current=await getDeployment(host);
 const currentId=deploymentId(current);
 if(wisataRequest&&!wisataId)throw Error('Unknown deployment outcome');
 if(wisataId){
  const d=await getDeployment(wisataId);
  assert.ok(deploymentProjectMatches(d)&&d.meta?.pm030Run===run);
  if(['QUEUED','INITIALIZING','BUILDING'].includes(d.readyState))await api('/v12/deployments/'+wisataId+'/cancel',{method:'PATCH'});
 }
 if(currentId!==previous){
  assert.ok(currentId===wisataId&&deploymentProjectMatches(current)&&current.meta?.pm030Run===run);
  await api('/v2/deployments/'+previous+'/aliases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({alias:host})});
 }
 for(let i=0;i<15;i++){if(deploymentId(await getDeployment(host))===previous)break;await sleep(2000);}
 await alias(previous,priorWisataSha);
 if(secretId){
  const rows=await verifyProject();
  assert.ok(rows.some(x=>x.id===secretId&&x.key===reader));
  await api('/v9/projects/'+project+'/env/'+encodeURIComponent(secretId),{method:'DELETE'});
 }
 const rows=await verifyProject();
 assert.ok(!rows.some(x=>x.key===reader));
 same(snapshot(rows),originalWisataEnv,'Unexpected staging environment after rollback');
}
async function rollbackWorker(s){
 const v=await active(s);
 if(v!==s.previous){
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+v);
  assert.equal(meta.annotations?.['workers/message'],label(s),'Concurrent deployment requires operator review');
  await cf('/workers/scripts/'+s.name+'/deployments','POST',{strategy:'percentage',versions:[{version_id:s.previous,percentage:100}]});
 }
 await inspect(s,s.previous);
 same(await workerJournal(s),s.journalBefore,'Journal parity failed after rollback');
}
async function rollout(){
 assert.match(run??'',/^\d+$/);
 evidence.missingSettings=protectedSettings.filter(k=>!process.env[k]);
 assert.equal(evidence.missingSettings.length,0,'Missing protected staging setting');
 const secrets=readerSecrets.map(k=>process.env[k]??'');
 const fingerprints=bookingFingerprints.map(k=>process.env[k]??'');
 assert.ok([...secrets,...fingerprints].every(x=>/^[a-f0-9]{64}$/.test(x))&&new Set([...secrets,...fingerprints]).size===6,'Missing, malformed or repeated protected credential');
 const digests=secrets.map(sha256);
 assert.ok(digests.every(h=>!fingerprints.includes(h)),'Dedicated reader must differ from the existing booking credential');
 evidence.readerFingerprintChecks=readerFingerprints.map((key,i)=>{
  const expected=process.env[key];
  assert.ok(/^[a-f0-9]{64}$/.test(expected)&&expected===digests[i],'Dedicated reader fingerprint mismatch');
  return {provider:['stay','trans','wisata'][i],independentMatch:true};
 });
 stage='preflight-wisata-project-settings';
 const env=await verifyProject();
 stage='preflight-wisata-existing-reader';
 assert.ok(!env.some(x=>x.key===reader),'Existing dedicated secret requires operator reconciliation');
 originalWisataEnv=snapshot(env);
 stage='preflight-wisata-booking-pair';
 verifyBookingPair(obj(env),fingerprints[2]);
 stage='preflight-wisata-alias';
 await alias(previous,priorWisataSha);
 stage='preflight-wisata-readonly-journal';
 const journalBefore=await wisataJournal();
 evidence.wisata={candidate:sha,previousDeployment:previous,journalBefore};
 for(const [i,s] of specs.entries()){
  stage='preflight-'+s.name;
  const db=(await cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))).filter(x=>x.name===s.name+'-demo-db');
  assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);
  assert.ok(meta.annotations?.['workers/message']?.includes(s.priorSha),'Prior Worker SHA mismatch');
  Object.assign(s,await inspect(s,s.previous));
  assert.ok(s.secretNames.includes('BOOKING_EVENT_FEED_KEYS')&&!s.secretNames.includes(reader),'Existing reader configuration requires operator reconciliation');
  verifyBookingPair(s.vars,fingerprints[i]);
  verifyInactiveWindow(s.vars);
  s.targetVars={...s.vars,BOOKING_EVENT_CANONICAL_ENABLED:'false'};
  s.before=await counts(s);s.journalBefore=await workerJournal(s);
  s.item={worker:s.name,candidate:s.sha,previousVersion:s.previous,countsBefore:s.before,journalBefore:s.journalBefore};
  evidence.providers.push(s.item);
 }
 assert.equal(specs[1].vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
 if(process.env.PM030_PREFLIGHT_ONLY==='true'){
  evidence.result='PASS_STAGING_READ_ONLY_PREFLIGHT';
  return;
 }
 stage='upload-wisata-source';
 const entries=files('wisata'),refs=[];
 assert.ok(entries.some(f=>f.file==='app.py')&&entries.some(f=>f.file==='public/index.html'));
 for(let i=0;i<entries.length;i+=5){
  await Promise.all(entries.slice(i,i+5).map(async f=>{
   const digest=createHash('sha1').update(f.bytes).digest('hex');
   await api('/v2/now/files',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:f.bytes});
   refs.push({file:f.file,sha:digest,size:f.bytes.length});
  }));
 }
 stage='provision-wisata';
 await alias(previous,priorWisataSha);
 same(snapshot(await verifyProject()),originalWisataEnv,'Concurrent staging environment change');
 evidence.wisata.secretWriteAttempted=true;
 const created=await api(envPath+'?upsert=false',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:reader,target:['production'],type:'sensitive',value:secrets[2]})});
 const createdRows=Array.isArray(created.created)?created.created:[created.created??created];
 secretId=createdRows.find(x=>x?.key===reader)?.id;
 const rows=await verifyProject();
 const added=rows.filter(x=>x.key===reader);
 assert.ok(added.length===1&&['sensitive','secret'].includes(added[0].type));
 assert.ok(!secretId||secretId===added[0].id);
 secretId=added[0].id;assert.ok(secretId);
 same(snapshot(rows),originalWisataEnv,'Unexpected change to a pre-existing Vercel setting');
 stage='deploy-wisata';
 refs.sort((a,b)=>a.file.localeCompare(b.file));
 wisataRequest=true;
 const d=await api('/v13/deployments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:'isolated-staging-reader-closed',pm030Run:run}
 })});
 wisataId=deploymentId(d);assert.match(wisataId??'',/^dpl_[a-z0-9]+$/i);
 evidence.wisata.attemptedDeployment=wisataId;
 for(let i=0;i<60;i++){
  const candidate=await getDeployment(wisataId);
  assert.ok(deploymentProjectMatches(candidate)&&!['ERROR','CANCELED'].includes(candidate.readyState));
  if(candidate.readyState==='READY'&&deploymentId(await getDeployment(host))===wisataId)break;
  await sleep(8000);
 }
 await alias(wisataId,sha);
 await checkRuntime(W,secrets[2]);
 const ready=await probe(W,'/api/v1/readiness');
 assert.ok(ready.status===200&&ready.body.ready===true&&ready.body.durableStorage===true);
 evidence.wisata.closedDeployment=wisataId;
 for(const [i,s] of specs.entries()){
  stage='deploy-'+s.name;
  await inspect(s,s.previous);same(await workerJournal(s),s.journalBefore,'Journal changed before deployment');
  attempted.push(s);deployWorker(s,secrets[i]);
  const v=await active(s);
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+v);
  assert.equal(meta.annotations?.['workers/message'],label(s));
  s.item.closedVersion=v;
  await inspect(s,v);
  await checkRuntime(origin(s.name),secrets[i]);
 }
 stage='verify-parity-and-ingress';
 for(const s of specs){
  await inspect(s,s.item.closedVersion);
  s.item.countsAfter=await counts(s);same(s.item.countsAfter,s.before,'Booking table parity failed');
  s.item.journalAfter=await workerJournal(s);same(s.item.journalAfter,s.journalBefore,'Worker journal parity failed');
  s.item.phase='verified-closed';
 }
 const after=await verifyProject();
 same(snapshot(after),originalWisataEnv,'Unexpected staging environment change');
 assert.ok(after.some(x=>x.id===secretId&&x.key===reader));
 await alias(wisataId,sha);
 evidence.wisata.journalAfter=await wisataJournal();
 same(evidence.wisata.journalAfter,journalBefore,'Wisata journal parity failed');
 evidence.activationWindow='PENDING_JOINT_APPROVAL';
 evidence.expiresAt=new Date(Number(bookingExpiry)*1000).toISOString();
 evidence.fingerprintsConfigured=true;
 evidence.bookingReadOnlyExpired=Date.now()>=Number(bookingExpiry)*1000;
 evidence.canonicalActive=false;
 evidence.authenticatedCanonicalGET='PENDING_WINDOW_ACTIVATION_AND_VERIFICATION';
 evidence.result='PASS_FINAL_STAGING_CLOSED';
}
try{
 await rollout();
}catch{
 evidence.result='FAIL_FINAL_STAGING_CLOSED';evidence.failedStage=stage;evidence.rollback=[];
 if(stage==='preflight-wisata-project-settings'&&vercelCheck)evidence.vercelDiagnostic=vercelCheck;
 for(const s of attempted.reverse()){
  try{await rollbackWorker(s);evidence.rollback.push({provider:s.name,status:'verified-prior-version'});}
  catch{evidence.rollback.push({provider:s.name,status:'manual-review-required'});}
 }
 if(evidence.wisata?.secretWriteAttempted){
  try{assert.ok(secretId,'Unknown provisioning outcome');await rollbackWisata();evidence.rollback.push({provider:'wisata',status:'verified-prior-alias-and-environment'});}
  catch{evidence.rollback.push({provider:'wisata',status:'manual-review-required'});}
 }
 process.exitCode=1;
}finally{
 writeFileSync('pm030-final-staging-rollout.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify({result:evidence.result,failedStage:evidence.failedStage,vercelDiagnostic:evidence.vercelDiagnostic,rollback:evidence.rollback}));
}
