// Compiled Trans Worker + actual Wisata on disposable loopback. Outbound HTTPS
// names are used solely for host-policy checks and are never resolved or fetched.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import { loadFixtureDb } from './pm030-local-d1.mjs';

const [packages,dependencies,python,reportPath]=process.argv.slice(2).map(value=>resolve(value));
assert.ok(packages&&dependencies&&python&&reportPath);
const manifest=readFileSync(resolve(packages,'source-shas.txt'),'utf8').trim();
assert.equal(manifest,[
  'stay 5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',
  'trans fb5fb5aceec586a171aba58b93593d859d28d231',
  'wisata 50442e84425a71079462715dd6e714895264b90f',
].join('\n'));
const require=createRequire(dependencies+'/package.json');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {build:loadModule}=require('esbuild');
const buildDir=resolve(packages,'build'),transSource=resolve(packages,'transport'),staySource=resolve(packages,'hotel');
const stayOrigin='https://jogjastay-interop-02.jogjawisata.workers.dev';
const stayToken=randomBytes(32).toString('hex');
const {outputFiles}=await loadModule({entryPoints:[resolve(staySource,'src/worker.mjs')],bundle:true,format:'esm',write:false});
const stay=new Miniflare(convertV4MiniflareOptions({
  host:'127.0.0.1',port:0,compatibilityDate:'2026-11-19',modules:true,script:outputFiles[0].text,
  d1Databases:{DB:'stay-e6-disposable'},outboundService:()=>new Response('Outbound network denied',{status:503}),
  bindings:{LODGING_INTEROP_ENABLED:'true',LODGING_SIMULATED_PAYMENT_ENABLED:'true',
    INTEROP_CANCEL_ENABLED:'true',LODGING_OFFER_SIGNING_KEY:randomBytes(32).toString('hex')},
}));
const trans = 'https://jogjatrans-interop-02.jogjawisata.workers.dev';
const wisata = 'https://jogjawisata-interop-staging.vercel.app';
const loopback = 'http://127.0.0.1:8791';
const token=randomBytes(32).toString('hex');
const state=mkdtempSync(resolve('.','.pm030-trans-e6-'));
const app=spawn(python,['-c',readFileSync(new URL('./pm030-catalog-local-wisata.py',import.meta.url),'utf8')],{
  cwd:resolve(packages,'wisata'),env:{PATH:process.env.PATH,DB_PATH:resolve(state,'wisata-catalog.sqlite'),
    SECRET_KEY:randomBytes(32).toString('hex'),ADMIN_TOKEN:randomBytes(32).toString('hex'),
    PARTNER_KEYS:'transport:'+token,INTEROP_OFFER_SIGNING_KEY:randomBytes(32).toString('hex'),
    WEBHOOK_URLS:'',PM030_CATALOG_LOCAL:'true',INTEROP_DURABLE_STORAGE:'true',INTEROP_CANCEL_ENABLED:'true'},
  stdio:'ignore',
});
const report={scope:'DISPOSABLE_TWO_PEER_TRANS_E6_ON_REVIEWED_CANDIDATES',approvedPackageArtifact:15628619813,observedAt:new Date().toISOString(),result:'PENDING'};
let outageHold;

const trace = [];
let outage = true;
let loseConfirmation = true;
const route = '/api/v1/interop/';
const jsonError = () => Response.json({code:'UPSTREAM_TIMEOUT'}, {status:504});

async function provider(suffix, init = {}, origin=wisata) {
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization')) headers.set('Authorization','Bearer '+(origin===wisata?token:stayToken));
  const request={...init,headers,redirect:'error',signal:AbortSignal.timeout(10000)};
  if(origin===wisata)return fetch(loopback+route+suffix,request);
  const response=await stay.dispatchFetch(stayOrigin+route+suffix,request);
  return new Response(await response.arrayBuffer(),{status:response.status,headers:response.headers});
}

