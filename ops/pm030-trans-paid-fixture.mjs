// Staging checker-only synthetic paid refund proof; no actual business policy activation.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const W='https://jogjawisata-interop-staging.vercel.app';
const expected='2470e7f9-929d-4b81-8be7-00cc267f52a8';
const candidate='151074b1c20a108dc64e42efc8cffe656ebdc832',fixtureSha='2c13b92115f6990067d3d1b51bccc183699a336b';
const binding='INTEROP_CHECKER_A_TOKEN',bindingB='INTEROP_CHECKER_B_TOKEN';
const run=process.env.RUN_ID;assert.ok(/^\d+$/.test(run??''));
const reference='PM030-PAY-'+run+'-'+randomBytes(6).toString('hex');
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
let id,installed=false,attemptedGate=false,secretNames=[],before,fixture;
const cases=new Map();
const evidence={scope:'Trans HTTPS synthetic checker-only 50% refund fixture and legacy unpaid; not actual business refund policy',candidate,fixtureSha,syntheticRefundPercent:50,actualPolicyApproved:false,checks:[],restored:false};
const token=randomBytes(36).toString('base64url'),tokenB=randomBytes(36).toString('base64url');
const key=()=>randomUUID().replaceAll('-','');
const check=(label,ok)=>{evidence.checks.push({label,pass:!!ok});assert.ok(ok,label);};
async function inspect(gate){
 const b=(await cf(base+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===id));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='HOTEL_SERVICE'&&x.service===S));
 for(const [k,v] of Object.entries({...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate}))assert.ok(b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v),'Unexpected binding '+k);
 assert.ok(!b.some(x=>x.type==='plain_text'&&/(?:_URL|_ORIGIN)$/.test(x.name)&&!(x.name in requiredFlags)&&x.text));
 const f=b.find(x=>x.name==='INTEROP_STAGING_PAID_FIXTURE_ENABLED'&&x.type==='plain_text');assert.equal(f?.text??'false',gate);
 assert.ok(!b.some(x=>x.name==='INTEROP_CANCEL_REFUND_PERCENT'&&/^(?:100|[0-9]{1,2})$/.test(x.text??'')),'Unexpected configured business policy; stop');
 return b;
}
async function counts(){
 const o={};
 for(const table of ['rental_bookings','rental_booking_options','interop_simulated_payments','interop_cancellations']){
  const r=await cf('/d1/database/'+id+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});assert.ok(r[0].success&&Number.isSafeInteger(r[0].results[0].n));o[table]=r[0].results[0].n;
 }
 return o;
}
async function deploy(gate){
 const cfg={name:T,main:'build/worker/shim.mjs',compatibility_date:'2026-11-01',workers_dev:true,d1_databases:[{binding:'DB',database_name:T+'-demo-db',database_id:id}],services:[{binding:'HOTEL_SERVICE',service:S}],vars:{...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate,INTEROP_STAGING_PAID_FIXTURE_ENABLED:gate}};
 const folder=gate==='true'?'trans-fixture':'transport',sha=gate==='true'?fixtureSha:candidate;
 writeFileSync(folder+'/wrangler.pm030-hold-release.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve(folder+'/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-hold-release.jsonc','--keep-vars','--message','PM030 checker-only paid fixture '+gate+' '+sha],{cwd:folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed');
 const v=await active(),m=await cf(base+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],'PM030 checker-only paid fixture '+gate+' '+sha);
 await inspect(gate);return v;
}
async function probe(tok){
 const r=await fetch(origin(T)+'/api/v1/interop/capabilities',{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+tok,'Cache-Control':'no-store',Connection:'close'}});
 return r.status;
}
async function request(path,tok,method='GET',body,idem){
 assert.ok(method==='GET'&&/^\/(capabilities|offers\?|holds\/IH-[a-f0-9]+$)/.test(path)||method==='POST'&&(path==='/holds'||/^\/holds\/IH-[a-f0-9]+\/(?:release|confirm|cancel)$/.test(path)));
 const r=await fetch(origin(T)+'/api/v1/interop'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+tok,'Cache-Control':'no-store',...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function owned(prefix=reference+'-'){
 const r=await cf('/d1/database/'+id+'/query','POST',{sql:"SELECT hold_id,external_ref,state,customer_name IS NULL AND customer_phone IS NULL AS scrubbed FROM interop_holds WHERE partner_id=? AND external_ref LIKE ?",params:['checker_a',prefix+'%']});
 assert.ok(r[0]?.success);return r[0].results;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function converge(){
 // Verify the same level of concurrency as the actual mutation test.
 evidence.authBatches=[];
 let stable=0;
 for(let i=0;i<10&&stable<3;i++){
  const r=await Promise.allSettled(Array.from({length:6},(_,n)=>probe(n%2?tokenB:token)));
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
async function query(sql,params=[]){
 assert.ok(id&&!deny.has(id));const r=await cf('/d1/database/'+id+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;
}

async function cleanup(){
 for(const row of await owned()){
  assert.ok(cases.has(row.external_ref),'Unexpected synthetic hold');
  const item=cases.get(row.external_ref);
  if(row.state==='reserved'){
   const r=await request('/holds/'+row.hold_id+'/cancel',token,'POST',item.cancelBody,item.cancelKey);
   assert.equal(r.status,200,'Scoped synthetic cancellation failed');assert.equal(r.data.reservationState,'cancelled');
  }else await releaseVerified(row);
 }
 assert.ok((await owned()).every(r=>['cancelled','expired'].includes(r.state)&&r.scrubbed===1));
}
async function runCase(label,paid,offset){
 const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const q='/offers?startDate='+day(offset)+'&endDate='+day(offset+1)+'&entityType=vehicle_rental&quantity=1&type=mobil&withDriver=false&limit=100';
 const available=await request(q,token),offer=available.data?.offers?.find(x=>x.simulation===true&&x.available===true&&x.remaining>=1&&x.totalPrice>0);
 assert.equal(available.status,200);assert.ok(offer,'No approved simulated fixture');
 const ext=reference+'-'+label, item={cancelKey:key(),cancelBody:{reason:'customer_request',refund:{method:'simulated',reference:'REF-'+key()}}};cases.set(ext,item);
 const h=await request('/holds',token,'POST',{offerId:offer.offerId,externalRef:ext,quantity:1,consent:true,customer:{name:'Dummy QA',phone:'081234567890',email:'qa-dummy@example.test'}},key());
 assert.equal(h.status,201);assert.match(h.data?.holdId,/^IH-[a-f0-9]+$/);
 const path='/holds/'+h.data.holdId, idem=key(), pay=paid?{payment:{method:'simulated',reference:'PAY-'+key(),amount:h.data.totalPrice}}:undefined;
 if(paid){const wrong=await request(path+'/confirm',token,'POST',{payment:{...pay.payment,amount:pay.payment.amount+1}},key());check('wrong amount rejected',wrong.status===400&&wrong.data?.code==='INVALID_PAYMENT');}
 const confirmed=await request(path+'/confirm',token,'POST',pay,idem);check(label+' confirmed',confirmed.status===200&&confirmed.data?.reservationState==='reserved'&&confirmed.data?.paymentState===(paid?'paid':'unpaid'));
 if(paid)check('exact receipt',confirmed.data.payment?.reference===pay.payment.reference&&confirmed.data.payment?.amount===h.data.totalPrice);
 const replay=await request(path+'/confirm',token,'POST',pay,idem);check(label+' confirm replay',replay.status===200&&replay.data?.holdId===h.data.holdId&&JSON.stringify(replay.data?.payment)===JSON.stringify(confirmed.data?.payment));
 check(label+' cross-partner isolation',(await request(path+'/cancel',tokenB,'POST',item.cancelBody,key())).status===404);
 const expected={reservationState:'cancelled',paymentState:paid?'partially_refunded':'unpaid',refundAmount:paid?Math.floor(h.data.totalPrice/2):0};
 const cancel=()=>request(path+'/cancel',token,'POST',item.cancelBody,item.cancelKey);
 const r=await cancel();check(label+' scoped cancellation/refund',r.status===200&&Object.entries(expected).every(([k,v])=>r.data?.[k]===v));
 const again=await cancel();check(label+' cancel replay',again.status===200&&Object.entries(expected).every(([k,v])=>again.data?.[k]===v));
 const get=await request(path,token);check(label+' GET refund reconciliation',get.status===200&&Object.entries(expected).every(([k,v])=>get.data?.[k]===v));
 const journal=await query('SELECT refund_amount FROM interop_cancellations WHERE hold_id=?',[h.data.holdId]);check(label+' one cancellation journal',journal.length===1&&journal[0].refund_amount===expected.refundAmount);
 const receipts=await query('SELECT reference,amount FROM interop_simulated_payments WHERE hold_id=?',[h.data.holdId]);check(label+' exact receipt persistence',paid?receipts.length===1&&receipts[0].reference===pay.payment.reference&&receipts[0].amount===h.data.totalPrice:receipts.length===0);
 const booking=await query('SELECT b.status FROM rental_bookings b JOIN interop_holds h ON h.booking_id=b.booking_id WHERE h.hold_id=?',[h.data.holdId]);check(label+' terminal booking',booking.length===1&&booking[0].status==='cancelled');
 const fresh=await request(q,token);check(label+' stock restored',fresh.status===200&&fresh.data?.offers?.find(x=>x.resourceId===offer.resourceId)?.remaining===offer.remaining);
}
try{
 const recovery=JSON.parse(readFileSync('verified-recovery/pm030-stay-event-diagnostic.json','utf8'));
 assert.equal(recovery.result,'PASS');assert.equal(recovery.restored,true);
 const list=(await cf('/d1/database?name='+T+'-demo-db')).filter(x=>x.name===T+'-demo-db');
 assert.ok(list.length===1&&!deny.has(list[0].uuid));id=list[0].uuid;
 assert.equal(await active(),expected,'Active staging version changed');
 const b=await inspect('false');secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 assert.ok(!b.some(x=>[binding,bindingB].includes(x.name)),'Old QA credential exists');
 before=await counts();evidence.before=before;
 assert.equal((await owned()).length,0);
 installed=true;
 await cf(base+'/secrets','PUT',{name:binding,text:token,type:'secret_text'});
 await cf(base+'/secrets','PUT',{name:bindingB,text:tokenB,type:'secret_text'});
 assert.equal(await probe(token),401);assert.equal(await probe(tokenB),401);
 attemptedGate=true;evidence.temporaryVersion=await deploy('true');await converge();
 const caps=await request('/capabilities',token);check('checker-only synthetic paid and cancel advertised',caps.status===200&&caps.data?.paymentSupported===true&&caps.data?.cancelSupported===true&&caps.data?.durableStorage===true);
 await runCase('paid',true,10);await runCase('legacy',false,13);
 await cleanup();evidence.cleaned=true;
 const after=await counts();
 check('only two scoped synthetic audit bookings, one receipt and two cancel journals',after.rental_bookings===before.rental_bookings+2&&after.rental_booking_options===before.rental_booking_options+2&&after.interop_simulated_payments===before.interop_simulated_payments+1&&after.interop_cancellations===before.interop_cancellations+2);
 evidence.result='PASS_FIXTURE_ONLY';
}finally{
 try{
  let err;
  if(installed){
   try{if(attemptedGate){await cleanup();evidence.cleaned=true;}}catch(e){err=e;}
   try{if(attemptedGate)evidence.closedVersion=await deploy('false');}catch(e){err??=e;}
   try{
    const b=(await cf(base+'/settings')).bindings;
    for(const k of [binding,bindingB])if(b.some(x=>x.name===k))await cf(base+'/secrets/'+k,'DELETE');
    const closed=await inspect('false');assert.deepEqual(closed.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),secretNames);
    let stable=0;
    for(let i=0;i<12&&stable<3;i++){
      const statuses=await Promise.allSettled([probe(token),probe(tokenB)]);
      stable=statuses.every(x=>x.status==='fulfilled'&&x.value===401)?stable+1:0;
      if(stable<3)await sleep(5000);
    }
    assert.equal(stable,3);evidence.finalVersion=await active();evidence.restored=true;
   }catch(e){err??=e;}
  }
  if(err)throw err;
 }finally{writeFileSync('pm030-trans-paid-fixture.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
