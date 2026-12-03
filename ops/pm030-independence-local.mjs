// Execute native, direct booking flows on exact already-packaged provider candidates.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {loadFixtureDb} from './pm030-local-d1.mjs';

const [packages,dependencies,python,reportPath]=process.argv.slice(2).map(value=>resolve(value));
assert.ok(packages&&dependencies&&python&&reportPath);
const require=createRequire(dependencies+'/package.json');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {build:loadModule}=require('esbuild');
const source=readFileSync(resolve(packages,'source-shas.txt'),'utf8').trim();
assert.equal(source,[
  'stay 5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',
  'trans fb5fb5aceec586a171aba58b93593d859d28d231',
  'wisata 50442e84425a71079462715dd6e714895264b90f',
].join('\n'));
const state=mkdtempSync(resolve('.','.pm030-independent-'));
const staySource=resolve(packages,'hotel'),transSource=resolve(packages,'transport');
const staffPassword=randomBytes(24).toString('hex');
const deny=()=>new Response('Outbound network disabled',{status:503});
const common={
  host:'127.0.0.1',port:0,compatibilityDate:'2026-11-01',
  d1Databases:{DB:'disposable-independence'},outboundService:deny,
};
const {outputFiles}=await loadModule({entryPoints:[resolve(staySource,'src/worker.mjs')],bundle:true,format:'esm',write:false});
const stay=new Miniflare(convertV4MiniflareOptions({
  ...common,compatibilityDate:'2026-11-19',modules:true,script:outputFiles[0].text,
  bindings:{WEBHOOKS_ENABLED:'false',HOTEL_ORIGIN_CHECKOUT_ENABLED:'false'},
}));
const build=resolve(packages,'build');
const trans=new Miniflare(convertV4MiniflareOptions({
  ...common,modulesRoot:build,
  modules:[{type:'ESModule',path:resolve(build,'index.js')},{type:'CompiledWasm',path:resolve(build,'index_bg.wasm')}],
  bindings:{JOGJATRANS_STAFF_PASSWORD:staffPassword,RENTAL_ORIGIN_CHECKOUT_ENABLED:'false'},
}));
const date=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
const end=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const phone='080000000000';
function workerClient(worker,origin){
  return async(path,{body,method=body?'POST':'GET',status=200,headers={}}={})=>{
    const r=await worker.dispatchFetch(origin+path,{method,headers:{Origin:origin,...headers,...(body?{'Content-Type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    if(r.status!==status){
      const type=await r.json().then(x=>x.code??null).catch(()=>null);
      assert.fail(path.replace(/(?:HB|RT)-[A-Z0-9]+/g,'<booking>')+' HTTP '+r.status+' '+(type??''));
    }
    return {data:await r.json(),headers:r.headers};
  };
}

async function stayCase(){
  await loadFixtureDb(await stay.getD1Database('DB'),staySource,['schema.sql','seed.sql']);
  const call=workerClient(stay,'http://127.0.0.1');
  const room='R0802';
  const availability=async()=>(await call('/api/v1/rooms?checkIn='+date+'&checkOut='+end)).data.find(x=>x.hotelId==='H08'&&x.roomId===room);
  const before=await availability();
  assert.ok(before.unitsAvailable>0);
  const email='pm030-sty-independence@example.test';
  const {data:created}=await call('/api/v1/hotel-bookings',{status:201,headers:{'Idempotency-Key':'pm030-local-i1-stay'},body:{
    hotelId:'H08',roomId:room,guestName:'PM030 Stay Independence',guestEmail:email,guestPhone:phone,guests:1,
    checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',
  }});
  const id=created.bookingId,root='/api/v1/hotel-bookings/'+id;
  const headers={'X-Booking-Email':email};
  assert.equal(created.totalPrice,before.totalPrice);
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable-1);
  const {data:paid}=await call(root+'/pay',{headers,body:{method:'qris'}});
  assert.equal(paid.payment.status,'paid');
  assert.equal(paid.payment.paidAmount,before.totalPrice);
  await call(root+'/pay',{headers,status:409,body:{method:'qris'}});
  const {data:cancelled}=await call(root,{headers,method:'DELETE',body:{reason:'Disposable independence'}});
  assert.equal(cancelled.refund.amount,before.totalPrice);
  assert.equal((await availability()).unitsAvailable,before.unitsAvailable);
  return {provider:'STY',case:'I1',result:'PASS_DISPOSABLE_DIRECT_INDEPENDENCE',bookingId:id,total:before.totalPrice,
    payment:'simulated_paid_then_refunded',stockRestored:true,network:'denied'};
}

async function transCase(){
  await loadFixtureDb(await trans.getD1Database('DB'),transSource,['schema.sql']);
  const call=workerClient(trans,'http://127.0.0.1');
  const vehicleId='HONDA_VARIO_125';
  const stock=async()=>(await call('/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate:end,type:'motor',withDriver:'false'}))).data.vehicles.find(x=>x.id===vehicleId);
  const before=await stock();
  assert.ok(before.unitsAvailable>0);
  const payload={vehicleId,startDate:date,endDate:end,withDriver:false,customerName:'PM030 Trans Independence',customerPhone:phone,expectedTotalPrice:before.totalPrice};
  const headers={'Idempotency-Key':'pm030-local-i2-trans'};
  const {data:created}=await call('/api/v1/rentals/bookings',{status:201,headers,body:payload});
  const id=created.bookingId,root='/api/v1/rentals/bookings/'+id;
  const owned={'X-Booking-Token':created.accessToken};
  const lookup=async()=>(await call(root,{headers:owned})).data;
  assert.equal((await lookup()).paymentState,'unpaid');
  assert.equal((await lookup()).paymentChannel,'pickup');
  assert.equal((await stock()).unitsAvailable,before.unitsAvailable-1);
  assert.equal((await call('/api/v1/rentals/bookings',{headers,body:payload})).data.bookingId,id);
  const staff=await call('/api/v1/staff/login',{body:{username:'admin',password:staffPassword}});
  const cookie=staff.headers.get('set-cookie')?.split(';',1)[0];
  assert.match(cookie??'',/^jt_staff=[a-f0-9]{64}$/);
  const staffHeaders={Cookie:cookie};
  await call('/api/v1/staff/bookings/'+id+'/payment',{headers:staffHeaders,status:409,body:{status:'paid'}});
  await call('/api/v1/staff/bookings/'+id+'/status',{headers:staffHeaders,body:{status:'confirmed'}});
  await call('/api/v1/staff/bookings/'+id+'/payment',{headers:staffHeaders,body:{status:'paid'}});
  const paid=await lookup();
  assert.equal(paid.paymentState,'paid');
  assert.equal(paid.paymentChannel,'pickup');
  assert.equal(paid.totalPrice,before.totalPrice);
  return {provider:'TRN',case:'I2',result:'PASS_DISPOSABLE_DIRECT_INDEPENDENCE',bookingId:id,total:before.totalPrice,
    payment:'paid_at_pickup_after_staff_confirmation',network:'denied'};
}

async function wisataCase(){
  const filename=new URL('./pm030-independence-wisata.py',import.meta.url);
  const {stdout}=await promisify(execFile)(python,['-c',readFileSync(filename,'utf8')],{
    cwd:resolve(packages,'wisata'),env:{PATH:process.env.PATH,DB_PATH:resolve(state,'wisata-independence.sqlite'),
      SECRET_KEY:randomBytes(32).toString('hex'),ADMIN_PASSWORD:'',WEBHOOK_URLS:'',PM030_DISPOSABLE_INDEPENDENCE:'true',
      ADDON_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false'},timeout:30000,
  });
  return JSON.parse(stdout.trim().split('\n').at(-1));
}

const providers=['STY','TRN','WIS'];
try{
  const prior=process.argv[6]?JSON.parse(readFileSync(process.argv[6],'utf8')):null;
  if(prior)assert.equal(prior.approvedPackageArtifact,15628619813);
  const existing=new Map(prior?.cases?.filter(row=>row.result==='PASS_DISPOSABLE_DIRECT_INDEPENDENCE').map(row=>[row.provider,row]));
  const casesToRun=[stayCase,transCase,wisataCase];
  const outcomes=await Promise.allSettled(providers.map((provider,index)=>existing.get(provider)??casesToRun[index]()));
  const cases=outcomes.map((outcome,index)=>outcome.status==='fulfilled'?outcome.value:{
    provider:providers[index],result:'FAIL_DISPOSABLE_DIRECT_INDEPENDENCE',error:outcome.reason?.message??'Unknown failure',
  });
  const complete=outcomes.every(outcome=>outcome.status==='fulfilled');
  writeFileSync(reportPath,JSON.stringify({scope:'DISPOSABLE_ACTUAL_APP_DIRECT_HTTP_TRIP_ABSENT',approvedPackageArtifact:15628619813,
    observedAt:new Date().toISOString(),complete,cases},null,2)+'\n');
  console.log(JSON.stringify({complete,cases}));
  if(!complete)process.exitCode=1;
}finally{
  await Promise.allSettled([stay.dispose(),trans.dispose()]);
  rmSync(state,{recursive:true,force:true});
}
