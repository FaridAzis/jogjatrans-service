// Public catalog smoke only: no credentials, no booking operations, no PII.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const S='https://jogjastay-interop-02.jogjawisata.workers.dev';
const T='https://jogjatrans-interop-02.jogjawisata.workers.dev';
const W='https://jogjawisata-interop-staging.vercel.app';
const evidence={scope:'public catalog connectivity only; NOT transaction acceptance',timestamp:new Date().toISOString(),checks:[]};
async function get(origin,path){
 const r=await fetch(origin+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(35000),headers:{Accept:'application/json'}});
 assert.equal(r.status,200,'HTTP '+r.status);
 return r.json();
}
async function check(label,fn){
 const record={label,attempts:[]};
 for(let i=0;i<3;i++){
  try{const count=await fn();assert.ok(Number.isInteger(count)&&count>0,'Empty or invalid catalogue');record.attempts.push({pass:true,count});record.pass=true;break;}
  catch(e){record.attempts.push({pass:false,error:e.name==='AssertionError'?e.message:e.name});if(i<2)await new Promise(r=>setTimeout(r,35000));}
 }
 record.pass=record.pass===true;
 evidence.checks.push(record);
 console.log(JSON.stringify(record));
}
function count(rows){assert.ok(Array.isArray(rows),'Expected catalogue array');return rows.length;}
await check('Wisata readiness',async()=>{const b=await get(W,'/api/v1/readiness');assert.ok(b.ready&&b.durableStorage&&b.simulation);return 1;});
await check('Stay -> Trans',async()=>count((await get(S,'/api/v1/integrations/rentals?checkIn=2026-12-20&checkOut=2026-12-21&type=mobil&withDriver=false')).vehicles));
await check('Stay -> Wisata',async()=>{const hotels=await get(S,'/api/v1/hotels?city=Sleman');assert.ok(Array.isArray(hotels)&&hotels.length>0);const id=hotels[0].hotelId;assert.ok(typeof id==='string'&&id);return count((await get(S,'/api/v1/hotels/'+encodeURIComponent(id)+'/recommendations')).destinations);});
await check('Trans -> Stay',async()=>{const b=await get(T,'/api/v1/integrations/hotels?city=Sleman');assert.equal(b.live,true);return count(b.hotels);});
await check('Trans -> Wisata',async()=>{const b=await get(T,'/api/v1/integrations/wisata?region=Sleman');assert.equal(b.live,true);return count(b.destinations);});
await check('Wisata -> Stay',async()=>{const b=await get(W,'/api/v1/integrations/hotels?city=Sleman');assert.equal(b.source,'hotel');return count(b.data);});
await check('Wisata -> Trans',async()=>{const b=await get(W,'/api/v1/integrations/transport?startDate=2026-12-20&endDate=2026-12-21&type=mobil&withDriver=false');assert.equal(b.source,'transport');return count(b.data.vehicles);});
writeFileSync('pm030-live-catalog-evidence.json',JSON.stringify(evidence,null,2)+'\n');
if(evidence.checks.some(x=>!x.pass))process.exitCode=1;
