// Dedicated staging only: temporary simulated-payment and cancellation flags.
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02', W='https://'+S+'.jogjawisata.workers.dev';
const expected='0a66c07c-67e0-48b1-a854-dfc41c5a80a1';
const account=process.env.CLOUDFLARE_ACCOUNT_ID, api=process.env.CLOUDFLARE_API_TOKEN;
const run=process.env.RUN_ID, prerequisite=process.env.WISATA_READONLY_RUN;
assert.ok(account&&api&&/^\d+$/.test(run??'')&&/^\d+$/.test(prerequisite??''));
const evidence={restored:false,scope:'Stay HTTPS simulated payment and full partial legacy refunds; isolated staging only',run,prerequisite,checks:[],revoked:false,cleaned:false};
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const identities=['a','b'].map(s=>{const token=randomBytes(36).toString('base64url');return {name:'pm030-hold-'+run+'-'+s+'-'+randomBytes(4).toString('hex'),token,digest:createHash('sha256').update(token).digest('hex'),attempted:false,id:null};});
let db,before,settings,attemptedDeploy=false,originalSecrets;
const cases=new Map();
const key=()=>randomUUID().replaceAll('-','');
const check=(label,ok)=>{evidence.checks.push({label,pass:!!ok});assert.ok(ok,label);};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function query(sql,params=[]){
 assert.ok(db&&!deny.has(db));const r=await cf('/d1/database/'+db+'/query','POST',{sql,params});assert.ok(r[0]?.success===true);return r[0].results??[];
}
async function counts(){
 const out={};for(const t of ['bookings','lodging_simulated_payments'])out[t]=(await query('SELECT COUNT(*) n FROM '+t))[0].n;
 return out;
}
async function request(path,identity,{method='GET',body,idem}={}){
 // Deny every mutation except creation and release, even if a caller makes a mistake.
 assert.ok(method==='GET'&&/^\/(capabilities|offers\?|holds\/LH-[a-f0-9-]+$)/.test(path)
  ||method==='POST'&&(path==='/holds'||/^\/holds\/LH-[a-f0-9-]+\/(?:release|confirm|cancel)$/.test(path)),'Route outside hold-only scope');
 const r=await fetch(W+'/api/v1/interop'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+identity.token,...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}

const sha='0ef74c6ec777c2ffbe9d3d471e50e539f15086d6';
const flags=['LODGING_SIMULATED_PAYMENT_ENABLED','INTEROP_CANCEL_ENABLED'];
const fixed={BOOKING_EVENT_SCOPE:'staging',LODGING_INTEROP_ENABLED:'true',WEBHOOKS_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',HOTEL_ORIGIN_CHECKOUT_ENABLED:'false'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function active(){
 const d=await cf('/workers/scripts/'+S+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100);return v[0].version_id;
}
async function inspect(enabled){
 const b=(await cf('/workers/scripts/'+S+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='TRANSPORT_SERVICE'&&x.service==='jogjatrans-interop-02'));
 const value=k=>b.find(x=>x.name===k&&x.type==='plain_text')?.text;
 for(const [k,v] of Object.entries(fixed))assert.equal(value(k),v,'Unexpected staging flag '+k);
 for(const k of flags)assert.equal(value(k),enabled?'true':'false');
 for(const [k,v] of Object.entries({TRANSPORT_ORIGIN:'https://jogjatrans-interop-02.jogjawisata.workers.dev',WISATA_API_BASE_URL:'https://jogjawisata-interop-staging.vercel.app',WISATA_INTEROP_ORIGIN:'https://jogjawisata-interop-staging.vercel.app'}))assert.equal(value(k),v);
 assert.ok(!b.some(x=>x.name==='BREVO_API_KEY'));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)),'Unexpected binding type');
 if(originalSecrets)assert.deepEqual(b.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),originalSecrets);
 return b;
}
async function deploy(enabled){
 // Carry the exact staging plain variables forward, changing only two
 // approved flags. Never read or copy a secret value.
 const vars=Object.fromEntries(settings.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 for(const k of flags)vars[k]=enabled?'true':'false';
 const cfg={name:S,main:'src/worker.mjs',compatibility_date:'2026-11-19',workers_dev:true,
 d1_databases:[{binding:'DB',database_name:S+'-demo-db',database_id:db}],services:[{binding:'TRANSPORT_SERVICE',service:'jogjatrans-interop-02'}],
 assets:{directory:'./public',binding:'ASSETS',run_worker_first:true},vars};
 const label='PM030 Stay simulated refund '+(enabled?'open':'closed')+' '+sha;
 writeFileSync('hotel/wrangler.pm030-paid.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve('hotel/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-paid.jsonc','--keep-vars','--message',label],{cwd:'hotel',env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deployment failed');
 const version=await active(),metadata=await cf('/workers/scripts/'+S+'/versions/'+version);
 assert.equal(metadata.annotations?.['workers/message'],label);
 await inspect(enabled);return version;
}
async function converge(a,enabled){
 let stable=0;
 for(let i=0;i<15&&stable<3;i++){
  let r;try{r=await request('/capabilities',a)}catch{}
  stable=r?.status===200&&r.data?.paymentSupported===enabled&&Boolean(r.data?.cancelSupported)===enabled?stable+1:0;
  if(stable<3)await sleep(4000);
 }
 assert.equal(stable,3,'Capability convergence incomplete');
}
async function owned(a){
 return query('SELECT h.id,h.state,h.external_ref,h.total_price,h.booking_id,h.customer_name IS NULL AND h.customer_phone IS NULL AS scrubbed FROM lodging_holds h JOIN api_clients c ON c.id=h.partner_id WHERE c.name=? AND c.token_hash=?',[a.name,a.digest]);
}
const day=n=>{
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return new Date(Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
};
async function cleanup(a){
 for(const row of await owned(a)){
  const item=cases.get(row.external_ref);assert.ok(item,'Unexpected scoped hold');
  assert.match(row.id,/^LH-[a-f0-9-]+$/);
  if(['cancelled','expired'].includes(row.state)){assert.equal(row.scrubbed,1);continue;}
  const cancel=row.state==='reserved';
  assert.ok(cancel||row.state==='awaiting_payment');
  let ok=false;
  for(let i=0;i<5&&!ok;i++){
   try{const r=await request('/holds/'+row.id+(cancel?'/cancel':'/release'),a,{method:'POST',idem:cancel?item.cancelKey:item.releaseKey,...(cancel?{body:item.cancelBody}:{})});ok=r.status===200&&r.data?.reservationState==='cancelled';}catch{}
   if(!ok)await sleep(3000);
  }
  assert.ok(ok,'Scoped cleanup could not be verified');
 }
 assert.ok((await owned(a)).every(x=>['cancelled','expired'].includes(x.state)&&x.scrubbed===1));
}
async function executeCase(a,beta,label,days,pct){
 const q='/offers?startDate='+day(days)+'&endDate='+day(days+2)+'&entityType=lodging&regionId=diy%3Akabupaten-sleman&quantity=1&limit=100';
 const list=await request(q,a);assert.equal(list.status,200);
 const o=list.data?.offers?.find(x=>x.simulation===true&&x.remaining>=1&&x.totalPrice>0);assert.ok(o);
 const ext='PM030-PAY-'+run+'-'+label+'-'+randomBytes(4).toString('hex'),item={cancelKey:key(),releaseKey:key(),cancelBody:{reason:'customer_request',refund:{method:'simulated',reference:'REF-'+key()}}};
 cases.set(ext,item);
 const h=await request('/holds',a,{method:'POST',idem:key(),body:{offerId:o.offerId,externalRef:ext,consent:true,customer:{name:'Dummy QA',phone:'081234567890',email:'qa-dummy@example.test'}}});
 assert.equal(h.status,201);assert.match(h.data?.holdId,/^LH-[a-f0-9-]+$/);
 const p='/holds/'+h.data.holdId,paid=label!=='legacy',pay=paid?{payment:{method:'simulated',reference:'PAY-'+key(),amount:h.data.totalPrice}}:undefined,idem=key();
 if(paid){
  const wrong=await request(p+'/confirm',a,{method:'POST',idem:key(),body:{payment:{...pay.payment,amount:pay.payment.amount+1}}});
  check(label+' rejects wrong amount',wrong.status===400&&wrong.data?.code==='INVALID_PAYMENT');
 }
 const confirm=await request(p+'/confirm',a,{method:'POST',idem,...(pay?{body:pay}:{})});
 check(label+' confirmed once',confirm.status===200&&confirm.data?.reservationState==='reserved'&&confirm.data?.paymentState===(paid?'paid':'unpaid'));
 if(paid)check(label+' exact payment receipt',confirm.data?.payment?.reference===pay.payment.reference&&confirm.data?.payment?.amount===h.data.totalPrice);
 const replay=await request(p+'/confirm',a,{method:'POST',idem,...(pay?{body:pay}:{})});
 check(label+' confirm replay unchanged',replay.status===200&&JSON.stringify(replay.data)===JSON.stringify(confirm.data));
 check(label+' partner isolation',(await request(p+'/cancel',beta,{method:'POST',idem:key(),body:item.cancelBody})).status===404);
 const expected={reservationState:'cancelled',paymentState:paid?(pct===100?'refunded':'partially_refunded'):'unpaid',refundAmount:paid?Math.round(h.data.totalPrice*pct/100):0};
 const cancel=()=>request(p+'/cancel',a,{method:'POST',idem:item.cancelKey,body:item.cancelBody});
 const r=await cancel();check(label+' policy refund',r.status===200&&Object.entries(expected).every(([k,v])=>r.data?.[k]===v));
 const again=await cancel();check(label+' cancel replay',again.status===200&&Object.entries(expected).every(([k,v])=>again.data?.[k]===v));
 const snapshot=await request(p,a);check(label+' GET reconciles refund',snapshot.status===200&&Object.entries(expected).every(([k,v])=>snapshot.data?.[k]===v)&&!snapshot.data.voucher);
 const journal=await query('SELECT refund_amount FROM lodging_cancellations WHERE hold_id=?',[h.data.holdId]);
 check(label+' one cancellation journal',journal.length===1&&journal[0].refund_amount===expected.refundAmount);
 const receipts=await query('SELECT amount,reference FROM lodging_simulated_payments WHERE hold_id=?',[h.data.holdId]);
 check(label+' exact simulated payment journal',paid?receipts.length===1&&receipts[0].amount===h.data.totalPrice&&receipts[0].reference===pay.payment.reference:receipts.length===0);
 const rows=await query('SELECT b.status,b.refund_amount FROM bookings b JOIN lodging_holds h ON h.booking_id=b.id WHERE h.id=?',[h.data.holdId]);
 check(label+' booking terminal and refund persisted',rows.length===1&&rows[0].status==='cancelled'&&rows[0].refund_amount===expected.refundAmount);
 const after=await request(q,a);
 check(label+' inventory restored',after.status===200&&after.data?.offers?.find(x=>x.resourceId===o.resourceId)?.remaining===o.remaining);
}
try{
 const prior=JSON.parse(readFileSync('verified-stay-mixed/pm030-stay-mixed-race.json','utf8'));
 assert.equal(prior.result,'PASS');assert.equal(prior.cleaned,true);assert.equal(prior.revoked,true);
 const t=JSON.parse(readFileSync('verified-trans-mixed/pm030-trans-mixed-race.json','utf8'));
 assert.equal(t.result,'PASS');assert.equal(t.cleaned,true);assert.equal(t.restored,true);
 const list=(await cf('/d1/database?name='+S+'-demo-db')).filter(x=>x.name===S+'-demo-db');
 assert.ok(list.length===1&&!deny.has(list[0].uuid));db=list[0].uuid;
 assert.equal(await active(),expected,'Stay version changed');
 settings=await inspect(false);originalSecrets=settings.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 for(const table of ['lodging_simulated_payments','lodging_cancellations','lodging_cancel_wire'])await query('SELECT hold_id FROM '+table+' LIMIT 1');
 before=await counts();evidence.before=before;
 for(const x of identities){
  assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? OR token_hash=?',[x.name,x.digest]))[0].n,0);
  x.attempted=true;
  await query('INSERT INTO api_clients(name,token_hash,token_prefix,active) VALUES(?,?,?,1)',[x.name,x.digest,x.token.slice(0,8)]);
 }
 const [a,beta]=identities;
 await converge(a,false);
 attemptedDeploy=true;evidence.temporaryVersion=await deploy(true);await converge(a,true);
 for(const [label,days,pct] of [['full',10,100],['partial',2,50],['legacy',10,0]])await executeCase(a,beta,label,days,pct);
 await cleanup(a);
 const after=await counts();check('only expected synthetic audit bookings and receipts added',after.bookings===before.bookings+3&&after.lodging_simulated_payments===before.lodging_simulated_payments+2);
 evidence.result='PASS';
}finally{
 try{
  let err;
  try{if(identities[0].attempted){await cleanup(identities[0]);evidence.cleaned=true;}}catch(e){err=e;evidence.cleanupFailure=e.message;}
  try{if(attemptedDeploy){evidence.closedVersion=await deploy(false);await converge(identities[0],false);evidence.restored=true;}}catch(e){err??=e;}
  try{
   for(const x of identities.filter(x=>x.attempted)){
    await query('UPDATE api_clients SET active=0 WHERE name=? AND token_hash=?',[x.name,x.digest]);
    assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? AND token_hash=? AND active=1',[x.name,x.digest]))[0].n,0);
    let rejected=false;for(let i=0;i<10&&!rejected;i++){try{rejected=(await request('/capabilities',x)).status===401;}catch{}if(!rejected)await sleep(3000);}
    assert.ok(rejected,'QA revocation not verified');
   }
   evidence.revoked=true;
  }catch(e){err??=e;}
  if(err)throw err;
 }finally{writeFileSync('pm030-stay-paid.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
