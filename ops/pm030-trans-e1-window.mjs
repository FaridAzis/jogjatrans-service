import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',W='https://jogjawisata-interop-staging.vercel.app';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
import {createHash,randomBytes} from 'node:crypto';
const specs=[
 {name:S,folder:'hotel',peer:T,binding:'TRANSPORT_SERVICE',sha:'c64d6d953f5461f4ef6e776db41fabd35505475e',previous:'77e6de38-0633-4a72-8d72-d4b3125da437',main:'src/worker.mjs',date:'2026-11-19',tables:['bookings','lodging_holds','lodging_simulated_payments','lodging_cancellations'],urls:{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:W,WISATA_INTEROP_ORIGIN:W},off:['LODGING_SIMULATED_PAYMENT_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_STAGING_E6_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','WEBHOOKS_ENABLED']},
 {name:T,folder:'transport',peer:S,binding:'HOTEL_SERVICE',sha:'3c1241bcf5e48d629261ba0b8a64ff043cc2db49',priorSha:'5d78180d4438465d51eb28bea7dec5a40197b108',previous:'1823ab7e-8a0e-4f38-90cb-a81d661aa2b9',main:'build/worker/shim.mjs',date:'2026-11-01',tables:['rental_bookings','interop_holds','interop_simulated_payments','interop_cancellations'],urls:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W},off:['INTEROP_SIMULATED_PAYMENT_ENABLED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','INTEROP_STAGING_CHECKER_ENABLED','INTEROP_STAGING_PAID_FIXTURE_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED']}
];
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const evidence={scope:'Trans E1 four actual lines, two Stay and two Wisata; staging only',result:'PENDING',providers:[],restored:false};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Single active staging version required');return v[0].version_id;
}
const openFlags=['INTEROP_CROSS_TEST_APPROVED','RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CORRELATION_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'];
const overrides=s=>s.name===T?{...Object.fromEntries(openFlags.map(k=>[k,'true'])),INTEROP_CANCEL_REFUND_PERCENT:'90'}:{LODGING_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true'};
async function inspect(s,version,opened=false){
 assert.equal(await active(s),version,'Unexpected active version; stop without further changes');
 const b=(await cf('/workers/scripts/'+s.name+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===s.db));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name===s.binding&&x.service===s.peer));
 assert.ok(b.every(x=>['plain_text','secret_text','d1','service','assets'].includes(x.type)));
 const vars=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 for(const key of [...s.off,'BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.ok(opened&&overrides(s)[key]==='true'?vars[key]==='true':vars[key]===undefined||vars[key]==='false','Unexpected gate: '+key);
 for(const [key,val] of Object.entries(s.urls))assert.equal(vars[key],val,'Unexpected peer URL: '+key);
 for(const [key,val] of Object.entries(vars))if(/(?:_URL|_ORIGIN)$/.test(key)&&val)assert.ok([origin(s.peer),W].includes(val),'Unexpected non-staging URL: '+key);
 const cron=await cf('/workers/scripts/'+s.name+'/schedules');assert.deepEqual(Array.isArray(cron)?cron:cron.schedules,[],'Existing staging schedules must be closed');
 const secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 if(s.vars){assert.deepEqual(vars,opened?{...s.vars,...overrides(s)}:(version===s.previous?s.vars:s.closedVars),'Staging plain bindings changed');assert.deepEqual(secretNames,s.secretNames,'Staging secret names changed');}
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
 const vars=opened?{...s.vars,...overrides(s)}:s.closedVars;
 const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:s.db}],services:[{binding:s.binding,service:s.peer}],vars,triggers:{crons:[]}};
 if(s.name===S)cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
 const configFile='wrangler.pm030-trans-e1.jsonc';writeFileSync(s.folder+'/'+configFile,JSON.stringify(cfg),{mode:0o600});assert.ok(existsSync(resolve(s.folder,configFile)),'Generated config missing before deploy');
 const label='PM030 TRN E1 '+(opened?'open ':'closed ')+s.sha+' '+run;
 const r=spawnSync(resolve(s.folder+'/node_modules/.bin/wrangler'),['deploy','--config',configFile,'--keep-vars','--message',label],{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 if(r.status!==0){const msg=String(r.stderr??'')+'\n'+String(r.stdout??'');s.item.deployFailure={exitCode:r.status,configExists:existsSync(resolve(s.folder,configFile)),category:/config.*(not found|does not exist)|ENOENT/i.test(msg)?'CONFIG_NOT_FOUND':/authentication|unauthorized|\b403\b/i.test(msg)?'AUTHORIZATION':/rate.limit|\b429\b/i.test(msg)?'RATE_LIMIT':'OTHER_WRANGLER_ERROR'};throw Error('Staging deploy failed '+s.name+' '+s.item.deployFailure.category);}const v=await active(s);
 const meta=await cf('/workers/scripts/'+s.name+'/versions/'+v);assert.equal(meta.annotations?.['workers/message'],label);await inspect(s,v,opened);return v;
}
async function query(s,sql,params){assert.ok(s.db&&!deny.has(s.db));const r=await cf('/d1/database/'+s.db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;}
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app',previous='dpl_4wAj52f55yRr8DZrqQbz44UygZeu';
const sha='ca843d56bb921c329ab109544a06152b0f45c08d';
const vercelToken=process.env.VERCEL_STAGING_TOKEN;
assert.ok(vercelToken,'Protected Vercel staging token required');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+vercelToken,Accept:'application/json',...opts.headers}});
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
 for(const [key,value] of Object.entries(required))assert.ok(plain(key)===(opened&&key==='INTEROP_CANCEL_ENABLED'?'true':value),'Unexpected staging setting '+key);
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS'])assert.ok(selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),'Missing existing protected binding '+key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))assert.ok(item.type==='plain'&&['','false'].includes(item.value),'Unexpected fault or webhook setting '+item.key);
 return selected;
}
function files(dir,base=''){
 return readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
  const f=base?base+'/'+x.name:x.name,p=join(dir,x.name);
  assert.ok(!x.isSymbolicLink()&&!x.name.startsWith('.env')&&!f.startsWith('.git/')&&!f.endsWith('.sqlite')&&!f.endsWith('.db'),'Unexpected package entry');
  return x.isDirectory()?files(p,f):[{file:f,bytes:readFileSync(p)}];
 });
}

