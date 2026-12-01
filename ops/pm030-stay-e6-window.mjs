// Staging-only, existing reader credentials; no inventory or payment mutations.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,api=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&api);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const specs=[
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'6ab30b82f56e7a5190097576a2d1ab56750f9ae0',expected:'8d6c8ce0-482b-49ed-9bbb-6521a1628357',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'ebe04fb6-7687-4dd4-a4df-e91e7daf9c64',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Stay E6 controlled loss of real provider confirmation response; two date-distinct Wisata lines, no Trans policy',checks:[],workers:[],result:'PENDING',restored:false};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label);};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100);return v[0].version_id;
}
async function query(s,sql,params=[]){
 assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;
}
async function schedules(s){
 const x=await cf('/workers/scripts/'+s.name+'/schedules');
 const rows=Array.isArray(x)?x:x?.schedules;
 assert.ok(Array.isArray(rows),'Unexpected cron metadata');
 return rows.map(x=>x.cron).sort();
}
async function inspect(s,enabled){
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
 const v=k=>b.find(x=>x.name===k&&x.type==='plain_text')?.text;
 assert.equal(v('BOOKING_EVENT_SCOPE'),'staging');
 for(const k of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED',...(s.provider==='transport'?['INTEROP_CANCEL_ENABLED']:[])])assert.equal(v(k),'false','Unsafe flag '+s.name+':'+k);
 if(s.provider==='hotel'){for(const k of flags){if(enabled)assert.equal(v(k),'true');else if(s.attempted)assert.equal(v(k),s.vars[k]??'false');else assert.notEqual(v(k),'true','Previously enabled '+k);}assert.equal(v('LODGING_SIMULATED_PAYMENT_ENABLED'),'false');assert.equal(v('INTEROP_CANCEL_ENABLED'),'false');}
 if(s.provider==='hotel'){if(s.attempted){assert.equal(v('BOOKING_EVENT_STAGING_DIAGNOSTICS'),'false');assert.equal(v('HOTEL_ORIGIN_STAGING_E6_ENABLED'),enabled?'true':'false');assert.equal(v('HOTEL_ORIGIN_STAGING_E6_BOOKING_ID'),enabled?id:'');}else assert.notEqual(v('HOTEL_ORIGIN_STAGING_E6_ENABLED'),'true');}
 for(const [k,val] of Object.entries(s.urls))assert.equal(v(k),val);
 for(const k of ['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_'+s.peerProvider.toUpperCase()+'_TOKEN','BOOKING_EVENT_WISATA_TOKEN'])assert.ok(b.some(x=>x.name===k&&x.type==='secret_text'),'Missing existing reader '+k);
 if(s.secrets)assert.deepEqual(b.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),s.secrets);
 return b;
}
async function count(s){
 const out={};for(const t of s.tables)out[t]=(await query(s,'SELECT COUNT(*) n FROM '+t))[0].n;return out;
}
async function deploy(s,enabled){
 const vars={...s.vars};assert.equal(s.provider,'hotel');for(const k of flags)vars[k]=enabled?'true':s.vars[k]??'false';
 if(s.provider==='hotel'){vars.BOOKING_EVENT_STAGING_DIAGNOSTICS='false';vars.HOTEL_ORIGIN_STAGING_E6_ENABLED=enabled?'true':'false';vars.HOTEL_ORIGIN_STAGING_E6_BOOKING_ID=enabled?id:'';}
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars,triggers:{crons:s.crons}};
 if(s.provider==='hotel')cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const label='PM030 staged event scheduler '+(enabled?'open':'closed')+' '+s.sha;
 writeFileSync(s.folder+'/wrangler.pm030-events.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-events.jsonc','--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed '+s.name);
 const v=await active(s),m=await cf('/workers/scripts/'+s.name+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],label);
 await inspect(s,enabled);
 assert.deepEqual(await schedules(s),s.crons);
 return v;
}
async function snapshot(s){
 const state=await query(s,'SELECT provider,sync_state,last_attempt_ms,last_success_ms,next_attempt_ms,failures FROM booking_event_sync_state WHERE scope=? ORDER BY provider',['staging']);
 const cursors=await query(s,'SELECT provider,COUNT(*) n,MAX(sequence) cursor FROM booking_event_inbox WHERE scope=? GROUP BY provider ORDER BY provider',['staging']);
 return {state,cursors};
}


