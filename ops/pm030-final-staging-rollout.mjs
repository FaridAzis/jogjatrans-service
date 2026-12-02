// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
import {createHash} from 'node:crypto';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a',priorSha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'6c9b5045-6811-4f3b-a923-c6eb58beb65a',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'3f27621ffe6bd172b4e9f2b2045c0053fda9d2f0',priorSha:'3c1241bcf5e48d629261ba0b8a64ff043cc2db49',previous:'74e15d2c-d9e4-46cc-a58f-2f6ec539f611',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED','INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_LOCAL_FIXTURE_ONLY']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Protected staging credentials required');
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
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.ok(vars[key]===undefined||vars[key]==='false','Activation gate not closed: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){
  assert.ok(isDeepStrictEqual(vars,version===s.previous?s.vars:s.targetVars),'Staging plain bindings changed');
  assert.ok(isDeepStrictEqual(secretNames,s.secretNames),'Staging secret names changed');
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
let previous;
const sha='ec5e08df8367fc485ec2e241198b14832986c7de';
const vercelToken=process.env.VERCEL_STAGING_TOKEN;
assert.ok(vercelToken,'Protected Vercel staging token required');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+vercelToken,Accept:'application/json',...opts.headers}});
 assert.ok(r.ok,'Vercel API HTTP '+r.status+' '+url.pathname);const raw=await r.text();return raw?JSON.parse(raw):{};
}
async function getDeployment(id){return api('/v13/deployments/'+encodeURIComponent(id));}
async function verifyProject(){
 const p=await api('/v9/projects/'+project);
 assert.equal(p.id,project);assert.equal(p.name,name);assert.equal(p.accountId,team);
 const d=await api('/v9/projects/'+project+'/domains');
 assert.ok(Array.isArray(d.domains)&&d.domains.some(x=>x.name===host));
 assert.ok(d.domains.every(x=>x.name===host||(x.name.startsWith(name+'-')&&x.name.endsWith('.vercel.app'))),'Unexpected public domain; stop');
 const {envs}=await api('/v10/projects/'+project+'/env?decrypt=false');
 assert.ok(Array.isArray(envs));const selected=envs.filter(x=>x.target?.includes('production'));
 const plain=key=>{const a=selected.filter(x=>x.key===key);assert.equal(a.length,1,'Missing or ambiguous setting '+key);assert.equal(a[0].type,'plain');return a[0].value;};
 const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_STAGING_DIAGNOSTICS:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',BASKET_CANCEL_ENABLED:'false',BASKET_REVIEW_RETRY_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',BASKET_RECOVERY_ENABLED:'false'};
 for(const [key,value] of Object.entries(required))assert.ok(plain(key)===value,'Unexpected staging setting '+key);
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


