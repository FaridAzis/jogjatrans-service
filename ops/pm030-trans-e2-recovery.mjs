// Closed-candidate deployment only. No migrations, booking writes, flag activation or production targets.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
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
const evidence={scope:'Recover failed E2 window 46641251773; cancel exact unpaid synthetic rental only',result:'PENDING',providers:[],restored:false};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
const openFlags=['RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED'];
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
 writeFileSync(s.folder+'/wrangler.pm030-trans-e2.jsonc',JSON.stringify(cfg),{mode:0o600});
 const label='PM030 TRN E2 '+(opened?'open ':'closed ')+s.sha+' '+run;
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-trans-e2.jsonc','--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Staging deploy failed '+s.name);const v=await active(s);
 const meta=await cf('/workers/scripts/'+s.name+'/versions/'+v);assert.equal(meta.annotations?.['workers/message'],label);await inspect(s,v,opened);return v;
}
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
try{
 const failed=JSON.parse(readFileSync('failed/pm030-trans-e2-window.json','utf8'));
 assert.equal(failed.restored,false);assert.equal(failed.manualRecoveryRequired,true);
 assert.equal(failed.api.run,'46641251773');assert.equal(failed.api.result,'PENDING');assert.equal(failed.api.cleaned,false);
 assert.deepEqual(failed.api.blockerIds,[]);assert.equal(failed.api.rentalId,undefined);
 for(const s of specs){
  const prev=failed.providers.find(x=>x.worker===s.name);assert.equal(prev.candidate,s.sha);
  assert.equal(prev.openVersion,s.name===S?'e484eab4-4cc2-4879-bda7-c88775e50134':'9820b2a3-e385-4af9-990d-fb48af0cd7c6');
  assert.equal(prev.previousVersion,s.name===S?'7128b15e-8660-475d-8005-0de94d19e747':'eb8a5d7b-174c-495b-af86-7f37bf80bfad');
  const name=s.name+'-demo-db';const db=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;
  const observed=await inspect(s,prev.openVersion,true);
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+prev.openVersion);
  assert.equal(meta.annotations?.['workers/message'],'PM030 TRN E2 open '+s.sha+' 46641251773');
  const closed=await cf('/workers/scripts/'+s.name+'/versions/'+prev.previousVersion);
  assert.ok(closed.annotations?.['workers/message']?.includes(s.sha));
  // The opened settings differ only in the known test flags. Close these, preserve all other plain bindings and secrets.
  s.vars={...observed.vars};s.secretNames=observed.secretNames;
  for(const key of s.name===T?openFlags:['LODGING_SIMULATED_PAYMENT_ENABLED'])s.vars[key]='false';
  const before=await counts(s);
  if(s.name===S){
   assert.deepEqual(before,prev.before);
   const owned=await query(s,"SELECT COUNT(*) n FROM bookings WHERE guest_name LIKE ? OR guest_email LIKE ?",['PM030-TRN-E2-46641251773-%','pm030-trn-e2-46641251773-%@example.test']);
   assert.equal(owned[0].n,0);s.item={worker:s.name,openVersion:prev.openVersion,before,ownedRows:0};
  }else{
   assert.deepEqual(before,{...prev.before,rental_bookings:prev.before.rental_bookings+1},'Only one new rental allowed');
   const date=failed.api.date,end=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
   const key='pm030-trn-e2-46641251773',name='PM030-TRN-E2-46641251773';
   const rows=await query(s,"SELECT b.booking_id,b.status,b.start_date,b.end_date,b.vehicle_id,b.total_price,p.payment_status,p.paid_at,p.paid_by FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.idempotency_key=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.start_date=? AND b.end_date=? AND b.with_driver=0",[key,name,date,end]);
   assert.equal(rows.length,1,'Exact synthetic reservation not found; no mutation');const row=rows[0];assert.match(row.booking_id,/^RT-[A-F0-9]{10}$/);assert.ok(['recorded','cancelled'].includes(row.status));assert.ok(row.payment_status===null||row.payment_status==='unpaid');assert.equal(row.paid_at,null);assert.equal(row.paid_by,null);
   for(const table of ['rental_origin_orders','rental_origin_items','rental_addon_orders','rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations','rental_origin_recovery','interop_holds']){
    assert.equal((await query(s,'SELECT COUNT(*) n FROM '+table+' WHERE booking_id=?',[row.booking_id]))[0].n,0,'Unexpected linked journal '+table);
   }
   const other=await query(s,'SELECT COUNT(*) n FROM rental_bookings WHERE customer_name=?',[name]);assert.equal(other[0].n,1);
   s.item={worker:s.name,openVersion:prev.openVersion,before,ownedRows:1,ownedRental:{id:row.booking_id,vehicle:row.vehicle_id,date,end,statusBefore:row.status,paymentState:row.payment_status??'not_recorded',total:row.total_price}};
   // Equivalent to the existing staff cancellation for an unlinked unpaid direct rental, but constrained to the exact synthetic fixture.
   const guard="booking_id=? AND idempotency_key=? AND customer_name=? AND customer_phone='080000000000' AND start_date=? AND end_date=? AND status='recorded' AND NOT EXISTS(SELECT 1 FROM rental_booking_options p WHERE p.booking_id=rental_bookings.booking_id AND (p.payment_status<>'unpaid' OR p.paid_at IS NOT NULL OR p.paid_by IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM rental_origin_orders o WHERE o.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=rental_bookings.booking_id) AND NOT EXISTS(SELECT 1 FROM interop_holds h WHERE h.booking_id=rental_bookings.booking_id)";
   await query(s,"UPDATE rental_bookings SET status='cancelled' WHERE "+guard+" RETURNING booking_id",[row.booking_id,key,name,date,end]);
   const after=await query(s,"SELECT b.status,p.payment_status,p.paid_at,p.paid_by FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.booking_id=?",[row.booking_id]);
   assert.equal(after.length,1);assert.equal(after[0].status,'cancelled');assert.ok(after[0].payment_status===null||after[0].payment_status==='unpaid');assert.equal(after[0].paid_at,null);assert.equal(after[0].paid_by,null);
   assert.equal((await query(s,"SELECT COUNT(*) n FROM rental_inventory_commitments WHERE vehicle_id=? AND start_date=? AND end_date=? AND status IN ('recorded','contacted','confirmed')",[row.vehicle_id,date,end]))[0].n,0,'Synthetic inventory not free; leave window available');
   assert.deepEqual(await counts(s),before);s.item.ownedRental.statusAfter='cancelled';s.item.ownedRental.inventoryReleased=true;
  }
  evidence.providers.push(s.item);
 }
 // Diagnose the failing pre-booking availability request, without creating anything.
 const date=failed.api.date,end=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 for(const [name,url] of [['hotel',origin(S)+'/api/v1/rooms?checkIn='+date+'&checkOut='+end],['transport',origin(T)+'/api/v1/rentals/vehicles?startDate='+date+'&endDate='+end+'&type=motor&withDriver=false']]){
  try{const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});const j=await r.json();evidence[name+'Diagnostic']={http:r.status,code:typeof j.code==='string'?j.code:null,roomStock:name==='hotel'&&Array.isArray(j)?j.find(x=>x.roomId==='R0802')?.unitsAvailable:null,availableVehicles:name==='transport'&&Array.isArray(j.vehicles)?j.vehicles.filter(x=>x.available&&x.unitsAvailable>=2).length:null};}catch{evidence[name+'Diagnostic']={unavailable:true};}
 }
 for(const s of [...specs].reverse()){s.item.closedVersion=await deploy(s,false);assert.deepEqual(await counts(s),s.item.before);s.item.restored=true;}
 evidence.restored=true;evidence.result='PASS_SAFE_CLOSURE_OWNED_UNPAID_RENTAL';
}finally{writeFileSync('pm030-trans-e2-recovery.json',JSON.stringify(evidence,null,2)+'\n');}
