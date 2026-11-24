// Transaction smoke for a disposable local Worker + local D1 only.
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE_URL||'http://127.0.0.1:8787');
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Refusing to create bookings outside loopback');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const startDate=day(7),endDate=day(8);
async function call(path,options={}){
 const response=await fetch(new URL(path,base),{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
 return {status:response.status,body:await response.json()};
}
const q=(type,withDriver)=>'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate,endDate,type,withDriver:String(withDriver)});
const catalog=async(type,withDriver)=>{
 const r=await call(q(type,withDriver));assert.equal(r.status,200);assert.equal(r.body.days,2);assert.equal(r.body.simulation,true);assert.equal(r.body.priceType,'SIMULATED');
 assert.ok(r.body.vehicles.length>0);for(const v of r.body.vehicles){assert.equal(v.priceUnit,'day');assert.equal(v.currency,'IDR');assert.equal(v.priceType,'SIMULATED');assert.equal(v.totalPrice,2*(v.dailyPrice+(withDriver?v.driverDailyPrice:0)));}
 return r.body.vehicles;
};
const motors=await catalog('motor',false);assert.ok(motors.every(v=>!v.driverAvailable&&!v.withDriver));
const cars=await catalog('mobil',true);assert.ok(cars.every(v=>v.driverAvailable&&v.withDriver));
assert.equal((await call(q('motor',true))).status,400);
assert.equal((await call(q('invalid',false))).status,400);
assert.equal((await call('/api/v1/rentals/vehicles?startDate=2026-02-30&endDate=2026-03-01')).status,400);
const first=cars.find(v=>v.available&&v.unitsAvailable>0);assert.ok(first,'Need available test inventory');
const payload={vehicleId:first.id,startDate,endDate,withDriver:true,customerName:'Local QA',customerPhone:'080000000000',expectedTotalPrice:first.totalPrice};
const headers={'Content-Type':'application/json','Idempotency-Key':'rental-smoke-'+crypto.randomUUID()};
const post=(body,h=headers)=>call('/api/v1/rentals/bookings',{method:'POST',headers:h,body:JSON.stringify(body)});
assert.equal((await post(payload,{'Content-Type':'application/json'})).status,400);
const stale=await post({...payload,expectedTotalPrice:first.totalPrice+1},{...headers,'Idempotency-Key':'stale-price-'+crypto.randomUUID()});
assert.equal(stale.status,409);assert.equal(stale.body.code,'PRICE_CHANGED');
assert.equal((await catalog('mobil',true)).find(v=>v.id===first.id).unitsAvailable,first.unitsAvailable);
const a=await post(payload);assert.equal(a.status,201);assert.ok(a.body.bookingId.startsWith('RT-'));assert.ok(a.body.accessToken);assert.equal(a.body.status,'recorded');assert.equal(a.body.paymentState,'unpaid');assert.equal(a.body.totalPrice,first.totalPrice);assert.equal(a.body.priceType,'SIMULATED');
const replay=await post(payload);assert.equal(replay.status,200);assert.equal(replay.body.bookingId,a.body.bookingId);assert.equal(replay.body.accessToken,a.body.accessToken);
const conflict=await post({...payload,customerName:'Different Local QA'});assert.equal(conflict.status,409);assert.equal(conflict.body.code,'IDEMPOTENCY_CONFLICT');
const path='/api/v1/rentals/bookings/'+encodeURIComponent(a.body.bookingId);
const detail=await call(path,{headers:{'X-Booking-Token':a.body.accessToken}});assert.equal(detail.status,200);assert.equal(detail.body.status,'recorded');assert.equal(detail.body.accessToken,undefined);
assert.equal((await call(path)).status,401);
assert.equal((await call(path,{headers:{'X-Booking-Token':'invalid-local-test-token'}})).status,404);
const after=(await catalog('mobil',true)).find(v=>v.id===first.id);assert.equal(after.unitsAvailable,first.unitsAvailable-1);
console.log('PASS local rental: price/stock, invalid filters, one booking, identical replay, payload conflict, protected status, unpaid/recorded. No production writes.');
