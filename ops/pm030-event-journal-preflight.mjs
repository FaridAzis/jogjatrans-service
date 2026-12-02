// Read-only canonical journal audit. Never changes a Worker, Vercel alias, flag, secret, or database row.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const providers=[
 {provider:'hotel',worker:'jogjastay-interop-02',version:'749563ab-3b93-4855-8260-055f102c9960',sha:'79f076eb8ef98fd9a31c0c4f9f02fea33084ca4a',previousUpper:25},
 {provider:'transport',worker:'jogjatrans-interop-02',version:'2b452d16-e6fe-4194-a306-d2137e8bf562',sha:'3f27621ffe6bd172b4e9f2b2045c0053fda9d2f0',previousUpper:15}
];
const W='jogjawisata-interop-staging',project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl',wid='dpl_79prvGtb87XGmbrfQSaCVx6Bqis2',wsha='e92f389068f1ff1e229451b00fe1cff13e1e9b45';
const dbHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const forbidden=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const base=1000000000000;
const report={scope:'Read-only aggregate SQL and staging configuration metadata; no event credentials or payloads retrieved',providers:[],result:'PENDING'};
let stage='prior-evidence';
async function json(url,token,body){
 assert.ok(token);
 const r=await fetch(url,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){const e=new Error('HTTP failure');e.httpStatus=r.status;throw e;}return r.json();
}
const cf=async(path,body)=>{assert.ok(process.env.CLOUDFLARE_ACCOUNT_ID);const j=await json('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID)+path,process.env.CLOUDFLARE_API_TOKEN,body);assert.ok(j.success);return j.result;};
const vc=async path=>{const u=new URL(path,'https://api.vercel.com');assert.equal(u.origin,'https://api.vercel.com');u.searchParams.set('teamId',team);return json(u,process.env.VERCEL_STAGING_TOKEN);};
const sql='SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox';
function summary(n,upper){
 assert.ok(Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(upper)&&upper>=n&&upper<Number.MAX_SAFE_INTEGER-base);
 return {count:n,upperCursor:base+upper,nonempty:n>0};
}
function safeError(e){return {stage,name:e?.name==='AssertionError'?'AssertionError':'Error',code:e?.code==='ERR_ASSERTION'?'ERR_ASSERTION':null,httpStatus:Number.isInteger(e?.httpStatus)?e.httpStatus:null};}
if(process.argv.includes('--self-test')){
 assert.deepEqual(summary(2,3),{count:2,upperCursor:1000000000003,nonempty:true});assert.equal(summary(0,0).nonempty,false);
 for(const [n,u] of [[-1,2],[2,1],[1,Number.MAX_SAFE_INTEGER],[1.5,2]])assert.throws(()=>summary(n,u));
 console.log('PASS aggregate audit self-test');
}else{
 try{
  const final=JSON.parse(readFileSync('final/pm030-final-staging-rollout.json','utf8'));
  assert.equal(final.result,'PASS_FINAL_STAGING_CLOSED');assert.equal(final.fingerprintsConfigured,true);assert.equal(final.wisata.closedDeployment,wid);assert.equal(final.wisata.candidate,wsha);
  const expiry=String(Date.parse(final.expiresAt)/1000);assert.ok(Number(expiry)>Date.now()/1000);
  for(const p of providers){
   stage=p.provider+':scope-and-bindings';const prior=final.providers.find(x=>x.worker===p.worker);
   assert.equal(prior.candidate,p.sha);assert.equal(prior.closedVersion,p.version);assert.equal(prior.phase,'verified-closed');
   const path='/workers/scripts/'+p.worker;
   const ds=await cf(path+'/deployments');const versions=[...(ds.deployments??ds)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
   assert.ok(versions?.length===1&&versions[0].version_id===p.version&&versions[0].percentage===100);
   const version=await cf(path+'/versions/'+p.version);assert.ok(version.annotations?.['workers/message']?.includes(p.sha));
   const settings=await cf(path+'/settings'),b=settings.bindings;
   const dbs=(await cf('/d1/database?name='+encodeURIComponent(p.worker+'-demo-db'))).filter(x=>x.name===p.worker+'-demo-db');assert.ok(dbs.length===1&&!forbidden.has(dbs[0].uuid));
   assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===dbs[0].uuid));
   assert.ok(b.some(x=>x.type==='secret_text'&&x.name==='BOOKING_EVENT_FEED_KEYS'));
   const v=Object.fromEntries(b.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]));
   assert.equal(v.BOOKING_EVENT_SCOPE,'staging');assert.equal(v.TRIP_STAGING_READONLY_EXPIRES_AT,expiry);
   assert.equal(v.TRIP_STAGING_READONLY_SHA256,process.env[p.provider==='hotel'?'TRIP_STAY_SHA256':'TRIP_TRANS_SHA256']);
   for(const k of ['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED'])assert.ok(v[k]===undefined||v[k]==='false');
   const schedules=await cf(path+'/schedules');assert.deepEqual(Array.isArray(schedules)?schedules:schedules.schedules,[]);
   stage=p.provider+':select-canonical-aggregate';const r=await cf('/d1/database/'+dbs[0].uuid+'/query',{sql,params:[]});assert.ok(r.length===1&&r[0].success!==false&&r[0].results?.length===1);
   const row=r[0].results[0],s=summary(row.n,row.upper);assert.ok(s.nonempty&&s.upperCursor>=base+p.previousUpper);
   report.providers.push({provider:p.provider,sha:p.sha,version:p.version,readerMapPresent:true,canonicalFlagClosed:true,scopeVerified:true,source:'current staging D1 aggregate',...s});
  }
  stage='wisata:scope-and-settings';
  const pr=await vc('/v9/projects/'+project);assert.equal(pr.id,project);assert.equal(pr.name,W);assert.equal(pr.accountId,team);
  const domains=await vc('/v9/projects/'+project+'/domains');assert.ok(domains.domains.some(x=>x.name===W+'.vercel.app')&&domains.domains.every(x=>x.name===W+'.vercel.app'||x.name.startsWith(W+'-')&&x.name.endsWith('.vercel.app')));
  const d=await vc('/v13/deployments/'+W+'.vercel.app');assert.equal(d.id??d.uid,wid);assert.equal(d.projectId,project);assert.equal(d.readyState,'READY');assert.equal(d.meta?.githubCommitSha,wsha);
  const env=(await vc('/v10/projects/'+project+'/env?decrypt=false')).envs.filter(x=>x.target?.includes('production'));
  const plain=k=>{const a=env.filter(x=>x.key===k);assert.ok(a.length===1&&a[0].type==='plain');return a[0].value;};
  assert.equal(plain('WISATA_STAGING_ONLY'),'true');assert.equal(plain('TURSO_DATABASE_URL'),'libsql://'+dbHost);
  assert.equal(plain('BOOKING_EVENT_SCOPE'),'staging');assert.equal(plain('TRIP_STAGING_READONLY_EXPIRES_AT'),expiry);assert.equal(plain('TRIP_STAGING_READONLY_SHA256'),process.env.TRIP_WISATA_SHA256);
  for(const k of ['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','ADDON_ENABLED','INTEROP_CANCEL_ENABLED','BASKET_CANCEL_ENABLED','BASKET_RECOVERY_ENABLED'])assert.equal(plain(k),'false');
  assert.ok(env.some(x=>x.key==='BOOKING_EVENT_FEED_KEYS'&&['encrypted','sensitive','secret'].includes(x.type)));
  const w={provider:'wisata',sha:wsha,version:wid,readerMapPresent:true,canonicalFlagClosed:true,scopeVerified:true};report.providers.push(w);
  stage='wisata:select-canonical-aggregate';
  if(process.env.TURSO_STAGING_AUTH_TOKEN){
   const r=await json('https://'+dbHost+'/v2/pipeline',process.env.TURSO_STAGING_AUTH_TOKEN,{requests:[{type:'execute',stmt:{sql,args:[],want_rows:true}},{type:'close'}]});
   assert.equal(r.baton,null);assert.ok(r.results.length===2&&r.results.every(x=>x.type==='ok'));const result=r.results[0].response.result;assert.equal(result.affected_row_count,0);assert.equal(result.rows.length,1);
   const [n,u]=result.rows[0];assert.equal(n.type,'integer');assert.equal(u.type,'integer');Object.assign(w,summary(Number(n.value),Number(u.value)),{source:'current staging Turso aggregate'});assert.ok(w.nonempty);
  }else{Object.assign(w,{source:'historical 11 synthetic canonical events, current journal not queried',currentJournal:'NOT_VERIFIED_NO_SCOPED_TURSO_SECRET'});}
  report.result=report.providers.every(p=>p.nonempty===true)?'PASS_CURRENT_CANONICAL_JOURNALS':'PARTIAL_D1_VERIFIED_TURSO_PENDING';
  report.liveEventAuthentication='NOT_RUN';report.expiresAt=final.expiresAt;
 }catch(e){report.result='FAIL_CANONICAL_JOURNAL_PREFLIGHT';report.failure=safeError(e);process.exitCode=1;}
 finally{writeFileSync('pm030-event-journal-preflight.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));}
}
