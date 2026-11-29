// Transaction smoke for a disposable local Worker + local D1 only.
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE_URL||'http://127.0.0.1:8787');
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Refusing to create bookings outside loopback');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const startDate=day(7),endDate=day(8);
async function call(path,options={}){
 const response=await fetch(new URL(path,base),{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
 return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')};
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
// Exercise manual compensation using only the disposable D1 and a local-only staff fixture.
const staffPassword=process.env.LOCAL_QA_STAFF_PASSWORD;
if(staffPassword){
  const login=await call('/api/v1/staff/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:staffPassword})});
  assert.equal(login.status,200);assert.ok(login.cookie?.startsWith('jt_staff='));
  const staffHeaders={'Content-Type':'application/json',Cookie:login.cookie.split(';')[0],Origin:base.origin};
  const staff=(path,body)=>call(path,{method:'POST',headers:staffHeaders,body:JSON.stringify(body)});
  const inventoryPath='/api/v1/staff/inventory/'+encodeURIComponent(first.id);
  const statusPath='/api/v1/staff/bookings/'+encodeURIComponent(a.body.bookingId)+'/status';
  const noAuth=await call(statusPath,{method:'POST',headers:{'Content-Type':'application/json',Origin:base.origin},body:JSON.stringify({status:'cancelled'})});
  assert.equal(noAuth.status,401);
  // Simulate inventory change after a customer's quote: only the existing booking occupies the last unit.
  assert.equal((await staff(inventoryPath,{stock:1})).status,200);
  const full=await post(payload,{...headers,'Idempotency-Key':'no-stock-'+crypto.randomUUID()});
  assert.equal(full.status,409);assert.equal(full.body.code,'FULL');
  // Simulate a lost response: same key and exact payload reconcile to the recorded booking even with no stock.
  const reconciled=await post(payload);
  assert.equal(reconciled.status,200);assert.equal(reconciled.body.bookingId,a.body.bookingId);
  assert.equal(reconciled.body.reservationState,'requested');
  assert.equal((await staff(statusPath,{status:'cancelled'})).status,200);
  const cancelled=await call(path,{headers:{'X-Booking-Token':a.body.accessToken}});
  assert.equal(cancelled.status,200);assert.equal(cancelled.body.status,'cancelled');
  assert.equal(cancelled.body.reservationState,'cancelled');
  assert.equal((await catalog('mobil',true)).find(v=>v.id===first.id).unitsAvailable,1);
  console.log('PASS local recovery: unauthorized cancellation denied, FULL after stock change, same-key reconciliation, staff cancellation and released stock.');
}else console.log('SKIP local staff recovery: LOCAL_QA_STAFF_PASSWORD not configured.');

if(process.env.LOCAL_QA_CUSTOMER_PAYMENT==='1'){
  const startDate=day(21),endDate=day(22);
  const catalogPath='/api/v1/rentals/vehicles?'+new URLSearchParams({startDate,endDate,type:'motor',withDriver:'false'});
  const v=(await call(catalogPath)).body.vehicles.find(v=>v.available&&v.unitsAvailable>0);assert.ok(v);
  const book=await post({vehicleId:v.id,startDate,endDate,withDriver:false,customerName:'Local Payment QA',customerPhone:'080000000000',expectedTotalPrice:v.totalPrice},{...headers,'Idempotency-Key':'pay-local-'+crypto.randomUUID()});
  assert.equal(book.status,201);assert.equal(book.body.customerSimulatedPaymentEnabled,true);
  const p='/api/v1/rentals/bookings/'+book.body.bookingId+'/pay';
  const h={'Content-Type':'application/json','Origin':base.origin,'X-Booking-Token':book.body.accessToken};
  const pay=(body,headers=h)=>call(p,{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal((await pay({amount:v.totalPrice,consent:false})).status,400);
  assert.equal((await pay({amount:v.totalPrice+1,consent:true})).status,409);
  assert.equal((await pay({amount:v.totalPrice,consent:true},{...h,'X-Booking-Token':'wrong-local-token'})).status,404);
  assert.equal((await pay({amount:v.totalPrice,consent:true},{...h,Origin:'https://invalid.example'})).status,403);
  const paid=await pay({amount:v.totalPrice,consent:true});assert.equal(paid.status,200);assert.equal(paid.body.paymentState,'paid');assert.equal(paid.body.paymentChannel,'customer_simulated');assert.equal(paid.body.status,'recorded');
  const replay=await pay({amount:v.totalPrice,consent:true});assert.equal(replay.status,200);assert.equal(replay.body.paymentVerifiedAt,paid.body.paymentVerifiedAt);
  const current=(await call(catalogPath)).body.vehicles.find(x=>x.id===v.id);assert.equal(current.unitsAvailable,v.unitsAvailable-1);
  console.log('PASS customer simulated payment: consent, exact amount, authorization, replay, single inventory commitment and no automatic staff fulfillment');
}
