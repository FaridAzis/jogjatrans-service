// Approved staging-only unpaid hold/release; no confirm or cancel, no existing credentials.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const W='https://jogjawisata-interop-staging.vercel.app';
const expected='47ef99c4-e2f7-4ae5-94dc-cee204ff6e48';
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
const evidence={scope:'Trans unpaid hold/replay/ownership/release only',candidate,checks:[],restored:false};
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
 const r=await fetch(origin(T)+'/api/v1/interop/capabilities',{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+tok}});
 return r.status;
}
async function request(path,tok,method='GET',body,idem){
 assert.ok(method==='GET'&&/^\/(capabilities|offers\?|holds\/IH-[a-f0-9]+$)/.test(path)||method==='POST'&&(path==='/holds'||/^\/holds\/IH-[a-f0-9]+\/release$/.test(path)));
 const r=await fetch(origin(T)+'/api/v1/interop'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+tok,...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function owned(){
 const r=await cf('/d1/database/'+id+'/query','POST',{sql:"SELECT hold_id,state,customer_name IS NULL AND customer_phone IS NULL AS scrubbed FROM interop_holds WHERE partner_id=? AND external_ref=?",params:['checker_a',reference]});
 assert.ok(r[0]?.success);return r[0].results;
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
 check('second QA identity authorized',await probe(tokenB)===200);
 const q='/offers?startDate=2026-12-20&endDate=2026-12-21&entityType=vehicle_rental&quantity=1&type=mobil&withDriver=false&limit=100';
 const caps=await request('/capabilities',token);
 check('payment/cancel disabled',caps.status===200&&caps.data?.provider==='transport'&&caps.data?.durableStorage===true&&caps.data?.paymentSupported!==true&&caps.data?.cancelSupported!==true);
 const fresh=await request(q,token),o=fresh.data?.offers?.find(x=>x.resourceId==='TOYOTA_ALPHARD');
 check('fresh staging vehicle available',fresh.status===200&&o?.simulation===true&&o.available===true&&Number.isSafeInteger(o.remaining)&&o.remaining>=1&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);
 const body={offerId:o.offerId,externalRef:reference,consent:true,customer:{name:'Dummy QA',phone:'081234567890',email:'qa-dummy@example.test'}};
 const idem=key(),hold=await request('/holds',token,'POST',body,idem),hid=hold.data?.holdId;
 check('hold created unpaid',hold.status===201&&/^IH-[a-f0-9]+$/.test(hid??'')&&hold.data?.reservationState==='awaiting_payment'&&hold.data?.paymentState==='unpaid'&&hold.data?.totalPrice===o.totalPrice&&hold.data?.externalRef===reference);
 const route='/holds/'+hid;
 const replay=await request('/holds',token,'POST',body,idem);check('idempotent replay',replay.status===200&&replay.data?.holdId===hid);
 const conflict=await request('/holds',token,'POST',{...body,notes:'different'},idem);check('conflict rejected',conflict.status===409&&conflict.data?.code==='IDEMPOTENCY_CONFLICT');
 check('different identity cannot read hold',(await request(route,tokenB)).status===404);
 const owner=await request(route,token);check('owner reads hold',owner.status===200&&owner.data?.holdId===hid&&owner.data?.reservationState==='awaiting_payment');
 async function remaining(){const r=await request(q,token);assert.equal(r.status,200);assert.ok(Array.isArray(r.data?.offers));return r.data.offers.find(x=>x.resourceId===o.resourceId)?.remaining??0;}
 check('stock reserved exactly one',await remaining()===o.remaining-1);
 const released=await request(route+'/release',token,'POST',undefined,key());check('release cancelled',released.status===200&&released.data?.reservationState==='cancelled');
 const again=await request(route+'/release',token,'POST',undefined,key());check('release replay',again.status===200&&again.data?.reservationState==='cancelled');
 check('stock restored',await remaining()===o.remaining);
 const rows=await owned();check('exact cancelled scrubbed QA hold',rows.length===1&&rows[0].hold_id===hid&&rows[0].state==='cancelled'&&rows[0].scrubbed===1);
 check('no rental booking or payment rows created',JSON.stringify(await counts())===JSON.stringify(before));
 evidence.result='PASS';
}finally{
 try{
  // Disable the QA gate and remove ONLY the newly created temporary credential.
  // Do not force rollback or touch any existing partner bindings.
  if(installed){
   let cleanupError;
   try{
    if(attemptedGate){
     for(const row of await owned())if(row.state==='awaiting_payment')await request('/holds/'+row.hold_id+'/release',token,'POST',undefined,key());
     const left=await owned();assert.ok(left.every(x=>['cancelled','expired'].includes(x.state)&&x.scrubbed===1),'Fixture cleanup failed');
     if(before)assert.deepEqual(await counts(),before);evidence.cleaned=true;
    }
   }catch(e){cleanupError=e;}
   try{
    if(attemptedGate)evidence.closedVersion=await deploy('false');
   }catch(e){cleanupError=e;}
   try{
    const b=(await cf(base+'/settings')).bindings;
    for(const k of [binding,bindingB])if(b.some(x=>x.name===k))await cf(base+'/secrets/'+k,'DELETE');
    const after=await inspect('false');
    assert.deepEqual(after.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),secretNames);
    assert.equal(await probe(token),401);assert.equal(await probe(tokenB),401);
    evidence.finalVersion=await active();evidence.restored=true;
   }catch(e){cleanupError??=e;}
   if(cleanupError)throw cleanupError;
  }
 }finally{writeFileSync('pm030-trans-hold-release.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
