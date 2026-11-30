// Staging-only create-if-absent transport -> hotel credential. Never prints a credential.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const evidence={scope:'create-only staging credentials; no booking mutations or flag activation',phase:'preflight',installed:[],probes:[]};
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const expected={[S]:'e5e169ef-0121-4344-93be-ee7a11aff852',[T]:'374c3b2d-7d9b-48f3-bc0c-b5531501a6cb'};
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
  const v=await cf('/workers/scripts/'+s+'/versions/'+version);
  if(s===S)assert.equal(v.annotations?.['workers/message'],'PM030 staging candidate '+sha[s],'Candidate annotation mismatch');
  // Transport exact version was produced by verified create-only secret pairing run 46416704773.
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
 for(const [k,v] of Object.entries({WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:origin(S),TRANSPORT_API_URL:origin(T),ADDON_HOTEL_URL:origin(S),ADDON_TRANSPORT_URL:origin(T),BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false'}))assert.equal(plain[k],v,'Unexpected dedicated Vercel staging configuration '+k);
 const hNames=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_TRANSPORT_TOKEN','BOOKING_EVENT_WISATA_TOKEN','INTEROP_LOG_READ_TOKEN'];
 const tNames=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_HOTEL_TOKEN','BOOKING_EVENT_WISATA_TOKEN','INTEROP_LOG_READ_TOKEN'];
 const wNames=['BOOKING_EVENT_FEED_KEYS','BOOKING_EVENT_HOTEL_TOKEN','BOOKING_EVENT_TRANSPORT_TOKEN','INTEROP_LOG_READ_TOKEN','ADDON_HOTEL_TOKEN'];
 assert.ok(hNames.every(k=>!h.b.some(x=>x.name===k)),'Existing hotel reader binding; review required');
 assert.ok(tNames.every(k=>!t.b.some(x=>x.name===k)),'Existing transport reader binding; review required');
 assert.ok(wNames.every(k=>!env.some(x=>x.key===k)),'Existing Vercel reader/outbound binding; review required');
 const n=(await query(h.db,"SELECT COUNT(*) AS n FROM api_clients WHERE lower(replace(replace(replace(name,' ',''),'-',''),'_','')) IN ('wisata','jogjawisata','jogjawisataservice')")).results[0].n;
 assert.equal(n,0,'Existing Wisata hotel identity; never rotate automatically');
 // Six independent directional read credentials, plus three distinct monitor readers.
 const H_T=key(),H_W=key(),T_H=key(),T_W=key(),W_H=key(),W_T=key();
 const hotelLog=key(),transLog=key(),wisataLog=key();
 const booking='hs_'+randomBytes(32).toString('hex'),digest=createHash('sha256').update(booking).digest('hex');
 const hv={BOOKING_EVENT_FEED_KEYS:feed({transport:T_H,wisata:W_H}),BOOKING_EVENT_TRANSPORT_TOKEN:H_T,BOOKING_EVENT_WISATA_TOKEN:H_W,INTEROP_LOG_READ_TOKEN:hotelLog};
 const tv={BOOKING_EVENT_FEED_KEYS:feed({hotel:H_T,wisata:W_T}),BOOKING_EVENT_HOTEL_TOKEN:T_H,BOOKING_EVENT_WISATA_TOKEN:T_W,INTEROP_LOG_READ_TOKEN:transLog};
 const wv={BOOKING_EVENT_FEED_KEYS:feed({hotel:H_W,transport:T_W}),BOOKING_EVENT_HOTEL_TOKEN:W_H,BOOKING_EVENT_TRANSPORT_TOKEN:W_T,INTEROP_LOG_READ_TOKEN:wisataLog,ADDON_HOTEL_TOKEN:booking};
 // Never read or replace PARTNER_KEYS, existing signing keys or partner tokens.
 // No remote secret content is sent to logs, artifacts or repository.
 evidence.phase='preflight-passed';
 await query(h.db,"INSERT INTO api_clients(name,token_hash,token_prefix,active) VALUES(?,?,?,1)",['wisata',digest,booking.slice(0,8)]);
 evidence.installed.push('Stay:Wisata dedicated identity');
 const auth=await probe('/api/v1/partner/me',S,booking);
 assert.equal(auth.status,200,'New Wisata partner authentication failed');
 evidence.probes.push({label:'Wisata credential to Stay',status:auth.status});
 // Store all new Vercel variables in one create-only request scoped to dedicated staging.
 const fresh=await venv();assert.ok(wNames.every(k=>!fresh.some(x=>x.key===k)),'Vercel variables changed; no overwrite');
 await vercel('/v10/projects/'+PID+'/env','POST',Object.entries(wv).map(([key,value])=>({key,value,type:'sensitive',target:['production'],comment:'PM030 isolated staging only; no production credentials'})));
 const vAfter=await venv();
 for(const name of wNames){
  assert.ok(vAfter.some(x=>x.key===name&&x.target?.length===1&&x.target[0]==='production'),'Vercel secret metadata not verified '+name);
  evidence.installed.push('Wisata:'+name);
 }
 for(const [name,value] of Object.entries(hv))await put(S,name,value);
 for(const [name,value] of Object.entries(tv))await put(T,name,value);
 await eventProbe(S,T_H,'Trans reader to Stay');await eventProbe(S,W_H,'Wisata reader to Stay');
 await eventProbe(T,H_T,'Stay reader to Trans');await eventProbe(T,W_T,'Wisata reader to Trans');
 evidence.phase='configured';evidence.versions={[S]:await active(S),[T]:await active(T)};
 evidence.pending=['Vercel redeployment and two reader GETs to Wisata','remaining booking pairs with Wisata and Trip','scheduler and flags remain off','refund policy and official acceptance'];
}finally{
 writeFileSync('pm030-stage-credential-evidence.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}