const run=process.env.RUN_ID;assert.match(run??'',/^\d+$/);
const name='PM030-STY-E6-'+run,email=name.toLowerCase()+'@example.test';
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10),dates=[day(80),day(81)],end=day(82);
let id,stock,attempted=false,clean=false;
const stay=specs[0],Sbase=origin(S);
async function aliasPreflight(){
 const token=process.env.VERCEL_STAGING_TOKEN;assert.ok(token,'Missing protected Vercel staging token');
 const r=await fetch('https://api.vercel.com/v13/deployments/'+encodeURIComponent(new URL(W).hostname)+'?teamId=team_g40r9bEhsqcHxL9YzC0pyesl',{redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
 assert.equal(r.status,200,'Vercel alias lookup');const d=await r.json();
 assert.equal(d.id??d.uid,'dpl_AKtkS2V1oRMBxjz9Cb3VvpMzfjcC','Exact cancellation-enabled alias required');
 assert.equal(d.projectId,'prj_zmCIx1f1ETAUPvtOL85tamzOsvTp');assert.equal(d.readyState,'READY');assert.equal(d.meta?.githubCommitSha,'ac67fe718a93f774728b0d0bd6f91d2824fd5973');
}
async function req(base,path,method='GET',body,owned=false){
 assert.ok(base===Sbase||base===W);
 assert.ok(base===Sbase?/^\/(?:rooms\?checkIn=\d{4}-\d{2}-\d{2}&checkOut=\d{4}-\d{2}-\d{2}|interop\/origin\/wisata-offer\?destinationId=66&date=\d{4}-\d{2}-\d{2}&qty=1|hotel-bookings(?:\/HB-[A-F0-9]{16}(?:\/origin-checkout|\/origin-reconcile|\/origin-cancel-all)?)?)$/.test(path):method==='GET'&&/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?)$/.test(path));
 const r=await fetch(base+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(owned?{'X-Booking-Email':encodeURIComponent(email)}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function room(){const r=await req(Sbase,'/rooms?checkIn='+dates[0]+'&checkOut='+end);assert.equal(r.status,200);const x=r.data.find(x=>x.hotelId==='H08'&&x.roomId==='R0801');assert.ok(x&&Number.isSafeInteger(x.unitsAvailable)&&Number.isSafeInteger(x.totalPrice));return x}
async function quota(date){const r=await req(W,'/destinations/66/availability?date='+date+'&qty=1');assert.equal(r.status,200);return r.data.remaining}
const path=()=>'/hotel-bookings/'+id;
async function owned(suffix=''){const r=await req(Sbase,path()+suffix,'GET',undefined,true);assert.equal(r.status,200);return r.data}
async function exactRows(){return query(stay,'SELECT id,status,source,room_id,payment_status,paid_amount,paid_at,refund_amount FROM bookings WHERE guest_email=? AND guest_name=?',[email,name]);}
async function reconcile(){const r=await req(Sbase,path()+'/origin-reconcile','POST',{},true);assert.equal(r.status,200);return r.data}
async function restoreOwned(){
 const rows=await exactRows();assert.equal(rows.length,1);assert.equal(rows[0].id,id);const p=await owned();assert.equal(p.guestEmail,email);assert.equal(p.guestName,name);
 if(p.status!=='cancelled'){
  let b=await owned('/origin-checkout');
  if(p.payment.status==='unpaid'&&(!b.order||b.status==='REVIEW_REQUIRED'&&!b.order.processing&&b.addons.every(l=>['RELEASED','HOLD_FAILED'].includes(l.state)))){
   const r=await req(Sbase,path(),'DELETE',{reason:'Synthetic E6 unpaid cleanup'},true);assert.equal(r.status,200);
  }else if(p.payment.status==='paid'){
   if(b.status==='UNKNOWN')b=await reconcile();
   assert.ok(['CONFIRMED','CANCEL_PENDING'].includes(b.status),'Uncertain paid fixture, preserve recovery');
   await aliasPreflight();
   const r=await req(Sbase,path()+'/origin-cancel-all','POST',{consent:true,cancelAll:true},true);assert.equal(r.status,200);assert.equal(r.data?.status,'CANCELLED');
  }else throw Error('Uncertain owned fixture, preserve recovery');
 }
 assert.equal((await owned()).status,'cancelled');assert.equal((await room()).unitsAvailable,stock);for(const date of dates)assert.equal(await quota(date),1);clean=true;
}
try{
 const prev=JSON.parse(readFileSync('verified-e4/pm030-stay-e4.json','utf8'));
 assert.equal(prev.result,'PASS_API_ONLY');assert.equal(prev.restored,true);assert.equal(prev.cleaned,true);assert.equal(prev.failpointRemoved,true);assert.equal(prev.workers[0].closedVersion,stay.expected);
 await aliasPreflight();check('exact cancellation-enabled Wisata alias active',true);
 const rd=await req(W,'/readiness');check('durable isolated Wisata',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const d=await req(W,'/destinations/66');check('exact quota-one synthetic ticket',d.status===200&&Number(d.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(d.data?.name??'')&&d.data.description==='Isolated PM030 batch fixture'&&d.data.daily_quota===1);
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected);const b=await inspect(s,false);s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();s.crons=await schedules(s);assert.deepEqual(s.crons,[]);
  assert.notEqual(s.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');s.before=await count(s);s.item={provider:s.provider,previousVersion:s.expected,before:s.before};e.workers.push(s.item);
 }
 assert.equal((await exactRows()).length,0);
 check('exact staging Worker versions and previous E4 closure',true);
 const r=await room();stock=r.unitsAvailable;assert.ok(stock>=1&&r.totalPrice>0);for(const date of dates)assert.equal(await quota(date),1);
 attempted=true;const created=await req(Sbase,'/hotel-bookings','POST',{hotelId:'H08',roomId:'R0801',guestName:name,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:dates[0],checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:name});
 assert.equal(created.status,201);id=created.data?.bookingId;assert.match(id,/^HB-[A-F0-9]{16}$/);
 const rows=await exactRows();assert.equal(rows.length,1);assert.equal(rows[0].id,id);assert.equal(rows[0].source,'website');assert.equal(rows[0].room_id,'R0801');assert.equal(rows[0].payment_status,'unpaid');assert.equal(rows[0].paid_amount,0);assert.equal(rows[0].paid_at,null);assert.equal((await owned()).guestEmail,email);assert.equal((await room()).unitsAvailable,stock-1);
 e.fixture={id,dates,end,stock,roomTotal:r.totalPrice};
 stay.attempted=true;stay.item.temporaryVersion=await deploy(stay,true);await sleep(15000);await aliasPreflight();
 const offers=[];
 for(const date of dates){const q=await req(Sbase,'/interop/origin/wisata-offer?destinationId=66&date='+date+'&qty=1');const o=q.data?.offer;assert.ok(q.status===200&&o?.provider==='wisata'&&o.resourceId==='66'&&o.startDate===date&&o.endDate===date&&o.quantity===1&&Number.isSafeInteger(o.expectedTotalPrice)&&o.expectedTotalPrice>0);offers.push(o);}
 assert.notEqual(offers[0].offerId,offers[1].offerId);const total=r.totalPrice+offers.reduce((n,o)=>n+o.expectedTotalPrice,0);
 e.fixture.total=total;const payload={method:'qris',consent:true,addons:offers};
 const q=await req(Sbase,path()+'/origin-checkout','POST',payload,true),b=q.data;
 const first=b?.addons?.find(l=>l.itemId==='STY-'+id+'-L1'),second=b?.addons?.find(l=>l.itemId==='STY-'+id+'-L2');
 e.initial={http:q.status,state:b?.status,orderStatus:b?.orderStatus,first:first?.state,second:second?.state,pendingAllocation:b?.order?.pendingAllocation};
 check('one lost confirmation is unknown, not sold-out, other real line confirms',q.status===200&&b?.status==='UNKNOWN'&&b.orderStatus==='pending_confirmation'&&b.order?.paymentState==='paid'&&b.order.totalPrice===total&&first?.state==='CONFIRM_UNKNOWN'&&first.errorCode==='OUTCOME_UNKNOWN'&&first.voucher===null&&second?.state==='CONFIRMED'&&!!second.voucher?.code&&b.order.pendingAllocation===first.totalPrice);
 const linesBefore=await query(stay,'SELECT item_id,hold_id,state FROM hotel_origin_items WHERE booking_id=? ORDER BY item_id',[id]);assert.equal(linesBefore.length,2);assert.ok(linesBefore.every(l=>l.hold_id));
 const paidBefore=await exactRows();assert.equal(paidBefore[0].paid_amount,r.totalPrice);assert.ok(paidBefore[0].paid_at);
 const retry=await req(Sbase,path()+'/origin-checkout','POST',payload,true);check('same checkout while unknown does not re-pay or create new holds',retry.status===200&&JSON.stringify(retry.data)===JSON.stringify(b));
 const reconciled=await reconcile();check('ordinary authenticated GET reconciliation confirms both vouchers with same payment',reconciled.status==='CONFIRMED'&&reconciled.order.paymentReference===b.order.paymentReference&&reconciled.order.totalPrice===total&&reconciled.order.allocatedTotal===total&&reconciled.order.pendingAllocation===0&&reconciled.addons.length===2&&reconciled.addons.every(l=>l.state==='CONFIRMED'&&l.paymentState==='paid'&&l.voucher?.code)&&new Set(reconciled.addons.map(l=>l.voucher.code)).size===2);
 const after=await query(stay,'SELECT item_id,hold_id,state FROM hotel_origin_items WHERE booking_id=? ORDER BY item_id',[id]);assert.deepEqual(after.map(l=>[l.item_id,l.hold_id]),linesBefore.map(l=>[l.item_id,l.hold_id]));assert.deepEqual(await exactRows(),paidBefore);
 for(const date of dates)assert.equal(await quota(date),0);
 const finalReplay=await req(Sbase,path()+'/origin-checkout','POST',payload,true);check('reconciled same checkout idempotent',finalReplay.status===200&&JSON.stringify(finalReplay.data)===JSON.stringify(reconciled));
 await aliasPreflight();const cancelled=await req(Sbase,path()+'/origin-cancel-all','POST',{consent:true,cancelAll:true},true);
 check('exact full refund and cancellation of both confirmed lines',cancelled.status===200&&cancelled.data?.status==='CANCELLED'&&cancelled.data.order?.refundedTotal===total&&cancelled.data.order?.pendingAllocation===0&&cancelled.data.addons.every(l=>l.state==='CANCELLED'&&l.voucher===null&&l.refund?.amount===l.totalPrice));
 await restoreOwned();
 const journals=await query(stay,'SELECT state,refund_amount FROM hotel_origin_cancellations WHERE booking_id=?',[id]);assert.equal(journals.length,2);assert.ok(journals.every(l=>l.state==='done'));assert.equal(journals.reduce((n,l)=>n+l.refund_amount,0),total-r.totalPrice);
 const primary=await query(stay,'SELECT state,refund_amount FROM hotel_origin_primary_cancellations WHERE booking_id=?',[id]);assert.equal(primary.length,1);assert.equal(primary[0].state,'done');assert.equal(primary[0].refund_amount,r.totalPrice);
 check('durable exact journals and stock restoration',true);assert.deepEqual(await count(specs[1]),specs[1].before);check('Trans unchanged',true);
 e.result='PASS_CONTROLLED_RESPONSE_LOSS';
}finally{
 try{if(attempted&&!clean&&id&&stay.db)await restoreOwned();}
 finally{
  try{if(stay.attempted&&clean){stay.item.closedVersion=await deploy(stay,false);stay.item.restored=true;e.restored=true;}else if(!stay.attempted)e.restored=true;
   e.cleaned=clean||!attempted;e.requiresManualRecovery=!e.cleaned||!e.restored;
  }finally{writeFileSync('pm030-stay-e6.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
 }
}
