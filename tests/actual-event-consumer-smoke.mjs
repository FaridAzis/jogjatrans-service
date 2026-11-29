// Run after actual Transport origin checkout against disposable local providers.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:8782';
const peers={hotel:'http://127.0.0.1:8790',wisata:'http://127.0.0.1:8791'};
const credentials={hotel:process.env.QA_EVENT_TRANS_HOTEL,wisata:process.env.QA_EVENT_TRANS_WISATA};
const password=process.env.QA_EVENT_STAFF_PASSWORD;
assert.ok(password?.startsWith('local-event-fixture-'));
for(const token of Object.values(credentials))assert.ok(token?.startsWith('local-event-fixture-'));
assert.notEqual(credentials.hotel,credentials.wisata);
async function call(url,options={}){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000),...options});
 return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
}
const path=base+'/api/v1/staff/booking-events';
assert.equal((await call(path)).status,401);
assert.equal((await call(path+'/sync',{method:'POST',headers:{Origin:base}})).status,401);
const login=await call(base+'/api/v1/staff/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password})});
assert.equal(login.status,200);
const cookie=login.cookie?.split(';')[0];
assert.match(cookie??'',/^jt_staff=[a-f0-9]{64}$/);
const headers={Cookie:cookie,Origin:base};
assert.equal((await call(path+'/sync',{method:'POST',headers:{...headers,Origin:'https://invalid.example'}})).status,403);
assert.equal((await call(path,{headers})).data.events.length,0);
const source={};
for(const [peer,origin] of Object.entries(peers)){
 const endpoint=origin+'/api/v1/interop/booking-events';
 assert.equal((await call(endpoint)).status,401);
 const other=peer==='hotel'?'wisata':'hotel';
 assert.equal((await call(endpoint,{headers:{Authorization:'Bearer '+credentials[other]}})).status,401);
 const response=await call(endpoint+'?limit=50',{headers:{Authorization:'Bearer '+credentials[peer]}});
 assert.equal(response.status,200);
 assert.equal(response.data.hasMore,false,'Disposable fixture must fit a single page');
 assert.ok(response.data.events.some(e=>e.paymentState==='paid'||e.status==='PAID'),'Expected a paid event from actual checkout');
 source[peer]=response.data;
}
const sync=await call(path+'/sync',{method:'POST',headers});
assert.equal(sync.status,200);
const inbox=await call(path,{headers});
assert.equal(inbox.status,200);
for(const [peer,origin] of Object.entries(peers)){
 const expected=source[peer];
 assert.equal(sync.data.peers[peer].status,'ok');
 assert.equal(sync.data.peers[peer].received,expected.events.length);
 assert.equal(sync.data.peers[peer].nextCursor,expected.nextCursor);
 const actual=inbox.data.events.filter(e=>e.provider===peer).sort((a,b)=>a.sequence-b.sequence);
 assert.equal(actual.length,expected.events.length);
 for(const [i,event] of actual.entries()){
  const original=expected.events[i];
  for(const key of ['eventId','sequence','provider','type','resourceId','visitDate','quantity','status','paymentState','occurredAt']){
   if(original[key]!=null)assert.deepEqual(event[key],original[key]);
  }
 }
 const after=await call(origin+'/api/v1/interop/booking-events?limit=50',{headers:{Authorization:'Bearer '+credentials[peer]}});
 assert.deepEqual(after.data,expected,'Sync must not mutate provider outbox');
 console.log('PASS actual '+peer+' HTTP event feed -> Transport staff consumer durable inbox');
}
const replay=await call(path+'/sync',{method:'POST',headers});
assert.equal(replay.status,200);
for(const peer of Object.keys(peers)){
 assert.equal(replay.data.peers[peer].status,'ok');
 assert.equal(replay.data.peers[peer].received,0);
 assert.equal(replay.data.peers[peer].nextCursor,source[peer].nextCursor);
}
assert.deepEqual((await call(path,{headers})).data,inbox.data);
console.log('PASS Transport consumer authentication, cross-peer credential rejection, same-origin protection and cursor replay');
