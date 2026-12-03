import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateCaseProof} from './pm030-internal-acceptance-admission.mjs';

const origins = ['STY', 'TRN', 'WIS'];
const approvedRun = /^https:\/\/github\.com\/FaridAzis\/jogjatrans-service\/actions\/runs\/[1-9]\d*$/;

export function verifyE6Staging(batch) {
  assert.equal(batch.scope, 'INTERNAL_E6_ISOLATED_STAGING');
  assert.match(batch.approvedRun, approvedRun);
  assert.equal(batch.environment, 'interop-staging');
  assert.equal(batch.approvalVerified, true);
  assert.ok(Array.isArray(batch.cases));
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
