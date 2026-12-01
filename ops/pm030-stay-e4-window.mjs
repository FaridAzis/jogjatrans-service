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
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'04ef6d544fbd9f402de7086eaf977f03fad69575',expected:null,main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'ebe04fb6-7687-4dd4-a4df-e91e7daf9c64',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Stay E4 actual atomic payment failure on exact synthetic booking; no Trans policy',checks:[],workers:[],result:'PENDING',restored:false};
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
 if(s.provider==='hotel'&&s.attempted)assert.equal(v('BOOKING_EVENT_STAGING_DIAGNOSTICS'),'false');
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
 if(s.provider==='hotel')vars.BOOKING_EVENT_STAGING_DIAGNOSTICS='false';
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

// Not dispatched until preceding E2 evidence proves closure.
// Temporary D1 trigger matches ONLY the new owned fixture's exact primary ID.
// No actual bank charge, no production, no DB history removal.
const run=process.env.RUN_ID;assert.match(run??'',/^\d+$/);
const name='PM030-STY-E4-'+run,email=name.toLowerCase()+'@example.test',trigger='pm030_e4_'+run;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10),date=day(75),end=day(76);
let id,stock,quota,attempted=false,triggerAttempted=false,clean=false;
const stay=specs[0],Sbase=origin(S);
async function req(base,path,method='GET',body,owned=false){
 assert.ok(base===Sbase||base===W);
 assert.ok(base===Sbase?/^\/(?:rooms\?checkIn=\d{4}-\d{2}-\d{2}&checkOut=\d{4}-\d{2}-\d{2}|interop\/origin\/wisata-offer\?destinationId=66&date=\d{4}-\d{2}-\d{2}&qty=1|hotel-bookings(?:\/HB-[A-F0-9]{16}(?:\/origin-checkout)?)?)$/.test(path):method==='GET'&&/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?)$/.test(path));
 const r=await fetch(base+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(owned?{'X-Booking-Email':encodeURIComponent(email)}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function room(){const r=await req(Sbase,'/rooms?checkIn='+date+'&checkOut='+end);assert.equal(r.status,200);const x=r.data.find(x=>x.hotelId==='H08'&&x.roomId==='R0801');assert.ok(x&&Number.isSafeInteger(x.unitsAvailable)&&Number.isSafeInteger(x.totalPrice));return x}
async function ticket(){const r=await req(W,'/destinations/66/availability?date='+date+'&qty=1');assert.equal(r.status,200);return r.data.remaining}
const path=()=>'/hotel-bookings/'+id;
async function owned(suffix=''){const r=await req(Sbase,path()+suffix,'GET',undefined,true);assert.equal(r.status,200);return r.data}
async function exactRows(){return query(stay,'SELECT id,status,source,room_id,payment_status,paid_amount,paid_at FROM bookings WHERE guest_email=? AND guest_name=?',[email,name]);}
try{
 const prev=JSON.parse(readFileSync('verified-e2/pm030-stay-e2-window.json','utf8'));
 assert.equal(prev.result,'PASS_API_BROWSER_RECEIPTS');assert.equal(prev.restored,true);assert.equal(prev.stay.cleaned,true);
 assert.equal(prev.workers[0].provider,'hotel');assert.equal(prev.workers[0].closedVersion,'2f3e7d29-1fbe-4a1e-960e-ad495e289c14');stay.expected=prev.workers[0].closedVersion;
 const rd=await req(W,'/readiness');check('durable isolated Wisata',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const d=await req(W,'/destinations/66');check('exact quota-one synthetic ticket',d.status===200&&Number(d.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(d.data?.name??'')&&d.data.description==='Isolated PM030 batch fixture'&&d.data.daily_quota===1);
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected);const b=await inspect(s,false);s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();s.crons=await schedules(s);assert.deepEqual(s.crons,[]);
  assert.notEqual(s.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');s.before=await count(s);s.item={provider:s.provider,previousVersion:s.expected,before:s.before};e.workers.push(s.item);
 }
 assert.equal((await exactRows()).length,0);
 assert.equal((await query(stay,"SELECT name FROM sqlite_master WHERE type='trigger' AND name=?",[trigger])).length,0);
 check('exact staging D1 and prior E2 closure',true);
 stay.attempted=true;stay.item.temporaryVersion=await deploy(stay,true);
 await sleep(15000);
 const r=await room();stock=r.unitsAvailable;quota=await ticket();assert.ok(stock>=1&&r.totalPrice>0);assert.equal(quota,1);
 const offer=await req(Sbase,'/interop/origin/wisata-offer?destinationId=66&date='+date+'&qty=1');const o=offer.data?.offer;
 assert.ok(offer.status===200&&o?.provider==='wisata'&&o.resourceId==='66'&&o.startDate===date&&o.endDate===date&&o.quantity===1&&Number.isSafeInteger(o.expectedTotalPrice)&&o.expectedTotalPrice>0);
 attempted=true;const created=await req(Sbase,'/hotel-bookings','POST',{hotelId:'H08',roomId:'R0801',guestName:name,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:name});
 assert.equal(created.status,201);id=created.data?.bookingId;assert.match(id,/^HB-[A-F0-9]{16}$/);
 const rows=await exactRows();assert.equal(rows.length,1);assert.equal(rows[0].id,id);assert.equal(rows[0].source,'website');assert.equal(rows[0].room_id,'R0801');assert.equal(rows[0].payment_status,'unpaid');assert.equal(rows[0].paid_amount,0);assert.equal(rows[0].paid_at,null);
 assert.equal((await owned()).guestEmail,email);assert.equal((await room()).unitsAvailable,stock-1);
 e.fixture={id,date,stock,quota,roomTotal:r.totalPrice,addonTotal:o.expectedTotalPrice};
 // The failpoint is created only after unique owned primary identity is verified.
 // Fail closed if the D1 schema cannot prove the guard exists.
 const sql="CREATE TRIGGER "+trigger+" BEFORE UPDATE OF payment_state ON hotel_origin_orders WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid' AND NEW.booking_id='"+id+"' BEGIN SELECT RAISE(ABORT,'PM030 isolated payment failure'); END";
 triggerAttempted=true;await query(stay,sql);
 const installed=await query(stay,"SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?",[trigger]);assert.equal(installed.length,1);assert.ok(installed[0].sql.includes("NEW.booking_id='"+id+"'")&&installed[0].sql.includes("RAISE(ABORT,'PM030 isolated payment failure')"));
 check('payment failpoint installed only for owned synthetic primary',true);
 const payload={method:'qris',consent:true,addons:[o]},failed=await req(Sbase,path()+'/origin-checkout','POST',payload,true),b=failed.data;
 e.checkout={status:failed.status,orderState:b?.status,paymentState:b?.order?.paymentState,lineState:b?.addons?.[0]?.state,errorCode:b?.addons?.[0]?.errorCode};
 check('actual payment failure leaves unpaid order and releases hold',failed.status===200&&b?.status==='REVIEW_REQUIRED'&&b.order?.paymentState==='unpaid'&&b.order.allocatedTotal===0&&b.addons?.length===1&&b.addons[0].state==='RELEASED'&&b.addons[0].voucher===null);
 const lines=await query(stay,'SELECT state,hold_id,error_code FROM hotel_origin_items WHERE booking_id=?',[id]);assert.equal(lines.length,1);assert.equal(lines[0].state,'RELEASED');assert.ok(lines[0].hold_id);
 check('real provider hold existed, release restored quota',await ticket()===quota);
 const replay=await req(Sbase,path()+'/origin-checkout','POST',payload,true);check('same failed request replays without payment or new hold',replay.status===200&&JSON.stringify(replay.data)===JSON.stringify(b));
 const paid=await exactRows();assert.equal(paid.length,1);assert.equal(paid[0].paid_amount,0);assert.equal(paid[0].paid_at,null);assert.equal(paid[0].payment_status,'unpaid');
 const cancel=await req(Sbase,path(),'DELETE',{reason:'Synthetic isolated failed payment cleanup'},true);assert.equal(cancel.status,200);assert.equal(cancel.data?.refund?.amount,0);
 assert.equal((await owned()).status,'cancelled');assert.equal((await room()).unitsAvailable,stock);assert.equal(await ticket(),quota);
 check('both inventories restored and no simulated charge',true);
 assert.deepEqual(await count(specs[1]),specs[1].before);check('Trans unchanged',true);
 clean=true;e.result='PASS_API_ONLY';
}finally{
 try{
  if(attempted&&!clean&&stay.db){
   const rows=await exactRows();
   if(rows.length===1&&rows[0].id===id&&rows[0].payment_status==='unpaid'){
    const b=await owned('/origin-checkout');
    if(rows[0].status==='confirmed'&&(!b.order||b.status==='REVIEW_REQUIRED'&&!b.order.processing&&b.addons.every(l=>['RELEASED','HOLD_FAILED'].includes(l.state)))){const r=await req(Sbase,path(),'DELETE',{reason:'Synthetic failed payment recovery'},true);assert.equal(r.status,200);}
    clean=(await owned()).status==='cancelled'&&(await room()).unitsAvailable===stock&&await ticket()===quota;
   }
  }
 }finally{
  try{
   // Remove only the exact generated temporary trigger; never delete audit rows.
   if(triggerAttempted&&stay.db){await query(stay,'DROP TRIGGER IF EXISTS '+trigger);assert.equal((await query(stay,"SELECT name FROM sqlite_master WHERE type='trigger' AND name=?",[trigger])).length,0);e.failpointRemoved=true;}
   if(stay.attempted&&(!attempted||clean)){stay.item.closedVersion=await deploy(stay,false);stay.item.restored=true;e.restored=true;}
   e.cleaned=clean||!attempted;e.requiresManualRecovery=!e.cleaned||stay.attempted&&!e.restored;
  }finally{writeFileSync('pm030-stay-e4.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
 }
}
