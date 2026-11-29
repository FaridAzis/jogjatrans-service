// Local disposable D1 only; never run this script against live customer inventory.
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE_URL||'http://127.0.0.1:8787');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname),'loopback only');
const token=process.env.LOCAL_QA_INTEROP_HOTEL_TOKEN;
const other=process.env.LOCAL_QA_INTEROP_WISATA_TOKEN;
assert.ok(token&&other&&token!==other);
const date=(days)=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const start=date(12),end=date(13);
const key=()=>crypto.randomUUID();
async function call(path,{method='GET',auth=token,body,idem}={}){
 const r=await fetch(new URL('/api/v1/interop/'+path,base),{method,headers:{...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{}),...(idem?{'Idempotency-Key':idem}:{})},body:body?JSON.stringify(body):undefined});
 return {status:r.status,data:await r.json()};
}
assert.equal((await call('capabilities',{auth:''})).status,401);
assert.equal((await call('capabilities',{auth:'invalid'})).status,401);
const cap=await call('capabilities');assert.equal(cap.status,200);assert.equal(cap.data.holdTtlMinutes,15);
assert.equal(cap.data.maxQuantity,1);
assert.ok(cap.data.optionalCustomerFields.includes('email'));
const query='offers?startDate='+start+'&endDate='+end+'&type=mobil&units=1';
const listed=await call(query);assert.equal(listed.status,200);
const offer=listed.data.offers.find(v=>v.resourceId==='BRIO')||listed.data.offers[0];
assert.ok(offer);assert.equal(offer.simulation,true);
const filtered=await call(query+'&quantity=1&limit=1&regionId=diy:kabupaten-sleman&lat=-7.8&lng=110.3&radiusKm=10');
assert.equal(filtered.data.offers.length,1);
assert.ok(Number.isFinite(Date.parse(filtered.data.generatedAt)));
assert.deepEqual(offer.period,{startDate:start,endDate:end});
assert.deepEqual(offer.location,{lat:null,lng:null});assert.equal(offer.attributes.vehicleType,'mobil');
assert.equal(offer.remaining,offer.unitsAvailable);
assert.deepEqual((await call(query+'&quantity=2')).data.offers,[]);
assert.equal((await call(query+'&limit=0')).status,400);
const body={offerId:offer.offerId,externalRef:'QA-'+key(),quantity:1,consent:true,notes:'Synthetic fixture',customer:{name:'Dummy QA',phone:'0000000000',email:'fixture@example.test'}};
const idem=key();
for(const [change,status,code] of [
  [{consent:false},400,'CONSENT_REQUIRED'],[{consent:undefined},400,'CONSENT_REQUIRED'],
  [{quantity:2},400,'INVALID_QUANTITY'],[{unexpected:true},400,'BAD_JSON'],
  [{externalRef:'a'.repeat(65)},400,'INVALID_HOLD'],[{offerId:'invalid'},422,'INVALID_OFFER']
]){
 const rejected=await call('holds',{method:'POST',body:{...body,...change},idem:key()});
 assert.deepEqual([rejected.status,rejected.data.code],[status,code]);
}
const foreign=await call('holds',{method:'POST',auth:other,body,idem:key()});
assert.deepEqual([foreign.status,foreign.data.code],[422,'INVALID_OFFER']);
const first=await call('holds',{method:'POST',body,idem});assert.equal(first.status,201,JSON.stringify(first.data));assert.equal(first.data.reservationState,'awaiting_payment');
const id=first.data.holdId;assert.ok(id);assert.ok(!JSON.stringify(first.data).includes(body.customer.phone));
assert.equal((await call('holds/'+id,{auth:other})).status,404);
const retry=await call('holds',{method:'POST',body,idem});assert.equal(retry.status,200);assert.equal(retry.data.holdId,id);
assert.equal((await call('holds',{method:'POST',body:{...body,customer:{...body.customer,name:'Different'}},idem})).status,409);
const after=(await call(query)).data.offers.find(x=>x.resourceId===offer.resourceId)?.unitsAvailable||0;assert.equal(after,offer.unitsAvailable-1);
const c=await call('holds/'+id+'/confirm',{method:'POST',idem:key()});assert.equal(c.status,200,JSON.stringify(c.data));assert.equal(c.data.reservationState,'reserved');assert.equal(c.data.paymentState,'unpaid');assert.equal(c.data.fulfillmentState,'recorded');
assert.equal(c.data.voucher.code,c.data.voucher.bookingId);assert.ok(c.data.voucher.note);
const replay=await call('holds/'+id+'/confirm',{method:'POST',idem:key()});assert.equal(replay.data.voucher.bookingId,c.data.voucher.bookingId);
assert.equal((await call('holds/'+id+'/release',{method:'POST',idem:key()})).status,409);
const afterConfirm=(await call(query)).data.offers.find(x=>x.resourceId===offer.resourceId)?.unitsAvailable||0;assert.equal(afterConfirm,after);
const another=(await call(query)).data.offers[0];assert.ok(another);
const second=await call('holds',{method:'POST',idem:key(),body:{...body,offerId:another.offerId,externalRef:'QA-'+key()}});assert.equal(second.status,201);
const rpath='holds/'+second.data.holdId+'/release';
assert.equal((await call(rpath,{method:'POST',idem:key()})).data.reservationState,'cancelled');
assert.equal((await call(rpath,{method:'POST',idem:key()})).status,200);
assert.equal((await call('holds/'+second.data.holdId)).data.reservationState,'cancelled');
const releasedConfirm=await call('holds/'+second.data.holdId+'/confirm',{method:'POST',idem:key()});
assert.deepEqual([releasedConfirm.status,releasedConfirm.data.code],[409,'HOLD_RELEASED']);
const remainingNow=(await call(query)).data.offers.find(v=>v.resourceId===another.resourceId)?.remaining||0;
assert.equal(remainingNow,another.remaining);

