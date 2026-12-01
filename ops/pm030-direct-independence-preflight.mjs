// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'8201c743-007a-4fce-a016-2118f953aa9b',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'5d78180d4438465d51eb28bea7dec5a40197b108',previous:'d2458b8c-ee10-4c26-b03d-26341f62b26f',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,cfToken=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&cfToken,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Stay direct unpaid retry only; carry forward verified Trans/Wisata evidence; NOT formal Trip isolation',result:'PENDING',providers:[],cases:[]};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+cfToken,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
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
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app',previous='dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj';
const sha='ca843d56bb921c329ab109544a06152b0f45c08d';
const token=process.env.VERCEL_STAGING_TOKEN;
assert.ok(token,'Protected Vercel staging token required');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...opts.headers}});
 assert.ok(r.ok,'Vercel API HTTP '+r.status+' '+url.pathname);const raw=await r.text();return raw?JSON.parse(raw):{};
}
async function getDeployment(id){return api('/v13/deployments/'+encodeURIComponent(id));}
async function verifyProject(opened=false){
 const p=await api('/v9/projects/'+project);
 assert.equal(p.id,project);assert.equal(p.name,name);assert.equal(p.accountId,team);
 const d=await api('/v9/projects/'+project+'/domains');
 assert.ok(Array.isArray(d.domains)&&d.domains.some(x=>x.name===host));
 assert.ok(d.domains.every(x=>x.name===host||(x.name.startsWith(name+'-')&&x.name.endsWith('.vercel.app'))),'Unexpected public domain; stop');
 const {envs}=await api('/v10/projects/'+project+'/env?decrypt=false');
 assert.ok(Array.isArray(envs));const selected=envs.filter(x=>x.target?.includes('production'));
 const plain=key=>{const a=selected.filter(x=>x.key===key);assert.equal(a.length,1,'Missing or ambiguous setting '+key);assert.equal(a[0].type,'plain');return a[0].value;};
 const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_STAGING_DIAGNOSTICS:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',BASKET_CANCEL_ENABLED:'false',BASKET_REVIEW_RETRY_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',BASKET_RECOVERY_ENABLED:'false'};
 for(const [key,value] of Object.entries(required))assert.ok(plain(key)===(opened&&['ADDON_ENABLED','BASKET_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','BASKET_REVIEW_RETRY_ENABLED'].includes(key)?'true':value),'Unexpected staging setting '+key);
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS'])assert.ok(selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),'Missing existing protected binding '+key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))assert.ok(item.type==='plain'&&['','false'].includes(item.value),'Unexpected fault or webhook setting '+item.key);
 
 return selected;
}

