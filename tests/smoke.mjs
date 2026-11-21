// Execute with: BASE_URL=http://127.0.0.1:8787 node tests/smoke.mjs
// Creates 1 DEMO booking. Prefer local D1; do not run on production without approval.
import assert from 'node:assert/strict';
const base=(process.env.BASE_URL||'http://127.0.0.1:8787').replace(/\/$/,'');
const api=async(path,opts={})=>{
  const res=await fetch(base+path,opts);
  const body=await res.json().catch(()=>({}));
  return {res,body};
};
let r=await api('/health'); assert.equal(r.res.status,200); assert.equal(r.body.backend,'Rust');
r=await api('/api/v1/regions');assert.equal(r.res.status,200);assert.equal(r.body.regions.length,5);
const tomorrow=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
const query=new URLSearchParams({origin:'Sleman',destination:'Bantul',date:tomorrow,passengers:'2'});
r=await api('/api/v1/transport/options?'+query);assert.equal(r.res.status,200);assert.equal(r.body.options.length,3);
assert.equal(r.body.options.find(x=>x.id==='CAR').price,205000);
const data={optionId:'CAR',origin:'Sleman',destination:'Bantul',travelDate:tomorrow,passengers:2,customerName:'Penguji JogjaTrans'};
const key='smoke-'+crypto.randomUUID();
const init={method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(data)};
r=await api('/api/v1/transport/bookings',init);assert.equal(r.res.status,201,JSON.stringify(r.body));
const booking=r.body;assert.ok(booking.bookingId.startsWith('TR-'));assert.ok(booking.accessToken);
r=await api('/api/v1/transport/bookings',init);assert.equal(r.res.status,200);assert.equal(r.body.bookingId,booking.bookingId);
r=await api('/api/v1/transport/bookings/'+booking.bookingId,{headers:{'X-Booking-Token':booking.accessToken}});
assert.equal(r.res.status,200);assert.equal(r.body.totalPrice,205000);
r=await api('/api/v1/transport/bookings/'+booking.bookingId,{headers:{'X-Booking-Token':'wrong-private-token'}});assert.equal(r.res.status,404);
console.log('PASS: health, regions, 3 options, pricing, booking, idempotency, private lookup.');
