import assert from 'node:assert/strict';

const providers=[
 ['jogjastay-interop-02','hotel','8da98aa2-938a-44b4-a69f-c975a4906074',100],
 ['jogjatrans-interop-02','transport','050cd542-3eaf-46f8-ae54-5bd4fc4a0456',33],
 ['jogjawisata-interop-staging','wisata','dpl_64YKbrhqUn6xnqR9HTx9pv6qhxMe',57],
];

export function verifyE1Closure(closed,denied,now=Date.now()){
 assert.equal(closed.scope,'EXPIRED_CANONICAL_WINDOW_RECOVERY_STAGING_ONLY');
 assert.equal(closed.sourceRun,47094956393);
 assert.equal(closed.sourceArtifact,15730246571);
 assert.equal(closed.result,'PASS_CANONICAL_CLOSURE_RECOVERY');
 assert.equal(closed.noActivation,true);
 assert.equal(closed.readOnlyVerification,true);
 assert.equal(closed.endUtc,'2026-12-03T14:00:00Z');
 assert.ok(now>=Date.parse(closed.endUtc));
 assert.equal(closed.closure.length,providers.length);
 assert.equal(closed.providers.length,providers.length);
 assert.equal(denied.result,'PASS_EVENT_READER_DENIED_AFTER_EXPIRY');
 assert.equal(denied.mode,'--closed');
 for(const [name,provider,version,count] of providers){
  assert.equal(closed.closure.filter(row=>row.provider===name&&row.restored===true).length,1);
  const row=closed.providers.find(row=>row.provider===name);
  assert.equal(row?.baselineVersion,version);
  assert.equal(row.restored,true);
  assert.equal(row.health,200);
  assert.equal(row.readerHttp,401);
  assert.deepEqual(row.journal,{count,upperCursor:1000000000000+count,baseline:count});
  if(provider!=='wisata'){
   assert.equal(row.observedAfter,version);
   assert.equal(row.versionBindingComparison,true);
   assert.equal(row.protectedBindingNamesUnchanged,true);
   assert.equal(row.countsUnchanged,true);
  }
  const checks=denied.checks.filter(row=>row.provider===provider&&row.check==='dedicated-reader-after-expiry');
  assert.equal(checks.length,1);
  assert.equal(checks[0].http,401);
  assert.equal(checks[0].pass,true);
 }
}