async function scopedProviderRequest(request) {
    const url = new URL(request.url);
    assert.ok([wisata,stayOrigin].includes(url.origin),'Unexpected outbound origin');
    assert.ok(url.pathname.startsWith(route), 'Unexpected outbound path');
    const suffix = url.pathname.slice(route.length);
    trace.push({method:request.method,suffix,origin:url.origin});
    if (outage&&url.origin===wisata&&request.method==='GET'&&suffix==='holds/'+outageHold)return jsonError();
    const response = await provider(suffix + url.search,{
      method:request.method,
      headers:Object.fromEntries(request.headers),
      body:request.method === 'POST' ? await request.text() : undefined,
    },url.origin);
    trace.at(-1).status=response.status;
    if(loseConfirmation&&url.origin===wisata&&request.method==='POST'&&suffix.endsWith('/confirm')){
      outageHold=suffix.split('/')[1];
      assert.equal(response.status,200);
      await response.arrayBuffer();
      loseConfirmation = false;
      return jsonError();
    }
    return response;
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
    HOTEL_DIRECT_BOOKING_ENABLED:'true',
    HOTEL_API_BASE_URL:stayOrigin,
    HOTEL_INTEROP_TOKEN:stayToken,
    INTEROP_CORRELATION_ENABLED:'true',
    WISATA_DIRECT_BOOKING_ENABLED:'true',
    WISATA_API_BASE_URL:wisata,
    WISATA_INTEROP_TOKEN:token,
    RENTAL_ORIGIN_CHECKOUT_ENABLED:'true',
    RENTAL_ORIGIN_RECOVERY_ENABLED:'true',
    RENTAL_ORIGIN_CANCEL_ENABLED:'true',
    INTEROP_CANCEL_REFUND_PERCENT:'90',
  },
  outboundService:scopedProviderRequest,
  serviceBindings:{HOTEL_SERVICE:scopedProviderRequest},
}));

