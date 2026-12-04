import assert from 'node:assert/strict';
import {verifyWisataRecoveryQueue} from './pm030-sync-inbox-observer.mjs';

const cronUrl='https://jogjawisata-interop-staging.vercel.app/api/v1/internal/booking-events/cron';

// The caller supplies an ephemeral credential installed only on the temporary
// staging deployment and revalidates that exact alias before each invocation.
export function wisataRecoveryState({id,deadline,credential,verifyAlias,evidence}){
 assert.equal(process.env.PM030_WISATA_E6_CRON_APPROVED,'true');
 assert.match(id,/^WJ-[A-Z0-9]{8}$/);
 assert.match(credential,/^[a-f0-9]{64}$/);
 assert.ok(Number.isSafeInteger(deadline)&&deadline>Date.now()&&deadline-Date.now()<=7200000);
 let invokedAttempt;
 return async ()=>{
  const job=await verifyWisataRecoveryQueue(id);
  if(job.state!=='pending'||job.nextAttemptMs>Date.now()||Date.now()>=Math.min(job.deadlineMs,deadline-300000))return job;
  // An ambiguous response must not cause an immediate duplicate cron call.
  if(job.attempts===invokedAttempt)return job;
  await verifyAlias();
  const current=await verifyWisataRecoveryQueue(id,{retentionDeadline:deadline});
  if(current.state!=='pending'||current.attempts!==job.attempts||current.nextAttemptMs>Date.now()||
    Date.now()>=Math.min(current.deadlineMs,deadline-300000))return current;
  invokedAttempt=current.attempts;
  const response=await fetch(cronUrl,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),
   headers:{Authorization:'Bearer '+credential,Accept:'application/json'}});
  assert.equal(response.status,200,'Wisata staging recovery cron rejected the request');
  const result=await response.json();
  assert.equal(result.status,'disabled','Booking synchronization must remain disabled');
  assert.equal(result.recovery?.status,'ok');
  assert.equal(result.recovery.processed,1,'Expected one owned staging recovery job');
  evidence.cronInvocations=(evidence.cronInvocations??0)+1;
  const next=await verifyWisataRecoveryQueue(id);
  assert.equal(next.attempts,current.attempts+1);
  return next;
 };
}
