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
const evidence={scope:'Actual Trans sold-out E2 abandonment only; no paid policy or production',result:'PENDING',providers:[],restored:false};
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
 const prior=JSON.parse(readFileSync('previous/pm030-trans-unpaid-closed-deployment.json','utf8'));
 assert.equal(prior.result,'PASS_CLOSED_DEPLOYMENT');assert.equal(prior.stayUnchanged,true);
 const p=prior.providers.find(x=>x.worker===T);assert.equal(p.candidate,trans.sha);assert.equal(p.phase,'verified-closed');assert.match(p.observedVersion,/^[a-f0-9-]{36}$/);trans.previous=p.observedVersion;
 for(const s of specs){
  const name=s.name+'-demo-db';const db=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;
  Object.assign(s,await inspect(s,s.previous));s.before=await counts(s);s.item={worker:s.name,candidate:s.sha,previousVersion:s.previous,before:s.before};evidence.providers.push(s.item);
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha));
  for(const key of ['INTEROP_CORRELATION_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED'])assert.notEqual(s.vars[key],'true');
 }
 // No paid Trans refund rate is installed, and no Trans provider payment enabled.
 assert.notEqual(trans.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');assert.notEqual(trans.vars.INTEROP_CANCEL_ENABLED,'true');
 for(const s of specs){attempted.push(s);s.item.openVersion=await deploy(s,true);}
 for(const s of specs)await inspect(s,s.item.openVersion,true);
 started=true;
 const child=spawnSync(process.execPath,['ops/pm030-trans-e2-unpaid.mjs'],{env:{PATH:process.env.PATH,GITHUB_ACTIONS:'true',GITHUB_RUN_ID:run,PM030_VERIFIED_WINDOW:'trans-e2-unpaid'},stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:900000,maxBuffer:2*1024*1024});
 let result;try{result=JSON.parse(readFileSync('pm030-trans-e2-unpaid.json','utf8'));}catch{}
 evidence.api=result??null;assert.equal(child.status,0,'API runner failed; inspect redacted artifact');assert.equal(result?.result,'PASS_API_E2_ABANDON');assert.equal(result.cleaned,true);
 const id=result.rentalId;assert.match(id,/^RT-[A-Za-z0-9-]{7,30}$/);
 const rows=await query(trans,"SELECT b.status,p.payment_status,p.paid_at,p.paid_by,o.state,o.payment_state,o.owner,o.reference FROM rental_bookings b JOIN rental_booking_options p USING(booking_id) JOIN rental_origin_orders o USING(booking_id) WHERE b.booking_id=? AND b.customer_name=?",[id,'PM030-TRN-E2-'+run]);
 assert.equal(rows.length,1);const r=rows[0];assert.equal(r.status,'cancelled');assert.equal(r.payment_status,'unpaid');assert.equal(r.paid_at,null);assert.equal(r.paid_by,null);assert.equal(r.state,'CANCELLED');assert.equal(r.payment_state,'unpaid');assert.equal(r.owner,null);
 const items=await query(trans,'SELECT state,error_code,hold_id FROM rental_origin_items WHERE booking_id=?',[id]);assert.equal(items.length,1);assert.equal(items[0].state,'HOLD_FAILED');assert.equal(items[0].error_code,'NOT_AVAILABLE');assert.equal(items[0].hold_id,null);
 for(const table of ['rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations'])assert.equal((await query(trans,'SELECT booking_id FROM '+table+' WHERE booking_id=?',[id])).length,0);
 assert.equal(result.blockerIds.length,6);
 for(const bid of result.blockerIds){const h=await query(stay,'SELECT status,payment_status,paid_amount,refund_amount,room_id,guest_email FROM bookings WHERE id=?',[bid]);assert.equal(h.length,1);assert.equal(h[0].status,'cancelled');assert.equal(h[0].payment_status,'unpaid');assert.equal(h[0].paid_amount,0);assert.equal(h[0].refund_amount,0);assert.equal(h[0].room_id,'R0802');assert.match(h[0].guest_email,new RegExp('^pm030-trn-e2-'+run+'-block-[1-6]@example\\.test$'));}
 const after=await counts(stay);assert.equal(after.bookings,stay.before.bookings+6);for(const k of ['lodging_holds','lodging_simulated_payments','lodging_cancellations'])assert.equal(after[k],stay.before[k]);
 const tr=await counts(trans);assert.equal(tr.rental_bookings,trans.before.rental_bookings+1);for(const k of ['interop_holds','interop_simulated_payments','interop_cancellations'])assert.equal(tr[k],trans.before[k]);
 evidence.journalProof=true;evidence.result='PASS_API_E2_ABANDON';
}finally{
 try{
  let r;try{r=JSON.parse(readFileSync('pm030-trans-e2-unpaid.json','utf8'));}catch{}
  if(started&&r?.cleaned!==true){evidence.manualRecoveryRequired=true;throw Error('Owned fixture cleanup unverified; leave recovery/cancellation available');}
  for(const s of [...attempted].reverse())s.item.closedVersion=await deploy(s,false);
  evidence.restored=true;
 }finally{writeFileSync('pm030-trans-e2-window.json',JSON.stringify(evidence,null,2)+'\n');}
}
