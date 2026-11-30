// Approved staging-only unpaid hold/release; no confirm or cancel, no existing credentials.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const W='https://jogjawisata-interop-staging.vercel.app';
const expected='2c830c2e-d101-43a7-b70e-4780677e534d';
const candidate='151074b1c20a108dc64e42efc8cffe656ebdc832';
const binding='INTEROP_CHECKER_A_TOKEN',bindingB='INTEROP_CHECKER_B_TOKEN';
const run=process.env.RUN_ID;assert.ok(/^\d+$/.test(run??''));
const reference='PM030-'+run+'-'+randomBytes(6).toString('hex');
const requiredFlags={BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',INTEROP_LOG_ENABLED:'false',INTEROP_SIMULATED_PAYMENT_ENABLED:'false',INTEROP_CROSS_TEST_APPROVED:'false',INTEROP_LOCAL_FIXTURE_ONLY:'false',INTEROP_STAGING_CHECKER_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',WISATA_DIRECT_BOOKING_ENABLED:'false',RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',RENTAL_ORIGIN_CANCEL_ENABLED:'false',RENTAL_ORIGIN_RECOVERY_ENABLED:'false',RENTAL_ORIGIN_REVIEW_RETRY_ENABLED:'false',HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W};

const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,api=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&api);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare operation HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
const base='/workers/scripts/'+T;
async function active(){
 const h=await cf(base+'/deployments');
 const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100);return v[0].version_id;
}
let id,installed=false,attemptedGate=false,secretNames=[],before;
const evidence={scope:'Trans 30-way hold race on exactly one available unit; no payment',candidate,checks:[],restored:false};
const token=randomBytes(36).toString('base64url'),tokenB=randomBytes(36).toString('base64url');
const key=()=>randomUUID().replaceAll('-','');
const check=(label,ok)=>{evidence.checks.push({label,pass:!!ok});assert.ok(ok,label);};
async function inspect(gate){
 const b=(await cf(base+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===id));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='HOTEL_SERVICE'&&x.service===S));
 for(const [k,v] of Object.entries({...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate}))assert.ok(b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v),'Unexpected binding '+k);
 assert.ok(!b.some(x=>x.type==='plain_text'&&/(?:_URL|_ORIGIN)$/.test(x.name)&&!(x.name in requiredFlags)&&x.text));
 return b;
}
async function counts(){
 const o={};
 for(const table of ['rental_bookings','rental_booking_options','interop_simulated_payments']){
  const r=await cf('/d1/database/'+id+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});assert.ok(r[0].success&&Number.isSafeInteger(r[0].results[0].n));o[table]=r[0].results[0].n;
 }
 return o;
}
async function deploy(gate){
 const cfg={name:T,main:'build/worker/shim.mjs',compatibility_date:'2026-11-01',workers_dev:true,d1_databases:[{binding:'DB',database_name:T+'-demo-db',database_id:id}],services:[{binding:'HOTEL_SERVICE',service:S}],vars:{...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate}};
 writeFileSync('transport/wrangler.pm030-hold-release.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve('transport/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-hold-release.jsonc','--keep-vars','--message','PM030 unpaid hold release '+gate+' '+candidate],{cwd:'transport',env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed');
 const v=await active(),m=await cf(base+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],'PM030 unpaid hold release '+gate+' '+candidate);
 await inspect(gate);return v;
}
async function probe(tok){
 const r=await fetch(origin(T)+'/api/v1/interop/capabilities',{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+tok,'Cache-Control':'no-store',Connection:'close'}});
 return r.status;
}
async function request(path,tok,method='GET',body,idem){
 assert.ok(method==='GET'&&/^\/(capabilities|offers\?|holds\/IH-[a-f0-9]+$)/.test(path)||method==='POST'&&(path==='/holds'||/^\/holds\/IH-[a-f0-9]+\/release$/.test(path)));
 const r=await fetch(origin(T)+'/api/v1/interop'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+tok,'Cache-Control':'no-store',...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function owned(prefix=reference+'-'){
 const r=await cf('/d1/database/'+id+'/query','POST',{sql:"SELECT hold_id,state,customer_name IS NULL AND customer_phone IS NULL AS scrubbed FROM interop_holds WHERE partner_id=? AND external_ref LIKE ?",params:['checker_a',prefix+'%']});
 assert.ok(r[0]?.success);return r[0].results;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function converge(){
 // Verify the same level of concurrency as the actual mutation test.
 evidence.authBatches=[];
 let stable=0;
 for(let i=0;i<10&&stable<3;i++){
  const r=await Promise.allSettled(Array.from({length:30},(_,n)=>probe(n%2?tokenB:token)));
  const statuses=r.map(x=>x.status==='fulfilled'?x.value:'network_error');
  evidence.authBatches.push({attempt:i+1,ok:statuses.filter(x=>x===200).length,unauthorized:statuses.filter(x=>x===401).length,other:statuses.filter(x=>x!==200&&x!==401).length});
  stable=statuses.every(x=>x===200)?stable+1:0;
  if(stable<3)await sleep(5000);
 }
 assert.equal(stable,3,'QA authentication not converged for parallel requests');
}
async function releaseVerified(row){
 assert.match(row.hold_id,/^IH-[a-f0-9]+$/);
 assert.ok(['awaiting_payment','expired','cancelled'].includes(row.state),'Unexpected QA state; no paid mutation');
 if(['expired','cancelled'].includes(row.state)&&row.scrubbed===1)return;
 const k=key();
 for(let i=0;i<8;i++){
  let r;
  try{r=await request('/holds/'+row.hold_id+'/release',token,'POST',undefined,k);}
  catch(e){if(e.name!=='TimeoutError'&&e.name!=='TypeError')throw e;}
  if(r?.status===200&&['cancelled','expired'].includes(r.data?.reservationState))return;
  if(r)assert.ok([401,429,502,503,504].includes(r.status),'Unexpected release HTTP '+r.status);
  await sleep(5000);
 }
 throw Error('QA release not verified after bounded retries');
}
async function recoverPrevious(){
 const prefix='PM030-46444615793-';
 const rows=await owned(prefix);
 assert.equal(rows.length,1,'Previous race must contain exactly one owned QA hold');
 for(const row of rows)await releaseVerified(row);
 const after=await owned(prefix);
 assert.equal(after.length,1);
 assert.ok(after.every(x=>['cancelled','expired'].includes(x.state)&&x.scrubbed===1),'Previous QA hold cleanup incomplete');
 evidence.previousRecovered=true;
}
try{
 const matches=(await cf('/d1/database?name='+T+'-demo-db')).filter(x=>x.name===T+'-demo-db');
 assert.ok(matches.length===1&&!deny.has(matches[0].uuid));id=matches[0].uuid;
 assert.equal(await active(),expected,'Active staging version changed');
 const b=await inspect('false');
 secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 assert.ok(!b.some(x=>['INTEROP_CHECKER_A_TOKEN','INTEROP_CHECKER_B_TOKEN'].includes(x.name)),'Previous QA credential present; stop');
 assert.ok(['INTEROP_STAGING_WISATA_PARTNER_TOKEN','WISATA_INTEROP_TOKEN','HOTEL_INTEROP_TOKEN'].every(n=>secretNames.includes(n)));
 before=await counts();evidence.before=before;
 // Fresh dedicated token is unusable until the existing staging-only gate opens.
 installed=true;
 await cf(base+'/secrets','PUT',{name:binding,text:token,type:'secret_text'});
 await cf(base+'/secrets','PUT',{name:bindingB,text:tokenB,type:'secret_text'});
 assert.equal(await probe(token),401);assert.equal(await probe(tokenB),401);
 attemptedGate=true;
 evidence.temporaryVersion=await deploy('true');
 let status=0;
 for(let i=0;i<6;i++){status=await probe(token);if(status===200)break;await new Promise(r=>setTimeout(r,3000));}
 assert.equal(status,200);
 await converge();
 await recoverPrevious();
 assert.deepEqual(await counts(),before);
 check('prior failed run hold released and scrubbed',evidence.previousRecovered===true);
 check('second QA identity authorized',await probe(tokenB)===200);
 const q='/offers?startDate=2026-12-20&endDate=2026-12-21&entityType=vehicle_rental&quantity=1&type=mobil&withDriver=false&limit=100';
 const caps=await request('/capabilities',token);
 check('payment/cancel disabled',caps.status===200&&caps.data?.provider==='transport'&&caps.data?.durableStorage===true&&caps.data?.paymentSupported!==true&&caps.data?.cancelSupported!==true);
 const fresh=await request(q,token),o=fresh.data?.offers?.find(x=>['TOYOTA_ALPHARD','TOYOTA_VELLFIRE'].includes(x.resourceId)&&x.remaining===1);
 check('exactly one remaining simulated vehicle',fresh.status===200&&o?.simulation===true&&o.available===true&&o.remaining===1);
 evidence.fixture={resourceId:o.resourceId,remaining:o.remaining};
 const start=Date.now();
 const outcomes=await Promise.allSettled(Array.from({length:30},(_,i)=>request('/holds',token,'POST',{offerId:o.offerId,externalRef:reference+'-'+i,consent:true,customer:{name:'Dummy QA',phone:'081234567890',email:'qa-dummy@example.test'}},key())));
 evidence.race={attempts:30,elapsedMs:Date.now()-start,statuses:outcomes.map(r=>r.status==='fulfilled'?r.value.status:'network_error')};
 const successes=outcomes.filter(r=>r.status==='fulfilled'&&r.value.status===201&&r.value.data?.reservationState==='awaiting_payment');
 check('exactly one successful hold',successes.length===1);
 check('29 explicit not available responses',outcomes.filter(r=>r.status==='fulfilled'&&r.value.status===409&&r.value.data?.code==='NOT_AVAILABLE').length===29);
 const rows=await owned(),hid=successes[0].value.data.holdId;
 check('exactly one persisted hold',rows.length===1&&rows[0].hold_id===hid&&rows[0].state==='awaiting_payment');
 const during=await request(q,token);check('last vehicle no longer offered',during.status===200&&Array.isArray(during.data?.offers)&&!during.data.offers.some(x=>x.resourceId===o.resourceId));
 await releaseVerified(rows[0]);check('winning hold released',(await owned()).some(x=>x.hold_id===hid&&x.state==='cancelled'&&x.scrubbed===1));
 const after=await request(q,token);check('one unit restored',after.status===200&&after.data?.offers?.find(x=>x.resourceId===o.resourceId)?.remaining===1);
 const final=await owned();check('winning hold scrubbed',final.length===1&&final[0].state==='cancelled'&&final[0].scrubbed===1);
 check('no payment or booking rows created',JSON.stringify(await counts())===JSON.stringify(before));
 evidence.result='PASS';
}catch(e){evidence.executionFailure={type:e.name,message:e.message};throw e;}
finally{
 try{
  // Disable the QA gate and remove ONLY the newly created temporary credential.
  // Do not force rollback or touch any existing partner bindings.
  if(installed){
   let cleanupError;
   try{
    if(attemptedGate){
     for(const row of await owned())await releaseVerified(row);
     const left=await owned();assert.ok(left.every(x=>['cancelled','expired'].includes(x.state)&&x.scrubbed===1),'Fixture cleanup failed');
     if(before)assert.deepEqual(await counts(),before);evidence.cleaned=true;
    }
   }catch(e){cleanupError=e;evidence.cleanupFailure=e.message;}
   try{
    if(attemptedGate)evidence.closedVersion=await deploy('false');
   }catch(e){cleanupError??=e;}
   try{
    const b=(await cf(base+'/settings')).bindings;
    for(const k of [binding,bindingB])if(b.some(x=>x.name===k))await cf(base+'/secrets/'+k,'DELETE');
    const after=await inspect('false');
    assert.deepEqual(after.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),secretNames);
    let stable=0;evidence.closureBatches=[];
    for(let i=0;i<10&&stable<3;i++){
     const r=await Promise.allSettled(Array.from({length:30},(_,n)=>probe(n%2?tokenB:token)));
     const rejected=r.filter(x=>x.status==='fulfilled'&&x.value===401).length;
     evidence.closureBatches.push({attempt:i+1,rejected});stable=rejected===30?stable+1:0;if(stable<3)await sleep(5000);
    }
    assert.equal(stable,3,'QA revocation has not converged');
    evidence.finalVersion=await active();evidence.restored=true;
   }catch(e){cleanupError??=e;}
   if(cleanupError)throw cleanupError;
  }
 }finally{writeFileSync('pm030-trans-race.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
