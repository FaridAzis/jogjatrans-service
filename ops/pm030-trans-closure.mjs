// Read-only closure audit: no new credentials or holds.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const S='jogjastay-interop-02',T='jogjatrans-interop-02',origin=s=>'https://'+s+'.jogjawisata.workers.dev',W='https://jogjawisata-interop-staging.vercel.app';
const requiredFlags={BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',INTEROP_LOG_ENABLED:'false',INTEROP_SIMULATED_PAYMENT_ENABLED:'false',INTEROP_CROSS_TEST_APPROVED:'false',INTEROP_LOCAL_FIXTURE_ONLY:'false',INTEROP_STAGING_CHECKER_ENABLED:'false',HOTEL_DIRECT_BOOKING_ENABLED:'false',WISATA_DIRECT_BOOKING_ENABLED:'false',RENTAL_ORIGIN_CHECKOUT_ENABLED:'false',RENTAL_ORIGIN_CANCEL_ENABLED:'false',RENTAL_ORIGIN_RECOVERY_ENABLED:'false',RENTAL_ORIGIN_REVIEW_RETRY_ENABLED:'false',HOTEL_API_BASE_URL:origin(S),WISATA_API_BASE_URL:W};
const account=process.env.CLOUDFLARE_ACCOUNT_ID,api=process.env.CLOUDFLARE_API_TOKEN;assert.ok(account&&api);
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account),base='/workers/scripts/'+T;
const prior=JSON.parse(readFileSync('verified-trans-race/pm030-trans-race.json','utf8'));
const e={scope:'Read-only closure audit for prior race 46447823243; no direct retest of old ephemeral secret',sourceRun:46447823243,checks:[],result:'PENDING'};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label);};
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});assert.ok(r.ok,'Cloudflare HTTP '+r.status);const j=await r.json();assert.ok(j.success);return j.result;
}
async function active(){const h=await cf(base+'/deployments');const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;assert.ok(v?.length===1&&v[0].percentage===100);return v[0].version_id;}
const qa=x=>['INTEROP_CHECKER_A_TOKEN','INTEROP_CHECKER_B_TOKEN'].includes(x.name);
async function probe(i){const r=await fetch(origin(T)+'/api/v1/interop/capabilities',{redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-store',Connection:'close',...(i%2?{Authorization:'Bearer '+randomBytes(36).toString('base64url')}:{})}});return r.status;}
try{
 check('prior actual race and fixture cleanup succeeded',prior.result==='PASS'&&prior.cleaned===true&&prior.previousRecovered===true&&prior.restored===false&&prior.checks.length===12&&prior.checks.every(x=>x.pass===true)&&prior.race.statuses.filter(x=>x===201).length===1&&prior.race.statuses.filter(x=>x===409).length===29&&prior.closedVersion==='ba7cace3-133a-44f6-85dd-70f431ca410c');
 const list=(await cf('/d1/database?name='+T+'-demo-db')).filter(x=>x.name===T+'-demo-db');
 assert.ok(list.length===1&&!['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0'].includes(list[0].uuid));const db=list[0].uuid;
 const version=await active();e.activeVersion=version;
 const b=(await cf(base+'/settings')).bindings;
 check('dedicated staging database and peer',b.filter(x=>x.type==='d1').length===1&&b.some(x=>x.type==='d1'&&x.name==='DB'&&x.id===db)&&b.filter(x=>x.type==='service').length===1&&b.some(x=>x.type==='service'&&x.name==='HOTEL_SERVICE'&&x.service===S));
 check('all expected flags and origins closed',Object.entries(requiredFlags).every(([k,v])=>b.some(x=>x.name===k&&x.type==='plain_text'&&x.text===v)));
 check('QA bindings absent',!b.some(qa));
 const secrets=await cf(base+'/secrets');
 check('QA secrets absent and peer bindings preserved',Array.isArray(secrets)&&!secrets.some(qa)&&['INTEROP_STAGING_WISATA_PARTNER_TOKEN','WISATA_INTEROP_TOKEN','HOTEL_INTEROP_TOKEN'].every(k=>secrets.some(x=>x.name===k)));
 const query=async(sql,params=[])=>{const r=await cf('/d1/database/'+db+'/query','POST',{sql,params});assert.ok(r[0]?.success);return r[0].results;};
 for(const n of ['46444615793','46447823243']){
  const rows=await query("SELECT state,customer_name IS NULL AND customer_phone IS NULL AS scrubbed FROM interop_holds WHERE partner_id=? AND external_ref LIKE ?",['checker_a','PM030-'+n+'-%']);
  check('exactly one prior run hold scrubbed and terminal: '+n,rows.length===1&&rows.every(x=>['cancelled','expired'].includes(x.state)&&x.scrubbed===1));
 }
 for(const [table,n] of Object.entries(prior.before)){assert.ok(['rental_bookings','rental_booking_options','interop_simulated_payments'].includes(table));check('unchanged '+table,(await query('SELECT COUNT(*) n FROM '+table))[0].n===n);}
 e.authBatches=[];let stable=0;
 for(let i=0;i<10&&stable<3;i++){
  const statuses=(await Promise.allSettled(Array.from({length:30},(_,n)=>probe(n)))).map(x=>x.status==='fulfilled'?x.value:'network_error');
  e.authBatches.push({attempt:i+1,rejected:statuses.filter(x=>x===401).length});
  stable=statuses.every(x=>x===401)?stable+1:0;
  if(stable<3)await new Promise(r=>setTimeout(r,5000));
 }
 check('three consecutive 30-request rejection batches',stable===3);
 check('active deployment unchanged during audit',await active()===version);
 e.result='PASS';e.oldTokenDirectRetest=false;
}finally{writeFileSync('pm030-trans-closure.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
