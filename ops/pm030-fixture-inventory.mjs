// Staging fixture discovery only. Public catalogue GETs; no booking or payment.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const S='https://jogjastay-interop-02.jogjawisata.workers.dev',T='https://jogjatrans-interop-02.jogjawisata.workers.dev',W='https://jogjawisata-interop-staging.vercel.app';
const evidence={scope:'candidate fixture inventory; not reserved and not acceptance',time:new Date().toISOString(),dates:[],checks:[]};
async function get(origin,path){
 const r=await fetch(origin+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(35000),headers:{Accept:'application/json'}});
 assert.equal(r.status,200,'HTTP '+r.status);
 return r.json();
}
async function retry(fn){let e;for(let i=0;i<3;i++){try{return await fn();}catch(x){e=x;if(i<2)await new Promise(r=>setTimeout(r,35000));}}throw e;}
const iso=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
function row(id,remaining,totalPrice){assert.ok((typeof id==='string'||Number.isInteger(id))&&Number.isSafeInteger(remaining)&&Number.isSafeInteger(totalPrice));return {resourceId:String(id),remaining,totalPrice};}
try{
 const ready=await retry(()=>get(W,'/api/v1/readiness'));assert.ok(ready.ready&&ready.durableStorage&&ready.simulation);
 const catalog=await retry(()=>get(W,'/api/v1/destinations'));assert.ok(Array.isArray(catalog)&&catalog.length>0);
 const destinations=catalog.filter(x=>Number(x.price)>0&&Number.isSafeInteger(Number(x.id))).slice(0,12);
 assert.ok(destinations.length>=2,'No paid destinations for fixture shortlist');
 for(const offset of [20,22,24,26]){
  const start=iso(offset),end=iso(offset+1);
  const [hotel,transport]=await Promise.all([retry(()=>get(S,'/api/v1/rooms?city=Sleman&checkIn='+start+'&checkOut='+end)),retry(()=>get(T,'/api/v1/rentals/vehicles?startDate='+start+'&endDate='+end+'&type=mobil&withDriver=false'))]);
  assert.ok(Array.isArray(hotel)&&Array.isArray(transport.vehicles)&&transport.simulation===true);
  const hotels=hotel.filter(x=>x.unitsAvailable>0&&Number.isSafeInteger(x.totalPrice)&&x.totalPrice>0).slice(0,5).map(x=>({...row(x.roomId,x.unitsAvailable,x.totalPrice),hotelId:x.hotelId}));
  const rentals=transport.vehicles.filter(x=>x.unitsAvailable>0&&x.totalPrice>0).sort((a,b)=>a.unitsAvailable-b.unitsAvailable).slice(0,5).map(x=>row(x.vehicleId??x.id,x.unitsAvailable,x.totalPrice));
  const wisata=[];
  for(const d of destinations.slice(0,5)){
   const a=await retry(()=>get(W,'/api/v1/destinations/'+Number(d.id)+'/availability?date='+start+'&qty=1&tier=base'));
   assert.equal(a.date,start);assert.equal(a.currency,'IDR');
   if(a.available&&a.total>0)wisata.push(row(a.destination_id,a.remaining,a.total));
  }
  assert.ok(hotels.length>=2&&rentals.length>=2&&wisata.length>=2,'Insufficient candidate resources on '+start);
  const data={start,end,hotels,rentals,wisata};
  evidence.dates.push(data);console.log(JSON.stringify(data));
 }
 const policy=await get(S,'/api/v1/policy');
 evidence.checks.push({label:'Stay policy endpoint',status:200,configured:!!policy.cancellation});
 evidence.checks.push({label:'Transport cancellation policy',status:'not verified; do not infer from fixture'});
 evidence.checks.push({label:'Inventory is a public shortlist only',status:'requires fresh availability check and isolated staging approval before mutation'});
}finally{
 writeFileSync('pm030-staging-fixtures.json',JSON.stringify(evidence,null,2)+'\n');
}
