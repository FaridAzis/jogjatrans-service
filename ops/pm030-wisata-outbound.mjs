// Create-only Stay/Trans -> Wisata staging credentials. Never prints a credential.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const evidence={scope:'isolated transport candidate deploy and create-only Wisata outbound pair; no booking writes or activation',phase:'preflight',installed:[],probes:[]};
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const expected={[S]:'0a66c07c-67e0-48b1-a854-dfc41c5a80a1',[T]:'467ef701-2e57-4a26-94f7-94e955aad1b5'};
const sha={[S]:'0ef74c6ec777c2ffbe9d3d471e50e539f15086d6',[T]:'d3e2d885ed80a44401ecabc7b5244a55c7152c7f'};
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Authorized staging operator credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare operation HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
async function active(s){
 const h=await cf('/workers/scripts/'+s+'/deployments');
 const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100,'Expected single active staging version');return v[0].version_id;
}
async function inspect(s,checkVersion=true){
 const n=s+'-demo-db',list=(await cf('/d1/database?name='+encodeURIComponent(n))).filter(d=>d.name===n);
 assert.ok(list.length===1&&!deny.has(list[0].uuid),'Dedicated D1 required');
 const db=list[0].uuid,b=(await cf('/workers/scripts/'+s+'/settings')).bindings;
 const d=b.filter(x=>x.type==='d1'),p=b.filter(x=>x.type==='service');
 assert.ok(d.length===1&&d[0].name==='DB'&&d[0].id===db,'Unexpected database binding');
 assert.ok(p.length===1&&p[0].name===(s===S?'TRANSPORT_SERVICE':'HOTEL_SERVICE')&&p[0].service===(s===S?T:S),'Unexpected service binding');
 const required=s===S?{TRANSPORT_ORIGIN:origin(T),WISATA_API_BASE_URL:'https://jogjawisata-interop-staging.vercel.app',WISATA_INTEROP_ORIGIN:'https://jogjawisata-interop-staging.vercel.app'}:{HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:'https://jogjawisata-interop-staging.vercel.app'};
 for(const [k,v] of Object.entries({...required,BOOKING_EVENT_SCOPE:'staging',INTEROP_CANCEL_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',...(s===S?{HOTEL_ORIGIN_CHECKOUT_ENABLED:'false',LODGING_SIMULATED_PAYMENT_ENABLED:'false'}:{RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',INTEROP_SIMULATED_PAYMENT_ENABLED:'false'})}))assert.ok(b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v),'Unexpected staging binding '+k);
 const version=await active(s);
 if(checkVersion){
  assert.equal(version,expected[s],'Worker version changed; stop for review');
  // Both exact versions were independently verified by successful owner-reviewed
  // create-only credential setup run 46420565903.
 }
 return {db,b,version};
}
async function query(db,sql,params=[]){
 assert.ok(!deny.has(db));
 const r=await cf('/d1/database/'+db+'/query','POST',{sql,params});assert.ok(r[0]?.success!==false,'D1 operation failed');return r[0];
}
async function probe(path,host,credential){
 const r=await fetch(origin(host)+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',...(credential?{Authorization:'Bearer '+credential}:{})}});
 return {status:r.status,data:await r.json()};
}

const PID='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',TEAM='team_g40r9bEhsqcHxL9YzC0pyesl';
const vt=process.env.VERCEL_STAGING_TOKEN;
assert.ok(vt,'Project-scoped Vercel token required');
const W='https://jogjawisata-interop-staging.vercel.app';
async function vercel(p,method='GET',body){
 const r=await fetch('https://api.vercel.com'+p+(p.includes('?')?'&':'?')+'teamId='+TEAM,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+vt,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Vercel scoped operation HTTP '+r.status);
 return r.json();
}
const key=()=>randomBytes(36).toString('base64url');
const feed=(pairs)=>Object.entries(pairs).map(([peer,k])=>peer+':'+k).join(',');
async function venv(){
 const j=await vercel('/v9/projects/'+PID+'/env?decrypt=false');
 assert.ok(Array.isArray(j.envs),'Unexpected environment metadata shape');return j.envs;
}
async function put(s,name,value){
 const current=await inspect(s,false);
 assert.ok(!current.b.some(x=>x.name===name),'Refusing to overwrite existing Worker secret '+name);
 await cf('/workers/scripts/'+s+'/secrets','PUT',{name,text:value,type:'secret_text'});
 const next=await inspect(s,false);
 assert.ok(next.b.some(x=>x.name===name&&x.type==='secret_text'),'Secret installation not verified '+name);
 evidence.installed.push(s+':'+name);
}
async function eventProbe(s,token,label){
 const r=await probe('/api/v1/interop/booking-events?after=0&limit=1',s,token);
 evidence.probes.push({label,status:r.status});
 assert.equal(r.status,200,'Event reader GET failed: '+label);
}


const candidate='151074b1c20a108dc64e42efc8cffe656ebdc832';
const binding='INTEROP_STAGING_WISATA_PARTNER_TOKEN';
const requiredFlags={BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',INTEROP_LOG_ENABLED:'false',INTEROP_SIMULATED_PAYMENT_ENABLED:'false',INTEROP_CROSS_TEST_APPROVED:'false',INTEROP_LOCAL_FIXTURE_ONLY:'false',INTEROP_STAGING_CHECKER_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',WISATA_DIRECT_BOOKING_ENABLED:'false',RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',RENTAL_ORIGIN_CANCEL_ENABLED:'false',RENTAL_ORIGIN_RECOVERY_ENABLED:'false',RENTAL_ORIGIN_REVIEW_RETRY_ENABLED:'false',HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W};
function checkFlags(b){
 for(const [k,v] of Object.entries(requiredFlags))assert.ok(b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v),'Unsafe staging setting '+k);
 assert.ok(!b.some(x=>x.type==='plain_text'&&/(?:_URL|_ORIGIN)$/.test(x.name)&&!(x.name in requiredFlags)&&x.text),'Unexpected upstream URL');
}
try{
 const [h,t,p,env]=await Promise.all([inspect(S),inspect(T),vercel('/v9/projects/'+PID),venv()]);
 assert.equal(p.id,PID);assert.equal(p.name,'jogjawisata-interop-staging');assert.equal(p.accountId,TEAM);
 const target=env.filter(x=>x.target?.includes('production'));
 const plain=Object.fromEntries(target.filter(x=>x.type==='plain').map(x=>[x.key,x.value]));
 for(const [k,v] of Object.entries({WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:origin(S),TRANSPORT_API_URL:origin(T),ADDON_HOTEL_URL:origin(S),ADDON_TRANSPORT_URL:origin(T),BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false'}))assert.equal(plain[k],v,'Unexpected Vercel setting '+k);
 assert.ok(!env.some(x=>x.key==='ADDON_TRANSPORT_TOKEN'),'Existing Wisata outbound credential; stop');
 assert.ok(!t.b.some(x=>x.name===binding),'Existing transport staging credential; stop');
 assert.ok(t.b.some(x=>x.name==='INTEROP_PARTNER_WISATA_TOKEN'&&x.type==='secret_text'),'Legacy binding must remain');
 checkFlags(t.b);
 const secretsBefore=t.b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 const rows=async()=>{const result={};for(const table of ['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments']){const r=await query(t.db,'SELECT COUNT(*) AS n FROM '+table);assert.ok(Number.isSafeInteger(r.results?.[0]?.n));result[table]=r.results[0].n;}return result;};
 const before=await rows();
 const cfg={name:T,main:'build/worker/shim.mjs',compatibility_date:'2026-11-01',workers_dev:true,d1_databases:[{binding:'DB',database_name:T+'-demo-db',database_id:t.db}],services:[{binding:'HOTEL_SERVICE',service:S}],vars:requiredFlags};
 writeFileSync('transport/wrangler.pm030-staging.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve('transport/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-staging.jsonc','--keep-vars','--message','PM030 staging candidate '+candidate],{cwd:'transport',env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Transport candidate deploy failed; inspect before retrying');
 let version=await active(T);
 const m=await cf('/workers/scripts/'+T+'/versions/'+version);
 assert.equal(m.annotations?.['workers/message'],'PM030 staging candidate '+candidate);
 const next=await inspect(T,false);checkFlags(next.b);
 assert.deepEqual(next.b.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),secretsBefore,'Legacy secrets changed');
 assert.deepEqual(await rows(),before,'Unexpected booking counts change');
 evidence.phase='deployed';evidence.candidate=candidate;evidence.deployedVersion=version;
 assert.equal((await probe('/api/v1/health',T)).status,200);
 // Create a fresh independent key; never fetch or replace the original.
 const fresh=key();
 await vercel('/v10/projects/'+PID+'/env','POST',[{key:'ADDON_TRANSPORT_TOKEN',value:fresh,type:'sensitive',target:['production'],comment:'Dedicated isolated PM030 staging only'}]);
 assert.ok((await venv()).some(x=>x.key==='ADDON_TRANSPORT_TOKEN'&&x.target?.length===1&&x.target[0]==='production'));
 evidence.installed.push('Wisata:ADDON_TRANSPORT_TOKEN');
 await put(T,binding,fresh);
 const auth=await probe('/api/v1/interop/capabilities',T,fresh);
 assert.equal(auth.status,200);assert.equal(auth.data.provider,'transport');assert.equal(auth.data.contract,'0.2.0');assert.equal(auth.data.durableStorage,true);assert.equal(auth.data.paymentSupported,false);
 evidence.probes.push({label:'new Wisata credential to Trans capability GET',status:auth.status});
 assert.equal((await probe('/api/v1/interop/capabilities',T)).status,401);
 evidence.phase='paired-pending-wisata-redeploy';evidence.versions={[S]:await active(S),[T]:await active(T)};
 evidence.pending=['Wisata redeployment','Actual consumer authentication and event reads','No activation or acceptance claimed'];
}finally{
 writeFileSync('pm030-wisata-outbound-evidence.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}