const openKeys=['INTEROP_CANCEL_ENABLED'],temporary={},knownKeys=[...openKeys];let changed=false,refs=[],baseSettings,openedAlias=null;
async function readSettings(){const j=await api('/v10/projects/'+project+'/env?decrypt=false');return j.envs.filter(x=>x.target?.includes('production'));}
async function setPlain(key,value,original){
 assert.ok(knownKeys.includes(key));
 const rows=(await readSettings()).filter(x=>x.key===key);assert.ok(rows.length<=1);
 if(rows.length){const r=rows[0];assert.equal(r.type,'plain');assert.deepEqual(r.target,['production']);if(original)assert.equal(r.id,original.id);
  if(r.value!==value)await api('/v9/projects/'+project+'/env/'+encodeURIComponent(r.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({value})});
 }else{assert.ok(key in temporary&&!original);
  await api('/v10/projects/'+project+'/env',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value,type:'plain',target:['production']})});
 }
}
async function restoreSettings(){
 for(const key of knownKeys){
  const old=baseSettings.find(x=>x.key===key);
  if(old)await setPlain(key,old.value,old);
  else{assert.ok(key in temporary);const rows=(await readSettings()).filter(x=>x.key===key);assert.ok(rows.length<=1);if(rows.length){assert.equal(rows[0].type,'plain');assert.deepEqual(rows[0].target,['production']);assert.equal(rows[0].value,temporary[key]);await api('/v9/projects/'+project+'/env/'+encodeURIComponent(rows[0].id),{method:'DELETE'});}}
 }
 await verifyProject(false);
}
async function deployWisata(opened){
 await verifyProject(opened);
 const d=await api('/v13/deployments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:opened?'isolated-staging-e1-open':'isolated-staging-e1-closed',pm030Run:run}})});
 const id=d.id??d.uid;assert.match(id??'',/^dpl_/);
 if(opened)evidence.openAttempt=id;else evidence.closeAttempt=id;
 let state;
 for(let i=0;i<90;i++){state=await getDeployment(id);if(['READY','ERROR','CANCELED'].includes(state.readyState))break;await sleep(10000);}
 assert.equal(state.readyState,'READY');assert.equal(state.projectId,project);assert.equal(state.meta?.githubCommitSha,sha);
 let alias;
 for(let i=0;i<24;i++){alias=await getDeployment(host);if((alias.id??alias.uid)===id)break;await sleep(5000);}
 assert.equal(alias.id??alias.uid,id,'Exact staging alias not assigned');
 let ready=false;
 for(let i=0;i<12;i++){try{const r=await fetch(W+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});const j=await r.json();if(r.status===200&&j.ready&&j.durableStorage&&j.simulation){ready=true;break;}}catch{}await sleep(10000);}
 assert.ok(ready,'Durable staging readiness failed');await verifyProject(opened);return id;
}

