import assert from 'node:assert/strict';
const base=new URL(process.env.BASE_URL||'http://127.0.0.1:8787');
assert.ok(base.protocol==='http:'&&base.hostname==='127.0.0.1');
const token=process.env.LOCAL_QA_EVENT_TOKEN;assert.ok(token?.length>=32);
const feed=async(q='',key=token)=>{const r=await fetch(new URL('/api/v1/interop/booking-events'+q,base),{headers:key?{Authorization:'Bearer '+key}:{},redirect:'error'});return {status:r.status,data:await r.json()}};
assert.equal((await feed('','')).status,401);
assert.equal((await feed('', 'local-event-fixture-itinerary-transport-987654321')).status,200);
assert.equal((await feed('','wrong-token-not-an-authorized-peer-1234')).status,401);
assert.equal((await feed('?after=-1')).status,400);
const {status,data}=await feed('?limit=1');assert.equal(status,200);assert.ok(data.events.length===1);assert.equal(data.events[0].provider,'transport');
assert.deepEqual((await feed('?limit=1')).data,data);
const second=await feed('?after='+data.nextCursor);assert.equal(second.status,200);assert.ok(second.data.events.every(e=>e.sequence>data.nextCursor));
assert.ok(data.events.every(e=>!('customerName' in e)&&!('accessToken' in e)));
console.log('PASS committed rental event feed: authentication, cursor, privacy and replay');

const catalog=async(q='',key=token)=>{
 const r=await fetch(new URL('/api/v1/interop/catalog-events'+q,base),{headers:key?{Authorization:'Bearer '+key}:{},redirect:'error'});
 return {status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
};
assert.equal((await catalog('','')).status,401);
assert.equal((await catalog('?limit=101')).status,400);
const change=await catalog();
assert.equal(change.status,200);assert.equal(change.cache,'no-store');
assert.ok(change.data.events.some(e=>e.provider==='transport'&&e.capacityChanged===true&&e.priceChanged===false));
assert.ok(change.data.events.every(e=>e.eventId==='transport:catalog:'+e.sequence));
assert.deepEqual((await catalog()).data,change.data);
assert.equal((await catalog('?after='+change.data.nextCursor)).data.events.length,0);
console.log('PASS actual transport catalogue feed for committed staff stock override');
