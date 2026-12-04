import assert from 'node:assert/strict';
import {readWorkerRecovery,verifyWorkerRecoveryRetention} from './pm030-sync-inbox-observer.mjs';

const workers={STY:{name:'jogjastay-interop-02',prefix:'HOTEL'},TRN:{name:'jogjatrans-interop-02',prefix:'RENTAL'}};
const cron='*/2 * * * *';

export async function withE6WorkerSchedule({provider,id,version,deadline,evidence},runCase){
 assert.equal(process.env.PM030_E6_SCHEDULER_APPROVED,'true');
 assert.ok(Object.hasOwn(workers,provider));
 assert.match(version,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
 assert.ok(Number.isSafeInteger(deadline)&&deadline-Date.now()>=15*60000&&deadline-Date.now()<=7200000);
 const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env;
 assert.match(account??'',/^[0-9a-f]{32}$/i);
 assert.ok(token);
 const {name,prefix}=workers[provider];
 const root='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+name;
 async function cf(path,body){
  const response=await fetch(root+path,{method:body?'PUT':'GET',redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  assert.ok(response.ok,'Cloudflare scheduler request failed with HTTP '+response.status);
  const result=await response.json();
  assert.equal(result.success,true);
  return result.result;
 }
 async function verifyActive(){
  const d=await cf('/deployments');
  const active=[...(d.deployments??d)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
  assert.ok(active?.length===1&&active[0].percentage===100&&active[0].version_id===version,'E6 Worker version changed');
 }
 async function schedules(){
  const state=await cf('/schedules');
  return (Array.isArray(state)?state:state.schedules).map(entry=>entry.cron);
 }

 await verifyActive();
 const meta=await cf('/versions/'+version);
 assert.equal(meta.id,version);
 const vars=Object.fromEntries(meta.resources.bindings.filter(row=>row.type==='plain_text').map(row=>[row.name,row.text]));
 assert.equal(vars.BOOKING_EVENT_SCOPE,'staging');
 assert.equal(vars[prefix+'_ORIGIN_RECOVERY_ENABLED'],'true');
 assert.equal(vars[prefix+'_ORIGIN_STAGING_E6_ENABLED'],'true');
 assert.equal(vars[prefix+'_ORIGIN_STAGING_E6_BOOKING_ID'],id);
 for(const flag of ['BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED']){
  assert.ok(vars[flag]===undefined||vars[flag]==='false');
 }
 assert.deepEqual(await schedules(),[],'Existing cron must be closed');
 await readWorkerRecovery(provider,id,version,{beforeCheckout:true});
 if(vars.INTEROP_LOG_ENABLED==='true')await verifyWorkerRecoveryRetention(provider,version,deadline);

 let attempted=false;
 evidence.schedulerRestored=false;
 try{
  await verifyActive();
  assert.deepEqual(await schedules(),[],'Cron changed during E6 admission');
  attempted=true;
  await cf('/schedules',[{cron}]);
  assert.deepEqual(await schedules(),[cron]);
  assert.ok(Date.now()<deadline-15*60000,'Insufficient time for recovery and cleanup');
  return await runCase();
 }finally{
  if(attempted){
   await verifyActive();
   const current=await schedules();
   assert.ok(current.length===0||(current.length===1&&current[0]===cron),'Unexpected cron state during rollback');
   if(current.length)await cf('/schedules',[]);
   assert.deepEqual(await schedules(),[]);
  }
  evidence.schedulerRestored=true;
 }
}
