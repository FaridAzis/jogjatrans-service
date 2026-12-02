// Compiled Trans Worker + actual Wisata on disposable loopback. Outbound HTTPS
// names are used solely for host-policy checks and are never resolved or fetched.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { loadFixtureDb } from './pm030-local-d1.mjs';

const [buildDir, transSource] = process.argv.slice(2);
assert.ok(buildDir && transSource, 'Pass the reviewed build and pinned Trans source paths');
const trans = 'https://jogjatrans-interop-02.jogjawisata.workers.dev';
const wisata = 'https://jogjawisata-interop-staging.vercel.app';
const loopback = 'http://127.0.0.1:8791';
const token = 'local-only-e6-partner-token-1234567890';
const trace = [];
let outage = true;
let loseConfirmation = true;
const route = '/api/v1/interop/';
const jsonError = () => Response.json({code:'UPSTREAM_TIMEOUT'}, {status:504});

async function provider(suffix, init = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization')) headers.set('Authorization','Bearer ' + token);
  return fetch(loopback + route + suffix, {
    ...init, headers,
    redirect:'error', signal:AbortSignal.timeout(10000),
  });
}

const mf = new Miniflare(convertV4MiniflareOptions({
  host:'127.0.0.1',
  compatibilityDate:'2026-11-01',
  modulesRoot:resolve(buildDir),
  modules:[
    {type:'ESModule', path:resolve(buildDir,'index.js')},
    {type:'CompiledWasm', path:resolve(buildDir,'index_bg.wasm')},
  ],
  d1Databases:{DB:'trans-e6-disposable'},
  bindings:{
    BOOKING_EVENT_SCOPE:'staging',
    INTEROP_CROSS_TEST_APPROVED:'true',
    WISATA_DIRECT_BOOKING_ENABLED:'true',
    WISATA_API_BASE_URL:wisata,
    WISATA_INTEROP_TOKEN:token,
    RENTAL_ORIGIN_CHECKOUT_ENABLED:'true',
    RENTAL_ORIGIN_RECOVERY_ENABLED:'true',
    RENTAL_ORIGIN_CANCEL_ENABLED:'true',
    INTEROP_CANCEL_REFUND_PERCENT:'90',
  },
  async outboundService(request) {
    const url = new URL(request.url);
    assert.equal(url.origin, wisata, 'Unexpected outbound origin');
    assert.ok(url.pathname.startsWith(route), 'Unexpected outbound path');
    const suffix = url.pathname.slice(route.length);
    trace.push({method:request.method,suffix});
    if (outage && request.method === 'GET' && suffix.startsWith('holds/')) return jsonError();
    const response = await provider(suffix + url.search,{
      method:request.method,
      headers:Object.fromEntries(request.headers),
      body:request.method === 'POST' ? await request.text() : undefined,
    });
    if (loseConfirmation && request.method === 'POST' && suffix.endsWith('/confirm')) {
      assert.equal(response.status,200);
      await response.arrayBuffer();
      loseConfirmation = false;
      return jsonError();
    }
    return response;
  },
}));

