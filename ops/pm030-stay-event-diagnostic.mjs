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
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'d6c4834e7584e61772a32c8f6cf5fabea25a718b',expected:'1b42fcd5-469e-442a-bf80-27e9d2b74116',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['LODGING_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'1d736866-075b-4a73-a68d-f8227f4e61c6',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Focused redirect-compatibility recovery of actual Stay receiver and canonical Trans feed; no repeat Trans scheduler or live-lag acceptance',checks:[],workers:[],result:'PENDING',restored:false};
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
 for(const k of [...s.off,'INTEROP_CANCEL_ENABLED','CATALOG_EVENT_SYNC_ENABLED'])assert.equal(v(k),'false','Unsafe flag '+s.name+':'+k);
 for(const k of flags)assert.equal(v(k),enabled&&(k==='BOOKING_EVENT_CANONICAL_ENABLED'||s.provider==='hotel')?'true':'false');
 if(s.provider==='hotel'&&s.attempted)assert.equal(v('BOOKING_EVENT_STAGING_DIAGNOSTICS'),enabled?'true':'false');
 for(const [k,val] of Object.entries(s.urls))assert.equal(v(k),val);
 for(const k of ['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_'+s.peerProvider.toUpperCase()+'_TOKEN','BOOKING_EVENT_WISATA_TOKEN'])assert.ok(b.some(x=>x.name===k&&x.type==='secret_text'),'Missing existing reader '+k);
 if(s.secrets)assert.deepEqual(b.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),s.secrets);
 return b;
}
async function count(s){
 const out={};for(const t of s.tables)out[t]=(await query(s,'SELECT COUNT(*) n FROM '+t))[0].n;return out;
}
async function deploy(s,enabled){
 const vars={...s.vars};for(const k of flags)vars[k]=enabled&&(k==='BOOKING_EVENT_CANONICAL_ENABLED'||s.provider==='hotel')?'true':'false';
 if(s.provider==='hotel')vars.BOOKING_EVENT_STAGING_DIAGNOSTICS=enabled?'true':'false';
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars,triggers:{crons:enabled&&s.provider==='hotel'?['*/2 * * * *']:s.crons}};
 if(s.provider==='hotel')cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const label='PM030 staged event scheduler '+(enabled?'open':'closed')+' '+s.sha;
 writeFileSync(s.folder+'/wrangler.pm030-events.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-events.jsonc','--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed '+s.name);
 const v=await active(s),m=await cf('/workers/scripts/'+s.name+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],label);
 await inspect(s,enabled);
 assert.deepEqual(await schedules(s),enabled&&s.provider==='hotel'?['*/2 * * * *']:s.crons);
 return v;
}
async function snapshot(s){
 const state=await query(s,'SELECT provider,sync_state,last_attempt_ms,last_success_ms,next_attempt_ms,failures FROM booking_event_sync_state WHERE scope=? ORDER BY provider',['staging']);
 const cursors=await query(s,'SELECT provider,COUNT(*) n,MAX(sequence) cursor FROM booking_event_inbox WHERE scope=? GROUP BY provider ORDER BY provider',['staging']);
 return {state,cursors};
}
async function verifyInbox(s,source){
 const entries=await query(s,'SELECT sequence,payload,received_at FROM booking_event_inbox WHERE scope=? AND provider=? AND sequence>=? AND sequence<=? ORDER BY sequence',['staging',source.provider,base+source.samples[0].sequence,base+source.samples.at(-1).sequence]);
 const expected=source.samples.map(r=>base+r.sequence);
 assert.deepEqual(entries.map(x=>x.sequence),expected);
 const allowed=new Set(['eventId','sequence','provider','type','schemaVersion','resourceId','quantity','visitDate','endDate','previousDate','status','previousStatus','paymentState','occurredAt']);
 for(const row of entries){
  const p=JSON.parse(row.payload),ref=source.samples.find(x=>base+x.sequence===row.sequence);
  assert.ok(Object.keys(p).every(k=>allowed.has(k)));
  assert.equal(p.schemaVersion,'1');assert.equal(p.provider,source.provider);assert.equal(p.eventId,source.provider+':'+row.sequence);assert.equal(p.sequence,row.sequence);
  assert.equal(p.resourceId,ref.resource_id);assert.equal(p.status,ref.status);assert.equal(p.paymentState??null,ref.payment_state??null);assert.equal(p.quantity,ref.quantity);assert.equal(p.occurredAt,ref.occurred_at);
  assert.ok(row.received_at);
 }
 return {events:entries.length,first:expected[0],last:expected.at(-1)};
}
try{
 for(const [file,n] of [['verified-stay-paid/pm030-stay-paid.json',35],['verified-trans-mixed/pm030-trans-mixed-race.json',11]]){
  const a=JSON.parse(readFileSync(file,'utf8'));assert.equal(a.result,'PASS');assert.equal(a.cleaned,true);assert.equal(a.restored,true);assert.equal(a.checks.length,n);assert.ok(a.checks.every(x=>x.pass));
 }
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');
  assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected,'Staging version changed '+s.name);
  const b=await inspect(s,false);s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
  s.crons=await schedules(s);assert.ok(s.crons.every(x=>x==='*/2 * * * *'),'Unexpected cron: stop');
  s.before=await count(s);s.initial=await snapshot(s);
  s.samples=(await query(s,'SELECT sequence,resource_id,status,payment_state,quantity,occurred_at FROM canonical_booking_event_outbox ORDER BY sequence DESC LIMIT 5')).reverse();
  assert.ok(s.samples.length>=2,'No actual prior event sample');
  s.item={provider:s.provider,previousVersion:s.expected,priorCron:s.crons,before:s.before,initial:s.initial};e.workers.push(s.item);
 }
 check('both exact isolated staging workers and existing reader bindings verified',true);
 const hotel=specs[0],transport=specs[1];
 const migration=readFileSync('hotel/db/migrations/021_staging_event_diagnostics.sql','utf8');
 assert.match(migration,/CREATE TABLE IF NOT EXISTS booking_event_staging_diagnostics/);
 await query(hotel,migration);
 transport.attempted=true;transport.item.temporaryVersion=await deploy(transport,true);
 // Both booking-related gates and Stay scheduler remain closed here. Re-arm
 // only the two exact failed staging leases from 46582227905 after the
 // reviewed code fix; preserve prior attempt, success, failure count, and inbox.
 const known={transport:1796102936623,wisata:1796102937151};
 const prior=await query(hotel,'SELECT provider,attempt_ms,code FROM booking_event_staging_diagnostics ORDER BY provider');
 const pending=hotel.initial.state;
 assert.equal(prior.length,2);assert.equal(pending.length,2);
 const rearmed=[];
 for(const p of pending){
  const diag=prior.find(x=>x.provider===p.provider);
  assert.ok(Object.hasOwn(known,p.provider)&&p.sync_state==='failed'&&p.last_attempt_ms===known[p.provider]&&diag?.attempt_ms===known[p.provider]&&diag.code==='FETCH_FAILURE','Unexpected staging failure state');
  if(p.next_attempt_ms>Date.now()){
   const due=Date.now();
   const rows=await query(hotel,`UPDATE booking_event_sync_state SET next_attempt_ms=? WHERE scope='staging' AND provider=? AND lease_id IS NULL AND sync_state='failed' AND last_attempt_ms=? AND next_attempt_ms=? AND failures=? RETURNING provider,next_attempt_ms`,[due,p.provider,p.last_attempt_ms,p.next_attempt_ms,p.failures]);
   assert.equal(rows.length,1);rearmed.push({provider:p.provider,previousNextAttemptMs:p.next_attempt_ms,nextAttemptMs:due});
  }
 }
 hotel.item.rearmed=rearmed;
 const start=Date.now();e.observationStart=new Date(start).toISOString();
 hotel.attempted=true;hotel.item.temporaryVersion=await deploy(hotel,true);
 // Observe the first actual new Stay attempts, stop promptly on a diagnosed
 // failure instead of repeatedly waiting through increasing backoff.
 const deadline=start+15*60*1000;
 let latest=[],observed=[];
 while(Date.now()<deadline){
  hotel.item.latest=await snapshot(hotel);
  latest=await query(hotel,'SELECT provider,attempt_ms,code FROM booking_event_staging_diagnostics ORDER BY provider');
  observed=latest.filter(r=>r.attempt_ms>=start);
  hotel.item.diagnostics=observed;
  if(observed.length===2){
   if(observed.some(x=>x.code!=='OK'))break;
   const cursor=hotel.item.latest.cursors.find(x=>x.provider==='transport')?.cursor??0;
   if(cursor>=base+transport.samples.at(-1).sequence)break;
  }
  await sleep(15000);
 }
 check('actual Stay scheduler recorded both fresh safe diagnostic categories',observed.length===2);
 assert.deepEqual(await count(hotel),hotel.before);assert.deepEqual(await count(transport),transport.before);check('transaction counts unchanged',true);
 if(observed.every(x=>x.code==='OK')){
  const cursor=hotel.item.latest.cursors.find(x=>x.provider==='transport')?.cursor??0;
  check('Stay received complete sampled canonical Trans range',cursor>=base+transport.samples.at(-1).sequence);
  hotel.item.inbox=await verifyInbox(hotel,transport);check('sampled Trans events match durable Stay inbox',true);
  check('Stay successful Wisata receiver state',hotel.item.latest.state.some(x=>x.provider==='wisata'&&x.last_success_ms>=start&&x.failures===0));
  e.result='PASS';
 }else{e.result='DIAGNOSED_FAILURE';throw Error('Stay event receiver failed; inspect redacted categories in evidence');}
 e.wisataScope='Wisata legacy receiver only; canonical HTTPS event activation remains pending';

}finally{
 try{
  const errors=[];
  for(const s of [...specs].reverse().filter(x=>x.attempted)){
   try{s.item.closedVersion=await deploy(s,false);assert.deepEqual(await count(s),s.before);s.item.restored=true;}catch(err){errors.push(s.name+': '+err.message);}
  }
  e.restored=specs.every(s=>!s.attempted||s.item.restored===true);
  if(errors.length){e.restoreErrors=errors;throw Error('Staging restoration requires review');}
 }finally{writeFileSync('pm030-stay-event-diagnostic.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
}
