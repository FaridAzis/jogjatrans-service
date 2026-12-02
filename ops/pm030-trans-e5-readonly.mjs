// Read-only staging reconciliation. The immutable paid checkout and cancellation journals are distinct.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'7128b15e-8660-475d-8005-0de94d19e747',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'3c1241bcf5e48d629261ba0b8a64ff043cc2db49',priorSha:'5d78180d4438465d51eb28bea7dec5a40197b108',previous:'8e507f79-4e90-49de-85b9-716373574034',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Read-only verification of existing E5 transaction; no new transaction or deployment',result:'PENDING',providers:[]};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
const openFlags=['INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED'];
const overrides=s=>s.name===T?{...Object.fromEntries(openFlags.map(k=>[k,'true'])),INTEROP_CANCEL_REFUND_PERCENT:'90'}:{LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true'};
async function inspect(s,version,opened=false){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.ok(opened&&overrides(s)[key]==='true'?vars[key]==='true':vars[key]===undefined||vars[key]==='false','Unexpected gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){assert.deepEqual(vars,s.vars);assert.deepEqual(secretNames,s.secretNames);}
 return {vars,secretNames};
}
async function counts(s){
 assert.ok(s.db&&!deny.has(s.db));
 const out={};
 for(const table of s.tables){const r=await cf('/d1/database/'+s.db+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});const n=r[0]?.results?.[0]?.n;assert.ok(Number.isSafeInteger(n)&&n>=0);out[table]=n;}
 return out;
}
const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
const stay=specs[0],trans=specs[1];

const assertEq=assert.equal;
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));assert.match(sql,/^SELECT\b/i);const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
async function call(base,path,method='GET',body,headers={}){
 assert.equal(method,'GET');assert.ok([origin(S),origin(T)].includes(base));assert.ok(path.startsWith('/api/v1/'));
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
const Tbase=origin(T),Sbase=origin(S);
function safeCode(data){const c=data?.code;return typeof c==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(c)?c:null;}
async function vehicles(x){const r=await call(Tbase,'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:x.date,endDate:x.end,type:'motor',withDriver:'false'}));assertEq(r.status,200);return r.data.vehicles;}
async function stocks(x){const a=await call(Sbase,'/api/v1/rooms?checkIn='+x.date+'&checkOut='+x.end);assertEq(a.status,200);return Object.fromEntries(['R0801','R0802'].map(id=>{const r=a.data.find(y=>y.hotelId==='H08'&&y.roomId===id);assert.ok(r&&Number.isSafeInteger(r.unitsAvailable));return [id,r.unitsAvailable];}));}

try {
 const prior=JSON.parse(readFileSync('prior/pm030-trans-e5-window.json','utf8'));
 assertEq(prior.result,'PENDING');assertEq(prior.restored,true);assertEq(prior.candidateDeployedClosed,true);assertEq(prior.closedPolicy,90);
 assertEq(prior.cases.length,1);const x=prior.cases[0];assertEq(x.id,'RT-761CD8F46D');assertEq(x.result,'PASS_API_E5_APPROVED_90_PERCENT');assertEq(x.cleaned,true);assertEq(x.pickupCode,'PREPAID_METHOD_REQUIRED');assertEq(x.checkoutHttp,200);assertEq(x.cancelHttp,200);assertEq(x.checkoutReplay,true);assertEq(x.cancelReplay,true);
 assertEq(x.total,5640000);assert.deepEqual(x.refund,{primary:126000,addons:5500000,total:5626000,retained:14000});
 for(const s of specs){
  const p=prior.providers.find(v=>v.worker===s.name);assertEq(p.candidate,s.sha);s.previous=p.closedVersion;assert.match(s.previous,/^[a-f0-9-]{36}$/);
  const name=s.name+'-demo-db',db=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(v=>v.name===name);assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;Object.assign(s,await inspect(s,s.previous));
  if(s.name===T)assertEq(s.vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha));
  const after=await counts(s);
  const expected=s.name===S?{bookings:p.before.bookings+2,lodging_holds:p.before.lodging_holds+2,lodging_simulated_payments:p.before.lodging_simulated_payments+2,lodging_cancellations:p.before.lodging_cancellations+2}:{...p.before,rental_bookings:p.before.rental_bookings+1};
  assert.deepEqual(after,expected);evidence.providers.push({worker:s.name,candidate:s.sha,closedVersion:s.previous,before:p.before,after});
 }
 const rows=await query(trans,"SELECT b.booking_id,b.access_token,b.status,b.vehicle_id,b.total_price,p.payment_status,p.paid_by FROM rental_bookings b JOIN rental_booking_options p USING(booking_id) WHERE b.booking_id=? AND b.customer_name=? AND b.idempotency_key=?",[x.id,x.name,x.key]);assertEq(rows.length,1);
 const row=rows[0];assertEq(row.status,'cancelled');assertEq(row.total_price,140000);assertEq(row.payment_status,'paid');assertEq(row.paid_by,'origin:'+x.paymentReference);
 const order=await query(trans,'SELECT reference,rental_total,total,state,payment_state,owner FROM rental_origin_orders WHERE booking_id=?',[x.id]);assertEq(order.length,1);assertEq(order[0].reference,x.paymentReference);assertEq(order[0].rental_total,140000);assertEq(order[0].total,x.total);// The primary cancellation trigger preserves the paid order's CONFIRMED state; origin_view derives CANCELLED from the done primary journal.
 assertEq(order[0].state,'CONFIRMED');assertEq(order[0].payment_state,'paid');assertEq(order[0].owner,null);
 const journal=await query(trans,'SELECT state,refund_percent,refund_amount,payment_state FROM rental_origin_primary_cancellations WHERE booking_id=?',[x.id]);assertEq(journal.length,1);assertEq(journal[0].state,'done');assertEq(journal[0].refund_percent,90);assertEq(journal[0].refund_amount,126000);assertEq(journal[0].payment_state,'partially_refunded');
 const items=await query(trans,'SELECT item_id,hold_id,state FROM rental_origin_items WHERE booking_id=?',[x.id]);assertEq(items.length,2);assert.ok(items.every(i=>i.state==='CONFIRMED'));
 const cancellations=await query(trans,'SELECT item_id,state,refund_amount,payment_state FROM rental_origin_cancellations WHERE booking_id=?',[x.id]);assertEq(cancellations.length,2);
 const linkedBookings=[];
 for(const line of x.lines){
  assert.ok(items.some(i=>i.item_id===line.itemId&&i.hold_id===line.holdId));const local=cancellations.find(c=>c.item_id===line.itemId);assert.ok(local);assertEq(local.state,'done');assertEq(local.refund_amount,line.refund);assertEq(local.payment_state,'refunded');
  const h=await query(stay,"SELECT h.booking_id,h.state,h.total_price,h.room_id,b.status AS booking_status FROM lodging_holds h JOIN bookings b ON b.id=h.booking_id WHERE h.id=?",[line.holdId]);assertEq(h.length,1);assertEq(h[0].state,'cancelled');assertEq(h[0].booking_status,'cancelled');assertEq(h[0].room_id,line.room);assertEq(h[0].total_price,line.paid);linkedBookings.push(h[0].booking_id);
  const p=await query(stay,'SELECT reference,amount FROM lodging_simulated_payments WHERE hold_id=?',[line.holdId]);assertEq(p.length,1);assertEq(p[0].reference,x.paymentReference);assertEq(p[0].amount,line.paid);
  const c=await query(stay,'SELECT refund_amount,payment_state FROM lodging_cancellations WHERE hold_id=?',[line.holdId]);assertEq(c.length,1);assertEq(c[0].refund_amount,line.refund);assertEq(c[0].payment_state,'refunded');
 }
 assertEq(new Set(linkedBookings).size,2);
 const view=await call(Tbase,'/api/v1/rentals/bookings/'+x.id+'/origin-checkout','GET',undefined,{'X-Booking-Token':row.access_token});assertEq(view.status,200);assertEq(view.data.status,'CANCELLED');assertEq(view.data.order.canonical.orderStatus,'cancelled');assertEq(view.data.order.canonical.cancellationState,'done');assertEq(view.data.order.canonical.refundState,'done');assertEq(view.data.order.method,'simulated_prepaid');assertEq(view.data.order.refundedTotal,x.refund.total);assertEq(view.data.order.netPaid,x.refund.retained);assertEq(view.data.order.allocatedTotal,x.refund.retained);assertEq(view.data.order.primaryCancellation.refundAmount,126000);
 assert.deepEqual(await stocks(x),x.stocksBefore);assertEq((await vehicles(x)).find(v=>v.id===row.vehicle_id)?.unitsAvailable,x.vehicleStock);
 for(const s of specs){await inspect(s,s.previous);assert.deepEqual(await counts(s),evidence.providers.find(v=>v.worker===s.name).after);}
 evidence.transaction={id:x.id,paymentReference:x.paymentReference,total:x.total,refund:x.refund,lines:x.lines,linkedBookings,storedOrderState:order[0].state,publicOrderState:view.data.status,primaryJournalState:journal[0].state,stocksRestored:true,checkoutReplay:x.checkoutReplay,cancelReplay:x.cancelReplay};evidence.restored=true;evidence.result='PASS_API_E5_READONLY_RECONCILIATION';
}finally{writeFileSync('pm030-trans-e5-readonly.json',JSON.stringify(evidence,null,2)+'\n');}
