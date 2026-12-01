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
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'04ef6d544fbd9f402de7086eaf977f03fad69575',expected:'3604c979-fe7a-4c83-a992-ad9ce4ceb891',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'ebe04fb6-7687-4dd4-a4df-e91e7daf9c64',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Recover exact existing Stay E5 cancellation, verify E3/E5 journals; no new booking/payment',checks:[],workers:[],result:'PENDING',restored:false};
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
 if(s.provider==='hotel'){for(const k of flags){assert.equal(v(k),enabled?'true':'false','Unexpected origin flag '+k);}assert.equal(v('LODGING_SIMULATED_PAYMENT_ENABLED'),'false');assert.equal(v('INTEROP_CANCEL_ENABLED'),'false');}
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
 const vars={...s.vars};assert.equal(s.provider,'hotel');for(const k of flags)vars[k]=enabled?'true':'false';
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

const oldRun='46605608885',email='pm030-sty-e35-'+oldRun+'@example.test',name='PM030-STY-E35-'+oldRun;
const ids={E3:'HB-7008938E39090262',E5:'HB-4A40B4A74CFFE912'};
async function request(path,method='GET',body){
 assert.ok(/^\/hotel-bookings\/HB-4A40B4A74CFFE912(?:\/origin-checkout|\/origin-cancel-all)?$/.test(path));
 assert.ok(method==='GET'||method==='POST'&&path.endsWith('/origin-cancel-all'));
 const r=await fetch(origin(S)+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:origin(S),Accept:'application/json','X-Booking-Email':encodeURIComponent(email),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal(r.status,200,'Owned recovery HTTP '+r.status);return r.json();
}
async function verifyStock(item){
 const next=new Date(Date.parse(item.date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const r=await fetch(origin(S)+'/api/v1/rooms?checkIn='+item.date+'&checkOut='+next,{redirect:'error',signal:AbortSignal.timeout(45000)});assert.equal(r.status,200);assert.equal((await r.json()).find(x=>x.hotelId==='H08'&&x.roomId==='R0801')?.unitsAvailable,item.stockBefore);
 const q=await fetch(W+'/api/v1/destinations/66/availability?date='+item.date+'&qty=1',{redirect:'error',signal:AbortSignal.timeout(45000)});assert.equal(q.status,200);assert.equal((await q.json()).remaining,1);
}
let safe=false;
try{
 const prior=JSON.parse(readFileSync('failed-stay/pm030-stay-e35-window.json','utf8'));
 assert.equal(prior.restored,false);assert.equal(prior.requiresManualRecovery,true);assert.equal(prior.stay.createAttempts,2);
 assert.equal(prior.workers[0].temporaryVersion,specs[0].expected);
 assert.equal(prior.stay.cases.length,2);for(const item of prior.stay.cases){assert.equal(item.id,ids[item.label]);assert.equal(item.roomTotal,1500000);assert.equal(item.addonTotal,10000);assert.equal(item.stockBefore,25);}
 assert.ok(prior.stay.checks.find(x=>x.label==='E3 owner declines and both inventories restored')?.pass);assert.ok(prior.stay.checks.find(x=>x.label==='E5 one simulated payment exact allocation and Wisata voucher')?.pass);
 const rd=await fetch(W+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});assert.equal(rd.status,200);const ready=await rd.json();assert.ok(ready.ready&&ready.durableStorage&&ready.simulation);
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected);const b=await inspect(s,s.provider==='hotel');
  s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();s.crons=await schedules(s);assert.deepEqual(s.crons,[]);
  s.before=await count(s);s.item={provider:s.provider,previousVersion:s.expected,before:s.before};e.workers.push(s.item);
 }
 const stay=specs[0],own=await query(stay,"SELECT id,status,payment_status,paid_amount,refund_amount,source,room_id,check_in_date FROM bookings WHERE guest_email=? AND guest_name=?",[email,name]);assert.equal(own.length,2);
 for(const item of prior.stay.cases){const b=own.find(x=>x.id===item.id);assert.ok(b&&b.source==='website'&&b.room_id==='R0801'&&b.check_in_date===item.date);}
 const x=own.find(x=>x.id===ids.E3),y=own.find(x=>x.id===ids.E5);
 assert.equal(x.status,'cancelled');assert.equal(x.paid_amount,0);assert.equal(x.refund_amount,0);assert.ok(['confirmed','cancelled'].includes(y.status)&&y.paid_amount===1500000);
 check('exact failed-run records and staging bindings verified',true);
 const p='/hotel-bookings/'+ids.E5,primary=await request(p),basket=await request(p+'/origin-checkout');
 assert.equal(primary.guestEmail,email);assert.equal(primary.guestName,name);assert.equal(primary.roomId,'R0801');
 assert.ok(['CONFIRMED','CANCEL_PENDING','CANCELLED'].includes(basket.status)&&basket.order?.paymentState==='paid'&&basket.order.totalPrice===1510000&&basket.addons?.length===1&&basket.addons[0].provider==='wisata'&&basket.addons[0].totalPrice===10000);
 const body={consent:true,cancelAll:true};
 const f=basket.status==='CANCELLED'?basket:await request(p+'/origin-cancel-all','POST',body);
 e.recovery={status:f.status,paymentState:f.order?.canonical?.paymentState,refundedTotal:f.order?.refundedTotal,pendingAllocation:f.order?.pendingAllocation,addonCancellationState:f.addons?.[0]?.cancellationState,addonCancellationError:f.addons?.[0]?.cancellationError,primaryState:f.order?.primaryCancellation?.state};
 check('existing E5 refund exactly 755000; no new payment',f.status==='CANCELLED'&&f.order.canonical.paymentState==='partially_refunded'&&f.order.refundedTotal===755000&&f.order.settlementReversedTotal===755000&&f.order.pendingAllocation===0&&f.addons[0].refund?.amount===5000&&f.addons[0].voucher===null);
 const replay=await request(p+'/origin-cancel-all','POST',body);
 check('same cancellation replay and GET',JSON.stringify(replay)===JSON.stringify(f)&&JSON.stringify(await request(p+'/origin-checkout'))===JSON.stringify(f));
 for(const item of prior.stay.cases){
  await verifyStock(item);
  const rows=await query(stay,'SELECT status,paid_amount,refund_amount FROM bookings WHERE id=?',[item.id]);assert.equal(rows.length,1);assert.equal(rows[0].status,'cancelled');
  const orders=await query(stay,'SELECT payment_state,owner FROM hotel_origin_orders WHERE booking_id=?',[item.id]);assert.equal(orders.length,1);assert.equal(orders[0].owner,null);
  const lines=await query(stay,'SELECT state,provider,hold_id FROM hotel_origin_items WHERE booking_id=?',[item.id]);assert.equal(lines.length,1);assert.equal(lines[0].provider,'wisata');assert.ok(lines[0].hold_id);
  const journals=await query(stay,'SELECT state,refund_amount FROM hotel_origin_cancellations WHERE booking_id=?',[item.id]);
  const primary=await query(stay,'SELECT state,refund_amount FROM hotel_origin_primary_cancellations WHERE booking_id=?',[item.id]);
  if(item.label==='E3'){assert.equal(rows[0].paid_amount,0);assert.equal(rows[0].refund_amount,0);assert.equal(orders[0].payment_state,'unpaid');assert.equal(lines[0].state,'RELEASED');assert.equal(journals.length,0);assert.equal(primary.length,0);}
  else{assert.equal(rows[0].paid_amount,1500000);assert.equal(rows[0].refund_amount,750000);assert.equal(orders[0].payment_state,'paid');assert.equal(journals.length,1);assert.equal(journals[0].state,'done');assert.equal(journals[0].refund_amount,5000);assert.equal(primary.length,1);assert.equal(primary[0].state,'done');assert.equal(primary[0].refund_amount,750000);}
 }
 check('both exact fixture stocks and durable journals restored',true);
 for(const s of specs)assert.deepEqual(await count(s),s.before);check('no new primary booking or provider receipts',true);safe=true;e.cleaned=true;
 stay.attempted=true;stay.item.closedVersion=await deploy(stay,false);stay.item.restored=true;
 assert.deepEqual(await count(stay),stay.before);assert.equal(await active(specs[1]),specs[1].expected);
 e.restored=true;e.result='PASS_API_ONLY';
}finally{
 e.requiresManualRecovery=!safe||!e.restored;
 writeFileSync('pm030-stay-e35-recovery.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));
}
