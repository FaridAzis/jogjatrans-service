import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const request = {
  scope:'INTERNAL_E1_ISOLATED_STAGING_RECOVERY',
  predecessorRun:47146603530,
  predecessorAttempt:2,
  evidenceGateJob:144469344918,
  protectedJob:144469344346,
  rolledBackActivationRun:47172432502
};

export async function verifyPredecessor(manifest, get) {
  assert.deepEqual(manifest,request);
  const runPath='/actions/runs/'+request.predecessorRun;
  const failedPath='/actions/runs/'+request.rolledBackActivationRun;
  const [run,first,second,artifacts,failedActivation,failedArtifacts]=await Promise.all([
    get(runPath),
    get(runPath+'/attempts/1/jobs'),
    get(runPath+'/attempts/'+request.predecessorAttempt+'/jobs'),
    get(runPath+'/artifacts'),
    get(failedPath),
    get(failedPath+'/artifacts')
  ]);
  assert.equal(run.head_sha,'9863cf28a6ddea0dcb705fb8847dc6b3e2519c19');
  assert.equal(run.head_branch,'ops/stage-contract-02-final');
  assert.equal(run.run_attempt,request.predecessorAttempt);
  assert.equal(run.status,'completed');
  assert.equal(run.conclusion,'cancelled');
  for(const [attempt,jobId] of [[first,144396372823],[second,request.protectedJob]]){
    const job=attempt.jobs.find(job=>job.id===jobId);
    assert.equal(job?.name,'protected-e1-window');
    assert.equal(job.conclusion,'cancelled');
    assert.ok(job.runner_id===null||job.runner_id===0,'Previous transaction job was assigned to a runner');
    assert.equal(job.steps?.length??0,0,'Previous transaction job ran steps');
  }
  const gate=second.jobs.find(job=>job.id===request.evidenceGateJob);
  assert.equal(gate?.name,'evidence-gate');
  assert.equal(gate.conclusion,'success');
  for(const name of ['Verify exact successful packaging runs and artifact identities',
                     'Verify closed versions and all post-expiry denial evidence']){
    assert.ok(gate.steps.some(step=>step.name===name&&step.conclusion==='success'));
  }
  assert.deepEqual(artifacts.artifacts,[],'Unexpected evidence from a prior transaction job');
  assert.equal(failedActivation.head_sha,'30fe631c5c00ba796d09bbfd5dab601cf98931f1');
  assert.equal(failedActivation.conclusion,'failure');
  assert.ok(failedArtifacts.artifacts.some(entry=>entry.id===15757908667&&
    entry.name==='pm030-e1-staging-evidence'&&!entry.expired),'Missing prior activation and rollback evidence');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.env.GH_TOKEN);
  const manifest=JSON.parse(readFileSync('ops/pm030-e1-recovery-request.json','utf8'));
  await verifyPredecessor(manifest,async path=>{
    const response=await fetch('https://api.github.com/repos/FaridAzis/jogjatrans-service'+path,{
      redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'}
    });
    assert.equal(response.status,200,'Unable to verify predecessor metadata');
    return response.json();
  });
  console.log('PASS_CANCELLED_E1_PREDECESSOR_AND_SUCCESSFUL_EVIDENCE_GATE');
}