// Compete for exactly the current stock of one model on an unused date.
const raceQuery='offers?startDate='+date(86)+'&endDate='+date(86)+'&type=motor&limit=1';
const candidate=(await call(raceQuery)).data.offers[0];
assert.ok(candidate?.remaining>0&&candidate.remaining<=100);
const contestants=await Promise.all(Array.from({length:candidate.remaining+1},()=>call('holds',{
 method:'POST',idem:key(),body:{...body,offerId:candidate.offerId,externalRef:'R-'+key()}
})));
const winners=contestants.filter(r=>r.status===201);
assert.equal(winners.length,candidate.remaining);
assert.deepEqual(contestants.filter(r=>r.status!==201).map(r=>[r.status,r.data.code]),[[409,'NOT_AVAILABLE']]);
await Promise.all(winners.map(r=>call('holds/'+r.data.holdId+'/release',{method:'POST',idem:key()})));
assert.equal((await call(raceQuery)).data.offers[0].remaining,candidate.remaining);
console.log('PASS local authenticated hold, replay, ownership, confirm, release and inventory; no live writes.');

// The seeded fleet includes single-unit vehicles. Use one on a separate date
// and submit distinct requests so idempotent replays cannot count as winners.
const lastDay = date(87);
const lastUnitQuery = 'offers?type=mobil&limit=100&startDate=' + lastDay + '&endDate=' + lastDay;
const initial = await call(lastUnitQuery);
assert.equal(initial.status, 200);
const lastUnit = initial.data.offers.find(item => item.remaining === 1);
assert.ok(lastUnit, 'Expected a seeded vehicle with one available unit');

const attempts = await Promise.all(Array.from({length: 30}, () => call('holds', {
  method: 'POST',
  idem: key(),
  body: {...body, offerId: lastUnit.offerId, externalRef: 'LAST-' + key()}
})));
const accepted = attempts.filter(attempt => attempt.status === 201);
assert.equal(accepted.length, 1);
assert.equal(attempts.filter(attempt =>
  attempt.status === 409 && attempt.data.code === 'NOT_AVAILABLE'
).length, 29);
const exhausted = await call(lastUnitQuery);
assert.equal(exhausted.status, 200);
assert.ok(!exhausted.data.offers.some(item => item.resourceId === lastUnit.resourceId));
const released = await call('holds/' + accepted[0].data.holdId + '/release', {
  method: 'POST', idem: key()
});
assert.equal(released.status, 200);
const restored = await call(lastUnitQuery);
assert.equal(restored.status, 200);
assert.equal(restored.data.offers.find(item => item.resourceId === lastUnit.resourceId)?.remaining, 1);
console.log('PASS last vehicle on local D1: 30 concurrent holds, 1 created, 29 unavailable, 1 restored after release.');