const run=process.env.GITHUB_RUN_ID;assert.match(run??'',/^\d{1,20}$/);
const [stay,trans]=specs,day=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10),date=day(120),end=day(121);
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
async function call(base,path,method='GET',body,headers={}){
 assert.ok([origin(S),origin(T),W].includes(base));assert.ok(path.startsWith('/api/v1/'));
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
const Sbase=origin(S),Tbase=origin(T);
function record(label){const x={label,date,result:'PENDING',cleaned:false,stage:'preflight'};evidence.cases.push(x);return x;}
function failure(x,e){x.failure={stage:x.stage,name:e.name,line:String(e.stack??'').split('\n').find(l=>l.includes('pm030-direct-independence-preflight.mjs'))?.trim()??null};}
async function hotel(){
 const x=record('STY'),marker='PM030-STY-DIRECT-'+run,email=marker.toLowerCase()+'@example.test',key='pm030-sty-direct-'+run;
 let baseline,attempt=false;
 async function stock(){const a=await call(Sbase,'/api/v1/rooms?checkIn='+date+'&checkOut='+end);assert.equal(a.status,200);const b=a.data.find(r=>r.hotelId==='H08'&&r.roomId==='R0802');assert.ok(b&&Number.isSafeInteger(b.unitsAvailable));return b.unitsAvailable;}
 async function owned(){const rows=await query(stay,"SELECT id,status,payment_status,paid_amount,refund_amount FROM bookings WHERE guest_name=? AND guest_email=? AND room_id='R0802' AND check_in_date=? AND check_out_date=?",[marker,email,date,end]);assert.ok(rows.length<=1);return rows[0];}
 try{
  baseline=await stock();assert.ok(baseline>=1);x.stockBefore=baseline;assert.equal(await owned(),undefined);
  x.stage='create';attempt=true;const r=await call(Sbase,'/api/v1/hotel-bookings','POST',{hotelId:'H08',roomId:'R0802',guestName:marker,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:marker},{'Idempotency-Key':key});x.createHttp=r.status;assert.equal(r.status,201);
  const row=await owned();assert.ok(row);assert.match(row.id,/^HB-[A-F0-9]{16}$/);assert.equal(row.id,r.data.bookingId);assert.equal(row.status,'confirmed');assert.equal(row.payment_status,'unpaid');x.id=row.id;
  assert.equal(await stock(),baseline-1);x.stockReserved=true;x.result='PASS_DIRECT_UNPAID';
 }catch(e){failure(x,e);}
 finally{try{
  const row=attempt?await owned():undefined;
  if(row){x.id=row.id;assert.match(row.id,/^HB-[A-F0-9]{16}$/);assert.equal(row.payment_status,'unpaid');assert.equal(row.paid_amount,0);assert.equal(row.refund_amount,0);
   if(row.status!=='cancelled'){assert.equal(row.status,'confirmed');const r=await call(Sbase,'/api/v1/hotel-bookings/'+row.id,'DELETE',{reason:'Synthetic direct staging cleanup'},{'X-Booking-Email':encodeURIComponent(email)});assert.equal(r.status,200);assert.equal(r.data.refund?.amount,0);}
   assert.equal((await owned()).status,'cancelled');
  }
  if(baseline!==undefined)assert.equal(await stock(),baseline);x.cleaned=true;
 }catch(e){failure(x,e);x.cleanupFailed=true;}}
}
async function rental(){
 const x=record('TRN'),marker='PM030-TRN-DIRECT-'+run,key='pm030-trn-direct-'+run;let vehicle,attempt=false;
 async function vehicles(){const a=await call(Tbase,'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate:end,type:'motor',withDriver:'false'}));assert.equal(a.status,200);return a.data.vehicles;}
 async function owned(){const rows=await query(trans,"SELECT b.booking_id,b.status,b.vehicle_id,p.payment_status,p.paid_at,p.paid_by FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.idempotency_key=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.start_date=? AND b.end_date=? AND b.with_driver=0",[key,marker,date,end]);assert.ok(rows.length<=1);return rows[0];}
 try{
  vehicle=(await vehicles()).find(v=>v.available&&v.unitsAvailable>=2);assert.ok(vehicle);x.stockBefore=vehicle.unitsAvailable;assert.equal(await owned(),undefined);
  x.stage='create';attempt=true;const r=await call(Tbase,'/api/v1/rentals/bookings','POST',{vehicleId:vehicle.id,startDate:date,endDate:end,withDriver:false,customerName:marker,customerPhone:'080000000000',expectedTotalPrice:vehicle.totalPrice},{'Idempotency-Key':key});x.createHttp=r.status;assert.equal(r.status,201);
  const row=await owned();assert.ok(row);assert.match(row.booking_id,/^RT-[A-F0-9]{10}$/);assert.equal(row.booking_id,r.data.bookingId);assert.equal(row.status,'recorded');assert.equal(row.payment_status,'unpaid');assert.notEqual(r.data.originCheckout,true);assert.ok(!r.data.directBookingProviders?.length);x.id=row.booking_id;
  assert.equal((await vehicles()).find(v=>v.id===vehicle.id)?.unitsAvailable,vehicle.unitsAvailable-1);x.stockReserved=true;x.result='PASS_DIRECT_UNPAID';
 }catch(e){failure(x,e);}
 finally{try{
  const row=attempt?await owned():undefined;
  if(row){x.id=row.booking_id;assert.equal(row.vehicle_id,vehicle.id);assert.ok(row.payment_status===null||row.payment_status==='unpaid');assert.equal(row.paid_at,null);assert.equal(row.paid_by,null);
   for(const table of ['rental_origin_orders','rental_origin_items','rental_addon_orders','rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations','rental_origin_recovery','interop_holds'])assert.equal((await query(trans,'SELECT COUNT(*) n FROM '+table+' WHERE booking_id=?',[row.booking_id]))[0].n,0);
   await query(trans,"UPDATE rental_bookings SET status='cancelled' WHERE booking_id=? AND idempotency_key=? AND customer_name=? AND status='recorded' AND NOT EXISTS(SELECT 1 FROM rental_booking_options p WHERE p.booking_id=rental_bookings.booking_id AND (p.payment_status<>'unpaid' OR p.paid_at IS NOT NULL OR p.paid_by IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM rental_origin_orders o WHERE o.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM interop_holds i WHERE i.booking_id=rental_bookings.booking_id) RETURNING booking_id",[row.booking_id,key,marker]);assert.equal((await owned()).status,'cancelled');x.cleanupMethod='exact guarded unpaid staging cancellation';
  }
  if(vehicle)assert.equal((await vehicles()).find(v=>v.id===vehicle.id)?.unitsAvailable,vehicle.unitsAvailable);x.cleaned=true;
 }catch(e){failure(x,e);x.cleanupFailed=true;}}
}
async function wisata(){
 const x=record('WIS'),marker='PM030-WIS-DIRECT-'+run,email=marker.toLowerCase()+'@example.test';let auth,baseline,attempt=false;
 async function stock(){const a=await call(W,'/api/v1/destinations/66/availability?date='+date+'&qty=1');assert.equal(a.status,200);assert.ok(Number.isSafeInteger(a.data.remaining));return a.data.remaining;}
 async function owned(){const r=await call(W,'/api/v1/bookings','GET',undefined,auth);assert.equal(r.status,200);assert.ok(Array.isArray(r.data)&&r.data.length<=1);for(const b of r.data){assert.equal(b.email,email);assert.equal(b.name,marker);assert.equal(Number(b.destination_id),66);assert.equal(b.qty,1);assert.equal(b.visit_date,date);assert.equal(b.source,'web');assert.match(b.code,/^WJ-[A-Z0-9]{8}$/);}return r.data[0];}
 try{
  const dest=await call(W,'/api/v1/destinations/66');assert.equal(dest.status,200);assert.equal(dest.data.description,'Isolated PM030 batch fixture');assert.equal(dest.data.daily_quota,1);baseline=await stock();assert.equal(baseline,1);x.stockBefore=baseline;
  x.stage='register';const u=await call(W,'/api/v1/auth/register','POST',{name:marker,email,password:randomBytes(36).toString('base64url')});assert.equal(u.status,201);assert.equal(u.data.user.email,email);assert.equal(u.data.user.role,'user');assert.ok(typeof u.data.token==='string');auth={Authorization:'Bearer '+u.data.token};assert.equal(await owned(),undefined);
  x.stage='create';attempt=true;const r=await call(W,'/api/v1/bookings','POST',{destination_id:66,visit_date:date,qty:1},auth);x.createHttp=r.status;assert.equal(r.status,201);
  const row=await owned();assert.ok(row);assert.equal(row.code,r.data.code);assert.equal(row.status,'PENDING');x.id=row.code;assert.equal(await stock(),0);x.stockReserved=true;x.result='PASS_DIRECT_UNPAID';
 }catch(e){failure(x,e);}
 finally{try{
  const row=attempt?await owned():undefined;
  if(row){x.id=row.code;if(row.status!=='EXPIRED'){assert.equal(row.status,'PENDING');const r=await call(W,'/api/v1/bookings/'+row.code+'/cancel','POST',undefined,auth);assert.equal(r.status,200);}assert.equal((await owned()).status,'EXPIRED');}
  if(baseline!==undefined)assert.equal(await stock(),baseline);x.cleaned=true;
 }catch(e){failure(x,e);x.cleanupFailed=true;}}
}
try{
 const prior=JSON.parse(readFileSync('previous/pm030-trans-e34-window.json','utf8'));assert.equal(prior.result,'PASS_E3_E4');assert.equal(prior.restored,true);
 for(const s of specs){const p=prior.providers.find(x=>x.worker===s.name);assert.equal(p.candidate,s.sha);assert.equal(p.closedVersion,s.previous);const db=(await cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))).filter(x=>x.name===s.name+'-demo-db');assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;Object.assign(s,await inspect(s,s.previous));for(const key of ['INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED'])assert.notEqual(s.vars[key],'true');const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha));s.before=await counts(s);evidence.providers.push({worker:s.name,version:s.previous,closed:true,before:s.before});}
 await verifyProject(false);const a=await getDeployment(host);assert.equal(a.id??a.uid,previous);assert.equal(a.projectId,project);assert.equal(a.readyState,'READY');assert.equal(a.meta?.githubCommitSha,sha);
 const ready=await call(W,'/api/v1/readiness');assert.equal(ready.status,200);assert.ok(ready.data.ready&&ready.data.durableStorage&&ready.data.simulation);evidence.wisata={version:previous,closed:true};
 // Distinct tests on independent origins, no flag/deployment changes and no request to JogjaTrip.
 const old=JSON.parse(readFileSync('prior-direct/pm030-direct-independence-preflight.json','utf8'));
 assert.equal(old.result,'PARTIAL_OR_FAILED');assert.equal(old.versionsUnchanged,true);
 assert.equal(old.providers.find(x=>x.worker===S).version,stay.previous);assert.equal(old.providers.find(x=>x.worker===T).version,trans.previous);assert.equal(old.wisata.version,previous);
 for(const label of ['TRN','WIS']){const x=old.cases.find(x=>x.label===label);assert.equal(x.result,'PASS_DIRECT_UNPAID');assert.equal(x.cleaned,true);assert.equal(x.stockReserved,true);evidence.cases.push({...x,carriedFromRun:'46652855282'});}
 assert.equal(old.cases.find(x=>x.label==='STY').stage,'preflight');assert.equal(old.cases.find(x=>x.label==='STY').id,undefined);
 await hotel();
 for(const s of specs){await inspect(s,s.previous);const now=await counts(s);const x=evidence.cases.find(x=>x.label===(s.name===S?'STY':'TRN'));assert.deepEqual(now,{...s.before,[s.name===S?'bookings':'rental_bookings']:s.before[s.name===S?'bookings':'rental_bookings']+(x.id&&!x.carriedFromRun?1:0)});}
 await verifyProject(false);const final=await getDeployment(host);assert.equal(final.id??final.uid,previous);evidence.versionsUnchanged=true;
 evidence.result=evidence.cases.every(x=>x.result==='PASS_DIRECT_UNPAID'&&x.cleaned)?'PASS_DIRECT_UNPAID_ALL_THREE':'PARTIAL_OR_FAILED';assert.equal(evidence.result,'PASS_DIRECT_UNPAID_ALL_THREE');
}finally{writeFileSync('pm030-direct-independence-combined.json',JSON.stringify(evidence,null,2)+'\n');}