const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d+$/);
const hashes=[process.env.TRIP_STAY_SHA256||'',process.env.TRIP_TRANS_SHA256||'',process.env.TRIP_WISATA_SHA256||''];
const configured=true;
assert.ok(hashes.every(h=>/^[a-f0-9]{64}$/.test(h))&&new Set(hashes).size===3,'All three distinct fingerprints required');
let expiry;
const oldCandidates=['f0d4589c616c43c446459a5de7cdc1f329e45df6','a2fd970e540860822406a811cca384465a58284f','a8b95698b86c359adf126c4b4bf7eeda981719a7'];
const changes=[];
const keys=['TRIP_STAGING_READONLY_SHA256','TRIP_STAGING_READONLY_EXPIRES_AT'];
function checkWisataPair(env){for(const [i,k] of keys.entries()){const rows=env.filter(v=>v.key===k);assert.ok(rows.length===1&&rows[0].type==='plain'&&rows[0].value===[hashes[2],expiry][i],'Wisata GET-only configuration differs');}}
const refs=[];
async function probe(base,path,headers={}){
 const r=await fetch(base+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Accept:'application/json',...headers}});return {http:r.status,body:await r.json()};
}
try{
 const prior=JSON.parse(readFileSync('prior/pm030-trip-readonly-configured.json','utf8'));
 assert.equal(prior.result,'PASS_TRIP_FINGERPRINT_CONFIGURATION');assert.equal(prior.fingerprintsConfigured,true);assert.equal(prior.wisata.candidate,oldCandidates[2]);previous=prior.wisata.closedDeployment;assert.match(previous,/^dpl_/);
 expiry=String(Date.parse(prior.expiresAt)/1000);assert.match(expiry,/^\d+$/);assert.ok(Number(expiry)>Date.now()/1000+1800,'GET-only expiry insufficient; stop without deploying');
 for(const [i,s] of specs.entries()){
  const p=prior.providers.find(v=>v.worker===s.name);assert.equal(p.candidate,oldCandidates[i]);assert.match(p.closedVersion,/^[0-9a-f-]{36}$/);s.previous=p.closedVersion;assert.equal(p.phase,'verified-closed');assert.deepEqual(p.countsBefore,p.countsAfter);
  const db=(await cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))).filter(v=>v.name===s.name+'-demo-db');assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;
  Object.assign(s,await inspect(s,s.previous));const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(oldCandidates[i]));
  assert.ok(s.vars[keys[0]]===hashes[i]&&s.vars[keys[1]]===expiry,'Existing GET-only configuration differs; do not overwrite');
  s.before=await counts(s);assert.deepEqual(s.before,p.countsAfter);
  s.targetVars={...s.vars};
  s.item={worker:s.name,previousVersion:s.previous,candidate:s.sha,countsBefore:s.before,phase:'preflight'};evidence.providers.push(s.item);
 }
 assert.equal(specs[1].vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
 const env=await verifyProject();checkWisataPair(env);
 const d=await getDeployment(host);assert.equal(d.id??d.uid,previous);assert.equal(d.projectId,project);assert.equal(d.readyState,'READY');assert.equal(d.meta?.githubCommitSha,oldCandidates[2]);
 const entries=files('wisata');assert.ok(entries.some(f=>f.file==='app.py')&&entries.some(f=>f.file==='public/index.html'));
 for(let i=0;i<entries.length;i+=5)await Promise.all(entries.slice(i,i+5).map(async f=>{const digest=createHash('sha1').update(f.bytes).digest('hex');await api('/v2/now/files',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:f.bytes});refs.push({file:f.file,sha:digest,size:f.bytes.length});}));refs.sort((a,b)=>a.file.localeCompare(b.file));
 // Recheck every target before mutation. No transaction switches are opened.
 for(const s of specs){await inspect(s,s.previous);assert.deepEqual(await counts(s),s.before);}
 checkWisataPair(await verifyProject());assert.equal((await getDeployment(host)).id??(await getDeployment(host)).uid,previous);
 for(const s of specs){
  const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars:s.targetVars,triggers:{crons:[]}};
  if(s.folder==='hotel')cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
  const file='wrangler.pm030-trip-ro.jsonc';writeFileSync(s.folder+'/'+file,JSON.stringify(cfg),{mode:0o600});
  const label='PM030 final staging closed '+s.sha+' '+run;s.item.phase='deploy-attempted';changes.push(s);
  const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config',file,'--keep-vars','--message',label],{cwd:s.folder,env:{...process.env,VERCEL_STAGING_TOKEN:undefined},stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
  assert.equal(r.status,0,'Staging deploy failed '+s.name);
  const ver=await active(s);s.item.closedVersion=ver;assert.equal((await cf('/workers/scripts/'+s.name+'/versions/'+ver)).annotations?.['workers/message'],label);await inspect(s,ver);
  assert.equal((await probe(origin(s.name),'/api/v1/health')).http,200);
  assert.equal((await probe(origin(s.name),'/api/v1/interop/capabilities')).http,401);
  assert.equal((await probe(origin(s.name),'/api/v1/interop/capabilities',{Authorization:'Bearer jtr_ro_'+'x'.repeat(48)})).http,401);
  s.item.countsAfter=await counts(s);assert.deepEqual(s.item.countsAfter,s.before);s.item.phase='verified-closed';
 }
 checkWisataPair(await verifyProject());
 const nd=await api('/v13/deployments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:'isolated-staging-final-closed',pm030Run:run}})});
 const id=nd.id??nd.uid;assert.match(id??'',/^dpl_/);evidence.wisata={candidate:sha,previousDeployment:previous,attempt:id};let state;
 for(let i=0;i<90;i++){state=await getDeployment(id);if(['READY','ERROR','CANCELED'].includes(state.readyState))break;await sleep(10000);}
 assert.equal(state.readyState,'READY');assert.equal(state.projectId,project);assert.equal(state.meta?.githubCommitSha,sha);
 let alias;for(let i=0;i<24;i++){alias=await getDeployment(host);if((alias.id??alias.uid)===id)break;await sleep(5000);}assert.equal(alias.id??alias.uid,id);evidence.wisata.closedDeployment=id;
 let ready=false;for(let i=0;i<12;i++){try{const r=await probe(W,'/api/v1/readiness');if(r.http===200&&r.body.ready&&r.body.durableStorage&&r.body.simulation){ready=true;break;}}catch{}await sleep(10000);}assert.ok(ready);
 checkWisataPair(await verifyProject());
 assert.equal((await probe(W,'/api/v1/interop/capabilities')).http,401);
 assert.equal((await probe(W,'/api/v1/interop/capabilities',{Authorization:'Bearer jtr_ro_'+'x'.repeat(48)})).http,401);
 for(const s of specs){await inspect(s,s.item.closedVersion);assert.deepEqual(await counts(s),s.before);}
 evidence.fingerprintsConfigured=configured;evidence.expiresAt=configured?new Date(Number(expiry)*1000).toISOString():null;evidence.authenticatedTripGET='RECHECK_REQUIRED_AFTER_ROLLOUT';evidence.result='PASS_FINAL_STAGING_CLOSED';
 // Check ingress headers before accepting the rollout.
 const check=spawnSync(process.execPath,['ops/pm030-staging-network-check.mjs','--require-candidate-headers'],{encoding:'utf8',timeout:120000,stdio:['ignore','pipe','pipe']});
 // Save sanitized diagnostics even on failure; never waive the ingress gate.
 let report;
 try{report=JSON.parse(check.stdout);}catch{report=null;}
 const safe={exitCode:check.status,signal:check.signal??null,report:report?{observedAt:report.observedAt,requireCandidateHeaders:report.requireCandidateHeaders,evidence:report.evidence.map(p=>({provider:p.provider,checks:p.checks.map(c=>({path:c.path,status:c.status,pass:c.pass,credentialsExposed:c.credentialsExposed,securityHeaders:c.securityHeaders,durableStorage:c.durableStorage}))}))}:null};
 writeFileSync('pm030-final-network.json',JSON.stringify(safe,null,2)+'\n');
 evidence.ingressGate={exitCode:check.status,failedChecks:safe.report?.evidence.flatMap(p=>p.checks.filter(c=>!c.pass).map(c=>({provider:p.provider,path:c.path,status:c.status,securityHeaders:c.securityHeaders,durableStorage:c.durableStorage,credentialsExposed:c.credentialsExposed})))??null};
 assert.equal(check.status,0,'Candidate ingress verification failed');
}catch{
 evidence.result='FAIL_FINAL_STAGING_CLOSED';evidence.rollback=[];
 // Roll back only versions created by this exact run. Never touch unknown concurrent deployments.
 if(evidence.wisata?.attempt){try{
  checkWisataPair(await verifyProject());const current=await getDeployment(host);const id=current.id??current.uid;
  if(id===evidence.wisata.attempt){
   assert.equal(current.projectId,project);assert.equal(current.meta?.pm030Run,run);
   await api('/v9/projects/'+project+'/rollback/'+previous,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   for(let i=0;i<30;i++){const v=await getDeployment(host);if((v.id??v.uid)===previous)break;await sleep(5000);}
   const v=await getDeployment(host);assert.equal(v.id??v.uid,previous);
  }else{
   assert.equal(id,previous,'Unexpected alias; manual recovery required');
   const attempt=await getDeployment(evidence.wisata.attempt);
   assert.ok(['ERROR','CANCELED'].includes(attempt.readyState),'New deployment may still auto-assign alias; manual recovery required');
  }
  evidence.rollback.push({provider:'wisata',status:'verified-prior-alias'});
 }catch{evidence.rollback.push({provider:'wisata',status:'manual-recovery-required'});}}
 for(const s of changes.reverse()){try{
  const ver=await active(s);
  if(ver!==s.previous){
   const meta=await cf('/workers/scripts/'+s.name+'/versions/'+ver);
   assert.equal(meta.annotations?.['workers/message'],'PM030 final staging closed '+s.sha+' '+run);
   await cf('/workers/scripts/'+s.name+'/deployments','POST',{strategy:'percentage',versions:[{version_id:s.previous,percentage:100}]});
  }
  await inspect(s,s.previous);assert.deepEqual(await counts(s),s.before);
  evidence.rollback.push({provider:s.name,status:'verified-prior-version'});
 }catch{evidence.rollback.push({provider:s.name,status:'manual-recovery-required'});}}
 throw Error('Closed staging rollout failed; inspect redacted evidence and rollback state');
}finally{writeFileSync('pm030-final-staging-rollout.json',JSON.stringify(evidence,null,2)+'\n');}
