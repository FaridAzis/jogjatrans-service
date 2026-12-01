// Prepared next-phase helper, not automatically executed. Only run within
// approved coordinated staging window with canonical Worker feeds enabled,
// Wisata sync enabled, and all payment/add-on/recovery flags still closed.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const origin='https://jogjawisata-interop-staging.vercel.app';
const base=1000000000000;
const run=process.env.RUN_ID;
const expected={hotel:Number(process.env.STAY_CANONICAL_CURSOR),transport:Number(process.env.TRANS_CANONICAL_CURSOR)};
assert.match(run??'',/^\d+$/);
assert.ok(Object.values(expected).every(x=>Number.isSafeInteger(x)&&x>base));
const fixture=66,day='2027-01-15',tag='PM030-RECEIVER-'+run+'-'+randomBytes(8).toString('hex');
const name=tag,email=tag.toLowerCase()+'@example.test',password=randomBytes(36).toString('base64url');
const e={scope:'Wisata deployed on-demand receiver of both canonical Worker feeds; not cron or E1–E6',run,expected,checks:[],cleaned:false,result:'PENDING'};
const check=(label,ok)=>{e.checks.push({label,pass:!!ok});assert.ok(ok,label);};
let token,createAttempted=false;
async function call(path,method='GET',body,auth=token){
 assert.ok(method==='GET'&&/^\/(?:readiness|destinations\/66(?:\/availability\?date=2027-01-15&qty=1)?|bookings(?:\/WJ-[A-Z0-9]{8}(?:\/addon-revisions|\/addon-offers\?provider=(?:hotel|transport))?)?)$/.test(path)
 ||method==='POST'&&/^\/(?:auth\/(?:register|login)|bookings(?:\/WJ-[A-Z0-9]{8}\/cancel)?)$/.test(path),'Unapproved route');
 const r=await fetch(origin+'/api/v1'+path,{method,redirect:'error',signal:AbortSignal.timeout(75000),headers:{Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json();}catch{}return {status:r.status,data};
}
const avail=()=>call('/destinations/66/availability?date=2027-01-15&qty=1');
async function owned(){
 const r=await call('/bookings');assert.equal(r.status,200);assert.ok(Array.isArray(r.data));
 assert.ok(r.data.length<=1);
 for(const b of r.data)assert.ok(b.email===email&&b.name===name&&Number(b.destination_id)===fixture&&b.visit_date===day&&b.qty===1&&b.source==='web'&&!b.paid_at&&!b.basketLinked&&/^WJ-[A-Z0-9]{8}$/.test(b.code));
 return r.data;
}
try{
 const rd=await call('/readiness');check('durable simulated staging ready',rd.status===200&&rd.data?.ready&&rd.data?.durableStorage&&rd.data?.simulation);
 const dest=await call('/destinations/66');check('exact known isolated synthetic destination',dest.status===200&&Number(dest.data?.id)===66&&/^000 PM030 batch .* mixed$/.test(dest.data?.name??'')&&dest.data?.description==='Isolated PM030 batch fixture'&&dest.data?.daily_quota===1);
 check('synthetic inventory available',(await avail()).data?.remaining===1);
 const u=await call('/auth/register','POST',{name,email,password},null);assert.equal(u.status,201);token=u.data?.token;assert.ok(typeof token==='string'&&u.data?.user?.email===email&&u.data?.user?.role==='user');
 assert.equal((await owned()).length,0);
 createAttempted=true;
 // Never replay a booking write if its response is unknown: reconcile by
 // this isolated account in finally instead.
 const r=await call('/bookings','POST',{destination_id:fixture,visit_date:day,qty:1});
 assert.equal(r.status,201);const rows=await owned();assert.equal(rows.length,1);assert.equal(rows[0].code,r.data?.code);assert.equal(rows[0].status,'PENDING');
 const path='/bookings/'+rows[0].code;
 const initial=await call(path+'/addon-revisions');assert.equal(initial.status,200);
 e.initial=initial.data?.revisions;
 const start=Date.now();e.observationStart=new Date(start).toISOString();
 for(const peer of Object.keys(expected)){
  let ok=false;
  const deadline=Date.now()+6*60*1000;
  while(Date.now()<deadline){
   const p=await call(path+'/addon-offers?provider='+peer);
   assert.equal(p.status,200);assert.equal(p.data?.provider,peer);assert.equal(p.data?.available,false);assert.deepEqual(p.data?.offers,[]);
   const rev=await call(path+'/addon-revisions');
   assert.equal(rev.status,200);const state=rev.data?.sync?.[peer],cursor=rev.data?.revisions?.[peer];
   e[peer]={cursor,state};
   if(cursor>=expected[peer]&&state?.lastSuccessMs>=start&&['current','lagging'].includes(state.syncState)){ok=true;break;}
   if(state?.lastAttemptMs>=start&&state.syncState==='failed')break;
   await new Promise(r=>setTimeout(r,15000));
  }
  e.checks.push({label:peer+' deployed on-demand canonical pull reached exact source upper cursor',pass:ok});
 }
 check('no payment or basket persisted',(await owned()).every(b=>b.status==='PENDING'&&!b.paid_at&&!b.basketLinked));
 e.result=e.checks.every(x=>x.pass)?'PASS':'DIAGNOSED_FAILURE';
 assert.equal(e.result,'PASS','Inspect redacted diagnostic logs for each failed peer');
}finally{
 try{
  if(createAttempted&&token){
   for(const b of await owned()){
    if(b.status==='PENDING'){
     const r=await call('/bookings/'+b.code+'/cancel','POST');
     assert.ok(r.status===200||r.status===409);
    }
   }
   const terminal=await owned();
   assert.ok(terminal.every(b=>b.status==='EXPIRED'&&!b.paid_at&&!b.basketLinked));
   assert.equal((await avail()).data?.remaining,1);
   e.cleaned=true;
  }
 }finally{writeFileSync('pm030-wisata-receiver.json',JSON.stringify(e,null,2)+'\n');console.log(JSON.stringify(e));}
}
