// PM030 native-origin acceptance drivers. Run only inside an approved staging transaction window.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {verifyWisataRecoveryQueue} from './pm030-sync-inbox-observer.mjs';

const hosts={
  hotel:'https://jogjastay-interop-02.jogjawisata.workers.dev',
  wisata:'https://jogjawisata-interop-staging.vercel.app',
};
const rooms=['R0801','R0802'];
const vehicles=['HONDA_VARIO_125','NMAX'];
const addDay=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const positive=value=>Number.isSafeInteger(value)&&value>0;

function select(rows,ids,key,value){
  assert.ok(Array.isArray(rows));
  return ids.map(id=>{
    const offer=rows.find(row=>row[key]===id);
    assert.ok(offer&&positive(offer[value]),'Audited resource has no usable offer');
    return offer;
  });
}

function assertPayment(basket,provider,bookingId,primary,offers){
  const {order,addons}=basket;
  const correlationId=provider+'-'+bookingId;
  const reference='PAY-'+correlationId;
  assert.equal(basket.status,'CONFIRMED');
  assert.equal(order.paymentState,'paid');
  assert.equal(order.correlationId,correlationId);
  assert.equal(order.paymentReference,reference);
  const total=primary+offers.reduce((sum,offer)=>sum+offer.total,0);
  assert.equal(order.totalPrice,total);
  assert.equal(order.allocatedTotal,total);
  assert.equal(order.pendingAllocation,0);
  assert.equal(addons.length,offers.length);
  for(const peer of new Set(offers.map(offer=>offer.provider))){
    assert.deepEqual(addons.filter(line=>line.provider===peer).map(line=>line.totalPrice).sort(),
      offers.filter(offer=>offer.provider===peer).map(offer=>offer.total).sort());
  }
  assert.ok(addons.every(line=>line.state==='CONFIRMED'&&line.paymentState==='paid'&&line.voucher?.code));
  assert.equal(new Set(addons.map(line=>line.voucher.code)).size,offers.length);
  assert.deepEqual(addons.map(line=>line.itemId).sort(),offers.map((_,index)=>correlationId+'-L'+(index+1)));
  return {correlationId,reference,total};
}

export function assertE1Payment(basket,provider,bookingId,primary,offers){
  assert.equal(offers.length,4);
  return assertPayment(basket,provider,bookingId,primary,offers);
}

export async function observeScheduledRecovery({initial,read,state,beforeDeadline,expectedUnknownPeer,delay=wait}) {
  assert.equal(initial.status,'UNKNOWN');
  assert.equal(initial.order?.paymentState,'paid');
  assert.equal(initial.addons.length,2);
  const unresolved=initial.addons.find(line=>line.state==='CONFIRM_UNKNOWN');
  const confirmed=initial.addons.find(line=>line.state==='CONFIRMED');
  const voucherCode=line=>line.voucher?.code??line.voucherCode;
  assert.ok(unresolved?.errorCode==='OUTCOME_UNKNOWN'&&confirmed&&voucherCode(confirmed));
  assert.equal(unresolved.provider,expectedUnknownPeer);
  const hasHoldIds=initial.addons.every(line=>typeof line.holdId==='string'&&line.holdId.length>0);
  const identities=addons=>addons.map(line=>line.itemId??line.holdId).sort();
  const stable=identities(initial.addons);
  assert.ok(stable.every(id=>typeof id==='string')&&new Set(stable).size===2);
  assert.equal(initial.order.pendingAllocation,unresolved.totalPrice);
  const first=await state();
  assert.ok(Number.isSafeInteger(first.attempts)&&first.attempts>=0&&Number.isSafeInteger(first.deadlineMs));
  while(beforeDeadline(first.deadlineMs)){
    const view=await read();
    const recovery=await state();
    assert.ok(Number.isSafeInteger(recovery.attempts)&&recovery.attempts>=first.attempts);
    assert.equal(recovery.deadlineMs,first.deadlineMs);
    if(view.status==='CONFIRMED'&&recovery.state==='done'&&recovery.attempts>0){
      assert.equal(view.order.paymentReference,initial.order.paymentReference);
      assert.equal(view.order.allocatedTotal,view.order.totalPrice);
      assert.equal(view.order.pendingAllocation,0);
      const confirmedLine=view.addons.find(line=>(line.itemId??line.holdId)===(confirmed.itemId??confirmed.holdId));
      assert.equal(voucherCode(confirmedLine??{}),voucherCode(confirmed));
      assert.deepEqual(identities(view.addons),stable);
      if(hasHoldIds)assert.deepEqual(view.addons.map(line=>line.holdId).sort(),initial.addons.map(line=>line.holdId).sort());
      return {view,attempts:recovery.attempts};
    }
    assert.notEqual(recovery.state,'manual_required');
    await delay(3000);
  }
  assert.fail('Scheduled recovery not witnessed inside the safe cleanup deadline');
}