try {
  let ready=false;
  for(let i=0;i<30;i++){
    assert.equal(app.exitCode,null);
    if(await fetch(loopback+'/api/v1/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false)){ready=true;break;}
    await wait(200);
  }
  assert.equal(ready,true,'Wisata local fixture startup');
  const hotelDb=await stay.getD1Database('DB');
  await loadFixtureDb(hotelDb,staySource,['schema.sql','seed.sql']);
  await hotelDb.prepare('INSERT INTO api_clients(name,token_hash,token_prefix) VALUES(?,?,?)')
    .bind('fixture-trans-e6',createHash('sha256').update(stayToken).digest('hex'),'local').run();
  const db = await mf.getD1Database('DB');
  await loadFixtureDb(db, transSource, ['schema.sql','phase2-addon-journal.sql']);

  async function call(path, {body,access,key,method=body?'POST':'GET'} = {}) {
    const r = await mf.dispatchFetch(trans+'/api/v1'+path,{method, headers:{
      Origin:trans, ...(body?{'Content-Type':'application/json'}:{}),
      ...(access?{'X-Booking-Token':access}:{}), ...(key?{'Idempotency-Key':key}:{}),
    },body:body?JSON.stringify(body):undefined});
    const data = await r.json();
    assert.ok(r.ok, path + (body?.provider?' ('+body.provider+')':'') + ' returned ' + r.status + ' ' + (data.code ?? data.error?.code ?? ''));
    return data;
  }
  const cap = await provider('capabilities');
  assert.equal(cap.status, 200);
  assert.equal((await cap.json()).cancelSupported, true);
  const start='2027-02-27', end='2027-02-28', regionId='diy:kabupaten-sleman';
  const fleet='/rentals/vehicles?'+new URLSearchParams({startDate:start,endDate:end,type:'motor',withDriver:'false'});
  const vehicle=(await call(fleet)).vehicles.find(x=>x.id==='SCOOPY'&&x.available&&x.unitsAvailable>0);
  assert.ok(vehicle);
  const booking=await call('/rentals/bookings',{key:crypto.randomUUID(),body:{
    vehicleId:vehicle.id,startDate:start,endDate:end,withDriver:false,customerName:'Synthetic E6',
    customerPhone:'080000000000',paymentMethod:'cash_on_pickup',expectedTotalPrice:vehicle.totalPrice,
  }});
  const path='/rentals/bookings/'+booking.bookingId, access=booking.accessToken;
  const {offers}=await call(path+'/options',{access,body:{provider:'wisata',directAction:'offers',region:'Sleman',startDate:start,endDate:start,quantity:1}});
  const chosen=offers.find(o=>o.resourceId==='66');
  assert.ok(chosen);
  const query='offers?'+new URLSearchParams({startDate:start,endDate:start,regionId,quantity:'1',entityType:'tourist_attraction',limit:'40'});
  async function ticketStock() {
    const r = await provider(query);
    assert.equal(r.status,200);
    return (await r.json()).offers.find(x=>x.resourceId===chosen.resourceId)?.remaining??0;
  }
  const {offers:rooms}=await call(path+'/options',{access,body:{provider:'hotel',directAction:'offers',region:'Sleman',startDate:start,endDate:end,quantity:1}});
  const room=rooms.find(offer=>offer.resourceId==='R0802');
  assert.ok(room);
  const hotelStock=async()=>{
    const response=await stay.dispatchFetch(stayOrigin+'/api/v1/rooms?checkIn='+start+'&checkOut='+end);
    assert.equal(response.status,200);
    return (await response.json()).find(row=>row.roomId==='R0802').unitsAvailable;
  };
  const roomBefore=await hotelStock();
  const before=await ticketStock();
  assert.ok(before>0);
  const payload={method:'simulated_prepaid',consent:true,email:'qa@example.test',
    addons:[{provider:'hotel',offerKey:room.offerKey,expectedTotalPrice:room.totalPrice},{provider:'wisata',offerKey:chosen.offerKey,expectedTotalPrice:chosen.totalPrice}]};
  const checkout=()=>call(path+'/origin-checkout',{body:payload,access});
  const status=()=>call(path+'/origin-checkout',{access});
  const first=await checkout();
  assert.equal(first.status,'UNKNOWN');
  assert.equal(first.orderStatus,'pending_confirmation');
  assert.equal(first.order.paymentState,'paid');
  assert.equal(first.addons.find(line=>line.provider==='wisata').state,'CONFIRM_UNKNOWN');
  assert.equal(first.addons.find(line=>line.provider==='hotel').state,'CONFIRMED');
  assert.equal(first.order.paymentReference,'PAY-TRN-'+booking.bookingId);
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
  assert.equal(stillUnknown.addons.find(line=>line.provider==='wisata').state,'CONFIRM_UNKNOWN');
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
  assert.ok(recovered.addons.length===2&&recovered.addons.every(line=>line.voucherCode));
  assert.equal(await hotelStock(),roomBefore-1);
  assert.deepEqual(await checkout(),recovered);
  assert.equal(trace.filter(x=>x.suffix.endsWith('/confirm')).length,2);
  assert.deepEqual(trace.filter(x=>x.suffix.endsWith('/confirm')).map(x=>x.origin).sort(),[stayOrigin,wisata].sort());
  assert.equal(trace.slice(mark).filter(x=>x.method==='GET'&&x.suffix.startsWith('holds/')).length,2);
  assert.ok(trace.slice(mark).every(x=>x.method==='GET'));

  const cancel=()=>call(path+'/origin-cancel-all',{access,body:{consent:true,cancelAll:true}});
  const cancelled=await cancel();
  assert.equal(cancelled.status,'CANCELLED');
  assert.equal(cancelled.order.primaryCancellation.refundAmount,Math.floor(vehicle.totalPrice*0.9));
  assert.deepEqual(await cancel(),cancelled);
  assert.equal(await ticketStock(),before);
  assert.equal((await call(fleet)).vehicles.find(x=>x.id===vehicle.id)?.unitsAvailable,vehicle.unitsAvailable);
  assert.equal(trace.filter(x=>x.suffix.endsWith('/cancel')).length,2);
  assert.equal(await hotelStock(),roomBefore);
  Object.assign(report,{result:'PASS_DISPOSABLE_TRN_E6_TWO_PEERS',bookingId:booking.bookingId,correlationId:recovered.order.paymentReference.slice(4),
    schedulerAttempts:2,providerConfirmations:2,providerCancellations:2,simulatedPayments:1,rentalRefundPercent:90,
    ticketStockRestored:true,rentalStockRestored:true,roomStockRestored:true});
}catch(error){
  report.result='FAIL_DISPOSABLE_TRN_E6_TWO_PEERS';
  report.error=error.message;
  report.recentRequests=trace.slice(-5);
  report.line=error.stack?.split('\n').find(line=>line.includes('pm030-trans-e6-two-peers-local.mjs'))?.trim();
  process.exitCode=1;
}finally{
  if(app.exitCode===null){const exit=once(app,'exit');app.kill();await exit;}
  await Promise.allSettled([mf.dispose(),stay.dispose()]);
  rmSync(state,{recursive:true,force:true});
  writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
