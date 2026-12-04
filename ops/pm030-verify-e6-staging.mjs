import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateCaseProof} from './pm030-internal-acceptance-admission.mjs';

const origins = ['STY', 'TRN', 'WIS'];
const approvedRun = /^https:\/\/github\.com\/FaridAzis\/jogjatrans-service\/actions\/runs\/[1-9]\d*$/;
const closedProviders=['jogjastay-interop-02','jogjatrans-interop-02','jogjawisata-interop-staging'];
const directions=['STY>TRN','STY>WIS','TRN>STY','TRN>WIS','WIS>STY','WIS>TRN'];

function verifySerialEvidence(batch){
  const cases=[];
  const stay=batch.cases[0];
  assert.equal(stay.provider,'STY');
  assert.equal(stay.evidenceRun,47313268386);
  assert.ok(stay.restored&&stay.runtimeRestored&&stay.schedulerRestored&&stay.result==='PASS_E6_HTTP_FLOW');
  cases.push({provider:'STY',result:'PASS',correlationId:stay.correlationId});
  assert.ok(Array.isArray(batch.phases)&&batch.phases.length<=2);
  assert.deepEqual(batch.phases.map(row=>row.provider),['WIS','TRN'].slice(0,batch.phases.length));
  assert.equal(batch.cases.length,1+batch.phases.length);
  for(const [index,phase] of batch.phases.entries()){
    const row=batch.cases[index+1];
    assert.equal(row.provider,phase.provider);
    assert.equal(row.scenario,'E6');
    assert.equal(row.runtimeRestored,phase.restored);
    const result=['PASS_E6_HTTP_FLOW','PASS_TRN_E6_HTTP_FLOW'].includes(row.result)?'PASS':'INCOMPLETE';
    if(result==='PASS'){
      assert.ok(row.restored&&row.runtimeRestored&&row.schedulerRestored&&row.checkoutStarted);
      assert.ok(Number.isSafeInteger(row.scheduledRecoveryAttempts)&&row.scheduledRecoveryAttempts>0);
      assert.match(row.correlationId,new RegExp('^'+row.provider+'-'));
      assert.equal(row.reference,'PAY-'+row.correlationId);
      assert.ok(Number.isSafeInteger(row.total)&&row.total>0&&Number.isSafeInteger(row.refund)&&row.refund>0&&row.refund<=row.total);
      if(row.provider==='WIS'){
        assert.ok(Number.isSafeInteger(row.cronInvocations)&&row.cronInvocations>0);
      }else{
        assert.ok(Number.isSafeInteger(row.primaryTotal)&&row.primaryTotal>0&&row.primaryTotal<row.total);
        assert.equal(row.paymentReplayAfterRecovery,true);
        assert.deepEqual(row.durablePayment,{reference:row.reference,amount:row.total,heldLines:2,unchangedAfterReplay:true});
        assert.equal(row.primaryRefund,Math.floor(row.primaryTotal*90/100));
        assert.equal(row.refund,row.total-row.primaryTotal+row.primaryRefund);
      }
      assert.deepEqual(Object.keys(phase.journals).sort(),['jogjastay-interop-02','jogjatrans-interop-02','wisata']);
      assert.ok(Object.values(phase.journals).every(record=>record.preserved===true&&record.after>=record.before));
      assert.deepEqual(Object.keys(phase.cursors).sort(),directions);
      assert.ok(Object.values(phase.cursors).every(cursor=>Number.isSafeInteger(cursor)&&cursor>=0));
    }
    cases.push({provider:row.provider,result,...(row.correlationId?{correlationId:row.correlationId}:{})});
  }
  const complete=cases.length===3&&cases.every(row=>row.result==='PASS');
  if(complete){
    assert.deepEqual(batch.closure.map(row=>row.provider).sort(),[...closedProviders].sort());
    assert.ok(batch.closure.every(row=>row.restored===true));
    assert.equal(batch.result,'PASS_STAGING_E6_ALL_ORIGINS');
  }else assert.notEqual(batch.result,'PASS_STAGING_E6_ALL_ORIGINS');
  return {scope:batch.scope,approvedRun:batch.approvedRun,result:complete?'PASS_E6_EVIDENCE_SCHEMA':'PARTIAL_E6_EVIDENCE',cases};
}

export function verifyE6Staging(batch) {
  assert.equal(batch.scope, 'INTERNAL_E6_ISOLATED_STAGING');
  assert.match(batch.approvedRun, approvedRun);
  assert.equal(batch.environment, 'interop-staging');
  assert.equal(batch.approvalVerified, true);
  assert.ok(Array.isArray(batch.cases));
  if(Object.hasOwn(batch,'phases'))return verifySerialEvidence(batch);
  assert.deepEqual(batch.cases.map(({origin}) => origin).sort(), origins);

  const correlations = new Set();
  const cases = batch.cases.map(record => {
    assert.equal(record.scenario, 'E6');
    assert.ok(!correlations.has(record.correlationId), 'A staging fixture was reused');
    correlations.add(record.correlationId);
    const proof = validateCaseProof(record);
    assert.equal(record.restoredVersion, record.closedBaselineVersion);
    assert.equal(record.schedulerRestored, true);
    assert.equal(record.faultRemoved, true);
    assert.equal(record.unrelatedRecoveryRows, 0);
    assert.ok(Number.isSafeInteger(record.schedulerAttempts) && record.schedulerAttempts > 0);
    return {...proof, schedulerAttempts:record.schedulerAttempts};
  });
  return {scope:batch.scope, approvedRun:batch.approvedRun, result:'PASS_E6_EVIDENCE_SCHEMA', cases};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3, 'Supply collected E6 staging evidence JSON');
  const report = verifyE6Staging(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  console.log(JSON.stringify(report, null, 2));
}