export async function observeWisataRecovery(initial,read,state,beforeDeadline,delay=wait){
  assert.equal(initial.status,'UNKNOWN');
  assert.equal(initial.order?.paymentState,'paid');
  assert.equal(initial.addons.length,2);
  const unresolved=initial.addons.find(line=>line.state==='CONFIRM_UNKNOWN');
  const confirmed=initial.addons.find(line=>line.state==='CONFIRMED');
  assert.ok(unresolved?.errorCode==='OUTCOME_UNKNOWN'&&confirmed?.voucher?.code);
  assert.ok(initial.addons.every(line=>line.provider==='hotel'&&typeof line.holdId==='string'&&line.holdId.length>0));
  assert.equal(new Set(initial.addons.map(line=>line.holdId)).size,2);
  assert.equal(initial.order.pendingAllocation,unresolved.totalPrice);
  const first=await state();
  assert.ok(Number.isSafeInteger(first.attempts)&&first.attempts>=0&&Number.isSafeInteger(first.deadlineMs));
  while(beforeDeadline(first.deadlineMs)){
    const view=await read();
    const recovery=await state();
    if(view.status==='CONFIRMED'&&recovery.state==='done'&&recovery.attempts>0){
      assert.equal(view.order.paymentReference,initial.order.paymentReference);
      assert.equal(view.addons.find(line=>line.itemId===confirmed.itemId)?.voucher?.code,confirmed.voucher.code);
      assert.deepEqual(view.addons.map(line=>line.holdId).sort(),initial.addons.map(line=>line.holdId).sort());
      return {view,attempts:recovery.attempts};
    }
    assert.notEqual(recovery.state,'manual_required');
    await delay(3000);
  }
  assert.fail('Scheduled recovery not witnessed inside the safe cleanup deadline');
}

function assertCancellation(basket,primary,paid){
  assert.equal(basket.status,'CANCELLED');
  const expected=primary+paid.addons.reduce((sum,line)=>sum+(line.provider==='transport'?Math.floor(line.totalPrice*90/100):line.totalPrice),0);
  assert.equal(basket.order.refundedTotal,expected);
  assert.equal(basket.order.settlementReversedTotal,expected);
  assert.equal(basket.order.primaryCancellation?.refundAmount,primary);
  assert.equal(basket.order.pendingAllocation,0);
  for(const line of basket.addons){
    const original=paid.addons.find(item=>item.itemId===line.itemId);
    assert.ok(original);
    assert.equal(line.state,'CANCELLED');
    assert.equal(line.voucher,null);
    const refund=line.provider==='transport'?Math.floor(original.totalPrice*90/100):original.totalPrice;
    assert.equal(line.refund?.amount??line.refundAmount,refund);
  }
  return expected;
}

