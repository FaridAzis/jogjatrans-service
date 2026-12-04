import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const origins={
 STY:'https://jogjastay-interop-02.jogjawisata.workers.dev',
 TRN:'https://jogjatrans-interop-02.jogjawisata.workers.dev',
 WIS:'https://jogjawisata-interop-staging.vercel.app',
 TRP:'https://jogjatrip-phase3-staging.azzahraghania110.workers.dev',
};
const providerRoutes=[
 ['capabilities','/api/v1/interop/capabilities',[401]],
 ['offers','/api/v1/interop/offers',[401]],
 ['booking-events','/api/v1/interop/booking-events?after=0&limit=1',[401]],
 ['catalog-events','/api/v1/interop/catalog-events?after=0&limit=1',[401]],
 ['interop-log','/api/v1/interop/log?limit=1',[401,403]],
];
export const checks=Object.keys(origins).flatMap(system=>[
 {system,check:'health',path:system==='TRP'?'/api/health':'/api/v1/health',expected:[200],auth:'anonymous'},
 ...(system==='TRP'?[
  ['booking-monitor-closed','/api/interop/events/monitor',[404]],
  ['interop-log','/api/v1/interop/log?limit=1',[401,403,404]],
 ]:providerRoutes.filter(([name])=>system!=='WIS'||['capabilities','offers'].includes(name)))
 .flatMap(([check,path,expected])=>['anonymous','synthetic-invalid'].map(auth=>({system,check,path,expected,auth}))),
]);

export async function smoke(fetcher=fetch){
 const rows=await Promise.all(checks.map(async ({system,check,path,expected,auth})=>{
  const result={system,check,path,auth,expected,status:'FAIL'};
  const headers={Accept:'application/json',...(auth==='synthetic-invalid'?{Authorization:'Bearer pm030-i2-invalid-test-value-not-a-secret'}:{})};
  try{
   const response=await fetcher(origins[system]+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers});
   result.httpStatus=response.status;
   if(check==='health'&&system==='TRP'&&response.ok){
    const health=await response.json();
    result.closedTrip=health.bookingEnabled===false&&health.bookingEventFeedEnabled===false&&health.productionReleaseReady===false;
    if(!result.closedTrip)return result;
   }else await response.body?.cancel();
   if(expected.includes(response.status))result.status='PASS';
  }catch(e){result.failure=['AbortError','TimeoutError'].includes(e?.name)?'timeout':'transport-or-response';}
  return result;
 }));
 return {scope:'PM030_I2_PUBLIC_GET_NEGATIVE_AUTH_ONLY',checkedAtUtc:new Date().toISOString(),rows,
  result:rows.every(r=>r.status==='PASS')?'PASS_PUBLIC_BOUNDARY':'FAIL_PUBLIC_BOUNDARY',
  blocked:[
   'Fresh positive provider/consumer auth was not run: operator secret store and safe GET window required.',
   'Fresh Wisata log and feed GETs omitted because cold-start API middleware may initialize the database; reuse approved closure evidence.',
   'Inventory/availability GETs omitted because an availability GET can perform expired-hold maintenance.',
   'JogjaTrip is the consumer in this probe; provider capabilities/offers/feed are not inferred from its health.',
  ]};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const evidence=await smoke();
 writeFileSync('pm030-i2-public-smoke.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 if(evidence.result!=='PASS_PUBLIC_BOUNDARY')process.exitCode=1;
}
