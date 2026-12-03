import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';

const targets = {
  STY: {host:'https://jogjastay-interop-02.jogjawisata.workers.dev', sha:'5cd4353bd4e95522d01a4eaf3cedab68a3a0399a', version:'8da98aa2-938a-44b4-a69f-c975a4906074', worker:'jogjastay-interop-02', count:100},
  TRN: {host:'https://jogjatrans-interop-02.jogjawisata.workers.dev', sha:'fb5fb5aceec586a171aba58b93593d859d28d231', version:'050cd542-3eaf-46f8-ae54-5bd4fc4a0456', worker:'jogjatrans-interop-02', count:33},
  WIS: {host:'https://jogjawisata-interop-staging.vercel.app', sha:'50442e84425a71079462715dd6e714895264b90f', version:'dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe', count:57},
};
const jobs = [
  ['STY','E1',['TRN','WIS']],['WIS','E1',['STY','TRN']],
  ['STY','E6',['TRN','WIS']],['TRN','E6',['STY','WIS']],['WIS','E6',['STY','TRN']],
];

export function verifyBaseline(rollout) {
  assert.equal(rollout.result,'PASS_FINAL_STAGING_CLOSED');
  assert.equal(rollout.canonicalActive,false);
  assert.equal(rollout.providers.length,2);
  for (const [id,target] of Object.entries(targets)) {
    const row=id==='WIS'?rollout.wisata:rollout.providers.find(p=>p.worker===target.worker);
    assert.equal(row.candidate,target.sha);
    assert.equal(id==='WIS'?row.closedDeployment:row.closedVersion,target.version);
    assert.deepEqual(row.journalBefore,row.journalAfter);
    assert.equal(row.journalAfter.count,target.count);
    assert.equal(row.journalAfter.upperCursor,1_000_000_000_000+target.count);
    if (id!=='WIS') {
      assert.equal(row.phase,'verified-closed');
      assert.deepEqual(row.countsBefore,row.countsAfter);
    }
  }
}

async function get(id,path,status=200) {
  const url=new URL(path,targets[id].host);
  assert.equal(url.origin,targets[id].host);
  const r=await fetch(url,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000),headers:{Accept:'application/json'}});
  assert.equal(r.status,status,'HTTP status mismatch');
  if (status!==200) {await r.body?.cancel();return r.status;}
  return r.json();
}
const viable=(stock,price)=>Number.isSafeInteger(stock)&&stock>0&&Number.isSafeInteger(price)&&price>0;

async function wisataFixture(dates) {
  const fix=await get('WIS','/api/v1/destinations/66');
  const known=Number(fix.id)===66&&/^000 PM030 batch .* mixed$/.test(fix.name??'')&&fix.description==='Isolated PM030 batch fixture'&&fix.daily_quota===1;
  const availability=await Promise.all(dates.map(async date=>{
    const r=await get('WIS','/api/v1/destinations/66/availability?'+new URLSearchParams({date,qty:'1'}));
    assert.equal(Number(r.destination_id),66);
    assert.equal(r.date,date);
    assert.ok(Number.isSafeInteger(r.remaining)&&r.remaining>=0);
    return {date,remaining:r.remaining};
  }));
  return {fixtureId:66,knownIsolatedFixture:known,availability,selectable:known&&availability.every(x=>x.remaining===1)};
}
async function stayFixture(dates) {
  const windows=await Promise.all(dates.map(async (date,i)=>{
    const checkOut=dates[i+1]??new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
    const rooms=await get('STY','/api/v1/rooms?'+new URLSearchParams({checkIn:date,checkOut}));
    assert.ok(Array.isArray(rooms));
    return {date,checkOut,rooms:['R0801','R0802'].map(id=>{
      const room=rooms.find(r=>r.hotelId==='H08'&&r.roomId===id);
      return {id,stock:room?.unitsAvailable??null,price:room?.totalPrice??null,selectable:viable(room?.unitsAvailable,room?.totalPrice)};
    })};
  }));
  return {hotelId:'H08',fixtureOwnership:'operator-verification-required',windows,selectable:windows.every(w=>w.rooms.every(r=>r.selectable))};
}
async function transFixture(dates) {
  const windows=await Promise.all(dates.map(async date=>{
    const endDate=new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
    const r=await get('TRN','/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:date,endDate,type:'motor',withDriver:'false'}));
    assert.ok(Array.isArray(r.vehicles));
    return {date,endDate,availableModels:r.vehicles.filter(v=>viable(v.unitsAvailable,v.totalPrice)).length};
  }));
  return {fixtureOwnership:'operator-verification-required',windows,selectable:windows.every(w=>w.availableModels>0)};
}
async function identity(id) {
  const ready=id==='WIS'?await get(id,'/api/v1/readiness'):await get(id,'/api/v1/health');
  if(id==='WIS') assert.ok(ready.ready&&ready.durableStorage&&ready.simulation);
  else assert.equal(ready.status,'ok');
  const catalogStatus=await get(id,'/api/v1/interop/catalog-events?after=0&limit=2',401);
  return {health:true,durableStorage:id==='WIS'?ready.durableStorage:null,catalogAnonymousStatus:catalogStatus};
}

async function main() {
  const [artifact]=process.argv.slice(2);
  assert.ok(artifact,'Expected path to reviewed rollout JSON');
  verifyBaseline(JSON.parse(readFileSync(artifact,'utf8')));
  const offsets=[80,82,84,86];
  const dates=offsets.map(offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10));
  const probes=[
    ...Object.keys(targets).map(id=>[id+'-public-gates',()=>identity(id)]),
    ['STY-fixture',()=>stayFixture(dates)],['TRN-fixture',()=>transFixture(dates)],['WIS-fixture',()=>wisataFixture(dates)],
  ];
  const observations=await Promise.all(probes.map(async([check,read])=>{
    try{return {check,status:'observed',result:await read()};}
    catch(error){return {check,status:'failed',category:error?.name==='AssertionError'?'assertion':'request-or-data-error',httpStatus:error?.message==='HTTP status mismatch'?error.actual:null};}
  }));
  const evidence={
    observedAt:new Date().toISOString(),rolloutArtifact:15686614588,
    scope:'Public HTTPS GET only. Rollout artifact pins the baseline, not a live control-plane identity recheck.',
    authorization:'TRANSACTION_WINDOW_REQUIRED',
    cases:jobs.map(([origin,scenario,peers])=>({origin,scenario,peers,status:'NOT_EXECUTED'})),
    catalogDirections:Object.keys(targets).flatMap(from=>Object.keys(targets).filter(to=>from!==to).map(to=>({from,to,deliveryStatus:'NOT_EXECUTED'}))),
    observations,
  };
  mkdirSync('pm030-browser-evidence',{recursive:true});
  writeFileSync('pm030-browser-evidence/internal-preflight.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(observations.map(({check,status,category,httpStatus})=>({check,status,category,httpStatus}))));
  if(observations.some(o=>o.status==='failed'))process.exitCode=1;
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]) await main();