export function client(host,end){
  return async (path,{method='GET',status=200,body,headers={}}={})=>{
    const url=new URL('/api/v1'+path,host);
    assert.equal(url.origin,host);
    assert.ok(Date.now()<end,'Transaction window expired');
    const r=await fetch(url,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),
      headers:{Accept:'application/json',Origin:host,...headers,...(body?{'Content-Type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    if(r.status!==status){
      const body=await r.json().catch(()=>null);
      const apiCode=typeof body?.code==='string'&&/^[A-Z][A-Z_]{1,63}$/.test(body.code)?body.code:undefined;
      throw Object.assign(new Error('Unexpected staging status '+r.status),{httpStatus:r.status,apiCode});
    }
    return r.json();
  };
}

async function checkout({send,path,payload,read,cancel,assertHeld,primary,quotes,provider,id,evidence,beforePayment,settle=async view=>view}){
  await beforePayment(id);
  const paid=await settle(await send(path,payload),()=>send(path,payload));
  const proof=assertPayment(paid,provider,id,primary,quotes);
  await assertHeld();
  const replay=await send(path,payload);
  assert.deepEqual(assertPayment(replay,provider,id,primary,quotes),proof);
  // Owner GET adds a current action hint that the checkout POST does not carry.
  // Replay must preserve every durable field, including the voucher.
  const durable=rows=>rows.map(({cancelEligible,...line})=>line);
  assert.deepEqual(durable(replay.addons),durable(paid.addons));
  await assertHeld();
  const cancelled=await cancel();
  const refund=assertCancellation(cancelled,primary,paid);
  assert.equal(assertCancellation(await cancel(),primary,paid),refund);
  assert.equal(assertCancellation(await read(),primary,paid),refund);
  Object.assign(evidence,proof,{refund});
}

export async function runStay({stay,wisata,date,nextDate,identity,evidence,beforePayment=()=>{},recovery}){
  const end=addDay(nextDate,1);
  const owner={ 'X-Booking-Email':identity.email };
  const stockRoom=async()=>select(await stay('/rooms?checkIn='+date+'&checkOut='+end),[rooms[0]],'roomId','totalPrice')[0];
  const rent=async()=>(await stay('/interop/rental/offers?checkIn='+date+'&checkOut='+end+'&type=motor&withDriver=false')).vehicles;
  const quota=async day=>(await wisata('/destinations/66/availability?date='+day+'&qty=1')).remaining;
  const room=await stockRoom(),rental=recovery?[]:select(await rent(),vehicles,'id','unitsAvailable');
  assert.equal(room.hotelId,'H08');
  assert.ok(positive(room.unitsAvailable));
  const dates=[date,nextDate];
  const tickets=[];
  for(const day of dates){
    assert.equal(await quota(day),1);
    const {offer}=await stay('/interop/origin/wisata-offer?destinationId=66&date='+day+'&qty=1');
    assert.ok(offer?.resourceId==='66'&&offer.provider==='wisata'&&offer.startDate===day&&offer.endDate===day&&offer.quantity===1&&positive(offer.expectedTotalPrice));
    tickets.push(offer);
  }
  async function stock(delta){
    assert.equal((await stockRoom()).unitsAvailable,room.unitsAvailable-delta);
    const current=rental.length?await rent():[];
    for(const item of rental)assert.equal(current.find(row=>row.id===item.id)?.unitsAvailable??0,item.unitsAvailable-delta);
    for(const day of dates)assert.equal(await quota(day),1-delta);
  }
  const booked=await stay('/hotel-bookings',{method:'POST',status:201,headers:{'Idempotency-Key':identity.name},body:{
    hotelId:'H08',roomId:room.roomId,guestName:identity.name,guestEmail:identity.email,guestPhone:'080000000000',
    guests:1,checkIn:date,checkOut:end,lookupMode:'email',paymentMethod:'qris',notes:identity.name,
  }});
  const id=booked.bookingId;
  assert.match(id,/^HB-[A-F0-9]{16}$/);
  evidence.bookingId=id;
  const root='/hotel-bookings/'+id,path=root+'/origin-checkout';
  const own=async()=>{
    const record=await stay(root,{headers:owner});
    assert.equal(record.guestEmail,identity.email);
    assert.equal(record.guestName,identity.name);
    assert.equal(record.roomId,room.roomId);
    assert.equal(record.hotelId,'H08');
    assert.equal(record.checkIn,date);
    assert.equal(record.checkOut,end);
    return record;
  };
  const read=()=>stay(path,{headers:owner});
  const send=(p,body)=>stay(p,{method:'POST',body,headers:owner});
  const cancel=()=>send(root+'/origin-cancel-all',{consent:true,cancelAll:true});
  try{
    const record=await own();
    assert.equal(record.payment.status,'unpaid');
    assert.equal(record.totalPrice,room.totalPrice);
    if(recovery)await recovery.scopeFault(id);
    const addons=[...rental.map(item=>{
      assert.ok(item.startDate===date&&item.endDate===end&&positive(item.totalPrice)&&item.simulation===true);
      return {provider:'transport',offerId:item.offerId,resourceId:item.id,startDate:date,endDate:end,quantity:1,expectedTotalPrice:item.totalPrice};
    }),...tickets];
    const exercise=()=>checkout({send,path,payload:{method:'qris',consent:true,addons},read,cancel,assertHeld:()=>stock(1),primary:room.totalPrice,
      quotes:addons.map(offer=>({provider:offer.provider,total:offer.expectedTotalPrice})),provider:'STY',id,evidence,beforePayment,
      ...(recovery?{settle:async (initial,replay)=>{
        assert.equal(initial.status,'UNKNOWN');
        const same=await replay();
        assert.ok(['UNKNOWN','CONFIRMED'].includes(same.status));
        assert.equal(same.order?.paymentReference,initial.order?.paymentReference);
        assert.deepEqual(same.addons.map(line=>line.itemId).sort(),initial.addons.map(line=>line.itemId).sort());
        const {view,attempts}=await recovery.observe(initial,read,id);
        evidence.scheduledRecoveryAttempts=attempts;
        return view;
      }}:{})});
    if(recovery?.withSchedule)await recovery.withSchedule(id,exercise);
    else await exercise();
  }finally{
    const record=await own();
    if(record.status!=='cancelled'){
      const basket=await read();
      if(record.payment.status==='unpaid'&&(!basket.order||basket.status==='REVIEW_REQUIRED'&&!basket.order.processing&&
        basket.addons.every(line=>['RELEASED','HOLD_FAILED'].includes(line.state)))){
        await stay(root,{method:'DELETE',body:{reason:'Synthetic E1 cleanup'},headers:owner});
      }else if(['CONFIRMED','CANCEL_PENDING'].includes(basket.status)){
        assert.equal((await cancel()).status,'CANCELLED');
      }else assert.fail('Owned Stay booking needs reconciliation');
    }
    assert.equal((await own()).status,'cancelled');
    await stock(0);
    evidence.restored=true;
  }
}

export async function runWisata({wisata,date,identity,evidence,beforePayment=()=>{},recovery}){
  const quota=async()=>(await wisata('/destinations/66/availability?date='+date+'&qty=1')).remaining;
  assert.equal(await quota(),1);
  const user=await wisata('/auth/register',{method:'POST',status:201,body:{name:identity.name,email:identity.email,password:randomBytes(32).toString('base64url')}});
  assert.ok(user.user?.email===identity.email&&user.user?.role==='user'&&typeof user.token==='string');
  const headers={Authorization:'Bearer '+user.token};
  const owned=async()=>{
    const rows=await wisata('/bookings',{headers});
    assert.ok(Array.isArray(rows)&&rows.length<=1);
    for(const row of rows){
      assert.ok(row.email===identity.email&&row.name===identity.name&&row.source==='web'&&
        row.destination_id===66&&row.visit_date===date&&row.qty===1&&/^WJ-[A-Z0-9]{8}$/.test(row.code));
    }
    return rows[0];
  };
  assert.equal(await owned(),undefined);
  let root;
  const read=()=>wisata(root+'/addons',{headers});
  const send=(path,body)=>wisata(path,{method:'POST',body,headers});
  const cancel=()=>send(root+'/basket/cancel',{consent:true,cancelAll:true});
  const offers=async provider=>(await wisata(root+'/addon-offers?provider='+provider,{headers})).offers;
  const picks=[];
  async function stock(delta){
    assert.equal(await quota(),1-delta);
    for(const provider of ['hotel','transport']){
      const rows=await offers(provider);
      for(const choice of picks.filter(p=>p.provider===provider)){
        assert.equal(rows.find(o=>o.resourceId===choice.resourceId)?.remaining??0,choice.remaining-delta);
      }
    }
  }
  try{
    const booked=await wisata('/bookings',{method:'POST',status:201,headers,body:{destination_id:66,visit_date:date,qty:1}});
    const record=await owned();
    assert.ok(record?.code===booked.code&&record.status==='PENDING'&&positive(record.total));
    evidence.bookingId=record.code;
    root='/bookings/'+record.code;
    const peers=recovery?[['hotel',rooms]]:[['hotel',rooms],['transport',vehicles]];
    for(const [provider,ids] of peers){
      const selected=select(await offers(provider),ids,'resourceId','remaining');
      assert.ok(selected.every(o=>o.provider===provider&&o.period?.startDate===date&&o.period?.endDate===addDay(date,1)&&positive(o.totalPrice)));
      picks.push(...selected);
    }
    await checkout({send,path:root+'/checkout',payload:{payment:{method:'qris'},consent:true,customer:{phone:'080000000000'},
      addons:picks.map(offer=>({provider:offer.provider,offerId:offer.offerId,expectedTotalPrice:offer.totalPrice}))},
      read,cancel,assertHeld:()=>stock(1),primary:record.total,quotes:picks.map(o=>({provider:o.provider,total:o.totalPrice})),
      provider:'WIS',id:record.code,evidence,beforePayment,
      ...(recovery?{settle:async (initial,replay)=>{
        assert.equal(initial.status,'UNKNOWN');
        const same=await replay();
        assert.ok(['UNKNOWN','CONFIRMED'].includes(same.status));
        assert.equal(same.order?.paymentReference,initial.order?.paymentReference);
        assert.deepEqual(same.addons.map(line=>line.holdId).sort(),initial.addons.map(line=>line.holdId).sort());
        const {view,attempts}=await recovery(initial,read,record.code);
        evidence.scheduledRecoveryAttempts=attempts;
        return view;
      }}:{})});
  }finally{
    const record=await owned();
    if(record){
      root='/bookings/'+record.code;
      const basket=await read();
      if(record.status==='PENDING'&&['NONE','REVIEW_REQUIRED'].includes(basket.status)&&(!basket.order||basket.order.paymentState==='unpaid')){
        await send(root+'/cancel');
      }else if(record.status==='PAID'&&['CONFIRMED','CANCEL_PENDING'].includes(basket.status)){
        assert.equal((await cancel()).status,'CANCELLED');
      }
      assert.ok(['EXPIRED','REFUNDED','CANCELLED'].includes((await owned())?.status),'Owned Wisata booking needs reconciliation');
      await stock(0);
      evidence.restored=true;
    }
  }
}

async function proveStagingIsolation(run,wisataRecovery){
  const account=process.env.CLOUDFLARE_ACCOUNT_ID;
  const cloudflare=process.env.CLOUDFLARE_API_TOKEN;
  const vercel=process.env.VERCEL_STAGING_TOKEN;
  assert.match(account??'',/^[a-f0-9]{32}$/);
  assert.ok(cloudflare&&vercel);
  async function get(url,token){
    const response=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
    assert.equal(response.status,200);
    return response.json();
  }
  const eventFlags=['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED'];
  const names=['jogjastay-interop-02','jogjatrans-interop-02'];
  for(const name of names){
    const root='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+name;
    const [schedules,deployed]=await Promise.all([
      get(root+'/schedules',cloudflare),get(root+'/deployments',cloudflare),
    ]);
    assert.ok(schedules.success&&deployed.success);
    assert.deepEqual(Array.isArray(schedules.result)?schedules.result:schedules.result.schedules,[]);
    const latest=[...(deployed.result.deployments??deployed.result)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0];
    assert.equal(latest.versions.length,1);
    assert.equal(latest.versions[0].percentage,100);
    const id=latest.versions[0].version_id;
    const expected=process.env[name===names[0]?'PM030_TRANSACTION_STAY_VERSION':'PM030_TRANSACTION_TRANS_VERSION'];
    assert.match(expected??'',/^[a-f0-9-]{36}$/);
    assert.equal(id,expected);
    const version=await get(root+'/versions/'+id,cloudflare);
    assert.ok(version.success&&version.result.id===id&&Array.isArray(version.result.resources?.bindings));
    const variables=Object.fromEntries(version.result.resources.bindings.filter(b=>b.type==='plain_text').map(b=>[b.name,b.text]));
    assert.equal(variables.BOOKING_EVENT_SCOPE,'staging');
    for(const flag of eventFlags)assert.equal(variables[flag],'false');
    const sha=name===names[0]?'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a':'fb5fb5aceec586a171aba58b93593d859d28d231';
    assert.equal(version.result.annotations?.['workers/message'],'PM030 acceptance staging '+sha+' '+run);
  }
  const host=new URL(hosts.wisata).hostname;
  const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp';
  const team='team_g40r9bEhsqcHxL9YzC0pyesl';
  const [alias,settings]=await Promise.all([
    get('https://api.vercel.com/v13/deployments/'+host+'?teamId='+team,vercel),
    get('https://api.vercel.com/v10/projects/'+project+'/env?decrypt=false&teamId='+team,vercel),
  ]);
  assert.equal(alias.projectId,project);
  assert.equal(alias.readyState,'READY');
  assert.equal(alias.meta?.githubCommitSha,'50442e84425a71079462715dd6e714895264b90f');
  assert.equal(alias.meta?.pm030Scope,'isolated-staging-acceptance');
  assert.equal(alias.meta?.pm030Run,run);
  assert.equal(alias.id??alias.uid,process.env.PM030_TRANSACTION_WISATA_DEPLOYMENT);
  for(const [key,value] of Object.entries(Object.fromEntries([
    ...eventFlags.map(flag=>[flag,'false']),['WISATA_STAGING_ONLY','true'],['BOOKING_EVENT_SCOPE','staging'],['BASKET_RECOVERY_ENABLED',wisataRecovery?'true':'false'],
    ...(wisataRecovery?[['WISATA_STAGING_E46_ENABLED','true'],['WISATA_STAGING_E46_RUN_TAG',run]]:[]),
  ]))){
    const entries=settings.envs.filter(row=>row.key===key&&row.target.includes('production'));
    assert.equal(entries.length,1);
    assert.equal(entries[0].type,'plain');
    assert.equal(entries[0].value,value);
  }
}

async function main(){
  const [provider,admissionPath,date,option]=process.argv.slice(2);
  const scenario=provider==='WIS'&&option==='--e6'?'E6':'E1';
  const nextDate=provider==='STY'?option:undefined;
  const approval=process.env.PM030_TRANSACTION_APPROVED;
  const start=Date.parse(process.env.PM030_TRANSACTION_START_UTC??'');
  const end=Date.parse(process.env.PM030_TRANSACTION_END_UTC??'');
  const run=process.env.GITHUB_RUN_ID;
  const report={scenario,provider,result:'NOT_STARTED',restored:false};
  try{
    assert.ok(['STY','WIS'].includes(provider)&&/^\d{1,20}$/.test(run??''));
    assert.equal(approval,'true');
    assert.ok(start<=Date.now()&&end-Date.now()>=15*60000&&end-start<=7200000);
    const plan=JSON.parse(readFileSync(admissionPath,'utf8'));
    assert.ok(plan.cases.some(c=>c.origin===provider&&c.scenario===scenario)&&plan.isolatedDestination===66);
    assert.deepEqual(plan.rooms,rooms);
    assert.deepEqual(plan.fixtureReview.transport.primary,vehicles);
    assert.ok(plan.dates.includes(date)&&Date.parse(date)>=Date.now()+4*86400000);
    if(provider==='STY')assert.ok(plan.dates.includes(nextDate)&&nextDate>date);
    const e6=scenario==='E6';
    if(e6)assert.ok(process.env.TURSO_STAGING_AUTH_TOKEN,'Protected read-only staging journal credential required');
    await proveStagingIsolation(run,e6);
    const stay=client(hosts.hotel,end),wisata=client(hosts.wisata,end);
    const dest=await wisata('/destinations/66');
    assert.ok(Number(dest.id)===66&&dest.description==='Isolated PM030 batch fixture'&&dest.daily_quota===1);
    const ready=await wisata('/readiness');
    assert.ok(ready.ready&&ready.durableStorage&&ready.simulation);
    const name='PM030-'+provider+'-'+scenario+'-'+run+(e6?'':'-'+randomBytes(4).toString('hex'));
    const context={stay,wisata,date,nextDate,identity:{name,email:name.toLowerCase()+'@example.test'},evidence:report,
      beforePayment:async id=>{
        if(e6)await verifyWisataRecoveryQueue(id,{beforeCheckout:true,retentionDeadline:end});
        assert.ok(end-Date.now()>=(e6?15:10)*60000,'Insufficient time for recovery and cancellation');
      },
      ...(e6?{recovery:(initial,read,id)=>observeWisataRecovery(initial,read,()=>verifyWisataRecoveryQueue(id),
        deadline=>Date.now()<Math.min(deadline,end-5*60000))}:{})};
    report.result='STARTED';
    await (provider==='STY'?runStay(context):runWisata(context));
    assert.equal(report.restored,true);
    report.result='PASS_'+scenario+'_HTTP_FLOW';
  }catch{
    report.result=report.result==='NOT_STARTED'?'PRECONDITION_FAILED':'FAIL_'+scenario+'_HTTP_FLOW';
    process.exitCode=1;
  }finally{
    writeFileSync('pm030-'+(provider==='WIS'?'wis':'sty')+'-'+scenario.toLowerCase()+'.json',JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
