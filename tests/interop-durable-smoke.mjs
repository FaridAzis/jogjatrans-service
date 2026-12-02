// Exercise the compiled Worker with an isolated on-disk D1 database across runtime restarts.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import * as miniflare from 'miniflare';

const state=await mkdtemp(join(tmpdir(),'rental-interop-'));
const randomSecret=()=>randomBytes(32).toString('hex');
const token=randomSecret(),logToken=randomSecret(),logCorrelation='STY-HB-'+randomUUID().slice(0,8);
const root=resolve('build');
const options={
  modulesRoot:root,
  modules:await Promise.all([['ESModule','index.js'],['CompiledWasm','index_bg.wasm']].map(async([type,name])=>({
    type,path:join(root,name),contents:await readFile(join(root,name),type==='ESModule'?'utf8':undefined)
  }))),
  compatibilityDate:'2026-11-01',cf:false,host:'127.0.0.1',
  d1Databases:{DB:'transport-regression'},
  bindings:{INTEROP_PARTNER_HOTEL_TOKEN:token,INTEROP_OFFER_SIGNING_KEY:randomSecret(),INTEROP_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_LOG_ENABLED:'true',INTEROP_LOG_READ_TOKEN:logToken}
};
function start(){
  return new miniflare.Miniflare(miniflare.convertV4MiniflareOptions
    ? {...miniflare.convertV4MiniflareOptions(options),resourcePersistencePath:state}
    : {...options,d1Persist:state});
}
async function runCanonical(checker,base,tokenA,tokenB,eventToken,entity){
 const {spawn}=await import('node:child_process');
 const origin=new URL(base);
 assert.equal(origin.protocol,'http:');assert.equal(origin.hostname,'127.0.0.1');
 for(const readOnly of [true,false]){
  const args=[checker,'--base',origin.origin,'--fixture','--token',tokenA,'--token2',tokenB,'--event-token',eventToken,'--entity',entity,'--region','diy:kabupaten-sleman','--start',new Date(Date.now()+95*86400000).toISOString().slice(0,10),...(readOnly?['--read-only']:['--staging-ack',origin.origin,'--confirm'])];
  const out=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,args,{stdio:['ignore','pipe','pipe']});let output='';
   child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
   child.on('error',reject);child.on('close',status=>resolve({status,output}));
  });
  console.log(out.output);assert.equal(out.status,0,out.output);
  if(!readOnly)assert.match(out.output,/\b0 failed, 0 skipped\b/);
 }
}
let runtime=start();
async function call(path,method='GET',body,key){
  const res=await fetch(new URL('/api/v1/interop/'+path,await runtime.ready),{
    method,redirect:'error',headers:{Authorization:'Bearer '+token,...(key?{'Idempotency-Key':key}:{}),...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined
  });
  return {status:res.status,data:await res.json()};
}
try{
  let db=await runtime.getD1Database('DB');
  const schema=await readFile('db/schema.sql','utf8');
  // SQLite's own statement recognizer preserves compound CREATE TRIGGER ... END bodies.
  // The PR runner already uses Python 3 for OpenAPI verification.
  const splitter=spawnSync('python3',['-c',`
import json, sqlite3, sys
statements = []
pending = ''
for char in sys.stdin.read():
    pending += char
    if char == ';' and sqlite3.complete_statement(pending):
        statements.append(pending.strip())
        pending = ''
if pending.strip():
    raise SystemExit('Incomplete schema statement')
print(json.dumps(statements))
`],{input:schema.replace(/^\s*--.*$/gm,''),encoding:'utf8'});
  assert.equal(splitter.status,0,splitter.stderr||String(splitter.error||'SQL splitter failed'));
  const statements=JSON.parse(splitter.stdout);
  assert.ok(statements.length>0);
  for(const sql of statements) await db.prepare(sql).run();
  const day=new Date(Date.now()+18*86400000).toISOString().slice(0,10);
  const query='offers?startDate='+day+'&endDate='+day+'&quantity=1';
  const offer=(await call(query)).data.offers[0];
  const key=randomUUID(), customer={name:'Fixture Guest',phone:'0000000000'};
  const body={offerId:offer.offerId,externalRef:'a'.repeat(64),consent:true,customer};
  const held=await call('holds','POST',body,key);
  assert.equal(held.status,201);
  const ttl=Date.parse(held.data.expiresAt)-Date.now();
  assert.ok(ttl<=900000&&ttl>890000);
  const legacy={...body,externalRef:'JS-'+'b'.repeat(64)};
  // Reproduce the original Rust field order and digest used by the pre-0.2 patch.
  const digest=createHash('sha256').update(JSON.stringify(legacy)).digest('hex');
  await db.prepare('UPDATE interop_holds SET external_ref=?,request_fingerprint=? WHERE hold_id=?').bind(legacy.externalRef,digest,held.data.holdId).run();
  await runtime.dispose();runtime=start();
  db=await runtime.getD1Database('DB');
  const replay=await call('holds','POST',legacy,key);
  assert.equal(replay.status,200);assert.equal(replay.data.holdId,held.data.holdId);
  assert.equal((await call('holds','POST',legacy,randomUUID())).status,409);
  assert.equal((await call('holds','POST',{...legacy,externalRef:'x'.repeat(65)},randomUUID())).status,400);
  assert.equal((await call('holds','POST',{...legacy,notes:'different'},key)).data.code,'IDEMPOTENCY_CONFLICT');
  const path='holds/'+held.data.holdId;
  const status=await call(path);
  assert.equal(status.data.reservationState,'awaiting_payment');assert.equal(status.data.voucher,undefined);assert.equal(status.data.payment,undefined);
  // Advance this fixture beyond its deadline without waiting fifteen minutes.
  await db.prepare('UPDATE interop_holds SET expires_at_ms=? WHERE hold_id=?').bind(Date.now()-1000,held.data.holdId).run();
  const ended=await call(path+'/confirm','POST',null,randomUUID());
  assert.deepEqual([ended.status,ended.data.code],[409,'HOLD_EXPIRED']);
  assert.equal((await call(path)).data.reservationState,'expired');
  const restored=(await call(query)).data.offers.find(v=>v.resourceId===offer.resourceId);
  assert.equal(restored.remaining,offer.remaining);
  const stored=await db.prepare('SELECT customer_name,customer_phone FROM interop_holds WHERE hold_id=?').bind(held.data.holdId).first();
  assert.deepEqual(stored,{customer_name:null,customer_phone:null});
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM rental_bookings').first()).n,0);
  // Last-unit race on a different date; disposable D1 only.
  const raceDay=new Date(Date.now()+60*86400000).toISOString().slice(0,10);
  const raceQuery='offers?startDate='+raceDay+'&endDate='+raceDay+'&quantity=1';
  const raceResource=(await call(raceQuery)).data.offers[0].resourceId;
  await db.prepare('INSERT INTO rental_stock_overrides(vehicle_id,stock,updated_at) VALUES(?,1,?)').bind(raceResource,new Date().toISOString()).run();
  const raceOffer=(await call(raceQuery)).data.offers.find(x=>x.resourceId===raceResource);
  assert.equal(raceOffer.remaining,1);
  const race=await Promise.all(Array.from({length:30},()=>call('holds','POST',{offerId:raceOffer.offerId,externalRef:'race-'+randomUUID(),consent:true,customer},randomUUID())));
  const winners=race.filter(x=>x.status===201);
  assert.equal(winners.length,1);
  assert.equal(race.filter(x=>x.status===409&&x.data.code==='NOT_AVAILABLE').length,29);
  assert.ok(!(await call(raceQuery)).data.offers.some(x=>x.resourceId===raceResource));
  assert.equal((await call('holds/'+winners[0].data.holdId+'/release','POST',null,randomUUID())).status,200);
  assert.equal((await call(raceQuery)).data.offers.find(x=>x.resourceId===raceResource).remaining,1);
  await db.prepare('DELETE FROM rental_stock_overrides WHERE vehicle_id=?').bind(raceResource).run();
  const cap=await call('capabilities');assert.equal(cap.data.paymentSupported,true);
  const offer2=(await call(query)).data.offers[0];
  const h2=await call('holds','POST',{offerId:offer2.offerId,externalRef:'paid-'+randomUUID(),consent:true,customer},randomUUID());
  assert.equal(h2.status,201);const p2='holds/'+h2.data.holdId+'/confirm',pk=randomUUID();
  const pay={payment:{method:'simulated',reference:'PAY-'+randomUUID(),amount:h2.data.totalPrice}};
  assert.equal((await call(p2,'POST',{payment:{...pay.payment,amount:pay.payment.amount+1}},pk)).data.code,'INVALID_PAYMENT');
  const result=await call(p2,'POST',pay,pk);assert.equal(result.status,200);assert.equal(result.data.reservationState,'reserved');assert.equal(result.data.paymentState,'paid');assert.deepEqual({...result.data.payment,paidAt:undefined},{...pay.payment,paidAt:undefined});assert.ok(Number.isFinite(Date.parse(result.data.payment.paidAt)));
  await runtime.dispose();runtime=start();db=await runtime.getD1Database('DB');
  const restarted=await call('holds/'+h2.data.holdId);
  assert.equal(restarted.status,200);assert.deepEqual(restarted.data.payment,result.data.payment);
  const replayPaid=await call(p2,'POST',pay,pk);assert.equal(replayPaid.data.paymentState,'paid');assert.deepEqual(replayPaid.data.payment,result.data.payment);
  assert.equal((await call(p2,'POST',{payment:{...pay.payment,reference:'PAY-'+randomUUID()}},pk)).data.code,'IDEMPOTENCY_CONFLICT');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM interop_simulated_payments').first()).n,1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM rental_bookings').first()).n,1);
  const next=(await call(query)).data.offers[0];
  const h3=await call('holds','POST',{offerId:next.offerId,externalRef:'later-'+randomUUID(),consent:true,customer},randomUUID());
  assert.equal(h3.status,201);
  const p3='holds/'+h3.data.holdId+'/confirm';
  const booked=await call(p3,'POST',null,randomUUID());assert.equal(booked.data.paymentState,'unpaid');assert.equal(booked.data.payment,undefined);
  const later={payment:{method:'simulated',reference:'PAY-'+randomUUID(),amount:h3.data.totalPrice}},lk=randomUUID();
  const paidLater=await call(p3,'POST',later,lk);
  assert.equal(paidLater.status,200);assert.equal(paidLater.data.paymentState,'paid');
  assert.equal(paidLater.data.voucher.bookingId,booked.data.voucher.bookingId);
  assert.equal(paidLater.data.voucher.paymentChannel,'partner_simulated');
  assert.deepEqual({...paidLater.data.payment,paidAt:undefined},{...later.payment,paidAt:undefined});assert.ok(Number.isFinite(Date.parse(paidLater.data.payment.paidAt)));
  assert.deepEqual((await call('holds/'+h3.data.holdId)).data.payment,paidLater.data.payment);
  assert.equal(Object.hasOwn(paidLater.data.payment,'confirm_key'),false);
  assert.equal((await call(p3,'POST',later,lk)).data.paymentState,'paid');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM interop_simulated_payments').first()).n,2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM rental_bookings').first()).n,2);
  const cancelBody={reason:'customer_request',refund:{method:'simulated',reference:'REF-'+randomUUID()}};
  const cancelPath='holds/'+h2.data.holdId+'/cancel', cancelKey=randomUUID();
  assert.equal((await call(cancelPath,'POST',cancelBody,cancelKey)).status,503);
  assert.equal((await call('capabilities')).data.cancelSupported,undefined);
  await runtime.dispose();
  options.bindings.INTEROP_CANCEL_ENABLED='true';
  runtime=start(); db=await runtime.getD1Database('DB');
  assert.equal((await call(cancelPath,'POST',cancelBody,cancelKey)).data.code,'CANCEL_NOT_ALLOWED');
  assert.equal((await call('capabilities')).data.cancelSupported,undefined);
  await runtime.dispose();
  options.bindings.INTEROP_CANCEL_REFUND_PERCENT='50';
  runtime=start(); db=await runtime.getD1Database('DB');
  assert.equal((await call('capabilities')).data.cancelSupported,true);
  const beforeCancel=(await call(query)).data.offers.find(v=>v.resourceId===offer2.resourceId)?.remaining??0;
  const expected={reservationState:'cancelled',paymentState:'partially_refunded',refundAmount:Math.floor(h2.data.totalPrice/2)};
  assert.deepEqual(await call(cancelPath,'POST',cancelBody,cancelKey),{status:200,data:expected});
  assert.deepEqual((await call(cancelPath,'POST',cancelBody,cancelKey)).data,expected);
  assert.equal((await call(cancelPath,'POST',{...cancelBody,refund:{...cancelBody.refund,reference:'changed'}},cancelKey)).data.code,'IDEMPOTENCY_CONFLICT');
  assert.equal((await call(cancelPath,'POST',cancelBody,randomUUID())).data.code,'CANCEL_NOT_ALLOWED');
  const afterCancel=await call('holds/'+h2.data.holdId);
  assert.equal(afterCancel.data.paymentState,expected.paymentState);
  assert.equal(afterCancel.data.refundAmount,expected.refundAmount);assert.deepEqual(afterCancel.data.payment,result.data.payment);
  assert.equal(afterCancel.data.voucher,undefined);
  assert.equal((await call(query)).data.offers.find(v=>v.resourceId===offer2.resourceId).remaining,beforeCancel+1);
  const legacyOffer=(await call(query)).data.offers[0];
  const h4=await call('holds','POST',{offerId:legacyOffer.offerId,externalRef:logCorrelation+'-L1',consent:true,customer},randomUUID());
  assert.equal(h4.status,201);
  assert.equal((await call('holds/'+h4.data.holdId+'/confirm','POST',null,randomUUID())).data.paymentState,'unpaid');
  const legacyCancel='holds/'+h4.data.holdId+'/cancel',legacyKey=randomUUID();
  assert.deepEqual((await call(legacyCancel,'POST',cancelBody,legacyKey)).data,{reservationState:'cancelled',paymentState:'unpaid',refundAmount:0});
  assert.equal((await call(cancelPath,'POST',cancelBody,legacyKey)).data.code,'IDEMPOTENCY_CONFLICT');
  await runtime.dispose();runtime=start();db=await runtime.getD1Database('DB');
  assert.deepEqual((await call(cancelPath,'POST',cancelBody,cancelKey)).data,expected);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM interop_cancellations').first()).n,2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM interop_simulated_payments').first()).n,2);
  await runtime.dispose();
  const eventToken='local-canonical-event-test-credential-123456789';
  options.bindings.BOOKING_EVENT_FEED_KEYS='hotel:'+eventToken;
  options.bindings.BOOKING_EVENT_CANONICAL_ENABLED='true';
  runtime=start();db=await runtime.getD1Database('DB');
  const feed=async after=>{const r=await fetch(new URL('/api/v1/interop/booking-events?after='+after,await runtime.ready),{headers:{Authorization:'Bearer '+eventToken}});return {status:r.status,data:await r.json()};};
  assert.equal((await call('capabilities')).data.bookingEvents,true);
  const canonical=await feed(1);assert.equal(canonical.status,200);assert.ok(canonical.data.events.length>0);
  assert.ok(canonical.data.events.every(e=>e.schemaVersion==='1'&&e.sequence>1000000000000));
  assert.ok(canonical.data.events.some(e=>e.paymentState==='partially_refunded'));
  assert.deepEqual((await feed(canonical.data.nextCursor)).data.events,[]);
  await runtime.dispose();options.bindings.BOOKING_EVENT_CANONICAL_ENABLED='false';runtime=start();
  assert.equal((await feed(canonical.data.nextCursor)).status,503);
  assert.equal((await call('capabilities')).data.bookingEvents,undefined);
  await runtime.dispose();options.bindings.BOOKING_EVENT_CANONICAL_ENABLED='true';options.bindings.BOOKING_EVENT_FEED_KEYS='hotel:'+token;runtime=start();
  assert.equal((await call('capabilities')).data.bookingEvents,undefined);
  await runtime.dispose();options.bindings.BOOKING_EVENT_CANONICAL_ENABLED='false';options.bindings.BOOKING_EVENT_FEED_KEYS='hotel:'+eventToken;runtime=start();

  db=await runtime.getD1Database('DB');
  const getLogs=async(q='',auth=logToken,accept='application/json')=>{
    const r=await fetch(new URL('/api/v1/interop/log'+q,await runtime.ready),{headers:{Authorization:'Bearer '+auth,Accept:accept}});
    return {status:r.status,headers:r.headers,data:accept==='text/csv'?await r.text():await r.json()};
  };
  assert.equal((await getLogs('',token)).status,401);
  assert.equal((await getLogs('',eventToken)).status,401);
  const lp=await getLogs('?correlationId='+logCorrelation+'&limit=1');
  assert.equal(lp.status,200,JSON.stringify(lp.data));assert.equal(lp.data.logs.length,1);assert.ok(lp.data.hasMore);
  const allLogs=await getLogs('?correlationId='+logCorrelation);
  assert.ok(allLogs.data.logs.some(r=>r.operation==='CANCEL'&&r.after_json.refundAmount===0));
  const nextLogPage=await getLogs('?correlationId='+logCorrelation+'&after='+lp.data.nextCursor);
  assert.ok(nextLogPage.data.logs.length>0);assert.notEqual(nextLogPage.data.logs[0].log_id,lp.data.nextCursor);
  assert.equal((await getLogs('?limit=1001')).status,400);
  const csv=await getLogs('?correlationId='+logCorrelation,logToken,'text/csv');
  assert.equal(csv.status,200);assert.match(csv.data,/log_id,correlation_id/);
  assert.ok(!csv.data.includes(token)&&!csv.data.includes(logToken));
  const stale=allLogs.data.logs[0].log_id;
  await db.prepare("UPDATE interop_log SET created_at='2000-01-01T00:00:00.000Z' WHERE seq=?").bind(Number(stale)).run();
  assert.ok(!(await getLogs('?correlationId='+logCorrelation)).data.logs.some(r=>r.log_id===stale));
  await call('capabilities');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM interop_log WHERE seq=?').bind(Number(stale)).first()).n,0);
  console.log('PASS actual Rust Worker monitor: isolated reader, correlated cancellation, cursor, CSV, 90-day retention');

  // Public direct booking and partner hold must share the same last unit.
  const mixedDay=new Date(Date.now()+75*86400000).toISOString().slice(0,10);
  const mixedQuery='offers?startDate='+mixedDay+'&endDate='+mixedDay+'&quantity=1';
  const mixedResource=(await call(mixedQuery)).data.offers[0].resourceId;
  await db.prepare('INSERT INTO rental_stock_overrides(vehicle_id,stock,updated_at) VALUES(?,1,?)').bind(mixedResource,new Date().toISOString()).run();
  const mixedOffer=(await call(mixedQuery)).data.offers.find(x=>x.resourceId===mixedResource);
  assert.equal(mixedOffer.remaining,1);
  const direct=async()=>{const res=await fetch(new URL('/api/v1/rentals/bookings',await runtime.ready),{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':randomUUID()},
    body:JSON.stringify({vehicleId:mixedResource,startDate:mixedDay,endDate:mixedDay,withDriver:false,customerName:'Fixture QA',customerPhone:'0000000000',expectedTotalPrice:mixedOffer.totalPrice})});
    return {status:res.status,data:await res.json()};};
  const mixed=await Promise.all([direct(),call('holds','POST',{offerId:mixedOffer.offerId,externalRef:'mixed-'+randomUUID(),consent:true,customer},randomUUID())]);
  assert.deepEqual(mixed.map(x=>x.status).sort(),[201,409],JSON.stringify(mixed));
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM rental_inventory_commitments WHERE vehicle_id=? AND start_date<=? AND end_date>=?').bind(mixedResource,mixedDay,mixedDay).first()).n,1);
  assert.ok(!(await call(mixedQuery)).data.offers.some(x=>x.resourceId===mixedResource));
  console.log('PASS direct booking versus partner hold for last unit on isolated D1.');
  if(process.env.CANONICAL_CHECKER){
    await runtime.dispose();
    const second=randomSecret(),reader=randomSecret();
    Object.assign(options.bindings,{INTEROP_PARTNER_WISATA_TOKEN:second,BOOKING_EVENT_CANONICAL_ENABLED:'true',BOOKING_EVENT_FEED_KEYS:'hotel:'+reader});
    runtime=start();
    await runCanonical(process.env.CANONICAL_CHECKER,String(await runtime.ready),token,second,reader,'vehicle_rental');
  }
  console.log('PASS opt-in provider cancellation, explicit refund policy, legacy unpaid, stock restoration and durable replay.');
  console.log('PASS payment after reservation with same booking ID and no duplicate.');
  console.log('PASS partner simulated payment, persisted reference/amount proof on CONFIRM and GET after restart, durable replay and conflict.');
  console.log('PASS legacy replay after restart, 64-character boundary, hold expiry, restored stock and contact cleanup.');
}finally{await runtime.dispose();await rm(state,{recursive:true,force:true});}
