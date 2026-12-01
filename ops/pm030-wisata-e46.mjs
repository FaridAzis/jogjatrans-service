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
function released(b){
 assert.equal(b?.status,'REVIEW_REQUIRED');
 assert.equal(b.order?.paymentState,'unpaid');
 assert.equal(b.order?.paymentReference,null);
 assert.equal(b.order?.allocatedTotal,0);
 assert.equal(b.order?.pendingAllocation,0);
 assert.equal(b.order?.processing,false);
 assert.equal(b.addons?.length,1);
 const l=b.addons[0];assert.equal(l.provider,'hotel');assert.equal(l.state,'RELEASED');
 assert.equal(l.paymentState,'unpaid');assert.equal(l.voucher,null);
 assert.match(l.holdId,/^LH-[a-f0-9-]+$/);
 return l.holdId;
}
function unknown(b,total){
 assert.equal(b?.status,'UNKNOWN');assert.equal(b.orderStatus,'pending_confirmation');
 assert.equal(b.order?.paymentState,'paid');assert.ok(b.order?.paymentReference);
 assert.equal(b.order?.totalPrice,total);assert.equal(b.addons?.length,2);
 const [a,c]=b.addons;assert.equal(a.provider,'hotel');assert.equal(c.provider,'hotel');
 assert.equal(a.state,'CONFIRM_UNKNOWN');assert.equal(a.errorCode,'OUTCOME_UNKNOWN');
 assert.equal(a.voucher,null);assert.equal(c.state,'CONFIRMED');assert.ok(c.voucher?.code);
 assert.equal(b.order.pendingAllocation,a.totalPrice);
 assert.equal(b.order.allocatedTotal,total-a.totalPrice);
 const ids=b.addons.map(x=>x.holdId);ids.forEach(id=>assert.match(id,/^LH-[a-f0-9-]+$/));
 assert.equal(new Set(ids).size,2);return ids;
}
function recovered(b,original,ids,total){
 assert.equal(b?.status,'CONFIRMED');assert.equal(b.order?.paymentState,'paid');
 assert.equal(b.order.paymentReference,original.order.paymentReference);
 assert.equal(b.order.totalPrice,total);assert.equal(b.order.allocatedTotal,total);
 assert.equal(b.order.pendingAllocation,0);
 assert.deepEqual(b.addons.map(x=>x.holdId),ids);
 assert.ok(b.addons.every(x=>x.state==='CONFIRMED'&&x.paymentState==='paid'&&x.voucher?.code));
}
function cancelled(b,total){
 assert.equal(b?.status,'CANCELLED');assert.equal(b.order?.refundedTotal,total);
 assert.equal(b.order?.settlementReversedTotal,total);assert.equal(b.order?.netPaidTotal,0);
 assert.equal(b.order?.pendingAllocation,0);
 assert.ok(b.addons.every(x=>x.state==='CANCELLED'&&x.voucher===null&&x.refundAmount===x.totalPrice));
}
function selfTest(){
 const h1='LH-11111111-1111-1111-1111-111111111111',h2='LH-22222222-2222-2222-2222-222222222222';
 const e4={status:'REVIEW_REQUIRED',order:{paymentState:'unpaid',paymentReference:null,allocatedTotal:0,pendingAllocation:0,processing:false},addons:[{provider:'hotel',state:'RELEASED',paymentState:'unpaid',voucher:null,holdId:h1}]};
 assert.equal(released(e4),h1);
 assert.throws(()=>released({...e4,order:{...e4.order,paymentState:'paid'}}));
 const e6={status:'UNKNOWN',orderStatus:'pending_confirmation',order:{paymentState:'paid',paymentReference:'PAY-WIS-fixture',totalPrice:31,pendingAllocation:10,allocatedTotal:21},addons:[{provider:'hotel',state:'CONFIRM_UNKNOWN',errorCode:'OUTCOME_UNKNOWN',voucher:null,holdId:h1,totalPrice:10},{provider:'hotel',state:'CONFIRMED',voucher:{code:'fixture2'},holdId:h2,totalPrice:20}]};
 const ids=unknown(e6,31);
 assert.throws(()=>unknown({...e6,addons:[{...e6.addons[0],errorCode:'NOT_AVAILABLE'},e6.addons[1]]},31));
 const ok={...e6,status:'CONFIRMED',order:{...e6.order,allocatedTotal:31,pendingAllocation:0},addons:e6.addons.map((x,i)=>({...x,state:'CONFIRMED',paymentState:'paid',voucher:{code:'fixture'+i}}))};
 recovered(ok,e6,ids,31);
 assert.throws(()=>recovered({...ok,order:{...ok.order,paymentReference:'duplicate'}},e6,ids,31));
 const done={status:'CANCELLED',order:{refundedTotal:31,settlementReversedTotal:31,netPaidTotal:0,pendingAllocation:0},addons:ok.addons.map(x=>({...x,state:'CANCELLED',voucher:null,refundAmount:x.totalPrice}))};
 cancelled(done,31);assert.throws(()=>cancelled({...done,order:{...done.order,refundedTotal:30}},31));
 console.log('PASS E4/E6 assertion self-test; no network and no acceptance claims');
}
async function execute(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REPOSITORY,'FaridAzis/jogjatrans-service');
 assert.equal(process.env.GITHUB_REF,'refs/heads/ops/stage-contract-02-final');
 const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
 // This file must be emitted by a separately reviewed staging window controller
 // after actual deployment metadata checks and owner approval, not constructed
 // manually or from fixture output.
 const gate=JSON.parse(readFileSync('pm030-wisata-e46-verified-window.json','utf8'));
 assert.equal(gate.runId,run);assert.equal(gate.ownerApproved,true);
 assert.equal(gate.origin,W);assert.equal(gate.candidate,candidate);
 assert.equal(gate.stayCandidate,stayCandidate);assert.equal(gate.transClosedVersion,transVersion);
 assert.equal(gate.isolatedStorageVerified,true);assert.equal(gate.hotelOnly,true);
 assert.equal(gate.recoveryAndCancellationVerified,true);assert.equal(gate.failpointRunTag,run);
 assert.match(gate.wisataDeployment,/^dpl_/);assert.match(gate.stayVersion,/^[a-f0-9-]{36}$/);
 assert.equal(gate.transPaymentEnabled,false);
 const evidence={scope:'actual isolated Wisata HTTPS E4 and controlled E6, hotel only',run,caseResults:[],cleaned:false,result:'PENDING'};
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
 try{
  const rd=await ok('/readiness');assert.ok(rd.ready&&rd.durableStorage&&rd.simulation);
  const dest=await ok('/destinations/66');assert.equal(Number(dest.id),66);assert.match(dest.name,/^000 PM030 batch .* mixed$/);assert.equal(dest.description,'Isolated PM030 batch fixture');assert.equal(dest.daily_quota,1);
  const x=await prepare('E4',day(85),['R0801']);const q=await call(path(x)+'/checkout','POST',x.payload,x.token);
  assert.equal(q.status,409);const hid=released(q.data);x.item.holdIds=[hid];
  const repeat=await call(path(x)+'/checkout','POST',x.payload,x.token);assert.equal(repeat.status,409);assert.equal(released(repeat.data),hid);
  assert.equal((await owned(x)).status,'PENDING');await cleanup(x);
  x.item.result='PASS_API_ONLY';x.item.cleaned=true;
  const y=await prepare('E6',day(87),['R0801','R0802']);const u=await call(path(y)+'/checkout','POST',y.payload,y.token);assert.equal(u.status,200);
  const ids=unknown(u.data,y.total);y.item.holdIds=ids;
  const retry=await call(path(y)+'/checkout','POST',y.payload,y.token);assert.equal(retry.status,200);assert.deepEqual(unknown(retry.data,y.total),ids);assert.equal(retry.data.order.paymentReference,u.data.order.paymentReference);
  const resolved=await ok(path(y)+'/addons/reconcile','POST',{},y.token);recovered(resolved,u.data,ids,y.total);
  const beforeCancel=await basket(y);recovered(beforeCancel,u.data,ids,y.total);
  assert.equal(await avail(y.date),0);const stock=await offers(y);for(const o of y.offers)assert.equal(stock.find(x=>x.resourceId===o.resourceId)?.remaining,o.remaining-1);
  const body={consent:true,cancelAll:true};const done=await ok(path(y)+'/basket/cancel','POST',body,y.token);cancelled(done,y.total);
  const replay=await ok(path(y)+'/basket/cancel','POST',body,y.token);cancelled(replay,y.total);assert.deepEqual(replay.order,done.order);
  await restoreStock(y);assert.equal((await owned(y)).status,'REFUNDED');
  y.item.result='PASS_CONTROLLED_RESPONSE_LOSS_PARTIAL';y.item.cleaned=true;
  evidence.result='PASS_API_E4_AND_CONTROLLED_E6';
 }finally{
  try{
   for(const s of states)await cleanup(s);
   evidence.cleaned=true;
  }finally{
   writeFileSync('pm030-wisata-e46.json',JSON.stringify(evidence,null,2)+'\n');
  }
 }
}
if(process.argv.includes('--self-test'))selfTest();
else if(process.argv.includes('--execute-reviewed-window'))await execute();
else throw Error('Explicit self-test or protected verified-window mode required');
