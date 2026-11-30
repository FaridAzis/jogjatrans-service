// Dedicated isolated Vercel project only. Never decrypt existing environment secrets.
// Checker sends GET only; the provider's ordinary expired-hold housekeeping may run.
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {readFileSync} from 'node:fs';
const PID='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',TEAM='team_g40r9bEhsqcHxL9YzC0pyesl';
const NAME='jogjawisata-interop-staging',HOST=NAME+'.vercel.app',W='https://'+HOST;
const OLD='dpl_CMtzdAXtKVTqqUrLEJ5BTWZXw9Y7',OLD_SHA='e3bbb10defc5f5d85aa34cba6b8f709fcd6650a0';
const SHA='bd8bbcc2aeca30c207c98936a351c32949f9345d',REPO=1474328121;
const HASH='WISATA_STAGING_HOLD_QA_A_SHA256',HASHB='WISATA_STAGING_HOLD_QA_B_SHA256',EXP='WISATA_STAGING_HOLD_QA_EXPIRES_AT';
const qaKeys=[HASH,HASHB,EXP];
const token=process.env.VERCEL_STAGING_TOKEN,run=process.env.RUN_ID;
assert.ok(token&&/^\d+$/.test(run??''),'Protected Vercel token and run ID required');
const marker='PM030 unpaid hold QA run '+run;
const evidence={scope:'Wisata isolated unpaid hold/replay/ownership/release; no confirmation or payment',candidate:SHA,checks:[],restored:false};
const qa=randomBytes(36).toString('base64url'),qaB=randomBytes(36).toString('base64url');
const digest=createHash('sha256').update(qa).digest('hex'),digestB=createHash('sha256').update(qaB).digest('hex');
const idem=randomUUID().replaceAll('-','');
const key=()=>randomUUID().replaceAll('-','');
let holdBody=null,holdId=null,holdAttempted=false,stockBefore=null;
const q='/api/v1/interop/offers?startDate=2026-12-20&entityType=tourist_attraction&quantity=1&limit=100';
const check=(label,ok)=>{evidence.checks.push({label,pass:!!ok});assert.ok(ok,label);};
const expires=String(Math.floor(Date.now()/1000)+1800);
let started=false,created=null,deployAttempt=false;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,method='GET',body){
 const r=await fetch('https://api.vercel.com'+path+(path.includes('?')?'&':'?')+'teamId='+TEAM,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Vercel '+method+' HTTP '+r.status);
 if(r.status===204)return {};
 const raw=await r.text();return raw?JSON.parse(raw):{};
}
const envs=async()=>{const j=await api('/v9/projects/'+PID+'/env?decrypt=false');assert.ok(Array.isArray(j.envs));return j.envs;};
const dep=async(id)=>api('/v13/deployments/'+encodeURIComponent(id));
const did=d=>d.id??d.uid;
async function probe(path,key){
 const r=await fetch(W+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(45000),cache:'no-store',headers:{Accept:'application/json','Cache-Control':'no-cache, no-store',Pragma:'no-cache',Connection:'close',...(key?{Authorization:'Bearer '+key}:{})}});
 let body=null;try{body=await r.json()}catch{};return {status:r.status,body};
}
async function request(path,tok,method,body,idem){
 const allowed=path==='/api/v1/interop/holds'||/^\/api\/v1\/interop\/holds\/WJ-[A-Z0-9]{8}\/release$/.test(path)
  ||path==='/api/v1/interop/holds/WJ-00000000/confirm'||path==='/api/v1/interop/holds/WJ-00000000/cancel';
 assert.ok(method==='POST'&&allowed);
 const r=await fetch(W+path,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(45000),headers:{Accept:'application/json',Connection:'close','Cache-Control':'no-store',Authorization:'Bearer '+tok,'Idempotency-Key':idem,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,body:data};
}
async function createWithReplay(){
 // A retry uses exactly the same immutable body and idempotency key.
 for(let i=0;i<3;i++){
  try{const r=await request('/api/v1/interop/holds',qa,'POST',holdBody,idem);if(r.status!==503&&r.status!==504)return r;}catch(e){if(e.name!=='TimeoutError'&&e.name!=='TypeError')throw e;}
  if(i<2)await sleep(6500);
 }
 throw Error('Hold response unavailable; reconciliation required');
}
async function release(id){
 assert.match(id,/^WJ-[A-Z0-9]{8}$/);const k=key();
 for(let i=0;i<3;i++){
  try{const r=await request('/api/v1/interop/holds/'+id+'/release',qa,'POST',undefined,k);if(r.status===200&&r.body?.reservationState==='cancelled')return r;}catch(e){if(e.name!=='TimeoutError'&&e.name!=='TypeError')throw e;}
  if(i<2)await sleep(6500);
 }
 throw Error('Hold release not verified');
}
async function remaining(){
 const r=await probe(q,qa);assert.equal(r.status,200);assert.ok(Array.isArray(r.body?.offers));return r.body.offers.find(x=>x.resourceId==='1')?.remaining??0;
}
async function ready(){
 for(let i=0;i<7;i++){
  try{const r=await probe('/api/v1/readiness');if(r.status===200&&r.body?.ready===true&&r.body?.durableStorage===true&&r.body?.simulation===true)return;}catch{}
  if(i<6)await sleep(10000);
 }
 throw Error('Dedicated staging readiness failed');
}
async function waitAlias(id){
 for(let i=0;i<20;i++){if(did(await dep(HOST))===id)return;await sleep(3000);}
 throw Error('Expected staging alias did not resolve');
}
const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev'};
try{
 const [p,old,env]=await Promise.all([api('/v9/projects/'+PID),dep(HOST),envs()]);
 assert.equal(p.id,PID);assert.equal(p.name,NAME);assert.equal(p.accountId,TEAM);
 assert.equal(did(old),OLD);assert.equal(old.name,NAME);assert.equal(old.readyState,'READY');assert.equal(old.meta?.githubCommitSha,OLD_SHA);
 const target=env.filter(x=>x.target?.includes('production'));
 const plain=Object.fromEntries(target.filter(x=>x.type==='plain').map(x=>[x.key,x.value]));
 for(const [k,v] of Object.entries(required))assert.equal(plain[k],v,'Unsafe setting '+k);
 assert.ok(['PARTNER_KEYS','WISATA_STAGING_HOTEL_PARTNER_TOKEN','WISATA_STAGING_TRANSPORT_PARTNER_TOKEN','ADDON_TRANSPORT_TOKEN','ADDON_HOTEL_TOKEN'].every(k=>target.some(x=>x.key===k)),'Existing pairing metadata missing');
 assert.ok(!env.some(x=>qaKeys.includes(x.key)||x.key.startsWith('WISATA_STAGING_READONLY_QA_')),'Prior QA env exists; stop');
 evidence.preflight='PASS';
 await ready();assert.equal((await probe('/api/v1/interop/capabilities',qa)).status,401);
 started=true;
 await api('/v10/projects/'+PID+'/env','POST',[{key:HASH,value:digest,type:'plain',target:['production'],comment:marker},{key:HASHB,value:digestB,type:'plain',target:['production'],comment:marker},{key:EXP,value:expires,type:'plain',target:['production'],comment:marker}]);
 const installed=(await envs()).filter(x=>qaKeys.includes(x.key));
 assert.equal(installed.length,3);assert.ok(installed.every(x=>x.comment===marker&&x.target?.length===1&&x.target[0]==='production'));
 assert.equal(did(await dep(HOST)),OLD);
 deployAttempt=true;
 const newDep=await api('/v13/deployments?forceNew=1','POST',{name:NAME,project:PID,target:'production',autoAssignCustomDomains:false,gitSource:{type:'github',repoId:REPO,ref:'feat/pm-dual-contract',sha:SHA}});
 created=did(newDep);assert.match(created,/^dpl_/);evidence.qaDeployment=created;
 let d;
 for(let i=0;i<60;i++){
  d=await dep(created);
  if(['READY','ERROR','CANCELED'].includes(d.readyState))break;
  await sleep(5000);
 }
 assert.equal(d.readyState,'READY');assert.equal(d.name,NAME);assert.equal(d.target,'production');assert.equal(d.meta?.githubCommitSha,SHA);
 evidence.deploymentRegions=d.regions??[];
 assert.ok(evidence.deploymentRegions.includes('sin1'),'Candidate must run in Singapore');
 const current=did(await dep(HOST));assert.ok([OLD,created].includes(current),'Unrelated staging deployment changed; stop');
 if(current===OLD)await api('/v2/deployments/'+created+'/aliases','POST',{alias:HOST});
 await waitAlias(created);
 // Management-plane alias assignment is not proof that the serving edge switched.
 // The new candidate alone knows the freshly generated QA digest. Wait for
 // three consecutive authenticated, durable responses before the checker.
 evidence.ingress=[];
 let consecutive=0;
 const convergenceDeadline=Date.now()+7*60*1000;
 for(let i=1;i<=20&&consecutive<3&&Date.now()<convergenceDeadline;i++){
  assert.equal(did(await dep(HOST)),created,'Unexpected alias during convergence');
  let r;
  const startedAt=Date.now();
  try{r=await probe('/api/v1/interop/capabilities',qa);}catch(e){if(e.name!=='TimeoutError')throw e;}
  const valid=r?.status===200&&r.body?.provider==='wisata'&&r.body?.durableStorage===true&&r.body?.bookingEvents!==true;
  const allowed=!r||r.status===401||(r.status===503&&r.body?.code==='INTEROP_NOT_CONFIGURED'&&r.body?.message==='Staging database unavailable.')||(r.status===200&&r.body?.provider==='wisata'&&r.body?.durableStorage===false);
  evidence.ingress.push({attempt:i,status:r?.status??null,durable:r?.body?.durableStorage===true,elapsedMs:Date.now()-startedAt});
  console.log(JSON.stringify({ingress:evidence.ingress.at(-1)}));
  assert.ok(valid||allowed,'Unexpected response during candidate convergence');
  consecutive=valid?consecutive+1:0;
  if(consecutive<3)await sleep(r?.status===200&&!valid?65000:r?.status===503||!r?35000:5000);
 }
 assert.equal(consecutive,3,'Serving edge did not converge on authenticated durable candidate');
 assert.equal((await probe('/api/v1/interop/capabilities')).status,401,'Anonymous request unexpectedly authorized');
 await ready();
 // Readiness is per request/instance; a separate cold instance can still be
 // initializing Turso. Retry only the explicit staging initialization 503,
 // respecting the application's 30-second cooldown. Other errors fail closed.
 evidence.warmup=[];
 async function warm(path,label){
  for(let attempt=1;attempt<=5;attempt++){
   assert.equal(did(await dep(HOST)),created,'Staging alias changed during warmup');
   let result;
   try{result=await probe(path,qa);}catch(e){
    if(e.name!=='TimeoutError')throw e;
    evidence.warmup.push({label,attempt,timeout:true});
    console.log(JSON.stringify(evidence.warmup.at(-1)));
    if(attempt===5)throw e;
    await sleep(35000);continue;
   }
   const transient=result.status===503&&result.body?.code==='INTEROP_NOT_CONFIGURED'&&result.body?.message==='Staging database unavailable.';
   const notDurable=label==='capabilities'&&result.status===200&&result.body?.provider==='wisata'&&result.body?.durableStorage===false;
   evidence.warmup.push({label,attempt,status:result.status,transient,notDurable});
   console.log(JSON.stringify(evidence.warmup.at(-1)));
   if(result.status===200&&!notDurable)return result;
   assert.ok(transient||notDurable,'Unexpected '+label+' HTTP '+result.status);
   if(attempt<5)await sleep(notDurable?65000:35000);
  }
  throw Error('Turso initialization remains unavailable: '+label);
 }
 const cap=await warm('/api/v1/interop/capabilities','capabilities');
 assert.equal(cap.body?.provider,'wisata');assert.equal(cap.body?.durableStorage,true);assert.notEqual(cap.body?.bookingEvents,true);
 const offers=await warm('/api/v1/interop/offers?startDate=2026-12-20&endDate=2026-12-22&entityType=tourist_attraction&quantity=1&limit=20','offers');
 assert.ok(Array.isArray(offers.body?.offers)&&offers.body.offers.length>0,'No staging QA offers');
 const second=await probe('/api/v1/interop/capabilities',qaB);
 check('second isolated QA identity',second.status===200&&second.body?.durableStorage===true);
 check('cancellation disabled',cap.body?.cancelSupported!==true);
 const fresh=await warm(q,'fresh-fixture'),o=fresh.body?.offers?.find(x=>x.resourceId==='1');
 check('fresh simulated fixture available',fresh.status===200&&o?.simulation===true&&o.available===true&&Number.isSafeInteger(o.remaining)&&o.remaining>=2&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);
 stockBefore=o.remaining;
 holdBody={offerId:o.offerId,externalRef:'QA-'+digest.slice(0,24),quantity:1,consent:true,customer:{name:'Dummy QA',email:'qa-dummy@example.test',phone:'081234567890'}};
 holdAttempted=true;
 const h=await createWithReplay();
 holdId=h.body?.holdId;
 check('hold created unpaid',[201,200].includes(h.status)&&/^WJ-[A-Z0-9]{8}$/.test(holdId??'')&&h.body?.reservationState==='awaiting_payment'&&h.body?.paymentState==='unpaid'&&h.body?.totalPrice===o.totalPrice&&h.body?.externalRef===holdBody.externalRef);
 const route='/api/v1/interop/holds/'+holdId;
 const replay=await request('/api/v1/interop/holds',qa,'POST',holdBody,idem);
 check('idempotent replay',replay.status===200&&replay.body?.holdId===holdId);
 const conflict=await request('/api/v1/interop/holds',qa,'POST',{...holdBody,notes:'different'},idem);
 check('conflicting replay rejected',conflict.status===409&&conflict.body?.code==='IDEMPOTENCY_CONFLICT');
 check('other QA identity cannot read hold',(await probe(route,qaB)).status===404);
 const owner=await probe(route,qa);check('owner reads unpaid hold',owner.status===200&&owner.body?.holdId===holdId&&owner.body?.reservationState==='awaiting_payment');
 // Negative auth probes with no payment/confirmation payload are restricted to a
 // nonexistent hold ID; the QA principal must never authorize these routes.
 check('confirmation not authorized',(await request('/api/v1/interop/holds/WJ-00000000/confirm',qa,'POST',undefined,key())).status===401);
 check('cancellation not authorized',(await request('/api/v1/interop/holds/WJ-00000000/cancel',qa,'POST',undefined,key())).status===401);
 check('stock reserved exactly one',await remaining()===stockBefore-1);
 const rel=await release(holdId);check('release cancelled',rel.body?.paymentState==='unpaid'&&!rel.body?.payment&&!rel.body?.voucher);
 const again=await release(holdId);check('release replay',again.status===200&&again.body?.holdId===holdId);
 check('stock restored',await remaining()===stockBefore);
 evidence.cleaned=true;
 evidence.result='PASS';
}catch(e){
 evidence.executionFailure={type:e.name??'Error',code:e.code??null,stage:e.stack?.match(/pm030-wisata-readonly\.mjs:(\d+):\d+/)?.[1]??null};
 console.log(JSON.stringify({executionFailure:evidence.executionFailure}));
 throw e;
}finally{
 let cleanupError;
 try{
  if(holdAttempted&&!evidence.cleaned){
   if(!holdId){
    const recovered=await createWithReplay();
    assert.ok([200,201].includes(recovered.status),'Ambiguous hold; wait for expiry and review');
    holdId=recovered.body?.holdId;
   }
   await release(holdId);
   assert.equal(await remaining(),stockBefore,'Stock not restored');
   evidence.cleaned=true;
  }
 }catch(e){cleanupError=e;}
 try{
  if(deployAttempt){
   const current=await dep(HOST);
   if(did(current)!==OLD){
    assert.ok(created?did(current)===created:current.meta?.githubCommitSha===SHA,'Unrelated staging deployment; manual review required');
    await api('/v9/projects/'+PID+'/rollback/'+OLD,'POST',{});
    await waitAlias(OLD);
   }
  }
 }catch(e){cleanupError??=e;}
 try{
  if(started){
   const found=(await envs()).filter(x=>qaKeys.includes(x.key));
   assert.ok(found.every(x=>x.comment===marker),'Unrelated QA env; stop');
   for(const x of found)await api('/v9/projects/'+PID+'/env/'+encodeURIComponent(x.id),'DELETE');
   assert.ok(!(await envs()).some(x=>qaKeys.includes(x.key)));
   assert.equal(did(await dep(HOST)),OLD);
   // The management alias may resolve before all serving edges converge.
   // Require three consecutive actual rejections, not just metadata.
   evidence.rollbackProbes=[];
   let rejected=0;
   for(let i=0;i<24&&rejected<3;i++){
     assert.equal(did(await dep(HOST)),OLD,'Unexpected deployment during rollback');
     let status=null;
     try{status=(await probe('/api/v1/interop/capabilities',qa)).status;}catch(e){if(e.name!=='TimeoutError')throw e;}
     evidence.rollbackProbes.push(status);
     rejected=status===401?rejected+1:0;
     if(rejected<3)await sleep(5000);
   }
   assert.equal(rejected,3,'QA rejection not consistently verified after rollback');
   assert.equal((await probe('/api/v1/interop/capabilities',qaB)).status,401);
   await ready();
   evidence.restored=true;
  }
 }catch(e){cleanupError??=e;}
 writeFileSync('pm030-wisata-hold-release.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 if(cleanupError)throw cleanupError;
}
