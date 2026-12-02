// Public GET-only fixture verification: no secrets, no booking mutation, no deployment.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const origins={hotel:'https://jogjastay-interop-02.jogjawisata.workers.dev',transport:'https://jogjatrans-interop-02.jogjawisata.workers.dev',wisata:'https://jogjawisata-interop-staging.vercel.app'};
const evidence={scope:'Public staging inventory and anonymous auth boundary; not authenticated Trip acceptance',checkedAt:new Date().toISOString(),providers:{},windows:[],result:'PENDING'};
const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
async function get(kind,path,params){
 const u=new URL(path,origins[kind]);assert.equal(u.origin,origins[kind]);if(params)u.search=new URLSearchParams(params).toString();
 assert.ok(['/api/v1/health','/api/v1/readiness','/api/v1/interop/capabilities','/api/v1/rooms','/api/v1/rentals/vehicles','/api/v1/destinations/66/availability'].includes(u.pathname));
 let status,body;
 for(let attempt=0;attempt<4;attempt++){
  const r=await fetch(u,{method:'GET',redirect:'error',cache:'no-store',headers:{Accept:'application/json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(45000)});status=r.status;
  try{body=await r.json();}catch{body=null;}
  if(status!==503||kind!=='wisata'||attempt===3)break;
  await new Promise(r=>setTimeout(r,35000));
 }
 return {status,body};
}
const safe=(v)=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(v)?v:null;
try{
 for(const kind of Object.keys(origins)){
  const health=await get(kind,kind==='wisata'?'/api/v1/readiness':'/api/v1/health');const auth=await get(kind,'/api/v1/interop/capabilities');
  evidence.providers[kind]={healthHttp:health.status,anonymousCapabilitiesHttp:auth.status,anonymousCode:safe(auth.body?.code)};
  assert.equal(health.status,200,kind+' health');assert.equal(auth.status,401,kind+' anonymous auth');
  if(kind==='wisata'){assert.equal(health.body?.ready,true);assert.equal(health.body?.durableStorage,true);assert.equal(health.body?.simulation,true);}
 }
 for(const window of [{name:'trip-checker-relative',start:date(14),end:date(16),visits:[date(14),date(15)]},{name:'previous-E1-fixtures',start:'2027-04-16',end:'2027-04-18',visits:['2027-04-16','2027-04-17']}]){
  const row={...window,hotel:[],transport:[],wisata:[]};evidence.windows.push(row);
  const hotel=await get('hotel','/api/v1/rooms',{checkIn:window.start,checkOut:window.end});assert.equal(hotel.status,200);assert.ok(Array.isArray(hotel.body));
  for(const id of ['R0801','R0802']){const r=hotel.body.find(x=>x.hotelId==='H08'&&x.roomId===id);assert.ok(r&&Number.isSafeInteger(r.unitsAvailable));row.hotel.push({hotelId:r.hotelId,resourceId:id,remaining:r.unitsAvailable});}
  const trans=await get('transport','/api/v1/rentals/vehicles',{startDate:window.start,endDate:window.end,type:'motor',withDriver:'false'});assert.equal(trans.status,200);assert.ok(Array.isArray(trans.body?.vehicles));
  for(const v of trans.body.vehicles.filter(v=>v.available&&Number.isSafeInteger(v.unitsAvailable)&&v.unitsAvailable>0&&typeof v.id==='string'))row.transport.push({resourceId:v.id,remaining:v.unitsAvailable,totalPrice:v.totalPrice});
  for(const visit of window.visits){const r=await get('wisata','/api/v1/destinations/66/availability',{date:visit,qty:'1'});assert.equal(r.status,200);assert.equal(Number(r.body?.destination_id),66);assert.equal(r.body.date,visit);assert.ok(Number.isSafeInteger(r.body.remaining));row.wisata.push({resourceId:'66',date:visit,remaining:r.body.remaining,totalPrice:r.body.total});}
  row.fixturesAvailable=row.hotel.every(r=>r.remaining>0)&&row.transport.length>0&&row.wisata.every(r=>r.remaining>0);
 }
 evidence.result='PASS_PUBLIC_READONLY_PROBE';evidence.authenticatedTripGET='PENDING_FINGERPRINTS';evidence.caveat='Availability snapshot only, not a reservation. Ordinary expired-hold housekeeping may run on public GET.';
}catch(e){evidence.failure={name:e.name,line:String(e.stack).split('\n').find(l=>l.includes('pm030-trip-public-preflight.mjs'))?.trim()??null};throw e;}
finally{writeFileSync('pm030-trip-public-preflight.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence,null,2));}
