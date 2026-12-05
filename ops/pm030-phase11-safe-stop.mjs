// PM030 5 Dec 2026: after ONE successful owner-run Trip checker, close only exact staging Workers.
// Explicitly version-pinned, preflight both immutable OFF versions before first promotion.
// No business writes, database mutations, cron edits, token edits, source deployments or production changes.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const tripRun=47528597803;
const start='1796478300',expiry='1796481900';
const specs=[
 {name:'jogjastay-interop-02',on:'9e704252-c915-4cfc-9cef-d8662a984303',off:'6f4aa924-3b43-458e-b093-ef1ed095940c',reader:'TRIP_EVENT_STAY_TOKEN',service:'TRANSPORT_SERVICE',peer:'jogjatrans-interop-02'},
 {name:'jogjatrans-interop-02',on:'fc75db7e-51e4-424d-8033-720be3112b9a',off:'e6b5c6dc-0e8d-46fb-8fdb-07859d6f86c2',reader:'TRIP_EVENT_TRANS_TOKEN',service:'HOTEL_SERVICE',peer:'jogjastay-interop-02'}
];
const env=process.env;
const result={phase:'PM030_2026_12_05_WINDOW_A_SAFE_STOP',tripRun,scope:'exact two dedicated staging Workers, no business writes',providers:[],outcome:'INCOMPLETE',checkedAt:new Date().toISOString()};
const allowedTypes=new Set(['plain_text','secret_text','d1','service','assets']);
const normalize=b=>{
 assert.ok(allowedTypes.has(b.type),'Unexpected binding type');
 if(b.type==='plain_text')return [b.name,b.type,b.text];
 if(b.type==='d1')return [b.name,b.type,b.id];
 if(b.type==='service')return [b.name,b.type,b.service];
 return [b.name,b.type];
};
const one=(xs,key)=>{const all=xs.filter(x=>x.name===key);assert.equal(all.length,1,'Expected exactly one binding '+key);return all[0];};
async function request(url,{method='GET',body,token}={}){
 const res=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(res.ok,'API response '+res.status);
 const doc=await res.json();
 return doc;
}
const base=()=>{assert.ok(env.CLOUDFLARE_ACCOUNT_ID&&env.CLOUDFLARE_API_TOKEN);return 'https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID);};
async function cf(path,body){
 const j=await request(base()+path,{method:body?'POST':'GET',body,token:env.CLOUDFLARE_API_TOKEN});
 assert.equal(j.success,true,'Cloudflare API failure');return j.result;
}
async function active(s){
 const d=await cf('/workers/scripts/'+s.name+'/deployments');
 const v=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.equal(v?.length,1,'Expected single serving version');
 assert.equal(v[0].percentage,100,'Expected 100% serving version');
 return v[0].version_id;
}
async function validate(s){
 const loc='/workers/scripts/'+s.name;
 const [current,ov,fv,cron,db]=await Promise.all([
  active(s),cf(loc+'/versions/'+s.on),cf(loc+'/versions/'+s.off),cf(loc+'/schedules'),
  cf('/d1/database?name='+encodeURIComponent(s.name+'-demo-db'))
 ]);
 assert.ok([s.on,s.off].includes(current),'Unexpected serving version; refuse change');
 assert.equal(ov.id,s.on);assert.equal(fv.id,s.off);
 const on=ov.resources?.bindings,off=fv.resources?.bindings;
 assert.ok(Array.isArray(on)&&Array.isArray(off),'Version bindings unavailable');
 const v=(xs,key)=>one(xs,key).text;
 for(const xs of [on,off]){
  assert.equal(v(xs,'BOOKING_EVENT_SCOPE'),'staging');
  assert.equal(v(xs,'BOOKING_EVENT_ITINERARY_READER_START_AT'),start);
  assert.equal(v(xs,'BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT'),expiry);
  for(const key of ['BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_CANCEL_ENABLED'])assert.equal(v(xs,key),'false',key+' unsafe');
  assert.ok(one(xs,'BOOKING_EVENT_FEED_KEYS').type==='secret_text');
  assert.ok(one(xs,'BOOKING_EVENT_ITINERARY_READER_TOKEN').type==='secret_text');
  const peer=one(xs,s.service);assert.equal(peer.type,'service');assert.equal(peer.service,s.peer);
  if(s.name==='jogjatrans-interop-02')assert.equal(v(xs,'INTEROP_CANCEL_REFUND_PERCENT'),'90');
 }
 assert.equal(v(on,'BOOKING_EVENT_CANONICAL_ENABLED'),'true','Expected pinned prior ON version');
 assert.equal(v(off,'BOOKING_EVENT_CANONICAL_ENABLED'),'false','OFF candidate not safe');
 assert.ok(Array.isArray(db)&&db.length===1&&!['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0'].includes(db[0].uuid));
 for(const xs of [on,off]){const d=one(xs,'DB');assert.equal(d.type,'d1');assert.equal(d.id,db[0].uuid);}
 const sched=Array.isArray(cron)?cron:cron.schedules;assert.ok(Array.isArray(sched)&&sched.length===0,'Cron not empty');
 const stable=xs=>xs.filter(b=>b.name!=='BOOKING_EVENT_CANONICAL_ENABLED').map(normalize).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 assert.deepEqual(stable(off),stable(on),'OFF candidate differs from ON beyond canonical flag');
 return {provider:s.name,activeBefore:current,offVersion:s.off,scope:'staging',diff:'BOOKING_EVENT_CANONICAL_ENABLED only',d1:'DEDICATED_STAGING_MATCH',peer:'UNCHANGED',secrets:'NAMES_AND_TYPES_UNCHANGED',cron:0,stage:'PREFLIGHT_PASS'};
}
async function ownerChecker(){
 assert.ok(env.GH_TOKEN,'Github review credentials missing');
 const url='https://api.github.com/repos/Sapexxx/jogjatrip-itinerary/actions/runs/'+tripRun;
 const j=await request(url,{token:env.GH_TOKEN});
 assert.equal(j.event,'workflow_dispatch');
 assert.equal(j.head_branch,'main');
 assert.equal(j.status,'completed');assert.equal(j.conclusion,'success');
 assert.equal(j.head_sha,'d6f94d4bf075579f5da70ef5d810c4dc6f032f98');
 assert.ok(Date.parse(j.created_at)>=Date.parse('2026-12-05T13:45:00Z')&&Date.parse(j.created_at)<Date.parse('2026-12-05T14:36:00Z'));
}
async function denyReader(s){
 const token=env[s.reader];assert.ok(typeof token==='string'&&/^[0-9a-f]{64}$/.test(token),'Protected reader token not available');
 const url='https://'+s.name+'.jogjawisata.workers.dev/api/v1/interop/booking-events?limit=1';
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
 assert.ok([401,403,404,410].includes(r.status),'Canonical reader must deny after OFF, got '+r.status);
 return r.status;
}
async function checkHealth(s){
 const r=await fetch('https://'+s.name+'.jogjawisata.workers.dev/api/v1/health',{redirect:'error',signal:AbortSignal.timeout(30000)});
 assert.equal(r.status,200,'Staging health failed');return 200;
}
if(process.argv.includes('--self-test')){
 assert.equal(specs.length,2);assert.deepEqual(specs.map(x=>x.name).sort(),['jogjastay-interop-02','jogjatrans-interop-02']);
 assert.ok(specs.every(x=>x.on!==x.off&&x.name.endsWith('-interop-02')));
 assert.ok(Number(start)<Number(expiry));assert.equal(tripRun,47528597803);
 console.log('PASS: exact staging-only safe-stop pins and no general deploy path');process.exit(0);
}
try{
 await ownerChecker();
 // Validate ALL candidates and both live Worker identities before mutating EITHER one.
 const checked=await Promise.all(specs.map(validate));
 result.providers=checked;
 result.outcome='PRECHECK_PASS';
 for(let i=0;i<specs.length;i++){
  const s=specs[i],item=checked[i];
  assert.ok([s.on,s.off].includes(await active(s)),'Unexpected concurrent active change');
  if((await active(s))===s.on){
   await cf('/workers/scripts/'+s.name+'/deployments',{strategy:'percentage',versions:[{version_id:s.off,percentage:100}]});
  }
  let observed;
  for(let n=0;n<6;n++){observed=await active(s);if(observed===s.off)break;await new Promise(r=>setTimeout(r,1500));}
  assert.equal(observed,s.off,'OFF version not serving 100%');
  item.stage='OFF_100_PERCENT';item.activeAfter=observed;
  item.health=await checkHealth(s);
  item.authenticatedReaderDeniedStatus=await denyReader(s);
  item.stage='CLOSED_VERIFIED';
 }
 result.outcome='PASS_STY_TRN_CLOSED';
}catch(e){
 result.outcome='SAFE_STOP_BLOCKED';result.failure={type:e?.name||'Error',message:String(e?.message||'blocked').slice(0,250)};
 process.exitCode=1;
}finally{
 result.completedAt=new Date().toISOString();
 writeFileSync('pm030-phase11-safe-stop.json',JSON.stringify(result,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({outcome:result.outcome,providers:result.providers.map(x=>({provider:x.provider,activeBefore:x.activeBefore,activeAfter:x.activeAfter,stage:x.stage,health:x.health,authenticatedReaderDeniedStatus:x.authenticatedReaderDeniedStatus})),failure:result.failure}));
}