// Create-only Stay/Trans -> Wisata staging credentials. Never prints a credential.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const evidence={scope:'create-only inbound Wisata pairs; no booking mutations or flag activation',phase:'preflight',installed:[],probes:[]};
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const expected={[S]:'a699ecc0-e128-4419-8df7-865cc07b2071',[T]:'6b3d246e-c84d-41d0-9af2-4bb3988eaa1f'};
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

try{
 const [h,t,p,env]=await Promise.all([inspect(S),inspect(T),vercel('/v9/projects/'+PID),venv()]);
 assert.equal(p.id,PID);assert.equal(p.name,'jogjawisata-interop-staging');assert.equal(p.accountId,TEAM);
 const target=env.filter(x=>x.target?.includes('production'));
 const plain=Object.fromEntries(target.filter(x=>x.type==='plain').map(x=>[x.key,x.value]));
 for(const [k,v] of Object.entries({WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:origin(S),TRANSPORT_API_URL:origin(T),ADDON_HOTEL_URL:origin(S),ADDON_TRANSPORT_URL:origin(T),BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false'}))assert.equal(plain[k],v,'Unexpected dedicated Vercel configuration '+k);
 assert.ok(!h.b.some(x=>x.name==='WISATA_PARTNER_TOKEN'),'Existing hotel outbound secret; stop');
 assert.ok(!t.b.some(x=>x.name==='WISATA_INTEROP_TOKEN'),'Existing transport outbound secret; stop');
 const hName='WISATA_STAGING_HOTEL_PARTNER_TOKEN',tName='WISATA_STAGING_TRANSPORT_PARTNER_TOKEN';
 assert.ok(!env.some(x=>[hName,tName].includes(x.key)),'Existing Vercel staging credentials; stop');
 assert.ok(['BOOKING_EVENT_FEED_KEYS','ADDON_HOTEL_TOKEN','PARTNER_KEYS'].every(k=>target.some(x=>x.key===k)),'Previous Vercel configuration missing');
 const hotelToken=key(),transToken=key();
 assert.notEqual(hotelToken,transToken);
 // These new variables are consumed exclusively by tested candidate e3bbb10.
 // Existing legacy partner credentials and all activation flags are untouched.
 await vercel('/v10/projects/'+PID+'/env','POST',[[hName,hotelToken],[tName,transToken]].map(([key,value])=>({key,value,type:'sensitive',target:['production'],comment:'Dedicated isolated PM030 staging candidate only'})));
 const after=await venv();
 for(const name of [hName,tName]){
  assert.ok(after.some(x=>x.key===name&&x.target?.length===1&&x.target[0]==='production'),'New Vercel metadata missing '+name);
  evidence.installed.push('Wisata:'+name);
 }
 await put(S,'WISATA_PARTNER_TOKEN',hotelToken);
 await put(T,'WISATA_INTEROP_TOKEN',transToken);
 for(const s of [S,T]){
  const r=await probe('/api/v1/health',s);
  assert.equal(r.status,200,'Worker health failed');
  assert.equal(r.data.status,'ok');
 }
 evidence.phase='configured-not-yet-deployed';
 evidence.versions={[S]:await active(S),[T]:await active(T)};
 evidence.pending=['Deploy exact tested Wisata e3bbb10 with new env configuration','Verify two inbound authenticated capability GETs inside actual consumers','Wisata to Trans requires separately reviewed pairing; preserve existing credential','No feature activation or acceptance claimed'];
}finally{
 writeFileSync('pm030-wisata-inbound-evidence.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}
