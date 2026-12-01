// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'7128b15e-8660-475d-8005-0de94d19e747',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'5d78180d4438465d51eb28bea7dec5a40197b108',previous:'8e507f79-4e90-49de-85b9-716373574034',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Actual Trans E3 scoped stale price and E4 atomic payment rollback; no production',result:'PENDING',providers:[],restored:false};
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
async function inspect(s,version,opened=false){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.ok(opened&&((s.name===T&&openFlags.includes(key))||(s.name===S&&key==='LODGING_SIMULATED_PAYMENT_ENABLED'))?vars[key]==='true':vars[key]===undefined||vars[key]==='false','Unexpected gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){assert.deepEqual(vars,opened?{...s.vars,...Object.fromEntries((s.name===T?openFlags:['LODGING_SIMULATED_PAYMENT_ENABLED']).map(k=>[k,'true']))}:s.vars,'Staging plain bindings changed');assert.deepEqual(secretNames,s.secretNames,'Staging secret names changed');}
 return {vars,secretNames};
}
async function counts(s){
 assert.ok(s.db&&!deny.has(s.db));
 const out={};
 for(const table of s.tables){const r=await cf('/d1/database/'+s.db+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});const n=r[0]?.results?.[0]?.n;assert.ok(Number.isSafeInteger(n)&&n>=0);out[table]=n;}
 return out;
}
const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
const stay=specs[0],trans=specs[1];let started=false;const attempted=[];
async function deploy(s,opened){
 const flags=s.name===T?openFlags:['LODGING_SIMULATED_PAYMENT_ENABLED'];
 const vars=opened?{...s.vars,...Object.fromEntries(flags.map(k=>[k,'true']))}:s.vars;
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars,triggers:{crons:[]}};
 if(s.name===S)cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const configFile='wrangler.pm030-trans-e34.jsonc';writeFileSync(s.folder+'/'+configFile,JSON.stringify(cfg),{mode:0o600});assert.ok(existsSync(resolve(s.folder,configFile)),'Generated config missing before deploy');
 const label='PM030 TRN E34 '+(opened?'open ':'closed ')+s.sha+' '+run;
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config',configFile,'--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 if(r.status!==0){const msg=String(r.stderr??'')+'\n'+String(r.stdout??'');s.item.deployFailure={exitCode:r.status,configExists:existsSync(resolve(s.folder,configFile)),category:/config.*(not found|does not exist)|ENOENT/i.test(msg)?'CONFIG_NOT_FOUND':/authentication|unauthorized|\b403\b/i.test(msg)?'AUTHORIZATION':/rate.limit|\b429\b/i.test(msg)?'RATE_LIMIT':'OTHER_WRANGLER_ERROR'};throw Error('Staging deploy failed '+s.name+' '+s.item.deployFailure.category);}const v=await active(s);
 const meta=await cf('/workers/scripts/'+s.name+'/versions/'+v);assert.equal(meta.annotations?.['workers/message'],label);await inspect(s,v,opened);return v;
}
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
const cases=[];evidence.cases=cases;
const date=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
const assertEq=(a,b,msg)=>assert.equal(a,b,msg);
async function call(base,path,method='GET',body,headers={}){
 assert.ok([origin(S),origin(T)].includes(base));assert.ok(path.startsWith('/api/v1/'));
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
const Tbase=origin(T),Sbase=origin(S);
async function stock(x){const a=await call(Sbase,'/api/v1/rooms?checkIn='+x.date+'&checkOut='+x.end);assertEq(a.status,200);const r=a.data.find(y=>y.hotelId==='H08'&&y.roomId==='R0802');assert.ok(r&&Number.isSafeInteger(r.unitsAvailable));return r.unitsAvailable;}
async function vehicles(x){const r=await call(Tbase,'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:x.date,endDate:x.end,type:'motor',withDriver:'false'}));assertEq(r.status,200);return r.data.vehicles;}
async function own(x){
 const rows=await query(trans,"SELECT b.booking_id,b.access_token,b.status,b.vehicle_id,b.total_price,p.payment_status,p.paid_at,p.paid_by FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.idempotency_key=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.start_date=? AND b.end_date=? AND b.with_driver=0",[x.key,x.name,x.date,x.end]);
 assert.ok(rows.length<=1);return rows[0];
}
function endpoint(id){assert.match(id,/^RT-[A-F0-9]{10}$/);return '/api/v1/rentals/bookings/'+id;}
async function safeCleanup(x){
 // Remove only the exact generated failpoint, never touch payment data or audit history.
 if(x.trigger){await query(trans,'DROP TRIGGER IF EXISTS '+x.trigger,[]);assertEq((await query(trans,"SELECT name FROM sqlite_master WHERE type='trigger' AND name=?",[x.trigger])).length,0);x.triggerRemoved=true;}
 const row=await own(x);if(!row){assert.ok(!x.createConfirmed);x.cleaned=true;return;}
 x.id=row.booking_id;const path=endpoint(row.booking_id),h={'X-Booking-Token':row.access_token};
 assert.ok(row.payment_status===null||row.payment_status==='unpaid');assertEq(row.paid_at,null);assertEq(row.paid_by,null);
 const basket=await call(Tbase,path+'/origin-checkout','GET',undefined,h);assertEq(basket.status,200);
 if(row.status!=='cancelled'){
  if(basket.data.status==='NONE'){
   for(const table of ['rental_origin_orders','rental_origin_items','rental_addon_orders','rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations','rental_origin_recovery','interop_holds'])assertEq((await query(trans,'SELECT COUNT(*) n FROM '+table+' WHERE booking_id=?',[row.booking_id]))[0].n,0);
   await query(trans,"UPDATE rental_bookings SET status='cancelled' WHERE booking_id=? AND idempotency_key=? AND customer_name=? AND status='recorded' AND NOT EXISTS(SELECT 1 FROM rental_booking_options p WHERE p.booking_id=rental_bookings.booking_id AND (p.payment_status<>'unpaid' OR p.paid_at IS NOT NULL OR p.paid_by IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM rental_origin_orders o WHERE o.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM interop_holds i WHERE i.booking_id=rental_bookings.booking_id) RETURNING booking_id",[row.booking_id,x.key,x.name]);
  }else{
   assertEq(basket.data.status,'REVIEW_REQUIRED');assertEq(basket.data.order.paymentState,'unpaid');assertEq(basket.data.order.processing,false);
   assert.ok(basket.data.addons.every(i=>['RELEASED','HOLD_FAILED'].includes(i.state)));
   const z=await call(Tbase,path+'/origin-cancel-all','POST',{consent:true,cancelAll:true},h);assertEq(z.status,200);assertEq(z.data.status,'CANCELLED');assertEq(z.data.order.refundedTotal,0);
  }
 }
 const check=await own(x);assertEq(check.status,'cancelled');assert.ok(check.payment_status===null||check.payment_status==='unpaid');assertEq(check.paid_at,null);
 if(x.cacheAdjusted){const r=await query(trans,"UPDATE rental_addon_offers SET offer_json=? WHERE booking_id=? AND provider='hotel' AND offer_key=? AND offer_json=? RETURNING offer_key",[x.originalJson,row.booking_id,x.offerKey,x.adjustedJson]);assertEq(r.length,1);x.cacheRestored=true;delete x.originalJson;delete x.adjustedJson;delete x.offerKey;}
 if(x.hotelStock!==undefined)assertEq(await stock(x),x.hotelStock,'hotel stock restored');
 if(x.vehicleStock!==undefined)assertEq((await vehicles(x)).find(v=>v.id===row.vehicle_id)?.unitsAvailable,x.vehicleStock,'rental stock restored');
 for(const table of ['rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations'])assertEq((await query(trans,'SELECT COUNT(*) n FROM '+table+' WHERE booking_id=?',[row.booking_id]))[0].n,0);
 const lines=await query(trans,'SELECT item_id,state,hold_id,error_code FROM rental_origin_items WHERE booking_id=?',[row.booking_id]);
 for(const line of lines){assert.ok(['RELEASED','HOLD_FAILED'].includes(line.state));if(line.hold_id){const p=await query(stay,'SELECT state,total_price FROM lodging_holds WHERE id=?',[line.hold_id]);assertEq(p.length,1);assertEq(p[0].state,'cancelled');assertEq((await query(stay,'SELECT COUNT(*) n FROM lodging_simulated_payments WHERE hold_id=?',[line.hold_id]))[0].n,0);x.holdId=line.hold_id;x.actualHeldPrice=p[0].total_price;}}
 x.cleaned=true;
}
async function runCase(label,offset){
 const x={label,date:date(offset),end:date(offset+1),name:'PM030-TRN-'+label+'-'+run,key:'pm030-trn-'+label.toLowerCase()+'-'+run,stage:'availability',result:'PENDING',cleaned:false};cases.push(x);
 try{
  x.hotelStock=await stock(x);assert.ok(x.hotelStock>=1);const v=(await vehicles(x)).find(v=>v.available&&v.unitsAvailable>=2);assert.ok(v&&Number.isSafeInteger(v.totalPrice));x.vehicleStock=v.unitsAvailable;x.primaryTotal=v.totalPrice;
  x.stage='create';const r=await call(Tbase,'/api/v1/rentals/bookings','POST',{vehicleId:v.id,startDate:x.date,endDate:x.end,withDriver:false,customerName:x.name,customerPhone:'080000000000',expectedTotalPrice:v.totalPrice},{'Idempotency-Key':x.key});x.createHttp=r.status;assert.ok([200,201].includes(r.status));assert.ok(r.data?.bookingId&&r.data?.accessToken);x.createConfirmed=true;x.id=r.data.bookingId;
  const row=await own(x);assertEq(row.booking_id,x.id);assertEq(row.status,'recorded');assertEq(row.payment_status,'unpaid');assertEq(r.data.originCheckout,true);assert.ok(r.data.directBookingProviders.includes('hotel'));
  const h={'X-Booking-Token':r.data.accessToken},path=endpoint(x.id);
  x.stage='offers';const offers=await call(Tbase,path+'/options','POST',{provider:'hotel',directAction:'offers',region:'Sleman',startDate:x.date,endDate:x.end,quantity:1},h);x.offersHttp=offers.status;assertEq(offers.status,200);
  const o=offers.data.offers.find(y=>y.resourceId==='R0802');assert.ok(o&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);assert.match(o.offerKey,/^[a-f0-9]{64}$/);x.addonPrice=o.totalPrice;
  let expected=o.totalPrice;
  if(label==='E3'){
   // Simulate stale consumer quote on ONLY the synthetic cache row; real signed provider offer remains unchanged.
   const cache=await query(trans,"SELECT offer_json FROM rental_addon_offers WHERE booking_id=? AND provider='hotel' AND offer_key=?",[x.id,o.offerKey]);assertEq(cache.length,1);const parsed=JSON.parse(cache[0].offer_json);assertEq(parsed.total_price,o.totalPrice);assertEq(parsed.resource_id,'R0802');
   x.originalJson=cache[0].offer_json;parsed.total_price++;x.adjustedJson=JSON.stringify(parsed);x.offerKey=o.offerKey;expected++;
   x.stage='stale-cache';const adjusted=await query(trans,"UPDATE rental_addon_offers SET offer_json=? WHERE booking_id=? AND provider='hotel' AND offer_key=? AND offer_json=? RETURNING offer_key",[x.adjustedJson,x.id,o.offerKey,x.originalJson]);assertEq(adjusted.length,1);x.cacheAdjusted=true;
  }else{
   x.stage='failpoint';x.trigger='pm030_trn_e4_'+run;assert.match(x.trigger,/^pm030_trn_e4_\d+$/);assert.match(x.id,/^RT-[A-F0-9]{10}$/);
   assertEq((await query(trans,"SELECT name FROM sqlite_master WHERE type='trigger' AND name=?",[x.trigger])).length,0);
   await query(trans,"CREATE TRIGGER "+x.trigger+" BEFORE UPDATE OF payment_state ON rental_origin_orders WHEN OLD.payment_state='unpaid' AND NEW.payment_state='paid' AND NEW.booking_id='"+x.id+"' BEGIN SELECT RAISE(ABORT,'PM030 exact synthetic payment failure'); END",[]);
   const t=await query(trans,"SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?",[x.trigger]);assertEq(t.length,1);assert.ok(t[0].sql.includes("NEW.booking_id='"+x.id+"'"));x.triggerInstalled=true;
  }
  x.stage='checkout';const payload={consent:true,method:'cash_on_pickup',addons:[{provider:'hotel',offerKey:o.offerKey,expectedTotalPrice:expected}]};
  const q=await call(Tbase,path+'/origin-checkout','POST',payload,h);x.checkoutHttp=q.status;assertEq(q.status,200);const b=q.data;assertEq(b.status,'REVIEW_REQUIRED');assertEq(b.order.paymentState,'unpaid');assertEq(b.order.allocatedTotal,0);assertEq(b.order.paymentReference,null);assertEq(b.addons.length,1);const line=b.addons[0];assertEq(line.state,'RELEASED');assertEq(line.voucherCode,null);
  if(label==='E3'){assertEq(line.errorCode,'OFFER_CHANGED');assertEq(line.observedTotalPrice,o.totalPrice);assertEq(line.totalPrice,expected);assert.ok(b.order.reviewToken);const z=await call(Tbase,path+'/origin-checkout','POST',{...payload,addons:[],retryFrom:b.order.reviewToken,reviewConsent:false},h);assertEq(z.status,400);assertEq(z.data.code,'REVIEW_CONSENT_REQUIRED');x.consentRejected=true;}
  const replay=await call(Tbase,path+'/origin-checkout','POST',payload,h);assertEq(replay.status,200);assert.deepEqual(replay.data,b);x.replay=true;
  x.stage='cancel';await safeCleanup(x);assert.ok(x.holdId);assertEq(x.actualHeldPrice,o.totalPrice);x.result=label==='E3'?'PASS_API_SCOPED_STALE_QUOTE':'PASS_API_ATOMIC_ROLLBACK';
 }catch(error){x.failure={stage:x.stage,name:error.name,line:String(error.stack??'').split('\n').find(l=>l.includes('pm030-trans-e34-window.mjs'))?.trim()??null};}
 finally{if(!x.cleaned)try{await safeCleanup(x);}catch(error){x.cleanupError={name:error.name,line:String(error.stack??'').split('\n').find(l=>l.includes('pm030-trans-e34-window.mjs'))?.trim()??null};}
 delete x.originalJson;delete x.adjustedJson;delete x.offerKey;}
 assert.ok(x.cleaned,'Exact case cleanup not verified: '+label);return x;
}
try{
 const prior=JSON.parse(readFileSync('previous/pm030-trans-e2-retry-window.json','utf8'));
 assertEq(prior.result,'PASS_API_E2_ABANDON');assertEq(prior.restored,true);assertEq(prior.journalProof,true);
 for(const s of specs){const p=prior.providers.find(x=>x.worker===s.name);assertEq(p.candidate,s.sha);s.previous=p.closedVersion;assert.match(s.previous,/^[a-f0-9-]{36}$/);const name=s.name+'-demo-db';const db=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;Object.assign(s,await inspect(s,s.previous));s.before=await counts(s);s.item={worker:s.name,candidate:s.sha,previousVersion:s.previous,before:s.before};evidence.providers.push(s.item);const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha));}
 for(const s of specs){attempted.push(s);s.item.openVersion=await deploy(s,true);}
 for(const s of specs)await inspect(s,s.item.openVersion,true);
 const oldRows=await query(trans,"SELECT b.booking_id,b.access_token,b.status,p.payment_status FROM rental_bookings b JOIN rental_booking_options p USING(booking_id) WHERE b.booking_id=? AND b.customer_name=?",['RT-487FECF0D8','PM030-TRN-E2-46646515627']);
 assertEq(oldRows.length,1);assertEq(oldRows[0].status,'cancelled');assertEq(oldRows[0].payment_status,'unpaid');
 const h={'X-Booking-Token':oldRows[0].access_token},path=endpoint(oldRows[0].booking_id);
 const r=await call(Tbase,path,'GET',undefined,h);assertEq(r.status,200);assertEq(r.data.originCheckout,true);assert.ok(r.data.directBookingProviders.includes('hotel'));
 const c=await call(Tbase,path+'/options','POST',{provider:'hotel',directAction:'capabilities'},h);assertEq(c.status,200);assertEq(c.data.ready,true);evidence.preflight=true;
 started=true;
 await runCase('E3',110);await runCase('E4',112);
 const a=await counts(stay),b=await counts(trans);assertEq(a.bookings,stay.before.bookings);assertEq(a.lodging_simulated_payments,stay.before.lodging_simulated_payments);assertEq(a.lodging_cancellations,stay.before.lodging_cancellations);assertEq(a.lodging_holds,stay.before.lodging_holds+cases.filter(x=>x.holdId).length);assertEq(b.rental_bookings,trans.before.rental_bookings+cases.filter(x=>x.id).length);for(const k of ['interop_holds','interop_simulated_payments','interop_cancellations'])assertEq(b[k],trans.before[k]);
 evidence.result=cases.every(x=>x.result.startsWith('PASS_API'))?'PASS_E3_E4':'PARTIAL_OR_FAILED_CASES_CLEANED';
 assertEq(evidence.result,'PASS_E3_E4');
}finally{
 try{if(started&&cases.some(x=>!x.cleaned)){evidence.manualRecoveryRequired=true;throw Error('Exact cleanup not verified; preserve recovery');}
 for(const s of [...attempted].reverse()){const v=await active(s);if(v===s.previous){await inspect(s,v,false);s.item.closedVersion=v;}else{s.item.closedVersion=await deploy(s,false);}}evidence.restored=true;
 }finally{writeFileSync('pm030-trans-e34-window.json',JSON.stringify(evidence,null,2)+'\n');}
}
