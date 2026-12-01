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
 {name:S,provider:'hotel',folder:'hotel',peer:T,peerProvider:'transport',binding:'TRANSPORT_SERVICE',sha:'04ef6d544fbd9f402de7086eaf977f03fad69575',expected:'3b2a695d-1fb8-4b1b-aa9f-5fecff503b50',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],off:['HOTEL_ORIGIN_RECOVERY_ENABLED','WEBHOOKS_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W}},
 {name:T,provider:'transport',folder:'transport',peer:S,peerProvider:'hotel',binding:'HOTEL_SERVICE',sha:'151074b1c20a108dc64e42efc8cffe656ebdc832',expected:'ebe04fb6-7687-4dd4-a4df-e91e7daf9c64',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments','interop_cancellations'],off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W}}
];
const flags=['HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED'];
const base=1000000000000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const e={scope:'Stay E2 actual sold-out revised consent and browser receipts',checks:[],workers:[],result:'PENDING',restored:false};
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
try{
 const prior=JSON.parse(readFileSync('verified-receiver/pm030-wisata-receiver-window.json','utf8'));
 assert.equal(prior.result,'PASS');assert.equal(prior.restored,true);
 const rd=await fetch(W+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});assert.equal(rd.status,200);const ready=await rd.json();assert.ok(ready.ready&&ready.durableStorage&&ready.simulation);
 for(const s of specs){
  const list=(await cf('/d1/database?name='+s.name+'-demo-db')).filter(x=>x.name===s.name+'-demo-db');assert.ok(list.length===1&&!deny.has(list[0].uuid));s.db=list[0].uuid;
  assert.equal(await active(s),s.expected,'Staging version changed '+s.name);
  const b=await inspect(s,false);s.vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));s.secrets=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
  assert.notEqual(s.vars.INTEROP_STAGING_PAID_FIXTURE_ENABLED,'true');s.crons=await schedules(s);assert.deepEqual(s.crons,[]);
  s.before=await count(s);s.item={provider:s.provider,previousVersion:s.expected,before:s.before};e.workers.push(s.item);
 }
 check('both isolated staging Worker versions and closed Trans payment verified',true);
 const stay=specs[0];stay.attempted=true;stay.item.temporaryVersion=await deploy(stay,true);
 await sleep(15000);
 const result=spawnSync(process.execPath,['ops/pm030-stay-e2.mjs'],{env:{PATH:process.env.PATH,RUN_ID:process.env.RUN_ID},stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:900000,maxBuffer:2*1024*1024});
 let w;try{w=JSON.parse(readFileSync('pm030-stay-e2.json','utf8'));}catch{}
 e.stay=w??null;
 check('actual Stay E2 API browser receipt and cleanup',result.status===0&&w?.result==='PASS_API_BROWSER_RECEIPTS'&&w.cleaned===true);
 const item=w.case;
 const own=await query(stay,"SELECT id,status,payment_status,paid_amount,refund_amount FROM bookings WHERE guest_email=? AND guest_name=?",['pm030-sty-e2-'+process.env.RUN_ID+'@example.test','PM030-STY-E2-'+process.env.RUN_ID]);
 assert.equal(own.length,1);const b=own[0];assert.equal(b.id,item.id);assert.equal(b.status,'cancelled');assert.equal(b.paid_amount,item.roomTotal);assert.equal(b.refund_amount,item.roomTotal);
 const orders=await query(stay,'SELECT state,payment_state,total,owner FROM hotel_origin_orders WHERE booking_id=?',[item.id]);assert.equal(orders.length,1);assert.equal(orders[0].owner,null);assert.equal(orders[0].total,item.roomTotal);assert.equal(orders[0].payment_state,'paid');
 assert.equal((await query(stay,'SELECT item_id FROM hotel_origin_items WHERE booking_id=?',[item.id])).length,0);
 const history=await query(stay,'SELECT prior_reference,new_reference,order_snapshot,item_snapshot FROM hotel_origin_review_history WHERE booking_id=?',[item.id]);assert.equal(history.length,1);assert.notEqual(history[0].prior_reference,history[0].new_reference);
 const old=JSON.parse(history[0].order_snapshot),lines=JSON.parse(history[0].item_snapshot);assert.equal(old.payment_state,'unpaid');assert.equal(old.total,item.roomTotal+item.rejectedAddonTotal);assert.equal(lines.length,1);assert.equal(lines[0].error_code,'NOT_AVAILABLE');assert.equal(lines[0].state,'HOLD_FAILED');
 const journals=await query(stay,'SELECT state,refund_amount FROM hotel_origin_primary_cancellations WHERE booking_id=?',[item.id]);assert.equal(journals.length,1);assert.equal(journals[0].state,'done');assert.equal(journals[0].refund_amount,item.roomTotal);
 check('one durable revised payment, archived rejected line and full primary refund',true);
 assert.deepEqual(await count(specs[1]),specs[1].before);check('Trans unchanged',true);
 e.result='PASS_API_BROWSER_RECEIPTS';

}finally{
 try{
  const errors=[];
  for(const s of [...specs].reverse().filter(x=>x.attempted)){
   try{const rows=await query(s,"SELECT status FROM bookings WHERE guest_email=? AND guest_name=?",['pm030-sty-e2-'+process.env.RUN_ID+'@example.test','PM030-STY-E2-'+process.env.RUN_ID]);if(rows.some(x=>x.status!=='cancelled')||(e.stay&&e.stay.cleaned!==true)||(rows.length&&e.stay?.cleaned!==true)){e.requiresManualRecovery=true;throw Error('Leave origin cancellation gates available until exact synthetic cleanup verified');}s.item.closedVersion=await deploy(s,false);s.item.restored=true;}catch(err){errors.push(s.name+': '+err.message);}
  }
  e.restored=specs.every(s=>!s.attempted||s.item.restored===true);
  if(errors.length){e.restoreErrors=errors;throw Error('Staging restoration requires review');}
 }finally{writeFileSync('pm030-stay-e2-window.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
}
