// Real isolated Wisata origin, hotel-only E3 / E5 API evidence. No Trans payment or policy.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const W='https://jogjawisata-interop-staging.vercel.app';
const run=process.env.RUN_ID;assert.match(run??'',/^\d+$/);
const tag='PM030-WIS-E35-'+run+'-'+randomBytes(6).toString('hex'), email=tag.toLowerCase()+'@example.test',password=randomBytes(36).toString('base64url');
const fixture=66;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const e={scope:'WIS E3/E5 actual HTTPS hotel-only API evidence; browser and two-recipient event evidence separate',checks:[],cases:[],cleaned:false,result:'PENDING'};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label)};
let token;const known=new Map();
async function call(path,method='GET',body,auth=token){
 assert.ok(/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?|auth\/register|bookings(?:\/WJ-[A-Z0-9]{8}(?:\/addons|\/addon-offers\?provider=hotel|\/checkout|\/cancel|\/basket\/cancel)?)?)$/.test(path),'outside approved route');
 const r=await fetch(W+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function owned(){
 const r=await call('/bookings');assert.equal(r.status,200);assert.ok(Array.isArray(r.data)&&r.data.length<=2);
 for(const b of r.data)assert.ok(b.email===email&&b.name===tag&&Number(b.destination_id)===fixture&&b.qty===1&&b.source==='web'&&/^WJ-[A-Z0-9]{8}$/.test(b.code));
 return r.data;
}
async function avail(date){const r=await call('/destinations/66/availability?date='+date+'&qty=1');assert.equal(r.status,200);return r.data.remaining}
async function offers(code){const r=await call('/bookings/'+code+'/addon-offers?provider=hotel');assert.equal(r.status,200);assert.equal(r.data?.provider,'hotel');assert.ok(r.data.available&&Array.isArray(r.data.offers));return r.data.offers}
async function basket(code){const r=await call('/bookings/'+code+'/addons');assert.equal(r.status,200);return r.data}
async function prepare(label,date){
 const before=await avail(date);assert.equal(before,1);
 const r=await call('/bookings','POST',{destination_id:fixture,visit_date:date,qty:1});
 assert.equal(r.status,201);const code=r.data.code;assert.match(code,/^WJ-[A-Z0-9]{8}$/);
 const b=(await owned()).find(x=>x.code===code);assert.ok(b&&b.status==='PENDING'&&b.visit_date===date&&b.total>0);
 const o=(await offers(code)).find(x=>x.provider==='hotel'&&x.locationVerified&&Number.isSafeInteger(x.remaining)&&x.remaining>=1&&Number.isSafeInteger(x.totalPrice)&&x.totalPrice>0&&x.totalPrice<1000000000);
 assert.ok(o,'No real hotel offer');known.set(code,{date,o,before});
 const item={label,code,resourceId:o.resourceId,date,primaryTotal:b.total,hotelTotal:o.totalPrice,stockBefore:o.remaining};e.cases.push(item);
 const payload={payment:{method:'qris'},consent:true,customer:{phone:'080000000000'},addons:[{provider:'hotel',offerId:o.offerId,expectedTotalPrice:o.totalPrice}]};
 return {code,o,b,payload,item};
}
async function verifyRestored(code){
 const k=known.get(code);assert.ok(k);
 const fresh=(await offers(code)).find(x=>x.resourceId===k.o.resourceId);assert.equal(fresh?.remaining,k.o.remaining);
 assert.equal(await avail(k.date),k.before);
}
try{
 const rd=await call('/readiness');check('durable simulated staging ready',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const dest=await call('/destinations/66');check('exact synthetic destination 66',dest.status===200&&Number(dest.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(dest.data?.name??'')&&dest.data?.description==='Isolated PM030 batch fixture'&&dest.data?.daily_quota===1);
 const u=await call('/auth/register','POST',{name:tag,email,password},null);assert.equal(u.status,201);token=u.data?.token;assert.ok(typeof token==='string'&&u.data.user?.email===email&&u.data.user?.role==='user');assert.equal((await owned()).length,0);
 const x=await prepare('E3',day(45)),p='/bookings/'+x.code;
 x.payload.addons[0].expectedTotalPrice=x.o.totalPrice+1;
 const changed=await call(p+'/checkout','POST',x.payload),d=changed.data;
 const l=d?.addons?.[0];
 check('E3 actual +1 rupiah stale price requires review and no payment',changed.status===409&&d?.status==='REVIEW_REQUIRED'&&d?.order?.paymentState==='unpaid'&&d.order.allocatedTotal===0&&l?.state==='RELEASED'&&l.errorCode==='OFFER_CHANGED'&&l.observedTotalPrice===x.o.totalPrice&&l.totalPrice===x.o.totalPrice+1);
 assert.match(l.holdId,/^LH-[a-f0-9-]+$/);x.item.holdId=l.holdId;
 const replay=await call(p+'/checkout','POST',x.payload);
 check('E3 replay no duplicate payment or hold',replay.status===409&&JSON.stringify(replay.data?.addons)===JSON.stringify(d.addons)&&replay.data?.order?.paymentState==='unpaid');
 const cancelled=await call(p+'/cancel','POST');assert.equal(cancelled.status,200);
 await verifyRestored(x.code);check('E3 user declines and both inventories restored',true);
 // Known published provider policies: both Stay and Wisata 50% at 1–2 days.
 // Use +2 UTC days only if UTC/Jakarta dates agree; never assume a Trans rate.
 assert.equal(day(0),new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date()));
 const y=await prepare('E5',day(2)),q='/bookings/'+y.code;
 const paid=await call(q+'/checkout','POST',y.payload),b=paid.data;
 check('E5 actual paid origin with hotel voucher and exact allocation',paid.status===200&&b?.status==='CONFIRMED'&&b.order?.paymentState==='paid'&&b.order?.totalPrice===y.b.total+y.o.totalPrice&&b.order.allocatedTotal===b.order.totalPrice&&b.order.pendingAllocation===0&&b.addons?.length===1&&b.addons[0].paymentState==='paid'&&!!b.addons[0].voucher?.code);
 assert.match(b.addons[0].holdId,/^LH-[a-f0-9-]+$/);y.item.holdId=b.addons[0].holdId;
 const held=(await offers(y.code)).find(o=>o.resourceId===y.o.resourceId);assert.equal(held?.remaining??0,y.o.remaining-1);assert.equal(await avail(y.b.visit_date),0);
 const body={consent:true,cancelAll:true},cancel=await call(q+'/basket/cancel','POST',body),f=cancel.data;
 const expected=Math.floor(y.b.total/2)+Math.round(y.o.totalPrice/2);
 check('E5 both actual partial refund policies and reversal',cancel.status===200&&f?.status==='CANCELLED'&&f.order?.canonical?.paymentState==='partially_refunded'&&f.order.refundedTotal===expected&&f.order.settlementReversedTotal===expected&&f.order.pendingAllocation===0&&f.addons?.[0]?.paymentState==='partially_refunded'&&f.addons[0].refundAmount===Math.round(y.o.totalPrice/2)&&f.addons[0].voucher===null);
 const again=await call(q+'/basket/cancel','POST',body);
 check('E5 identical cancellation replay and GET evidence',again.status===200&&JSON.stringify(again.data?.order)===JSON.stringify(f.order)&&JSON.stringify((await basket(y.code)).addons)===JSON.stringify(f.addons));
 y.item.expectedRefund=expected;y.item.hotelRefund=Math.round(y.o.totalPrice/2);
 await verifyRestored(y.code);check('E5 both inventories restored',true);
 e.result='PASS_API_ONLY';
}finally{
 try{
  if(token){
   for(const b of await owned()){
    const proof=await basket(b.code);
    if(b.status==='PENDING'&&['NONE','REVIEW_REQUIRED'].includes(proof.status)&&(!proof.order||proof.order.paymentState==='unpaid')){
      const r=await call('/bookings/'+b.code+'/cancel','POST');assert.equal(r.status,200);
    }else if(b.status==='PAID'&&proof.status==='CONFIRMED'){
      const r=await call('/bookings/'+b.code+'/basket/cancel','POST',{consent:true,cancelAll:true});assert.equal(r.status,200);assert.equal(r.data?.status,'CANCELLED');
    }
   }
   const rows=await owned();assert.ok(rows.every(b=>['EXPIRED','REFUNDED'].includes(b.status)));
   for(const b of rows){if(known.has(b.code))await verifyRestored(b.code);else assert.equal(await avail(b.visit_date),1)}
   e.cleaned=true;
  }
 }finally{writeFileSync('pm030-wisata-e35.json',JSON.stringify(e,null,2));console.log(JSON.stringify(e));}
}
