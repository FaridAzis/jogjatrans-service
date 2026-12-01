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
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'d6c4834e7584e61772a32c8f6cf5fabea25a718b',expected:'b474d6f4-9a96-414f-a1f7-2728fd1360bf',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['LODGING_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'9e5fdd8e-60b1-46a6-bb2f-f935282847a3',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Actual canonical Wisata HTTPS sender to both durable Worker inboxes; historical fixture backlog, not live latency',checks:[],workers:[],result:'PENDING',restored:false};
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
 for(const k of flags)assert.equal(v(k),enabled?'true':'false');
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
 const vars={...s.vars};for(const k of flags)vars[k]=enabled?'true':'false';
 if(s.provider==='hotel')vars.BOOKING_EVENT_STAGING_DIAGNOSTICS=enabled?'true':'false';
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars,triggers:{crons:enabled?['*/2 * * * *']:s.crons}};
 if(s.provider==='hotel')cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const label='PM030 staged event scheduler '+(enabled?'open':'closed')+' '+s.sha;
 writeFileSync(s.folder+'/wrangler.pm030-events.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-events.jsonc','--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed '+s.name);
 const v=await active(s),m=await cf('/workers/scripts/'+s.name+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],label);
 await inspect(s,enabled);
 assert.deepEqual(await schedules(s),enabled?['*/2 * * * *']:s.crons);
 return v;
}
async function snapshot(s){
 const state=await query(s,'SELECT provider,sync_state,last_attempt_ms,last_success_ms,next_attempt_ms,failures FROM booking_event_sync_state WHERE scope=? ORDER BY provider',['staging']);
 const cursors=await query(s,'SELECT provider,COUNT(*) n,MAX(sequence) cursor FROM booking_event_inbox WHERE scope=? GROUP BY provider ORDER BY provider',['staging']);
 return {state,cursors};
}
const allowed=new Set(['eventId','sequence','provider','type','schemaVersion','resourceId','quantity','visitDate','endDate','previousDate','status','previousStatus','paymentState','occurredAt']);
const transitions={
 '66':[['awaiting_payment',null,'unpaid'],['released','awaiting_payment','unpaid']],
 '67':[['awaiting_payment',null,'unpaid'],['reserved','awaiting_payment','paid'],['cancelled','reserved','refunded']],
 '68':[['awaiting_payment',null,'unpaid'],['reserved','awaiting_payment','paid'],['cancelled','reserved','partially_refunded']],
 '69':[['awaiting_payment',null,'unpaid'],['reserved','awaiting_payment','not_applicable'],['cancelled','reserved','not_applicable']]
};
async function wisataRows(s){
 const rows=await query(s,"SELECT sequence,payload FROM booking_event_inbox WHERE scope='staging' AND provider='wisata' AND sequence>=? AND json_extract(payload,'$.resourceId') IN ('66','67','68','69') ORDER BY sequence",[base]);
 return rows.map(r=>{const p=JSON.parse(r.payload);assert.ok(Object.keys(p).every(k=>allowed.has(k)));assert.equal(p.provider,'wisata');assert.equal(p.schemaVersion,'1');assert.equal(p.eventId,'wisata:'+r.sequence);assert.equal(p.sequence,r.sequence);assert.ok(Number.isSafeInteger(p.sequence));return p;});
}
try{
 const prior=JSON.parse(readFileSync('verified-recovery/pm030-stay-event-diagnostic.json','utf8'));
 assert.equal(prior.result,'PASS');assert.equal(prior.restored,true);
 const refund=JSON.parse(readFileSync('verified-trans-paid/pm030-trans-paid-fixture.json','utf8'));
 assert.equal(refund.result,'PASS_FIXTURE_ONLY');assert.equal(refund.restored,true);assert.equal(refund.actualPolicyApproved,false);
 const ready=await fetch(W+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});
 assert.equal(ready.status,200);const rd=await ready.json();assert.ok(rd.ready&&rd.durableStorage&&rd.simulation);
 const anon=await fetch(W+'/api/v1/interop/booking-events?limit=1',{redirect:'error',signal:AbortSignal.timeout(30000)});
 assert.equal(anon.status,401);
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');
  assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected,'Staging version changed '+s.name);
  const b=await inspect(s,false);s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
  assert.notEqual(s.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');assert.ok(!s.secrets.some(k=>/^INTEROP_CHECKER_[AB]_TOKEN$/.test(k)));
  s.crons=await schedules(s);assert.deepEqual(s.crons,[]);
  s.before=await count(s);s.initial=await snapshot(s);
  s.item={provider:s.provider,previousVersion:s.expected,before:s.before,initial:s.initial};e.workers.push(s.item);
 }
 check('exact isolated workers and Wisata ingress verified; anonymous feed rejected',true);
 const start=Date.now();e.observationStart=new Date(start).toISOString();
 for(const s of specs){s.attempted=true;s.item.temporaryVersion=await deploy(s,true);}
 const deadline=start+18*60*1000;
 const samples=[[],[]];
 while(Date.now()<deadline){
  for(let i=0;i<specs.length;i++){
   const s=specs[i];s.item.latest=await snapshot(s);samples[i]=await wisataRows(s);s.item.wisataFixtureEvents=samples[i].length;
   const w=s.item.latest.state.find(x=>x.provider==='wisata');s.item.wisataState=w?.sync_state??null;
   if(s.provider==='hotel')s.item.diagnostics=await query(s,'SELECT provider,attempt_ms,code FROM booking_event_staging_diagnostics ORDER BY provider');
  }
  if(samples.every(rows=>rows.length>=11)&&specs.every(s=>s.item.latest.state.some(w=>w.provider==='wisata'&&w.last_success_ms>=start&&w.failures===0)))break;
  if(specs.some(s=>s.item.latest.state.some(w=>w.provider==='wisata'&&w.last_attempt_ms>=start&&w.failures>0)))break;
  await sleep(15000);
 }
 for(let i=0;i<specs.length;i++){
  const s=specs[i],rows=samples[i];
  check(s.provider+' actual scheduled HTTPS canonical Wisata read',s.item.latest.state.some(w=>w.provider==='wisata'&&w.last_success_ms>=start&&w.failures===0));
  check(s.provider+' exact 11 known canonical events',rows.length===11);
  for(const [resource,expected] of Object.entries(transitions)){
   assert.deepEqual(rows.filter(x=>x.resourceId===resource).map(x=>[x.status,x.previousStatus??null,x.paymentState??null]),expected);
  }
  check(s.provider+' correct all four fixture state transitions',true);
  assert.deepEqual(await count(s),s.before);check(s.provider+' transaction counts unchanged',true);
 }
 const canonical=rows=>rows.map(r=>JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a],[b])=>a.localeCompare(b))))); 
 // Some consumers omit explicit null optional fields; compare the non-null wire.
 const normalized=rows=>canonical(rows.map(r=>Object.fromEntries(Object.entries(r).filter(([,v])=>v!==null))));
 assert.deepEqual(normalized(samples[0]),normalized(samples[1]));check('independent recipients received identical canonical fixture payloads',true);
 e.result='PASS';
 e.scopeLimit='Historical canonical Wisata sender only; deployed Wisata receiver, 24-hour lag and E1-E6 not proven';

}finally{
 try{
  const errors=[];
  for(const s of [...specs].reverse().filter(x=>x.attempted)){
   try{s.item.closedVersion=await deploy(s,false);assert.deepEqual(await count(s),s.before);s.item.restored=true;}catch(err){errors.push(s.name+': '+err.message);}
  }
  e.restored=specs.every(s=>!s.attempted||s.item.restored===true);
  if(errors.length){e.restoreErrors=errors;throw Error('Staging restoration requires review');}
 }finally{writeFileSync('pm030-wisata-https-canonical.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
}
