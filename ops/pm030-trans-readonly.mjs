// Existing dedicated QA gate, one fresh temporary token, exact checker read-only.
// No booking mutations, no migration, no existing secret reads or replacements.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const W='https://jogjawisata-interop-staging.vercel.app';
const expected='788445a2-39a7-4fea-865c-4a09af7a7ccd';
const candidate='151074b1c20a108dc64e42efc8cffe656ebdc832';
const binding='INTEROP_CHECKER_A_TOKEN';
const requiredFlags={BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',INTEROP_LOG_ENABLED:'false',INTEROP_SIMULATED_PAYMENT_ENABLED:'false',INTEROP_CROSS_TEST_APPROVED:'false',INTEROP_LOCAL_FIXTURE_ONLY:'false',INTEROP_STAGING_CHECKER_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',WISATA_DIRECT_BOOKING_ENABLED:'false',RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',RENTAL_ORIGIN_CANCEL_ENABLED:'false',RENTAL_ORIGIN_RECOVERY_ENABLED:'false',RENTAL_ORIGIN_REVIEW_RETRY_ENABLED:'false',HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W};

const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const account=process.env.CLOUDFLARE_ACCOUNT_ID,api=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&api);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare operation HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
const base='/workers/scripts/'+T;
async function active(){
 const h=await cf(base+'/deployments');
 const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100);return v[0].version_id;
}
let id,installed=false,attemptedGate=false,secretNames=[];
const evidence={scope:'Trans canonical read-only HTTPS; temporary QA gate only',candidate,checks:[],restored:false};
const token=randomBytes(36).toString('base64url');
async function inspect(gate){
 const b=(await cf(base+'/settings')).bindings;
 assert.ok(b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===id));
 assert.ok(b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='HOTEL_SERVICE'&&x.service===S));
 for(const [k,v] of Object.entries({...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate}))assert.ok(b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v),'Unexpected binding '+k);
 assert.ok(!b.some(x=>x.type==='plain_text'&&/(?:_URL|_ORIGIN)$/.test(x.name)&&!(x.name in requiredFlags)&&x.text));
 return b;
}
async function counts(){
 const o={};
 for(const table of ['rental_bookings','rental_booking_options','interop_holds','interop_simulated_payments']){
  const r=await cf('/d1/database/'+id+'/query','POST',{sql:'SELECT COUNT(*) AS n FROM '+table,params:[]});assert.ok(r[0].success&&Number.isSafeInteger(r[0].results[0].n));o[table]=r[0].results[0].n;
 }
 return o;
}
async function deploy(gate){
 const cfg={name:T,main:'build/worker/shim.mjs',compatibility_date:'2026-11-01',workers_dev:true,d1_databases:[{binding:'DB',database_name:T+'-demo-db',database_id:id}],services:[{binding:'HOTEL_SERVICE',service:S}],vars:{...requiredFlags,INTEROP_STAGING_CHECKER_ENABLED:gate}};
 writeFileSync('transport/wrangler.pm030-readonly.jsonc',JSON.stringify(cfg));
 const r=spawnSync(resolve('transport/node_modules/.bin/wrangler'),['deploy','--config','wrangler.pm030-readonly.jsonc','--keep-vars','--message','PM030 canonical read-only '+gate+' '+candidate],{cwd:'transport',env:process.env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Reviewed staging deploy failed');
 const v=await active(),m=await cf(base+'/versions/'+v);
 assert.equal(m.annotations?.['workers/message'],'PM030 canonical read-only '+gate+' '+candidate);
 await inspect(gate);return v;
}
async function probe(tok){
 const r=await fetch(origin(T)+'/api/v1/interop/capabilities',{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+tok}});
 return r.status;
}
try{
 const matches=(await cf('/d1/database?name='+T+'-demo-db')).filter(x=>x.name===T+'-demo-db');
 assert.ok(matches.length===1&&!deny.has(matches[0].uuid));id=matches[0].uuid;
 assert.equal(await active(),expected,'Active staging version changed');
 const b=await inspect('false');
 secretNames=b.filter(x=>x.type==='secret_text').map(x=>x.name).sort();
 assert.ok(!b.some(x=>['INTEROP_CHECKER_A_TOKEN','INTEROP_CHECKER_B_TOKEN'].includes(x.name)),'Previous QA credential present; stop');
 assert.ok(['INTEROP_STAGING_WISATA_PARTNER_TOKEN','WISATA_INTEROP_TOKEN','HOTEL_INTEROP_TOKEN'].every(n=>secretNames.includes(n)));
 const before=await counts();evidence.before=before;
 // Fresh dedicated token is unusable until the existing staging-only gate opens.
 installed=true;
 await cf(base+'/secrets','PUT',{name:binding,text:token,type:'secret_text'});
 assert.equal(await probe(token),401);
 attemptedGate=true;
 evidence.temporaryVersion=await deploy('true');
 let status=0;
 for(let i=0;i<6;i++){status=await probe(token);if(status===200)break;await new Promise(r=>setTimeout(r,3000));}
 assert.equal(status,200);
 const env={PATH:process.env.PATH,HOME:process.env.HOME,INTEROP_PARTNER_TOKEN:token};
 const r=spawnSync(process.execPath,['contract/tools/interop-contract-check.mjs','--base',origin(T),'--read-only','--entity','vehicle_rental','--region','diy:kabupaten-sleman','--start','2026-12-20'],{env,encoding:'utf8',timeout:150000,maxBuffer:1024*1024});
 evidence.checks=String(r.stdout??'').split('\n').filter(s=>/^(PASS|FAIL|SKIP)\s/.test(s)).map(s=>s.split(' - ')[0].trim());evidence.checks.forEach(s=>console.log(s));
 assert.equal(r.status,0,'Canonical read-only failed');assert.ok(evidence.checks.some(s=>s.startsWith('PASS')&&s.includes('03 offers match schema')));
 assert.deepEqual(await counts(),before);
 evidence.result='PASS';
}finally{
 try{
  // Disable the QA gate and remove ONLY the newly created temporary credential.
  // Do not force rollback or touch any existing partner bindings.
  if(installed){
   let cleanupError;
   try{
    if(attemptedGate)evidence.closedVersion=await deploy('false');
   }catch(e){cleanupError=e;}
   try{
    const b=(await cf(base+'/settings')).bindings;
    if(b.some(x=>x.name===binding))await cf(base+'/secrets/'+binding,'DELETE');
    const after=await inspect('false');
    assert.deepEqual(after.filter(x=>x.type==='secret_text').map(x=>x.name).sort(),secretNames);
    assert.equal(await probe(token),401);
    evidence.finalVersion=await active();evidence.restored=true;
   }catch(e){cleanupError??=e;}
   if(cleanupError)throw cleanupError;
  }
 }finally{writeFileSync('pm030-trans-readonly.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
