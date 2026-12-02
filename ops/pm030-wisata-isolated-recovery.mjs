// Isolated Wisata recovery only. No worker changes, no rebuild, no env edits or transaction operations.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app',W='https://'+host;
const previous='dpl_92yX1fW289oyXQ6nNMkGatpKPoci',candidate='dpl_79prvGtb87XGmbrfQSaCVx6Bqis2';
const sha='e92f389068f1ff1e229451b00fe1cff13e1e9b45',oldSha='a8b95698b86c359adf126c4b4bf7eeda981719a7';
const vercelToken=process.env.VERCEL_STAGING_TOKEN;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stage='initialize',expiry,promotionAttempted=false;
const evidence={scope:'isolated Wisata staging project only',candidate,sha,previous,result:'PENDING',checks:[],workersUntouched:true};
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+vercelToken,Accept:'application/json',...opts.headers}});
 if(!r.ok){const e=new Error('Vercel request failed');e.httpStatus=r.status;throw e;}const raw=await r.text();return raw?JSON.parse(raw):{};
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
async function pair(){
 const env=await verifyProject(); const keys=['TRIP_STAGING_READONLY_SHA256','TRIP_STAGING_READONLY_EXPIRES_AT'];
 for(const [i,key] of keys.entries()){
  const rows=env.filter(v=>v.key===key);assert.ok(rows.length===1&&rows[0].type==='plain'&&rows[0].value===[process.env.TRIP_WISATA_SHA256,expiry][i],'GET-only configuration mismatch');
 }
}
function id(d){return d.id??d.uid;}
async function active(){const d=await getDeployment(host);assert.equal(d.projectId,project);return id(d);}
async function noInFlight(){
 const pending=['BUILDING','INITIALIZING','QUEUED'];
 for(const state of pending){
  const r=await api('/v6/deployments?projectId='+encodeURIComponent(project)+'&state='+state+'&limit=100');
  assert.ok(Array.isArray(r.deployments));assert.equal(r.deployments.length,0,'Unexpected in-flight staging deployment');
 }
}
async function waitAlias(target){for(let i=0;i<40;i++){if(await active()===target)return;await sleep(3000);}throw Error('Expected staging alias not observed');}
async function ingress(requireHeaders){
 const checks=[];
 for(const [path,expected] of [['/',200],['/api/v1/health',200],['/api/v1/readiness',200],['/api/v1/interop/capabilities',401]]){
  const r=await fetch(W+path,{redirect:'manual',cache:'no-store',headers:{Origin:'https://pm030-audit.invalid'},signal:AbortSignal.timeout(30000)});
  const c={path,status:r.status,headers:{nosniff:r.headers.get('x-content-type-options')==='nosniff',frameDeny:r.headers.get('x-frame-options')==='DENY'||/frame-ancestors\s+'none'/i.test(r.headers.get('content-security-policy')??''),referrerPolicy:r.headers.get('referrer-policy')==='strict-origin-when-cross-origin'},credentialsExposed:r.headers.get('access-control-allow-credentials')==='true'&&['*','https://pm030-audit.invalid'].includes(r.headers.get('access-control-allow-origin'))};
  checks.push(c);evidence.checks.push(c);
  assert.equal(r.status,expected);assert.equal(c.credentialsExposed,false);
  if(requireHeaders)assert.ok(Object.values(c.headers).every(Boolean),'Required headers missing');
  if(path==='/')await r.body?.cancel();else{const j=await r.json();if(path.endsWith('/health'))assert.equal(j.status,'ok');if(path.endsWith('/readiness')){c.durableReady=j.ready===true&&j.durableStorage===true&&j.simulation===true;assert.ok(c.durableReady);}}
 }
 return checks;
}
function safeError(e){const line=String(e?.stack??'').match(/pm030-wisata-isolated-recovery\.mjs:(\d+):\d+/);return {stage,name:['AssertionError','Error','TypeError','AbortError','TimeoutError','SyntaxError'].includes(e?.name)?e.name:'UnknownError',code:e?.code==='ERR_ASSERTION'?'ERR_ASSERTION':null,httpStatus:Number.isInteger(e?.httpStatus)?e.httpStatus:null,line:line?Number(line[1]):null};}
try{
 assert.ok(vercelToken);assert.match(process.env.TRIP_WISATA_SHA256??'',/^[a-f0-9]{64}$/);
 const prior=JSON.parse(readFileSync('prior/pm030-trip-readonly-configured.json','utf8'));
 const failed=JSON.parse(readFileSync('reuse/pm030-final-staging-rollout.json','utf8'));
 assert.equal(prior.result,'PASS_TRIP_FINGERPRINT_CONFIGURATION');assert.equal(prior.fingerprintsConfigured,true);assert.equal(prior.wisata.closedDeployment,previous);
 assert.equal(failed.result,'FAIL_FINAL_STAGING_CLOSED');assert.equal(failed.wisata.attempt,candidate);assert.equal(failed.wisata.candidate,sha);assert.equal(failed.wisata.previousDeployment,previous);
 assert.ok(failed.providers.length===2&&failed.providers.every(x=>x.phase==='verified-closed'&&JSON.stringify(x.countsBefore)===JSON.stringify(x.countsAfter)));
 assert.ok(['jogjastay-interop-02','jogjatrans-interop-02'].every(n=>failed.rollback.some(x=>x.provider===n&&x.status==='verified-prior-version')));
 expiry=String(Date.parse(prior.expiresAt)/1000);assert.match(expiry,/^\d+$/);assert.ok(Number(expiry)>Date.now()/1000+1800);
 stage='verify-scope-storage-flags-fingerprint-expiry';
 await pair();await noInFlight();
 for(const [target,expectedSha] of [[previous,oldSha],[candidate,sha]]){
  const d=await getDeployment(target);assert.equal(id(d),target);assert.equal(d.projectId,project);assert.equal(d.readyState,'READY');assert.equal(d.target,'production');assert.equal(d.meta?.githubCommitSha,expectedSha);
 }
 assert.equal(await active(),previous);
 evidence.expiresAt=new Date(Number(expiry)*1000).toISOString();evidence.fingerprintPreserved=true;evidence.flagsClosed=true;evidence.baselineAlias=previous;
 stage='verify-prior-alias-readiness';await ingress(false);
 stage='explicit-promote-existing-dedicated-staging-deployment';
 await pair();await noInFlight();assert.equal(await active(),previous);promotionAttempted=true;
 // Vercel target "production" belongs only to this isolated staging project. This operation undoes rollback/auto-assignment pause. It does not rebuild.
 await api('/v10/projects/'+project+'/promote/'+candidate,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 stage='verify-promoted-staging-alias';await waitAlias(candidate);
 stage='verify-candidate-ingress';await ingress(true);
 stage='verify-preserved-settings';await pair();await noInFlight();assert.equal(await active(),candidate);
 evidence.activeDeployment=candidate;evidence.result='PASS_WISATA_ISOLATED_STAGING';evidence.authenticatedTripGET='RECHECK_REQUIRED';evidence.noInFlight=true;
}catch(e){
 evidence.failure=safeError(e);evidence.result='FAIL_WISATA_ISOLATED_STAGING';
 if(promotionAttempted){
  try{stage='rollback';const current=await active();assert.ok([candidate,previous].includes(current),'Unexpected concurrent alias');
   if(current===candidate){await pair();await api('/v1/projects/'+project+'/rollback/'+previous,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});}
   await waitAlias(previous);await pair();await noInFlight();await ingress(false);evidence.rollback='verified-prior-alias';
  }catch(err){evidence.rollback='manual-recovery-required';evidence.rollbackFailure=safeError(err);}
 }else evidence.rollback='no-promotion-attempted';
 process.exitCode=1;
}finally{writeFileSync('pm030-wisata-isolated-recovery.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence,null,2));}
