// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'42d53890-c789-4aa1-9592-e9c353f65257',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'de2ed486825d92b9afcaa90a302a30c583b8910d',previous:'8e507f79-4e90-49de-85b9-716373574034',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,cfToken=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&cfToken,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Wisata E2 isolated staging window; no Trans payment, no production',result:'PENDING',providers:[],restored:false};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+cfToken,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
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
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.ok(opened&&s.name===S&&['LODGING_SIMULATED_PAYMENT_ENABLED','INTEROP_CANCEL_ENABLED'].includes(key)?vars[key]==='true':vars[key]===undefined||vars[key]==='false','Unexpected staging gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){assert.deepEqual(vars,opened&&s.name===S?{...s.vars,LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true'}:s.vars,'Staging plain bindings changed');assert.deepEqual(secretNames,s.secretNames,'Staging secret names changed');}
 return {vars,secretNames};
}
async function counts(s){
 assert.ok(s.db&&!deny.has(s.db));
 const out={};
 for(const table of s.tables){const r=await cf('/d1/database/'+s.db+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});const n=r[0]?.results?.[0]?.n;assert.ok(Number.isSafeInteger(n)&&n>=0);out[table]=n;}
 return out;
}
import {createHash} from 'node:crypto';
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app',previous='dpl_3FEPGyNiUsvCs2Adr2JDTFfR2UjD';
const sha='ca843d56bb921c329ab109544a06152b0f45c08d';
const token=process.env.VERCEL_STAGING_TOKEN;
assert.ok(token,'Protected Vercel staging token required');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...opts.headers}});
 assert.ok(r.ok,'Vercel API HTTP '+r.status+' '+url.pathname);const raw=await r.text();return raw?JSON.parse(raw):{};
}
async function getDeployment(id){return api('/v13/deployments/'+encodeURIComponent(id));}
async function verifyProject(opened=false){
 const p=await api('/v9/projects/'+project);
 assert.equal(p.id,project);assert.equal(p.name,name);assert.equal(p.accountId,team);
 const d=await api('/v9/projects/'+project+'/domains');
 assert.ok(Array.isArray(d.domains)&&d.domains.some(x=>x.name===host));
 assert.ok(d.domains.every(x=>x.name===host||(x.name.startsWith(name+'-')&&x.name.endsWith('.vercel.app'))),'Unexpected public domain; stop');
 const {envs}=await api('/v10/projects/'+project+'/env?decrypt=false');
 assert.ok(Array.isArray(envs));const selected=envs.filter(x=>x.target?.includes('production'));
 const plain=key=>{const a=selected.filter(x=>x.key===key);assert.equal(a.length,1,'Missing or ambiguous setting '+key);assert.equal(a[0].type,'plain');return a[0].value;};
 const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_STAGING_DIAGNOSTICS:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',BASKET_CANCEL_ENABLED:'false',BASKET_REVIEW_RETRY_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',BASKET_RECOVERY_ENABLED:'false'};
 for(const [key,value] of Object.entries(required))assert.ok(plain(key)===(opened&&['ADDON_ENABLED','BASKET_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','BASKET_REVIEW_RETRY_ENABLED'].includes(key)?'true':value),'Unexpected staging setting '+key);
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS'])assert.ok(selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),'Missing existing protected binding '+key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))assert.ok(item.type==='plain'&&['','false'].includes(item.value),'Unexpected fault or webhook setting '+item.key);
 
 return selected;
}
function files(dir,base=''){
 return readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
  const f=base?base+'/'+x.name:x.name,p=join(dir,x.name);
  assert.ok(!x.isSymbolicLink()&&!x.name.startsWith('.env')&&!f.startsWith('.git/')&&!f.endsWith('.sqlite')&&!f.endsWith('.db'),'Unexpected package entry');
  return x.isDirectory()?files(p,f):[{file:f,bytes:readFileSync(p)}];
 });
}
const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
const openKeys=['ADDON_ENABLED','BASKET_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','BASKET_REVIEW_RETRY_ENABLED'];
const temporary={};
const knownKeys=[...openKeys,...Object.keys(temporary)];
const stay=specs[0],trans=specs[1];
let changed=false,stayAttempt=false,started=false,openedAlias=null,refs=[],baseSettings;
async function deployStay(opened){
 const vars=opened?{...stay.vars,LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true'}:stay.vars;
 const cfg={name:stay.name,main:stay.main,compatibility_date:stay.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:stay.name+'-demo-db',database_id:stay.db}],services:[{binding:stay.binding,service:stay.peer}],vars,triggers:{crons:[]},assets:{directory:'./public',binding:'ASSETS',run_worker_first:true}};
 writeFileSync('hotel/wrangler.pm030-e2.jsonc',JSON.stringify(cfg),{mode:0o600});
 const label='PM030 WIS E2 '+(opened?'open ':'closed ')+stay.sha+' '+run;
 const r=spawnSync(resolve('hotel/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-e2.jsonc','--keep-vars','--message',label],{cwd:'hotel',env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Stay scoped staging deploy failed');
 const version=await active(stay);
 const meta=await cf('/workers/scripts/'+S+'/versions/'+version);assert.equal(meta.annotations?.['workers/message'],label);
 await inspect(stay,version,opened);
 return version;
}
async function readSettings(){const j=await api('/v10/projects/'+project+'/env?decrypt=false');return j.envs.filter(x=>x.target?.includes('production'));}
async function setPlain(key,value,original){
 assert.ok(knownKeys.includes(key));
 const rows=(await readSettings()).filter(x=>x.key===key);assert.ok(rows.length<=1);
 if(rows.length){const r=rows[0];assert.equal(r.type,'plain');assert.deepEqual(r.target,['production']);if(original)assert.equal(r.id,original.id);
  if(r.value!==value)await api('/v9/projects/'+project+'/env/'+encodeURIComponent(r.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({value})});
 }else{assert.ok(key in temporary&&!original);
  await api('/v10/projects/'+project+'/env',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value,type:'plain',target:['production']})});
 }
}
async function restoreSettings(){
 for(const key of knownKeys){
  const old=baseSettings.find(x=>x.key===key);
  if(old)await setPlain(key,old.value,old);
  else{assert.ok(key in temporary);const rows=(await readSettings()).filter(x=>x.key===key);assert.ok(rows.length<=1);if(rows.length){assert.equal(rows[0].type,'plain');assert.deepEqual(rows[0].target,['production']);assert.equal(rows[0].value,temporary[key]);await api('/v9/projects/'+project+'/env/'+encodeURIComponent(rows[0].id),{method:'DELETE'});}}
 }
 await verifyProject(false);
}
async function deployWisata(opened){
 await verifyProject(opened);
 const d=await api('/v13/deployments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:opened?'isolated-staging-e2-open':'isolated-staging-e2-closed',pm030Run:run}})});
 const id=d.id??d.uid;assert.match(id??'',/^dpl_/);
 if(opened)evidence.openAttempt=id;else evidence.closeAttempt=id;
 let state;
 for(let i=0;i<90;i++){state=await getDeployment(id);if(['READY','ERROR','CANCELED'].includes(state.readyState))break;await sleep(10000);}
 assert.equal(state.readyState,'READY');assert.equal(state.projectId,project);assert.equal(state.meta?.githubCommitSha,sha);
 let alias;
 for(let i=0;i<24;i++){alias=await getDeployment(host);if((alias.id??alias.uid)===id)break;await sleep(5000);}
 assert.equal(alias.id??alias.uid,id,'Exact staging alias not assigned');
 let ready=false;
 for(let i=0;i<12;i++){try{const r=await fetch(W+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});const j=await r.json();if(r.status===200&&j.ready&&j.durableStorage&&j.simulation){ready=true;break;}}catch{}await sleep(10000);}
 assert.ok(ready,'Durable staging readiness failed');await verifyProject(opened);return id;
}
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
async function proveJournals(result){
 const c=result.caseResults[0];assert.equal(c.label,'E2');assert.equal(result.blockerAttempts,6);assert.equal(result.blockerIds.length,6);
 for(const id of result.blockerIds){
  assert.match(id,/^HB-[A-F0-9]{16}$/);
  const b=await query(stay,'SELECT status,payment_status,paid_amount,refund_amount,room_id,guest_email FROM bookings WHERE id=?',[id]);
  assert.equal(b.length,1);assert.equal(b[0].status,'cancelled');assert.equal(b[0].payment_status,'unpaid');assert.equal(b[0].paid_amount,0);assert.equal(b[0].refund_amount,0);assert.equal(b[0].room_id,'R0802');assert.match(b[0].guest_email,new RegExp('^pm030-wis-e2-'+run+'-block-[1-6]@example\\.test$'));
 }
 const after=await counts(stay);assert.equal(after.bookings,stay.before.bookings+6);assert.equal(after.lodging_holds,stay.before.lodging_holds);assert.equal(after.lodging_simulated_payments,stay.before.lodging_simulated_payments);assert.equal(after.lodging_cancellations,stay.before.lodging_cancellations);
 evidence.hotelJournalProof=true;
}

