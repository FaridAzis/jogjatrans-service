// Only run inside the approved interop-staging deployment job.
// Credentials remain in the runner environment, never in the generated config or evidence.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID??'');
assert.ok(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_API_TOKEN,'Existing Cloudflare credentials required');
const denied=new Set(['0f30817f-8752-4c67-8864-77565c5335c0','f125d151-21c3-4867-a0b8-bb3b01f90095']);
const wisata='https://jogjawisata-interop-staging.vercel.app';
const common={BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',INTEROP_LOG_ENABLED:'false'};
const specs=[
 {folder:'hotel',name:'jogjastay-interop-02',peer:'jogjatrans-interop-02',binding:'TRANSPORT_SERVICE',sha:'0ef74c6ec777c2ffbe9d3d471e50e539f15086d6',oldVersion:'099317e4-36f7-4f14-ac1a-bf97e4b9673d',main:'src/worker.mjs',date:'2026-11-19',secrets:['LODGING_OFFER_SIGNING_KEY','TRANSPORT_PARTNER_TOKEN'],tables:['bookings'],vars:{...common,TRANSPORT_ORIGIN:'https://jogjatrans-interop-02.jogjawisata.workers.dev',WISATA_DESTINATIONS_PATH:'/api/v1/destinations',WISATA_API_BASE_URL:wisata,WISATA_INTEROP_ORIGIN:wisata,LODGING_SIMULATED_PAYMENT_ENABLED:'false',TRANSPORT_SIMULATED_PAYMENT_ENABLED:'false',WISATA_INTEROP_CHECKOUT_ENABLED:'false',HOTEL_ORIGIN_CHECKOUT_ENABLED:'false',HOTEL_ORIGIN_CANCEL_ENABLED:'false',HOTEL_ORIGIN_RECOVERY_ENABLED:'false',HOTEL_ORIGIN_REVIEW_RETRY_ENABLED:'false',WEBHOOKS_ENABLED:'false'}},
 {folder:'transport',name:'jogjatrans-interop-02',peer:'jogjastay-interop-02',binding:'HOTEL_SERVICE',sha:'d3e2d885ed80a44401ecabc7b5244a55c7152c7f',oldVersion:'9bcfd1b1-a560-4873-985a-dde1e89b8fcb',main:'build/worker/shim.mjs',date:'2026-11-01',secrets:['INTEROP_OFFER_SIGNING_KEY','INTEROP_PARTNER_HOTEL_TOKEN'],tables:['rental_bookings','rental_booking_options'],vars:{...common,HOTEL_API_BASE_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',WISATA_API_BASE_URL:wisata,INTEROP_SIMULATED_PAYMENT_ENABLED:'false',INTEROP_CROSS_TEST_APPROVED:'false',INTEROP_LOCAL_FIXTURE_ONLY:'false',INTEROP_STAGING_CHECKER_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',WISATA_DIRECT_BOOKING_ENABLED:'false',RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',RENTAL_ORIGIN_CANCEL_ENABLED:'false',RENTAL_ORIGIN_RECOVERY_ENABLED:'false',RENTAL_ORIGIN_REVIEW_RETRY_ENABLED:'false'}}
];
async function cf(p,method='GET',body){
 const r=await fetch(root+p,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare API HTTP '+r.status);
 const j=await r.json();assert.ok(j.success,'Cloudflare API operation failed');return j.result;
}
async function active(s){
 const h=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Expected one active staging version');
 return v[0].version_id;
}
async function inspect(s,expectedVersion){
 const name=s.name+'-demo-db';
 const matches=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(d=>d.name===name);
 assert.ok(matches.length===1&&!denied.has(matches[0].uuid),'Dedicated staging database required');
 const id=matches[0].uuid;
 const {bindings}=await cf('/workers/scripts/'+s.name+'/settings');
 const d1=bindings.filter(b=>b.type==='d1'),peer=bindings.filter(b=>b.type==='service');
 assert.ok(d1.length===1&&d1[0].name==='DB'&&d1[0].id===id,'Unexpected D1 binding');
 assert.ok(peer.length===1&&peer[0].name===s.binding&&peer[0].service===s.peer,'Unexpected peer binding');
 assert.ok(bindings.every(b=>['plain_text','json','secret_text','assets','d1','service'].includes(b.type)),'Unexpected binding type');
 assert.ok(s.secrets.every(k=>bindings.some(b=>b.type==='secret_text'&&b.name===k)),'Existing required staging secret absent');
 assert.equal(await active(s),expectedVersion,'Staging deployment changed; re-inspect before continuing');
 // Unknown URL-bearing bindings are not carried into this deployment automatically.
 for(const b of bindings)if(b.type==='plain_text'){
  if(/(?:_URL|_ORIGIN)$/.test(b.name)&&!(b.name in s.vars)&&b.text)throw Error('Unexpected upstream URL binding: '+b.name);
  if(s.vars[b.name]==='false'&&b.text!=='false'){
   // Only the historical synthetic checker gate may transition from true to
   // false during this specific staging deployment, and only once drained.
   const legacyChecker=s.folder==='transport'&&expectedVersion===s.oldVersion&&
     b.name==='INTEROP_STAGING_CHECKER_ENABLED'&&b.text==='true';
   if(!legacyChecker)throw Error('Existing activation gate not closed: '+b.name);
   assert.ok(!bindings.some(x=>['INTEROP_CHECKER_A_TOKEN','INTEROP_CHECKER_B_TOKEN'].includes(x.name)),
     'Legacy checker credentials still installed; operator must drain/revoke them first');
   const sql=fs.readFileSync(new URL('./legacy-checker-outstanding.sql',import.meta.url),'utf8');
   const result=await cf('/d1/database/'+id+'/query','POST',{sql,params:[Date.now()]});
   assert.equal(result[0]?.results?.[0]?.n,0,'Outstanding checker reservations; operator must reconcile first');
   // Older schemas may not have this journal yet. If present, any checker
   // simulated payment is a blocker even if the booking was cancelled.
   const tables=await cf('/d1/database/'+id+'/query','POST',{
     sql:"SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='interop_simulated_payments'",params:[]
   });
   const exists=tables[0]?.results?.[0]?.n;
   assert.ok(exists===0||exists===1,'Unable to verify simulated payment journal');
   if(exists===1){
     const paid=await cf('/d1/database/'+id+'/query','POST',{
       sql:"SELECT COUNT(*) AS n FROM interop_simulated_payments p JOIN interop_holds h ON h.hold_id=p.hold_id WHERE h.partner_id IN ('checker_a','checker_b')",params:[]
     });
     assert.equal(paid[0]?.results?.[0]?.n,0,'Checker payment history requires explicit reconciliation');
   }
   console.log('PASS historical checker drained; candidate deployment will explicitly disable checker flag');
  }
 }
 return {id,bindings};
}
function run(s,args,label){
 const command=path.resolve(s.folder,'node_modules/.bin/wrangler');
 const r=spawnSync(command,args,{cwd:s.folder,env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:4*1024*1024});
 if(r.status!==0)throw Error(label+' failed (exit '+r.status+'); review sanitized runner diagnostics before retrying');
 console.log('PASS '+s.name+' '+label);
}
function migrationFiles(s){
 if(s.folder==='hotel'){
  const files=fs.readdirSync('hotel/db/migrations').filter(x=>/^\d{3}_.*\.sql$/.test(x)).sort();
  assert.deepEqual(files.map(x=>Number(x.slice(0,3))),Array.from({length:20},(_,i)=>i+1));
  return files.map(x=>'db/migrations/'+x);
 }
 return ['db/schema.sql','db/phase2-addon-journal.sql'];
}
async function counts(s,id){
 assert.ok(!denied.has(id));
 const values={};
 for(const t of s.tables){
  const r=await cf('/d1/database/'+id+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+t,params:[]});
  const n=r[0]?.results?.[0]?.n;
  assert.ok(Number.isSafeInteger(n)&&n>=0,'Existing staging booking table required');
  values[t]=n;
 }
 return values;
}
const evidence={scope:'isolated staging deployment only; no transaction acceptance',timestamp:new Date().toISOString(),providers:[]};
try{
 // Validate both targets before any migration or deploy.
 for(const s of specs){
  const {id,bindings}=await inspect(s,s.oldVersion);
  s.id=id;
  // Preserve only the existing legacy interoperability gates, not new gates.
  for(const k of s.folder==='hotel'?['LODGING_INTEROP_ENABLED','TRANSPORT_INTEROP_ENABLED']:[]){
   const b=bindings.find(b=>b.name===k);
   assert.ok(!b||(b.type==='plain_text'&&['true','false'].includes(b.text)),'Unexpected legacy flag');
   if(b)s.vars[k]=b.text;
  }
  s.files=migrationFiles(s);
  for(const f of s.files){
   const sql=fs.readFileSync(path.join(s.folder,f),'utf8');
   assert.ok(!/^\s*(?:DROP\s+(?:TABLE|VIEW)|DELETE\s+FROM|TRUNCATE|ALTER\s+TABLE[^;\n]+DROP)\b/im.test(sql),'Destructive migration rejected');
  }
  const cfg={name:s.name,main:s.main,compatibility_date:s.date,workers_dev:true,
    d1_databases:[{binding:'DB',database_name:s.name+'-demo-db',database_id:id}],
    services:[{binding:s.binding,service:s.peer}],vars:s.vars};
  if(s.folder==='hotel')cfg.assets={directory:'./public',binding:'ASSETS',run_worker_first:true};
  // No cron activation in this deployment; PM schedule gate is separate.
  fs.writeFileSync(path.join(s.folder,'wrangler.staging.jsonc'),JSON.stringify(cfg));
  const before=await counts(s,id);
  const item={worker:s.name,candidate:s.sha,oldVersion:s.oldVersion,isolatedDatabase:true,isolatedPeer:true,bookingCountsBefore:before,phase:'preflight'};
  evidence.providers.push(item);s.item=item;
 }
 // Idempotent migration chain previously exercised twice on isolated legacy fixtures.
 for(const s of specs){
  await inspect(s,s.oldVersion);
  for(const f of s.files)run(s,['d1','execute',s.name+'-demo-db','--config','wrangler.staging.jsonc','--remote','--file='+f,'--yes'],'migration '+f);
  const after=await counts(s,s.id);
  assert.deepEqual(after,s.item.bookingCountsBefore,'Booking counts changed; stop and inspect');
  s.item.bookingCountsAfter=after;s.item.phase='migrated';
 }
 for(const s of specs){
  await inspect(s,s.oldVersion);
  run(s,['deploy','--config','wrangler.staging.jsonc','--keep-vars','--message','PM030 staging candidate '+s.sha],'deploy');
  let versionId=null;
  for(let i=0;i<20;i++){
   const v=await active(s);
   const m=await cf('/workers/scripts/'+s.name+'/versions/'+v);
   if(m.annotations?.['workers/message']==='PM030 staging candidate '+s.sha){versionId=v;break;}
   await new Promise(r=>setTimeout(r,3000));
  }
  assert.ok(versionId,'New version not verified');
  const {bindings}=await inspect(s,versionId);
  for(const [k,v] of Object.entries(s.vars)){
   assert.ok(bindings.some(b=>b.name===k&&b.type==='plain_text'&&b.text===v),'Deployment setting not confirmed: '+k);
  }
  const health=await fetch('https://'+s.name+'.jogjawisata.workers.dev/api/v1/health',{redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(health.status,200,'Staging health failed');
  assert.equal((await health.json()).status,'ok');
  s.item.versionId=versionId;s.item.health=200;s.item.phase='deployed';
 }
}finally{
 fs.writeFileSync('pm030-worker-deploy-evidence.json',JSON.stringify(evidence,null,2)+'\n');
}
