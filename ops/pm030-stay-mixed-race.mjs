// Prepared next-stage, non-payment acceptance. Execute only in protected staging
// workflow after Wisata canonical run has passed and restored its QA gate.
// No confirm, cancel, real payment, migration, or existing credential access.
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
const S='jogjastay-interop-02', W='https://'+S+'.jogjawisata.workers.dev';
const expected='0a66c07c-67e0-48b1-a854-dfc41c5a80a1';
const account=process.env.CLOUDFLARE_ACCOUNT_ID, api=process.env.CLOUDFLARE_API_TOKEN;
const run=process.env.RUN_ID, prerequisite=process.env.WISATA_READONLY_RUN;
assert.ok(account&&api&&/^\d+$/.test(run??'')&&/^\d+$/.test(prerequisite??''));
const evidence={scope:'Stay direct unpaid website booking versus partner hold, no payment or real email',run,prerequisite,checks:[],revoked:false,cleaned:false};
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const identities=['a','b'].map(s=>{const token=randomBytes(36).toString('base64url');return {name:'pm030-hold-'+run+'-'+s+'-'+randomBytes(4).toString('hex'),token,digest:createHash('sha256').update(token).digest('hex'),attempted:false,id:null};});
let db,before,fixture;
const email='pm030-mixed-'+run+'-'+randomBytes(8).toString('hex')+'@example.test';
const guest='PM030 synthetic direct';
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
  ||method==='POST'&&(path==='/holds'||/^\/holds\/LH-[a-f0-9-]+\/release$/.test(path)),'Route outside hold-only scope');
 const r=await fetch(W+'/api/v1/interop'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+identity.token,...(idem?{'Idempotency-Key':idem}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function directRows(){
 return query("SELECT id,status,payment_status,paid_amount,refund_amount FROM bookings WHERE source='website' AND guest_email=? AND guest_name=? AND room_id=? AND check_in_date=? AND check_out_date=?",[email,guest,fixture.resourceId,fixture.start,fixture.end]);
}
async function direct(method,path,body){
 assert.ok(method==='POST'&&path==='/hotel-bookings'||method==='DELETE'&&/^\/hotel-bookings\/HB-[A-F0-9]{16}$/.test(path));
 const r=await fetch(W+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json','Content-Type':'application/json',...(method==='DELETE'?{'X-Booking-Email':encodeURIComponent(email)}:{'Idempotency-Key':key()})},body:JSON.stringify(body)});
 let data=null;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function cleanupDirect(){
 if(!fixture)return 0;
 const rows=await directRows();assert.ok(rows.length<=1,'Unexpected synthetic direct count');
 for(const row of rows){
  assert.ok(row.payment_status==='unpaid'&&row.paid_amount===0&&row.refund_amount===0,'Unexpected payment, stop');
  if(row.status==='confirmed'){
   const r=await direct('DELETE','/hotel-bookings/'+row.id,{reason:'Academic QA cleanup'});
   assert.equal(r.status,200);assert.equal(r.data?.status,'cancelled');assert.equal(r.data?.refund?.amount,0);
  }
 }
 const terminal=await directRows();
 assert.ok(terminal.every(x=>x.status==='cancelled'&&x.payment_status==='unpaid'&&x.paid_amount===0&&x.refund_amount===0));
 return terminal.length;
}
async function expectedCounts(){
 const n=fixture?(await directRows()).length:0;
 assert.ok(n<=1);
 assert.deepEqual(await counts(),{...before,bookings:before.bookings+n});
}
async function prerequisitePassed(){
 // The workflow downloads the artifact from the exact pinned run using
 // authenticated actions/download-artifact; verify it locally without a second
 // anonymous API request, which is rate limited on shared runners.
 assert.equal(prerequisite,'46440578707');
 const e=JSON.parse(readFileSync('verified-wisata/pm030-wisata-readonly.json','utf8'));
 assert.equal(e.result,'PASS');assert.equal(e.restored,true);
 assert.equal(e.candidate,'14d2b7beaaaff2b86524a4eb889e096a128ee192');
 assert.ok(e.deploymentRegions.includes('sin1'));
 assert.ok(e.checks.filter(x=>x.startsWith('PASS')).length>=7&&!e.checks.some(x=>x.startsWith('FAIL')));
}
async function ownedRows(x){return query('SELECT h.id,h.state,h.customer_name IS NULL AND h.customer_phone IS NULL AS scrubbed FROM lodging_holds h JOIN api_clients c ON c.id=h.partner_id WHERE c.name=? AND c.token_hash=?',[x.name,x.digest]);}
try{
 await prerequisitePassed();
 const list=(await cf('/d1/database?name='+S+'-demo-db')).filter(x=>x.name===S+'-demo-db');
 assert.ok(list.length===1&&!deny.has(list[0].uuid));db=list[0].uuid;
 const b=(await cf('/workers/scripts/'+S+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='TRANSPORT_SERVICE'&&x.service==='jogjatrans-interop-02'));
 const flag=k=>b.find(x=>x.name===k&&x.type==='plain_text')?.text;
 assert.equal(flag('BOOKING_EVENT_SCOPE'),'staging');assert.equal(flag('WEBHOOKS_ENABLED'),'false');assert.ok(!b.some(x=>x.name==='BREVO_API_KEY'),'Email delivery credential present; stop');assert.equal(flag('LODGING_INTEROP_ENABLED'),'true');
 for(const k of ['LODGING_SIMULATED_PAYMENT_ENABLED','INTEROP_CANCEL_ENABLED','BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED'])assert.equal(flag(k),'false','Unexpected activation '+k);
 const h=await cf('/workers/scripts/'+S+'/deployments'),v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100&&v[0].version_id===expected,'Staging version changed');
 before=await counts();evidence.before=before;
 for(const x of identities){
  assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? OR token_hash=?',[x.name,x.digest]))[0].n,0);
  x.attempted=true;
  await query('INSERT INTO api_clients(name,token_hash,token_prefix,active) VALUES(?,?,?,1)',[x.name,x.digest,x.token.slice(0,8)]);
  const rows=await query('SELECT id FROM api_clients WHERE name=? AND token_hash=? AND active=1',[x.name,x.digest]);assert.equal(rows.length,1);x.id=rows[0].id;
 }
 const [a,beta]=identities;
 const cap=await request('/capabilities',a);
 check('isolated simulated provider, payment/cancellation disabled',cap.status===200&&cap.data?.provider==='hotel'&&cap.data?.durableStorage===true&&cap.data?.paymentSupported!==true&&cap.data?.cancelSupported!==true);
 check('second QA credential', (await request('/capabilities',beta)).status===200);
 const base='/offers?startDate=2026-12-20&endDate=2026-12-21&entityType=lodging&regionId=diy%3Akabupaten-sleman&quantity=1&limit=100';
 const fresh=await request(base,a);assert.equal(fresh.status,200);
 const o=fresh.data?.offers?.filter(x=>x.simulation===true&&x.available===true&&Number.isSafeInteger(x.remaining)&&x.remaining>=1&&x.remaining<=8&&Number.isSafeInteger(x.totalPrice)&&x.totalPrice>0).sort((x,y)=>x.remaining-y.remaining)[0];
 check('bounded simulated fixture with at most 8 available rooms',!!o);
 fixture={resourceId:o.resourceId,hotelId:o.attributes?.hotelId,start:'2026-12-20',end:'2026-12-21'};
 assert.ok(typeof fixture.hotelId==='string');evidence.fixture={resourceId:o.resourceId,remaining:o.remaining};assert.equal((await directRows()).length,0);
 const q=base+'&resourceId='+encodeURIComponent(o.resourceId);
 async function remaining(){const r=await request(q,a);assert.equal(r.status,200);assert.ok(Array.isArray(r.data?.offers));return r.data.offers.find(x=>x.resourceId===o.resourceId)?.remaining??0;}
 const prefix='PM030-'+run+'-'+randomBytes(6).toString('hex');
 const body=(offerId,suffix)=>({offerId,externalRef:prefix+'-'+suffix,consent:true,customer:{name:'Dummy QA',phone:'081234567890',email:'qa-dummy@example.test'}});
 // Never change stock settings. Reduce available rooms using reversible unpaid
 // holds belonging to this exact temporary identity; all are released in finally.
 assert.equal(await remaining(),o.remaining);
 for(let i=0;i<o.remaining-1;i++){
  const f=await request(q,a);assert.equal(f.status,200);
  const v=f.data?.offers?.find(x=>x.resourceId===o.resourceId);
  assert.ok(v&&v.remaining===o.remaining-i&&v.totalPrice===o.totalPrice);
  const h=await request('/holds',a,{method:'POST',body:body(v.offerId,'pre'+i),idem:key()});
  assert.equal(h.status,201);assert.equal(h.data?.reservationState,'awaiting_payment');
 }
 check('exactly one available room before race',await remaining()===1);
 const f=await request(q,a),last=f.data?.offers?.find(x=>x.resourceId===o.resourceId);
 assert.ok(f.status===200&&last?.remaining===1&&last.totalPrice===o.totalPrice);
 const outcomes=await Promise.allSettled([
  request('/holds',a,{method:'POST',body:body(last.offerId,'race'),idem:key()}),
  direct('POST','/hotel-bookings',{hotelId:fixture.hotelId,roomId:fixture.resourceId,checkIn:fixture.start,checkOut:fixture.end,guestName:guest,guestEmail:email,lookupMode:'email',guests:1,notes:'PM030 staging synthetic'})
 ]);
 const results=outcomes.map(x=>x.status==='fulfilled'?x.value:{status:0,data:null});
 evidence.race={attempts:2,statuses:results.map(x=>x.status),codes:results.map(x=>x.data?.code??null)};
 check('exactly one winner across website and partner',results.map(x=>x.status).sort().join(',')==='201,409');
 check('loser explicitly rejected for stock',results[0].status===409?results[0].data?.code==='NOT_AVAILABLE':results[1].data?.code==='ROOM_UNAVAILABLE');
 const d=await directRows(),heldRows=await ownedRows(a);
 check('exactly one persisted last-unit winner',d.length+heldRows.length===o.remaining&&d.length===(results[1].status===201?1:0)&&heldRows.length===o.remaining-d.length);
 check('no stock remaining',await remaining()===0);
 for(const row of heldRows){const r=await request('/holds/'+row.id+'/release',a,{method:'POST',idem:key()});assert.equal(r.status,200);assert.equal(r.data?.reservationState,'cancelled');}
 evidence.directCancelled=await cleanupDirect();
 check('initial stock restored',await remaining()===o.remaining);
 check('all partner QA holds scrubbed',(await ownedRows(a)).every(x=>x.state==='cancelled'&&x.scrubbed===1));
 await expectedCounts();check('no payment and only scoped terminal direct audit record',true);
 evidence.result='PASS';
}finally{
 try{
  // Recover even when hold creation returned an ambiguous response. Never write
  // directly to hold tables, never delete audit rows, never confirm a hold.
  for(const x of identities.filter(x=>x.attempted)){
   for(const row of await ownedRows(x)){
    assert.ok(/^LH-[a-f0-9-]+$/.test(row.id));
    if(row.state==='awaiting_payment')await request('/holds/'+row.id+'/release',x,{method:'POST',idem:key()});
   }
   const left=await ownedRows(x);assert.ok(left.every(h=>['cancelled','expired'].includes(h.state)&&h.scrubbed===1),'QA hold still open; retain credentials for authorized recovery');
  }
  evidence.directCancelled=await cleanupDirect();
  if(before)await expectedCounts();
  evidence.cleaned=true;
  for(const x of identities.filter(x=>x.attempted)){
   await query('UPDATE api_clients SET active=0 WHERE name=? AND token_hash=?',[x.name,x.digest]);
   assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? AND token_hash=? AND active=1',[x.name,x.digest]))[0].n,0);
   assert.equal((await request('/capabilities',x)).status,401);
  }
  evidence.revoked=true;
 }finally{writeFileSync('pm030-stay-mixed-race.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