try {
  const db = await mf.getD1Database('DB');
  await loadFixtureDb(db, transSource, ['schema.sql','phase2-addon-journal.sql']);

  async function call(path, {body,access,key,method=body?'POST':'GET'} = {}) {
    const r = await mf.dispatchFetch(trans+'/api/v1'+path,{method, headers:{
      Origin:trans, ...(body?{'Content-Type':'application/json'}:{}),
      ...(access?{'X-Booking-Token':access}:{}), ...(key?{'Idempotency-Key':key}:{}),
    },body:body?JSON.stringify(body):undefined});
    const data = await r.json();
    assert.ok(r.ok, path + ' returned ' + r.status + ' ' + (data.code ?? data.error?.code ?? ''));
    return data;
  }
  const cap = await provider('capabilities');
  assert.equal(cap.status, 200);
  assert.equal((await cap.json()).cancelSupported, true);
  const day = n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const start=day(31), end=day(32), regionId='diy:kabupaten-sleman';
  const fleet='/rentals/vehicles?'+new URLSearchParams({startDate:start,endDate:end,type:'motor',withDriver:'false'});
  const vehicle=(await call(fleet)).vehicles.find(x=>x.available && x.unitsAvailable>0);
  assert.ok(vehicle);
  const booking=await call('/rentals/bookings',{key:crypto.randomUUID(),body:{
    vehicleId:vehicle.id,startDate:start,endDate:end,withDriver:false,customerName:'Synthetic E6',
    customerPhone:'080000000000',paymentMethod:'cash_on_pickup',expectedTotalPrice:vehicle.totalPrice,
  }});
  const path='/rentals/bookings/'+booking.bookingId, access=booking.accessToken;
  const {offers}=await call(path+'/options',{access,body:{provider:'wisata',directAction:'offers',region:'Sleman',startDate:start,endDate:start,quantity:1}});
  const chosen=offers[0];
  assert.ok(chosen);
  const query='offers?'+new URLSearchParams({startDate:start,endDate:start,regionId,quantity:'1',entityType:'tourist_attraction',limit:'40'});
  async function ticketStock() {
    const r = await provider(query);
    assert.equal(r.status,200);
    return (await r.json()).offers.find(x=>x.resourceId===chosen.resourceId)?.remaining??0;
  }
  const before=await ticketStock();
  assert.ok(before>0);
  const payload={method:'simulated_prepaid',consent:true,email:'qa@example.test',
    addons:[{provider:'wisata',offerKey:chosen.offerKey,expectedTotalPrice:chosen.totalPrice}]};
  const checkout=()=>call(path+'/origin-checkout',{body:payload,access});
  const status=()=>call(path+'/origin-checkout',{access});
  const first=await checkout();
  assert.equal(first.status,'UNKNOWN');
  assert.equal(first.orderStatus,'pending_confirmation');
  assert.equal(first.order.paymentState,'paid');
  assert.equal(first.addons[0].state,'CONFIRM_UNKNOWN');
  assert.equal(loseConfirmation,false);
  assert.equal(await ticketStock(),before-1);

  const worker=await mf.getWorker();
  const scheduled=async()=>{
    const response=await worker.scheduled({cron:'*/2 * * * *'});
    assert.equal(response.outcome,'ok');
  };
  const job=()=>db.prepare('SELECT * FROM rental_origin_recovery WHERE booking_id=?').bind(booking.bookingId).first();
  const due=()=>db.prepare('UPDATE rental_origin_recovery SET next_attempt_ms=? WHERE booking_id=?').bind(Date.now()-1,booking.bookingId).run();
  const mark=trace.length;
  await scheduled();
  assert.equal((await job()).attempts,0);
  await due();
  await scheduled();
  assert.equal((await job()).state,'pending');
  assert.equal((await job()).attempts,1);
  const stillUnknown=await status();
  assert.equal(stillUnknown.status,'UNKNOWN');
  assert.equal(stillUnknown.order.paymentReference,first.order.paymentReference);
  assert.equal(stillUnknown.addons[0].state,'CONFIRM_UNKNOWN');
  assert.deepEqual(await checkout(),stillUnknown);
  outage=false;
  await due();
  await scheduled();
  assert.equal((await job()).state,'done');
  assert.equal((await job()).attempts,2);
  const recovered=await status();
  assert.equal(recovered.status,'CONFIRMED');
  assert.equal(recovered.order.paymentReference,first.order.paymentReference);
  assert.equal(recovered.order.allocatedTotal,recovered.order.totalPrice);
  assert.ok(recovered.addons[0].voucherCode);
  assert.deepEqual(await checkout(),recovered);
  assert.equal(trace.filter(x=>x.suffix.endsWith('/confirm')).length,1);
  assert.equal(trace.slice(mark).filter(x=>x.method==='GET'&&x.suffix.startsWith('holds/')).length,2);
  assert.ok(trace.slice(mark).every(x=>x.method==='GET'));

  const cancel=()=>call(path+'/origin-cancel-all',{access,body:{consent:true,cancelAll:true}});
  const cancelled=await cancel();
  assert.equal(cancelled.status,'CANCELLED');
  assert.equal(cancelled.order.primaryCancellation.refundAmount,Math.floor(vehicle.totalPrice*0.9));
  assert.deepEqual(await cancel(),cancelled);
  assert.equal(await ticketStock(),before);
  assert.equal((await call(fleet)).vehicles.find(x=>x.id===vehicle.id)?.unitsAvailable,vehicle.unitsAvailable);
  assert.equal(trace.filter(x=>x.suffix.endsWith('/cancel')).length,1);
  console.log(JSON.stringify({result:'PASS_LOCAL_TRN_E6',schedulerAttempts:2,providerConfirmations:1,providerCancellations:1,
    simulatedPayments:1,rentalRefundPercent:90,ticketStockRestored:true,rentalStockRestored:true}));
} finally {
  await mf.dispose();
}
