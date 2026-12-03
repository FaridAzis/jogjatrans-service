import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const providers = {
  'jogjastay-interop-02': {version:'8da98aa2-938a-44b4-a69f-c975a4906074', count:100},
  'jogjatrans-interop-02': {version:'050cd542-3eaf-46f8-ae54-5bd4fc4a0456', count:33},
  'jogjawisata-interop-staging': {version:'dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe', count:57}
};
const denialTypes = ['anonymous', 'unrecognized-token', 'dedicated-reader-after-expiry'];

export function verifyE1Closure(directory, now = Date.now()) {
  const read = name => JSON.parse(readFileSync(join(directory, name), 'utf8'));
  const recovery = read('pm030-canonical-recovery.json');
  assert.equal(recovery.result, 'PASS_CANONICAL_CLOSURE_RECOVERY');
  assert.equal(recovery.scope, 'EXPIRED_CANONICAL_WINDOW_RECOVERY_STAGING_ONLY');
  assert.equal(recovery.sourceRun, 47094956393);
  assert.equal(recovery.sourceArtifact, 15730246571);
  assert.equal(recovery.endUtc, '2026-12-03T14:00:00Z');
  assert.ok(now >= Date.parse(recovery.endUtc), 'Canonical window is still open');
  assert.equal(recovery.noActivation, true);
  assert.equal(recovery.readOnlyVerification, true);

  const names = Object.keys(providers).sort();
  for (const entries of [recovery.closure, recovery.providers]) {
    assert.deepEqual(entries.map(({provider}) => provider).sort(), names);
    assert.ok(entries.every(({restored}) => restored === true), 'A provider did not restore its closed deployment');
  }
  for (const row of recovery.providers) {
    const {version, count} = providers[row.provider];
    assert.equal(row.baselineVersion, version, `Unexpected closed version for ${row.provider}`);
    assert.equal(row.check, 'complete');
    assert.equal(row.health, 200);
    assert.equal(row.readerHttp, 401);
    assert.deepEqual(row.journal, {count, upperCursor:1_000_000_000_000 + count, baseline:count});
    if (row.provider !== 'jogjawisata-interop-staging') {
      assert.equal(row.countsUnchanged, true);
      assert.equal(row.protectedBindingNamesUnchanged, true);
    }
  }

  const denial = read('pm030-canonical-closed-get.json');
  assert.equal(denial.result, 'PASS_EVENT_READER_DENIED_AFTER_EXPIRY');
  assert.equal(denial.mode, '--closed');
  const expected = ['hotel', 'transport', 'wisata'].flatMap(provider =>
    denialTypes.map(check => `${provider}/${check}`));
  assert.deepEqual(denial.checks.map(row => `${row.provider}/${row.check}`).sort(), expected.sort());
  assert.ok(denial.checks.every(row => row.pass === true && row.http === 401 && row.expected === 401),
    'At least one post-expiry denial was unsuccessful');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3, 'Expected the directory containing pinned recovery evidence');
  verifyE1Closure(process.argv[2]);
  console.log('PASS_E1_CANONICAL_CLOSURE_EVIDENCE');
}
