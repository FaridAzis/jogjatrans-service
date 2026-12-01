// Exact isolated staging origins. Two synthetic Stay primary bookings only.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const S='https://jogjastay-interop-02.jogjawisata.workers.dev',W='https://jogjawisata-interop-staging.vercel.app';
const run=process.env.RUN_ID;assert.match(run??'',/^\d+$/);
const email='pm030-sty-e35-'+run+'@example.test',name='PM030-STY-E35-'+run;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const e={scope:'STY actual HTTPS E3/E5 with Wisata only; no Trans payment',checks:[],cases:[],cleaned:false,result:'PENDING',createAttempts:0};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label)};
const known=[];
async function call(base,path,method='GET',body,owner=false){
 assert.ok(base===S||base===W);
 assert.ok(base===S?/^\/(?:rooms\?checkIn=\d{4}-\d{2}-\d{2}&checkOut=\d{4}-\d{2}-\d{2}|interop\/origin\/wisata-offer\?destinationId=66&date=\d{4}-\d{2}-\d{2}&qty=1|hotel-bookings(?:\/HB-[A-F0-9]{16}(?:\/origin-checkout|\/origin-cancel-all)?)?)$/.test(path):method==='GET'&&/^\/(?:readiness|destinations\/66(?:\/availability\?date=\d{4}-\d{2}-\d{2}&qty=1)?)$/.test(path));
 const r=await fetch(base+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:{Accept:'application/json',Origin:base,...(owner?{'X-Booking-Email':encodeURIComponent(email)}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{}return {status:r.status,data};
}
async function room(a,z){const r=await call(S,'/rooms?checkIn='+a+'&checkOut='+z);assert.equal(r.status,200);const x=r.data.find(x=>x.hotelId==='H08'&&x.roomId==='R0801');assert.ok(x&&Number.isSafeInteger(x.unitsAvailable)&&Number.isSafeInteger(x.totalPrice));return x}
async function quota(date){const r=await call(W,'/destinations/66/availability?date='+date+'&qty=1');assert.equal(r.status,200);return r.data.remaining}
async function get(x,path=''){const r=await call(S,x.path+path,'GET',undefined,true);assert.equal(r.status,200);return r.data}
async function prepare(label,offset){
 const a=day(offset),z=day(offset+1),r=await room(a,z),q=await quota(a);assert.ok(r.unitsAvailable>=1&&r.totalPrice>0);assert.equal(q,1);
 const offered=await call(S,'/interop/origin/wisata-offer?destinationId=66&date='+a+'&qty=1');
 const o=offered.data?.offer;assert.ok(offered.status===200&&o?.provider==='wisata'&&o.resourceId==='66'&&o.startDate===a&&o.endDate===a&&o.quantity===1&&Number.isSafeInteger(o.expectedTotalPrice)&&o.expectedTotalPrice>0,'actual scoped offer unavailable');
 e.createAttempts++;
 const b=await call(S,'/hotel-bookings','POST',{hotelId:'H08',roomId:'R0801',guestName:name,guestEmail:email,guestPhone:'080000000000',guests:1,checkIn:a,checkOut:z,lookupMode:'email',paymentMethod:'qris',notes:name});
 assert.equal(b.status,201);assert.match(b.data?.bookingId,/^HB-[A-F0-9]{16}$/);
 const x={label,id:b.data.bookingId,path:'/hotel-bookings/'+b.data.bookingId,a,z,stock:r.unitsAvailable,quota:q,roomTotal:r.totalPrice,addonTotal:o.expectedTotalPrice,payload:{method:'qris',consent:true,addons:[o]}};
 known.push(x);e.cases.push({label,id:x.id,date:a,roomTotal:x.roomTotal,addonTotal:x.addonTotal,stockBefore:x.stock});
 const own=await get(x);assert.equal(own.guestEmail,email);assert.equal(own.guestName,name);assert.equal(own.source,'website');assert.equal(own.roomId,'R0801');assert.equal(own.payment.status,'unpaid');assert.equal(b.data.totalPrice,x.roomTotal);
 assert.equal((await room(a,z)).unitsAvailable,x.stock-1);
 return x;
}
async function restored(x){assert.equal((await room(x.a,x.z)).unitsAvailable,x.stock);assert.equal(await quota(x.a),x.quota);assert.equal((await get(x)).status,'cancelled')}
async function cancel(x){
 const primary=await get(x),b=await get(x,'/origin-checkout');
 if(primary.status==='cancelled')return;
 assert.equal(primary.guestEmail,email);assert.equal(primary.guestName,name);
 if(primary.payment.status==='unpaid'&&(!b.order||b.status==='REVIEW_REQUIRED'&&b.order.paymentState==='unpaid'&&!b.order.processing&&b.addons.every(i=>['RELEASED','HOLD_FAILED'].includes(i.state)))){
  const r=await call(S,x.path,'DELETE',{reason:'Synthetic staging price decline'},true);assert.equal(r.status,200);assert.equal(r.data?.refund?.amount,0);
 }else if(primary.payment.status==='paid'&&b.status==='CONFIRMED'){
  const r=await call(S,x.path+'/origin-cancel-all','POST',{consent:true,cancelAll:true},true);assert.equal(r.status,200);assert.equal(r.data?.status,'CANCELLED');
 }else throw Error('Uncertain owned booking requires reconciliation, keep recovery available');
}
try{
 const rd=await call(W,'/readiness');check('isolated durable Wisata readiness',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const d=await call(W,'/destinations/66');check('exact synthetic attraction',d.status===200&&Number(d.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(d.data?.name??'')&&d.data.description==='Isolated PM030 batch fixture'&&d.data.daily_quota===1);
 const x=await prepare('E3',45);
 const wrong={...x.payload,addons:[{...x.payload.addons[0],expectedTotalPrice:x.addonTotal+1}]};
 const z=await call(S,x.path+'/origin-checkout','POST',wrong,true);const l=z.data?.addons?.[0];
 check('E3 stale price +1, no payment and released hold',z.status===200&&z.data?.status==='REVIEW_REQUIRED'&&z.data.order?.paymentState==='unpaid'&&z.data.order.allocatedTotal===0&&l?.state==='RELEASED'&&l.errorCode==='OFFER_CHANGED'&&l.observedTotalPrice===x.addonTotal);
 const replay=await call(S,x.path+'/origin-checkout','POST',wrong,true);
 check('E3 immutable replay',replay.status===200&&JSON.stringify(replay.data)===JSON.stringify(z.data));
 const review=await call(S,x.path+'/origin-checkout','POST',{...x.payload,retryFrom:z.data.order.reviewToken,reviewConsent:false},true);
 check('E3 explicit revised consent required',typeof z.data.order.reviewToken==='string'&&review.status===400&&review.data?.code==='REVIEW_CONSENT_REQUIRED');
 await cancel(x);await restored(x);check('E3 owner declines and both inventories restored',true);
 assert.equal(day(0),new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date()));
 const y=await prepare('E5',2),p=await call(S,y.path+'/origin-checkout','POST',y.payload,true),b=p.data;
 check('E5 one simulated payment exact allocation and Wisata voucher',p.status===200&&b?.status==='CONFIRMED'&&b.order?.paymentState==='paid'&&b.order.totalPrice===y.roomTotal+y.addonTotal&&b.order.allocatedTotal===b.order.totalPrice&&b.order.pendingAllocation===0&&b.addons?.length===1&&b.addons[0].paymentState==='paid'&&!!b.addons[0].voucher?.code);
 assert.equal(await quota(y.a),0);assert.equal((await room(y.a,y.z)).unitsAvailable,y.stock-1);
 const body={consent:true,cancelAll:true},f=await call(S,y.path+'/origin-cancel-all','POST',body,true),v=f.data;
 const expected=Math.round(y.roomTotal/2)+Math.floor(y.addonTotal/2);
 check('E5 exact published partial policies and reversal',f.status===200&&v?.status==='CANCELLED'&&v.order?.canonical?.paymentState==='partially_refunded'&&v.order.refundedTotal===expected&&v.order.settlementReversedTotal===expected&&v.order.pendingAllocation===0&&v.addons?.[0]?.refund?.amount===Math.floor(y.addonTotal/2)&&v.addons[0].voucher===null);
 const again=await call(S,y.path+'/origin-cancel-all','POST',body,true);
 check('E5 cancellation replay and owner GET',again.status===200&&JSON.stringify(again.data)===JSON.stringify(v)&&JSON.stringify(await get(y,'/origin-checkout'))===JSON.stringify(v));
 e.cases[1].expectedRefund=expected;e.cases[1].roomRefund=Math.round(y.roomTotal/2);e.cases[1].addonRefund=Math.floor(y.addonTotal/2);
 await restored(y);check('E5 both inventories restored',true);
 e.result='PASS_API_ONLY';
}finally{
 try{for(const x of known){await cancel(x);await restored(x)}e.cleaned=e.createAttempts===known.length;}
 finally{writeFileSync('pm030-stay-e35.json',JSON.stringify(e,null,2));console.log(JSON.stringify(e));}
}
