// Staging-only create-if-absent transport -> hotel credential. Never prints a credential.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const evidence={scope:'staging only; no activation or booking mutation',phase:'preflight'};
const S='jogjastay-interop-02',T='jogjatrans-interop-02';
const origin=s=>'https://'+s+'.jogjawisata.workers.dev';
const expected={[S]:'e5e169ef-0121-4344-93be-ee7a11aff852',[T]:'30ab1560-0122-4681-ac06-979bb0c647a4'};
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
  assert.equal(v.annotations?.['workers/message'],'PM030 staging candidate '+sha[s],'Candidate annotation mismatch');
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
try{
 const h=await inspect(S),t=await inspect(T);
 const count=(await query(h.db,"SELECT COUNT(*) AS n FROM api_clients WHERE lower(replace(replace(replace(name,' ',''),'-',''),'_','')) IN ('transport','jogjatrans','jogjatransservice')")).results[0].n;
 const installed=t.b.some(x=>x.name==='HOTEL_INTEROP_TOKEN');
 evidence.existingTransportIdentityCount=count;evidence.outboundSecretAlreadyPresent=installed;
 assert.equal(count,0,'Existing transport identity needs operator-managed pairing; never rotate automatically');
 assert.equal(installed,false,'Existing outbound secret must not be overwritten');
 const before=await probe('/api/v1/interop/rental/capabilities',S);
 evidence.stayToTransLegacy=before.status===200&&before.data.bookingAvailable===true;
 const secret='hs_'+randomBytes(32).toString('hex');
 const digest=createHash('sha256').update(secret).digest('hex');
 // The provider stores only SHA-256, not plaintext.
 await query(h.db,"INSERT INTO api_clients(name,token_hash,token_prefix,active) VALUES(?,?,?,1)",['transport',digest,secret.slice(0,8)]);
 evidence.phase='identity-created';
 try{
  const auth=await probe('/api/v1/partner/me',S,secret);
  assert.equal(auth.status,200,'New dedicated hotel partner authentication failed');
  // Recheck target before installing new outbound secret.
  const again=await inspect(T);
  assert.ok(!again.b.some(x=>x.name==='HOTEL_INTEROP_TOKEN'),'Outbound binding changed');
  await cf('/workers/scripts/'+T+'/secrets','PUT',{name:'HOTEL_INTEROP_TOKEN',text:secret,type:'secret_text'});
  evidence.phase='secret-installed';
  const now=await inspect(T,false);
  assert.ok(now.b.some(x=>x.name==='HOTEL_INTEROP_TOKEN'&&x.type==='secret_text'),'Secret presence not verified');
  evidence.transVersionBefore=t.version;evidence.transVersionAfter=now.version;
  const health=await probe('/api/v1/health',T);
  assert.equal(health.status,200,'Transport health failed after secret install');
  assert.equal(health.data.status,'ok');
  evidence.phase='paired';evidence.hotelAuth=200;evidence.transportHealth=200;
 }catch(e){
  // On partial failure disable only the freshly generated exact identity, preserving all records.
  await query(h.db,"UPDATE api_clients SET active=0 WHERE name='transport' AND token_hash=?", [digest]);
  evidence.phase='new-identity-disabled';throw e;
 }
}finally{
 writeFileSync('pm030-worker-pair-evidence.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}
