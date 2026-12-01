// Candidate API assertions for Wisata E4 and controlled E6. Not an activation script.
// No Cloudflare/Vercel credentials, no flag changes, no database writes outside owned
// synthetic bookings through the normal HTTPS API. Execute only inside a separately
// reviewed and verified staging activation/cleanup window.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const W='https://jogjawisata-interop-staging.vercel.app';
const candidate='ca843d56bb921c329ab109544a06152b0f45c08d';
const stayCandidate='c64d6d953f5461f4ef6e776db41fabd35505475e';
const transVersion='8e507f79-4e90-49de-85b9-716373574034';
async function execute(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REPOSITORY,'FaridAzis/jogjatrans-service');
 assert.equal(process.env.GITHUB_REF,'refs/heads/ops/stage-contract-02-final');
 const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
 // This file must be emitted by a separately reviewed staging window controller
 // after actual deployment metadata checks and owner approval, not constructed
 // manually or from fixture output.
 const gate=JSON.parse(readFileSync('pm030-wisata-e2-verified-window.json','utf8'));
 assert.equal(gate.runId,run);assert.equal(gate.ownerApproved,true);
 assert.equal(gate.origin,W);assert.equal(gate.candidate,candidate);
 assert.equal(gate.stayCandidate,stayCandidate);assert.equal(gate.transClosedVersion,transVersion);
 assert.equal(gate.isolatedStorageVerified,true);assert.equal(gate.hotelOnly,true);
 assert.equal(gate.recoveryAndCancellationVerified,true);assert.equal(gate.reviewRetryVerified,true);
 assert.match(gate.wisataDeployment,/^dpl_/);assert.match(gate.stayVersion,/^[a-f0-9-]{36}$/);
 assert.equal(gate.transPaymentEnabled,false);
 const evidence={scope:'actual isolated Wisata HTTPS E2, hotel only',run,caseResults:[],cleaned:false,result:'PENDING'};
 const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const states=[];
 async function call(path,method='GET',body,token){
  assert.match(path,/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?|auth\/register|bookings(?:\/WJ-[A-Z0-9]{8}(?:\/addon-offers\?provider=hotel|\/addons(?:\/reconcile)?|\/checkout|\/cancel|\/basket\/cancel)?)?)$/);
  const r=await fetch(W+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let data;try{data=await r.json()}catch{}return {status:r.status,data};
 }
 async function ok(path,method='GET',body,token){const r=await call(path,method,body,token);assert.equal(r.status,200);return r.data;}
 async function avail(date){const d=await ok('/destinations/66/availability?date='+date+'&qty=1');return d.remaining;}
 async function owned(s){
  const rows=await ok('/bookings','GET',undefined,s.token);
  assert.ok(Array.isArray(rows)&&rows.length<=1);
  for(const b of rows)assert.ok(b.email===s.email&&b.name===s.name&&Number(b.destination_id)===66&&b.qty===1&&b.source==='web'&&b.visit_date===s.date&&/^WJ-[A-Z0-9]{8}$/.test(b.code));
  return rows[0];
 }
 const path=s=>'/bookings/'+s.code;
 const basket=s=>ok(path(s)+'/addons','GET',undefined,s.token);
 const offers=async s=>{const r=await ok(path(s)+'/addon-offers?provider=hotel','GET',undefined,s.token);assert.equal(r.provider,'hotel');assert.ok(r.available&&Array.isArray(r.offers));return r.offers;};
 async function restoreStock(s){
  assert.equal(await avail(s.date),1);
  if(s.offers?.length){const fresh=await offers(s);for(const o of s.offers)assert.equal(fresh.find(x=>x.resourceId===o.resourceId)?.remaining,o.remaining);}
 }
 async function prepare(label,date,resources){
  const name='PM030-WIS-'+label+'-'+run,s={name,email:name.toLowerCase()+'@example.test',date,label};
  states.push(s);assert.equal(await avail(date),1);
  const u=await call('/auth/register','POST',{name,email:s.email,password:randomBytes(36).toString('base64url')});
  assert.equal(u.status,201);assert.equal(u.data?.user?.email,s.email);assert.equal(u.data?.user?.role,'user');assert.ok(typeof u.data?.token==='string');s.token=u.data.token;
  assert.equal(await owned(s),undefined);
  const created=await call('/bookings','POST',{destination_id:66,visit_date:date,qty:1},s.token);
  assert.equal(created.status,201);s.code=created.data?.code;assert.match(s.code,/^WJ-[A-Z0-9]{8}$/);
  const b=await owned(s);assert.equal(b?.code,s.code);assert.equal(b.status,'PENDING');assert.ok(Number.isSafeInteger(b.total)&&b.total>0);assert.equal(await avail(date),0);
  s.primary=b.total;const all=await offers(s);s.offers=resources.map(resource=>{const o=all.find(x=>x.resourceId===resource&&x.provider==='hotel'&&x.locationVerified===true);assert.ok(o&&Number.isSafeInteger(o.remaining)&&o.remaining>=1&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0&&typeof o.offerId==='string');return o;});
  assert.equal(new Set(s.offers.map(o=>o.offerId)).size,resources.length);
  s.total=s.primary+s.offers.reduce((n,o)=>n+o.totalPrice,0);
  s.payload={payment:{method:'qris'},consent:true,customer:{phone:'080000000000'},addons:s.offers.map(o=>({provider:'hotel',offerId:o.offerId,expectedTotalPrice:o.totalPrice}))};
  s.item={label,code:s.code,date,primaryTotal:s.primary,total:s.total,resources:s.offers.map(o=>({resourceId:o.resourceId,stockBefore:o.remaining,total:o.totalPrice})),result:'PENDING'};evidence.caseResults.push(s.item);return s;
 }
 async function cleanup(s){
  if(!s.token)return;
  const b=await owned(s);if(!b){assert.equal(await avail(s.date),1);return;}
  if(s.code)assert.equal(s.code,b.code);else s.code=b.code;
  let proof=await basket(s);
  if(b.status==='PENDING'){
   if(proof.status==='UNKNOWN_BEFORE_PAYMENT'&&!proof.order?.processing)proof=await ok(path(s)+'/addons/reconcile','POST',{},s.token);
   assert.ok(['NONE','REVIEW_REQUIRED'].includes(proof.status)&&(!proof.order||proof.order.paymentState==='unpaid')&&!proof.order?.processing,'Unknown unpaid state: preserve recovery');
   await ok(path(s)+'/cancel','POST',undefined,s.token);
  }else if(b.status==='PAID'){
   if(proof.status==='UNKNOWN'&&!proof.order?.processing)proof=await ok(path(s)+'/addons/reconcile','POST',{},s.token);
   assert.ok(['CONFIRMED','CANCEL_PENDING'].includes(proof.status),'Unknown paid state: preserve recovery');
   const done=await ok(path(s)+'/basket/cancel','POST',{consent:true,cancelAll:true},s.token);assert.equal(done.status,'CANCELLED');
  }
  assert.ok(['EXPIRED','REFUNDED'].includes((await owned(s)).status),'Owned order not terminal');await restoreStock(s);
 }
 const S='https://jogjastay-interop-02.jogjawisata.workers.dev';
 const blockers=[];let scenario,attempts=0;
 async function stay(path,method='GET',body,email,key){
  assert.match(path,/^\/(?:rooms\?checkIn=\d{4}-\d{2}-\d{2}&checkOut=\d{4}-\d{2}-\d{2}|hotel-bookings(?:\/HB-[A-F0-9]{16})?)$/);
  const res=await fetch(S+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:S,Accept:'application/json',...(email?{'X-Booking-Email':encodeURIComponent(email)}:{}),...(key?{'Idempotency-Key':key}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let data;try{data=await res.json()}catch{}return {status:res.status,data};
 }
 const date=day(95),end=day(96);
 async function stock(){const r=await stay('/rooms?checkIn='+date+'&checkOut='+end);assert.equal(r.status,200);const o=r.data.find(x=>x.hotelId==='H08'&&x.roomId==='R0802');assert.ok(o&&Number.isSafeInteger(o.unitsAvailable));return o.unitsAvailable;}
 async function verifyBlock(b){const q=await stay('/hotel-bookings/'+b.id,'GET',undefined,b.email);assert.equal(q.status,200);assert.equal(q.data.guestEmail,b.email);assert.equal(q.data.guestName,b.name);assert.equal(q.data.source,'website');return q.data;}
 async function releaseBlockers(){
  for(const b of blockers){if(!b.id)throw Error('Uncertain direct booking create; do not close recovery window');const q=await verifyBlock(b);if(q.status!=='cancelled'){assert.equal(q.status,'confirmed');assert.equal(q.payment.status,'unpaid');const d=await stay('/hotel-bookings/'+b.id,'DELETE',{reason:'Synthetic staging E2 cleanup'},b.email);assert.equal(d.status,200);assert.equal(d.data.refund?.amount,0);}assert.equal((await verifyBlock(b)).status,'cancelled');}
  if(scenario)assert.equal(await stock(),scenario.offers[0].remaining);
 }
 try{
  const rd=await ok('/readiness');assert.ok(rd.ready&&rd.durableStorage&&rd.simulation);
  const dest=await ok('/destinations/66');assert.equal(Number(dest.id),66);assert.match(dest.name,/^000 PM030 batch .* mixed$/);assert.equal(dest.description,'Isolated PM030 batch fixture');assert.equal(dest.daily_quota,1);
  const s=await prepare('E2',date,['R0802']);scenario=s;assert.equal(s.offers[0].remaining,6);assert.equal(await stock(),6);
  for(let i=1;i<=6;i++){
   const name='PM030-WIS-E2-'+run+'-BLOCK-'+i,email=name.toLowerCase()+'@example.test',b={name,email};blockers.push(b);
   const body={hotelId:'H08',roomId:'R0802',guestName:name,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:name};
   attempts++;const d=await stay('/hotel-bookings','POST',body,undefined,'pm030-wis-e2-'+run+'-block-'+i);
   assert.equal(d.status,201);b.id=d.data?.bookingId;assert.match(b.id,/^HB-[A-F0-9]{16}$/);const own=await verifyBlock(b);assert.equal(own.status,'confirmed');assert.equal(own.payment.status,'unpaid');assert.equal(await stock(),6-i);
  }
  s.item.blockers=blockers.map(b=>b.id);
  const denied=await call(path(s)+'/checkout','POST',s.payload,s.token),d=denied.data,l=d?.addons?.[0];
  assert.equal(denied.status,409);assert.equal(d?.status,'REVIEW_REQUIRED');assert.equal(d.order?.paymentState,'unpaid');assert.equal(d.order?.paymentReference,null);assert.equal(d.order?.allocatedTotal,0);assert.equal(l?.state,'HOLD_FAILED');assert.equal(l.errorCode,'NOT_AVAILABLE');assert.ok(typeof d.order.reviewToken==='string');
  const repeat=await call(path(s)+'/checkout','POST',s.payload,s.token);assert.equal(repeat.status,409);assert.deepEqual(repeat.data.order,d.order);assert.deepEqual(repeat.data.addons,d.addons);
  const revise={...s.payload,addons:[],retryFrom:d.order.reviewToken,reviewConsent:false};
  const declined=await call(path(s)+'/checkout','POST',revise,s.token);assert.equal(declined.status,400);assert.equal(declined.data?.code,'REVIEW_CONSENT_REQUIRED');assert.equal((await basket(s)).order.paymentState,'unpaid');
  const revised={...revise,reviewConsent:true};const paid=await call(path(s)+'/checkout','POST',revised,s.token),p=paid.data;
  assert.equal(paid.status,200);assert.equal(p.status,'CONFIRMED');assert.equal(p.order?.paymentState,'paid');assert.equal(p.order.totalPrice,s.primary);assert.equal(p.order.allocatedTotal,s.primary);assert.equal(p.order.pendingAllocation,0);assert.equal(p.addons.length,0);assert.notEqual(p.order.paymentReference,d.order.reviewToken);
  const replay=await call(path(s)+'/checkout','POST',revised,s.token);assert.equal(replay.status,200);assert.deepEqual(replay.data.order,p.order);assert.equal(await stock(),0);
  const done=await ok(path(s)+'/basket/cancel','POST',{consent:true,cancelAll:true},s.token);assert.equal(done.status,'CANCELLED');assert.equal(done.order.refundedTotal,s.primary);assert.equal(done.order.settlementReversedTotal,s.primary);assert.equal(done.order.netPaidTotal,0);
  await releaseBlockers();await cleanup(s);s.item.revisedTotal=s.primary;s.item.refundedTotal=s.primary;s.item.result='PASS_API_ONLY';s.item.cleaned=true;
  evidence.result='PASS_API_E2';
 }finally{
  try{
   await releaseBlockers();
   for(const s of states)await cleanup(s);
   evidence.cleaned=attempts===blockers.filter(b=>b.id).length;
  }finally{
   evidence.blockerIds=blockers.filter(b=>b.id).map(b=>b.id);evidence.blockerAttempts=attempts;
   writeFileSync('pm030-wisata-e2.json',JSON.stringify(evidence,null,2)+'\n');
  }
 }
}
if(process.argv.includes('--execute-reviewed-window'))await execute();
else throw Error('Protected verified-window mode required');