try{
 for(const s of specs){
  const name=s.name+'-demo-db';const db=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);
  assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;Object.assign(s,await inspect(s,s.previous));s.before=await counts(s);s.item={worker:s.name,candidate:s.sha,previousVersion:s.previous,before:s.before};evidence.providers.push(s.item);
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha),'Exact candidate annotation required');
 }
 assert.equal(stay.vars.LODGING_SIMULATED_PAYMENT_ENABLED,'false');assert.equal(stay.vars.INTEROP_CANCEL_ENABLED,'false');
 assert.notEqual(trans.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');
 baseSettings=await verifyProject(false);const old=await getDeployment(host);assert.equal(old.id??old.uid,previous);assert.equal(old.projectId,project);assert.equal(old.readyState,'READY');assert.equal(old.meta?.githubCommitSha,sha);
 for(const key of knownKeys){const a=baseSettings.filter(x=>x.key===key);assert.ok(a.length<=1);if(a.length)assert.ok(a[0].type==='plain'&&a[0].target.length===1&&a[0].target[0]==='production');}
 const entries=files('wisata');assert.equal(entries.length,150);assert.ok(entries.some(x=>x.file==='app.py')&&entries.some(x=>x.file==='public/index.html'));
 for(let i=0;i<entries.length;i+=5)await Promise.all(entries.slice(i,i+5).map(async f=>{const digest=createHash('sha1').update(f.bytes).digest('hex');await api('/v2/now/files',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:f.bytes});refs.push({file:f.file,sha:digest,size:f.bytes.length});}));
 refs.sort((a,b)=>a.file.localeCompare(b.file));
 await inspect(stay,stay.previous);await inspect(trans,trans.previous);await verifyProject(false);
 stayAttempt=true;stay.item.openVersion=await deployStay(true);
 changed=true;for(const key of openKeys)await setPlain(key,'true',baseSettings.find(x=>x.key===key));for(const [key,value] of Object.entries(temporary))await setPlain(key,value,baseSettings.find(x=>x.key===key));
 openedAlias=await deployWisata(true);evidence.openedAlias=openedAlias;
 await inspect(stay,stay.item.openVersion,true);await inspect(trans,trans.previous);assert.deepEqual(await counts(trans),trans.before);
 writeFileSync('pm030-wisata-e2-verified-window.json',JSON.stringify({runId:run,ownerApproved:true,origin:W,candidate:sha,stayCandidate:stay.sha,transClosedVersion:trans.previous,isolatedStorageVerified:true,hotelOnly:true,recoveryAndCancellationVerified:true,reviewRetryVerified:true,wisataDeployment:openedAlias,stayVersion:stay.item.openVersion,transPaymentEnabled:false}),{mode:0o600});
 started=true;
 // Do not pass deployment credentials to the transaction test subprocess.
 const env=Object.fromEntries(['PATH','GITHUB_ACTIONS','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_RUN_ID'].map(k=>[k,process.env[k]]));
 const p=spawnSync(process.execPath,['ops/pm030-wisata-e2.mjs','--execute-reviewed-window'],{env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:900000,maxBuffer:2*1024*1024});
 let result;try{result=JSON.parse(readFileSync('pm030-wisata-e2.json','utf8'));}catch{}
 evidence.api=result??null;assert.equal(p.status,0,'E2 API runner failed; consult redacted artifact');assert.equal(result?.result,'PASS_API_E2');assert.equal(result.cleaned,true);
 await proveJournals(result);assert.deepEqual(await counts(trans),trans.before);
 evidence.result='PASS_API_E2';
}finally{
 try{
  let testResult;try{testResult=JSON.parse(readFileSync('pm030-wisata-e2.json','utf8'));}catch{}
  if(started&&testResult?.cleaned!==true){evidence.manualRecoveryRequired=true;throw Error('Cleanup unverified; keep cancellation and recovery available for exact owned fixture');}
  if(changed){await restoreSettings();evidence.closedAlias=await deployWisata(false);}
  if(stayAttempt){stay.item.closedVersion=await deployStay(false);}
  await inspect(trans,trans.previous);assert.deepEqual(await counts(trans),trans.before);
  evidence.restored=true;
 }finally{writeFileSync('pm030-wisata-e2-window.json',JSON.stringify(evidence,null,2)+'\n');}
}