const cases=[];evidence.cases=cases;
const date=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
const assertEq=(a,b,msg)=>assert.equal(a,b,msg);
async function call(base,path,method='GET',body,headers={}){
 assert.ok([origin(S),origin(T),W].includes(base));assert.ok(path.startsWith('/api/v1/'));if(base===W)assert.equal(method,'GET');
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Origin:base,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
const Tbase=origin(T),Sbase=origin(S);
function safeCode(data){const c=data?.code;return typeof c==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(c)?c:null;}

async function vehicles(x){const r=await call(Tbase,'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:x.date,endDate:x.end,type:'motor',withDriver:'false'}));assertEq(r.status,200);return r.data.vehicles;}
async function own(x){
 const rows=await query(trans,"SELECT b.booking_id,b.access_token,b.status,b.vehicle_id,b.total_price,p.payment_status,p.paid_at,p.paid_by FROM rental_bookings b LEFT JOIN rental_booking_options p USING(booking_id) WHERE b.idempotency_key=? AND b.customer_name=? AND b.customer_phone='080000000000' AND b.start_date=? AND b.end_date=? AND b.with_driver=0",[x.key,x.name,x.date,x.end]);
 assert.ok(rows.length<=1);return rows[0];
}
function endpoint(id){assert.match(id,/^RT-[A-F0-9]{10}$/);return '/api/v1/rentals/bookings/'+id;}

async function stocks(x){const a=await call(Sbase,'/api/v1/rooms?checkIn='+x.date+'&checkOut='+x.end);assertEq(a.status,200);return Object.fromEntries(['R0801','R0802'].map(id=>{const r=a.data.find(y=>y.hotelId==='H08'&&y.roomId===id);assert.ok(r&&Number.isSafeInteger(r.unitsAvailable));return [id,r.unitsAvailable];}));}

async function quotas(x){const out={};for(const d of x.dates){const r=await call(W,'/api/v1/destinations/66/availability?date='+d+'&qty=1');assertEq(r.status,200);assertEq(Number(r.data.destination_id),66);assertEq(r.data.date,d);assert.ok(Number.isSafeInteger(r.data.remaining));out[d]=r.data.remaining;}return out;}
async function unpaidCleanup(x){
 // Remove only the exact generated failpoint, never touch payment data or audit history.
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
 assert.deepEqual(await stocks(x),x.stocksBefore);assert.deepEqual(await quotas(x),x.quotasBefore);
 if(x.vehicleStock!==undefined)assertEq((await vehicles(x)).find(v=>v.id===row.vehicle_id)?.unitsAvailable,x.vehicleStock,'rental stock restored');
 for(const table of ['rental_origin_refunds','rental_origin_cancellations','rental_origin_primary_cancellations'])assertEq((await query(trans,'SELECT COUNT(*) n FROM '+table+' WHERE booking_id=?',[row.booking_id]))[0].n,0);
 const lines=await query(trans,'SELECT item_id,state,hold_id,error_code,offer_json FROM rental_origin_items WHERE booking_id=?',[row.booking_id]);
 for(const line of lines){assert.ok(['RELEASED','HOLD_FAILED'].includes(line.state));if(line.hold_id&&JSON.parse(line.offer_json).partner==='hotel'){const p=await query(stay,'SELECT state,total_price FROM lodging_holds WHERE id=?',[line.hold_id]);assertEq(p.length,1);assertEq(p[0].state,'cancelled');assertEq((await query(stay,'SELECT COUNT(*) n FROM lodging_simulated_payments WHERE hold_id=?',[line.hold_id]))[0].n,0);x.holdId=line.hold_id;x.actualHeldPrice=p[0].total_price;}}
 x.cleaned=true;
}


let x;
async function paidCleanup(x){
 const row=await own(x);if(!row){assert.ok(!x.createConfirmed);x.cleaned=true;return;}
 x.id=row.booking_id;
 if(row.payment_status===null||row.payment_status==='unpaid'){await unpaidCleanup(x);return;}
 assertEq(row.payment_status,'paid');assert.ok(row.paid_at&&row.paid_by?.startsWith('origin:'));
 const h={'X-Booking-Token':row.access_token},path=endpoint(x.id);
 let z=await call(Tbase,path+'/origin-checkout','GET',undefined,h);assertEq(z.status,200);let view=z.data;
 if(view.status==='UNKNOWN'&&!view.order.processing){z=await call(Tbase,path+'/origin-reconcile','POST',{},h);assertEq(z.status,200);view=z.data;}
 if(view.status!=='CANCELLED'){
  assert.ok(['CONFIRMED','CANCEL_PENDING','PARTIALLY_FULFILLED'].includes(view.status),'Unknown paid basket: retain recovery');
  z=await call(Tbase,path+'/origin-cancel-all','POST',{consent:true,cancelAll:true},h);x.cancelHttp=z.status;x.cancelCode=safeCode(z.data);assertEq(z.status,200);view=z.data;
 }
 assertEq(view.status,'CANCELLED');assertEq(view.order.canonical.orderStatus,'cancelled');assertEq(view.order.primaryCancellation.state,'done');
 const journal=await query(trans,'SELECT state,refund_percent,refund_amount,payment_state FROM rental_origin_primary_cancellations WHERE booking_id=?',[x.id]);assertEq(journal.length,1);assertEq(journal[0].state,'done');assertEq(journal[0].refund_percent,90);assertEq(journal[0].refund_amount,Math.floor(row.total_price*90/100));
 const order=await query(trans,'SELECT reference,rental_total,total,state,payment_state,owner FROM rental_origin_orders WHERE booking_id=?',[x.id]);assertEq(order.length,1);assertEq(order[0].state,'CONFIRMED');assertEq(order[0].payment_state,'paid');assertEq(order[0].owner,null);assertEq(row.paid_by,'origin:'+order[0].reference);
 const items=await query(trans,'SELECT item_id,state,hold_id,offer_json FROM rental_origin_items WHERE booking_id=?',[x.id]);assertEq(items.length,4);
 const cancels=await query(trans,'SELECT item_id,state,refund_amount,payment_state FROM rental_origin_cancellations WHERE booking_id=?',[x.id]);assertEq(cancels.length,4);
 const lines=[];
 for(const i of items){
  const o=JSON.parse(i.offer_json),j=cancels.find(c=>c.item_id===i.item_id);
  assertEq(i.state,'CONFIRMED');assert.ok(i.hold_id&&j);assertEq(j.state,'done');assertEq(j.refund_amount,o.total_price);assertEq(j.payment_state,'refunded');
  const l=view.addons.find(a=>a.itemId===i.item_id);assert.ok(l);assertEq(l.canonical.reservationState,'cancelled');assertEq(l.canonical.paymentState,'refunded');assertEq(l.refund.amount,o.total_price);
  if(o.partner==='hotel'){
   const p=await query(stay,'SELECT h.booking_id,h.state,h.total_price,h.room_id,b.status AS booking_status FROM lodging_holds h JOIN bookings b ON b.id=h.booking_id WHERE h.id=?',[i.hold_id]);assertEq(p.length,1);assertEq(p[0].state,'cancelled');assertEq(p[0].booking_status,'cancelled');assertEq(p[0].total_price,o.total_price);
   const pay=await query(stay,'SELECT reference,amount FROM lodging_simulated_payments WHERE hold_id=?',[i.hold_id]);assertEq(pay.length,1);assertEq(pay[0].reference,order[0].reference);assertEq(pay[0].amount,o.total_price);
   const c=await query(stay,'SELECT refund_amount,payment_state FROM lodging_cancellations WHERE hold_id=?',[i.hold_id]);assertEq(c.length,1);assertEq(c[0].refund_amount,o.total_price);assertEq(c[0].payment_state,'refunded');
  }else{assertEq(o.partner,'wisata');assertEq(o.resource_id,'66');assert.ok(x.dates.includes(o.selection.start));}
  lines.push({itemId:i.item_id,holdId:i.hold_id,provider:o.partner,resourceId:o.resource_id,date:o.selection.start,paid:o.total_price,refund:j.refund_amount});
 }
 assertEq(lines.filter(l=>l.provider==='hotel').length,2);assertEq(lines.filter(l=>l.provider==='wisata').length,2);assertEq(new Set(lines.map(l=>l.holdId)).size,4);
 const refund=journal[0].refund_amount+lines.reduce((n,l)=>n+l.refund,0);assertEq(view.order.refundedTotal,refund);assertEq(view.order.netPaid,row.total_price-journal[0].refund_amount);assertEq(view.order.allocatedTotal,view.order.netPaid);
 const replay=await call(Tbase,path+'/origin-cancel-all','POST',{consent:true,cancelAll:true},h);assertEq(replay.status,200);assert.deepEqual(replay.data,view);
 assertEq((await own(x)).status,'cancelled');assert.deepEqual(await stocks(x),x.stocksBefore);assert.deepEqual(await quotas(x),x.quotasBefore);assertEq((await vehicles(x)).find(v=>v.id===row.vehicle_id)?.unitsAvailable,x.vehicleStock);
 x.lines=lines;x.paymentReference=order[0].reference;x.refund={primary:journal[0].refund_amount,total:refund,retained:row.total_price-journal[0].refund_amount};x.cancelReplay=true;x.cleaned=true;
}
try{
 const prior=JSON.parse(readFileSync('prior/pm030-trans-e5-readonly.json','utf8'));assertEq(prior.result,'PASS_API_E5_READONLY_RECONCILIATION');assertEq(prior.restored,true);
 const failed=JSON.parse(readFileSync('failed-e1/pm030-trans-e1-window.json','utf8'));assertEq(failed.restored,true);assertEq(failed.closedAlias,previous);assertEq(failed.cases.length,1);assertEq(failed.cases[0].stage,'preflight');assert.ok(!failed.cases[0].id&&!failed.cases[0].createConfirmed);
 for(const s of specs){
  const p=prior.providers.find(v=>v.worker===s.name);assertEq(p.candidate,s.sha);const last=failed.providers.find(v=>v.worker===s.name);assertEq(last.candidate,s.sha);assertEq(last.previousVersion,p.closedVersion);assertEq(s.previous,last.closedVersion);
  const db=(await cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))).filter(v=>v.name===s.name+'-demo-db');assert.ok(db.length===1&&!deny.has(db[0].uuid));s.db=db[0].uuid;Object.assign(s,await inspect(s,s.previous));s.before=await counts(s);assert.deepEqual(s.before,p.after);assert.deepEqual(s.before,last.before);s.closedVars={...s.vars,...Object.fromEntries(Object.entries(overrides(s)).filter(([k,v])=>v==='true'&&s.vars[k]===undefined).map(([k])=>[k,'false']))};s.item={worker:s.name,candidate:s.sha,previousVersion:s.previous,before:s.before};evidence.providers.push(s.item);
  const meta=await cf('/workers/scripts/'+s.name+'/versions/'+s.previous);assert.ok(meta.annotations?.['workers/message']?.includes(s.sha));
 }
 assertEq(trans.vars.INTEROP_CANCEL_REFUND_PERCENT,'90');
 baseSettings=await verifyProject(false);const old=await getDeployment(host);assertEq(old.id??old.uid,previous);assertEq(old.projectId,project);assertEq(old.readyState,'READY');assertEq(old.meta?.githubCommitSha,sha);
 // Inspect only metadata. The old controller never checked booking credentials.
 const consumerKey='WISATA_INTEROP_TOKEN',providerKey='WISATA_STAGING_TRANSPORT_PARTNER_TOKEN';
 const inbound=baseSettings.filter(v=>v.key===providerKey);assert.ok(inbound.length<=1);
 const outbound=trans.secretNames.includes(consumerKey);
 evidence.credentialPreflight={hotelOutboundPresent:trans.secretNames.includes('HOTEL_INTEROP_TOKEN'),wisataOutboundPresent:outbound,wisataDedicatedInboundPresent:inbound.length===1};
 assert.ok(evidence.credentialPreflight.hotelOutboundPresent,'Missing established Trans to Stay booking secret');
 if(inbound.length)assert.ok(['encrypted','sensitive','secret'].includes(inbound[0].type)&&inbound[0].target.length===1&&inbound[0].target[0]==='production');
 // An existing binding is never overwritten or decrypted. A one-sided pair is reported, not guessed.
 assert.ok(outbound===Boolean(inbound.length),'Incomplete dedicated Trans/Wisata pair; existing credentials require operator reconciliation');
 let newPairSecret;
 if(!outbound&&!inbound.length){newPairSecret=randomBytes(48).toString('base64url');evidence.credentialPreflight.action='create_missing_dedicated_pair';}else{evidence.credentialPreflight.action='preserve_existing_pair';}
 const rd=await call(W,'/api/v1/readiness');assertEq(rd.status,200);assert.ok(rd.data.ready&&rd.data.durableStorage&&rd.data.simulation);
 const dest=await call(W,'/api/v1/destinations/66');assertEq(dest.status,200);assertEq(Number(dest.data.id),66);assert.match(dest.data.name,/^000 PM030 batch .* mixed$/);assertEq(dest.data.description,'Isolated PM030 batch fixture');assertEq(dest.data.daily_quota,1);
 const region={'kota-yogyakarta':'Kota Yogyakarta','kabupaten-sleman':'Sleman','kabupaten-bantul':'Bantul','kabupaten-gunungkidul':'Gunungkidul','kabupaten-kulon-progo':'Kulon Progo'}[dest.data.region];assert.ok(region,'Unknown synthetic destination region');
 x={label:'TRN_E1',date:date(135),end:date(137),dates:[date(135),date(136)],name:'PM030-TRN-E1-'+run,key:'pm030-trn-e1-'+run,stage:'preflight',result:'PENDING',cleaned:false};cases.push(x);
 x.stocksBefore=await stocks(x);assert.ok(Object.values(x.stocksBefore).every(n=>n>=1));x.quotasBefore=await quotas(x);assert.ok(Object.values(x.quotasBefore).every(n=>n===1));
 const v=(await vehicles(x)).find(v=>v.available&&v.unitsAvailable>=2);assert.ok(v&&Number.isSafeInteger(v.totalPrice));x.vehicleStock=v.unitsAvailable;x.primaryTotal=v.totalPrice;
 const entries=files('wisata');assertEq(entries.length,150);assert.ok(entries.some(f=>f.file==='app.py'));
 for(let i=0;i<entries.length;i+=5)await Promise.all(entries.slice(i,i+5).map(async f=>{const digest=createHash('sha1').update(f.bytes).digest('hex');await api('/v2/now/files',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:f.bytes});refs.push({file:f.file,sha:digest,size:f.bytes.length});}));refs.sort((a,b)=>a.file.localeCompare(b.file));
 // Provision only a missing dedicated pair, not PARTNER_KEYS, and do not log its value.
 if(newPairSecret){
  const fresh=await readSettings();assert.ok(!fresh.some(v=>v.key===providerKey));
  await inspect(trans,trans.previous);
  await api('/v10/projects/'+project+'/env',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:providerKey,value:newPairSecret,type:'sensitive',target:['production'],comment:'PM030 dedicated isolated staging transport booking credential'})});
  evidence.credentialPreflight.providerCreated=true;
  const created=(await readSettings()).filter(v=>v.key===providerKey);assertEq(created.length,1);assert.ok(['encrypted','sensitive','secret'].includes(created[0].type));
  try{
   await cf('/workers/scripts/'+T+'/secrets','PUT',{name:consumerKey,text:newPairSecret,type:'secret_text'});
   evidence.credentialPreflight.consumerCreated=true;
   trans.secretNames=[...trans.secretNames,consumerKey].sort();
   trans.previous=await active(trans);await inspect(trans,trans.previous);trans.item.credentialClosedVersion=trans.previous;
   assert.deepEqual(await counts(trans),trans.before);
  }catch(err){evidence.credentialPreflight.pairInstallationUncertain=true;throw err;}
 }
 // Enable provider cancellation before opening origin checkout, exact isolated staging only.
 changed=true;await setPlain('INTEROP_CANCEL_ENABLED','true',baseSettings.find(v=>v.key==='INTEROP_CANCEL_ENABLED'));openedAlias=await deployWisata(true);evidence.openedAlias=openedAlias;
 if(newPairSecret){
  const cap=await fetch(W+'/api/v1/interop/capabilities',{method:'GET',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Accept:'application/json',Authorization:'Bearer '+newPairSecret}});
  const d=await cap.json();evidence.credentialPreflight.directProviderHttp=cap.status;evidence.credentialPreflight.directProviderCode=safeCode(d);
  assertEq(cap.status,200,'New dedicated Wisata partner authentication');assertEq(d.provider,'wisata');assertEq(d.durableStorage,true);assertEq(d.paymentSupported,true);assertEq(d.cancelSupported,true);newPairSecret=undefined;
 }
 for(const s of specs){attempted.push(s);s.item.openVersion=await deploy(s,true);}for(const s of specs)await inspect(s,s.item.openVersion,true);
 const oldRows=await query(trans,"SELECT b.booking_id,b.access_token,b.status,p.payment_status FROM rental_bookings b JOIN rental_booking_options p USING(booking_id) WHERE b.booking_id=? AND b.customer_name=?",['RT-487FECF0D8','PM030-TRN-E2-46646515627']);assertEq(oldRows.length,1);assertEq(oldRows[0].status,'cancelled');assertEq(oldRows[0].payment_status,'unpaid');
 evidence.providerCapabilities=[];for(const provider of ['hotel','wisata']){const cap=await call(Tbase,endpoint(oldRows[0].booking_id)+'/options','POST',{provider,directAction:'capabilities'},{'X-Booking-Token':oldRows[0].access_token});evidence.providerCapabilities.push({provider,http:cap.status,code:safeCode(cap.data),ready:cap.data?.ready===true});assertEq(cap.status,200,'Provider capability: '+provider+' '+(safeCode(cap.data)??'UNCLASSIFIED'));assertEq(cap.data.ready,true);}
 // No new reservation until all preflights and provider cancellation activation are verified.
 x.stage='create';started=true;const r=await call(Tbase,'/api/v1/rentals/bookings','POST',{vehicleId:v.id,startDate:x.date,endDate:x.end,withDriver:false,customerName:x.name,customerPhone:'080000000000',paymentMethod:'cash_on_pickup',expectedTotalPrice:v.totalPrice},{'Idempotency-Key':x.key});x.createHttp=r.status;x.createCode=safeCode(r.data);assert.ok([200,201].includes(r.status));assert.ok(r.data?.bookingId&&r.data?.accessToken);x.createConfirmed=true;x.id=r.data.bookingId;
 const row=await own(x);assertEq(row.booking_id,x.id);assertEq(row.status,'recorded');assertEq(row.payment_status,'unpaid');assertEq(r.data.originCheckout,true);assert.ok(['hotel','wisata'].every(p=>r.data.directBookingProviders.includes(p)));
 const h={'X-Booking-Token':r.data.accessToken},path=endpoint(x.id),picks=[];x.stage='offers';
 const a=await call(Tbase,path+'/options','POST',{provider:'hotel',directAction:'offers',region:'Sleman',startDate:x.date,endDate:x.end,quantity:1},h);assertEq(a.status,200);
 for(const id of ['R0801','R0802']){const o=a.data.offers.find(v=>v.resourceId===id);assert.ok(o&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);picks.push({provider:'hotel',o});}
 for(const d of x.dates){const a=await call(Tbase,path+'/options','POST',{provider:'wisata',directAction:'offers',region,startDate:d,endDate:d,quantity:1},h);assertEq(a.status,200);const o=a.data.offers.find(v=>v.resourceId==='66');assert.ok(o&&Number.isSafeInteger(o.totalPrice)&&o.totalPrice>0);assertEq(o.startDate,d);picks.push({provider:'wisata',o});}
 assertEq(new Set(picks.map(p=>p.o.offerKey)).size,4);
 const cache=await query(trans,'SELECT provider,offer_key,offer_json,expires_at_ms FROM rental_addon_offers WHERE booking_id=?',[x.id]);
 for(const {provider,o} of picks){assert.match(o.offerKey,/^[a-f0-9]{64}$/);const c=cache.find(v=>v.provider===provider&&v.offer_key===o.offerKey);assert.ok(c);const j=JSON.parse(c.offer_json);assertEq(j.partner,provider);assertEq(j.resource_id,o.resourceId);assertEq(j.total_price,o.totalPrice);assertEq(j.selection.start,o.startDate);assertEq(j.selection.end,o.endDate);assert.ok(c.expires_at_ms>Date.now()+30000);}
 x.total=v.totalPrice+picks.reduce((n,p)=>n+p.o.totalPrice,0);x.stage='checkout';
 const payload={consent:true,method:'simulated_prepaid',email:'pm030-trn-e1-'+run+'@example.test',addons:picks.map(({provider,o})=>({provider,offerKey:o.offerKey,expectedTotalPrice:o.totalPrice}))};
 const q=await call(Tbase,path+'/origin-checkout','POST',payload,h);x.checkoutHttp=q.status;x.checkoutCode=safeCode(q.data);assertEq(q.status,200,'checkout '+(x.checkoutCode??'UNCLASSIFIED'));const b=q.data;
 assertEq(b.status,'CONFIRMED');assertEq(b.order.method,'simulated_prepaid');assertEq(b.order.paymentState,'paid');assertEq(b.order.totalPrice,x.total);assertEq(b.order.allocatedTotal,x.total);assertEq(b.order.pendingAllocation,0);assertEq(b.addons.length,4);assert.ok(b.order.paymentReference);assert.ok(b.addons.every(i=>i.state==='CONFIRMED'&&i.paymentState==='paid'&&i.voucherCode));assertEq(new Set(b.addons.map(i=>i.voucherCode)).size,4);assertEq(b.addons.filter(i=>i.provider==='hotel').length,2);assertEq(b.addons.filter(i=>i.provider==='wisata').length,2);
 const again=await call(Tbase,path+'/origin-checkout','POST',{...payload,addons:[...payload.addons].reverse()},h);assertEq(again.status,200);assert.deepEqual(again.data,b);x.checkoutReplay=true;
 assert.deepEqual(await stocks(x),Object.fromEntries(Object.entries(x.stocksBefore).map(([k,n])=>[k,n-1])));assert.deepEqual(await quotas(x),Object.fromEntries(x.dates.map(d=>[d,0])));assertEq((await vehicles(x)).find(y=>y.id===v.id)?.unitsAvailable,v.unitsAvailable-1);
 x.stage='cleanup';await paidCleanup(x);x.result='PASS_API_TRN_E1_FOUR_LINES';
 const countsS=await counts(stay),countsT=await counts(trans);assert.deepEqual(countsS,{bookings:stay.before.bookings+2,lodging_holds:stay.before.lodging_holds+2,lodging_simulated_payments:stay.before.lodging_simulated_payments+2,lodging_cancellations:stay.before.lodging_cancellations+2});assert.deepEqual(countsT,{...trans.before,rental_bookings:trans.before.rental_bookings+1});
 evidence.result='PASS_API_TRN_E1_FOUR_LINES';evidence.scopeLimit='Wisata payment/cancellation verified via origin provider GET proof and public quota; independent Turso journal, browser/event evidence pending';
}catch(error){evidence.failure={stage:x?.stage??'preflight',name:error.name,line:String(error.stack??'').split('\n').find(l=>l.includes('pm030-trans-e1-window.mjs'))?.trim()??null};throw error;}
finally{
 try{
  if(started&&x&&!x.cleaned){try{await paidCleanup(x);}catch(error){evidence.cleanupFailure={name:error.name,line:String(error.stack??'').split('\n').find(l=>l.includes('pm030-trans-e1-window.mjs'))?.trim()??null};}}
  if(started&&x&&!x.cleaned){evidence.manualRecoveryRequired=true;throw Error('Cleanup not verified; keep exact staging recovery available');}
  for(const s of [...attempted].reverse()){const v=await active(s);if(v===s.previous){await inspect(s,v,false);s.item.closedVersion=v;}else{s.item.closedVersion=await deploy(s,false);}}
  if(changed){await restoreSettings();evidence.closedAlias=await deployWisata(false);}
  for(const s of specs){if(!s.item)continue;if(!s.item.closedVersion){s.item.closedVersion=await active(s);await inspect(s,s.item.closedVersion,false);}if(!started)assert.deepEqual(await counts(s),s.before);}
  evidence.restored=true;
 }finally{writeFileSync('pm030-trans-e1-window.json',JSON.stringify(evidence,null,2)+'\n');}
}
