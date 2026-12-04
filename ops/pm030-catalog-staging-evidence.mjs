import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvedFixtures} from './pm030-catalog-event-readonly.mjs';

export function verifyCatalogStaging(manifest,https,first,replay){
 const start=Date.parse(manifest.startUtc),end=Date.parse(manifest.endUtc);
 assert.ok(end>start&&end-start<=7200000);
 const fixtures=approvedFixtures(manifest,start,end);
 assert.equal(https.result,'PASS_SIX_FEED_READS');
 assert.ok(Date.parse(https.observedAt)>=start&&Date.parse(https.observedAt)<end);
 const a=Date.parse(first.observedAt),b=Date.parse(replay.observedAt);
 assert.ok(a>=start&&b>a);
 const receipts=[];
 for(const sample of [first,replay]){
  assert.equal(sample.scope,manifest.scope);
  assert.equal(sample.complete,true);
  assert.equal(sample.directions.length,6);
 }
 assert.equal(https.results.length,6);
 for(const from of Object.keys(fixtures))for(const to of Object.keys(fixtures).filter(id=>id!==from)){
  const fixture=fixtures[from];
  const direct=https.results.find(row=>row.sender===from&&row.receiver===to);
  assert.equal(direct?.result,'PASS_AUTHENTICATED_FEED_READ');
  assert.equal(direct.fixture?.eventId,fixture.eventId);
  assert.equal(direct.fixture.sequence,fixture.sequence);
  assert.equal(Date.parse(direct.fixture.occurredAt),Date.parse(fixture.occurredAt));
  for(const key of ['invalid-cursor','authenticated-schema','replay-consistent-prefix','next-page-monotonic','exact-approved-catalog-fixture','exact-approved-fixture-replay'])
   assert.ok(direct.checks.some(check=>check.key===key&&check.pass===true));
  const initial=first.directions.find(row=>row.from===from&&row.to===to);
  const repeated=replay.directions.find(row=>row.from===from&&row.to===to);
  for(const row of [initial,repeated]){
   assert.equal(row?.result,'PASS_PERSISTED_DELIVERY');
   assert.equal(row.eventId,fixture.eventId);
   assert.equal(row.published,1);
   assert.equal(row.received,1);
   assert.equal(row.matched,1);
   assert.deepEqual(row.missing,[]);
   assert.deepEqual(row.unexpected,[]);
   const receiptTime=Date.parse(row.receivedAt),eventTime=Date.parse(fixture.occurredAt);
   assert.ok(receiptTime>=Math.floor(eventTime/1000)*1000&&receiptTime<=a);
   assert.equal(row.p95ReceiptLagMs,Math.max(0,receiptTime-eventTime));
  }
  assert.equal(initial.receivedAt,repeated.receivedAt);
  assert.equal(initial.p95ReceiptLagMs,repeated.p95ReceiptLagMs);
  receipts.push({from,to,eventId:fixture.eventId,receivedAt:initial.receivedAt,lagMs:initial.p95ReceiptLagMs});
 }
 return {scope:manifest.scope,result:'PASS_CATALOG_HTTPS_AND_DURABLE_REPLAY_EVIDENCE',receipts};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const files=process.argv.slice(2);
 assert.equal(files.length,4,'Supply fixture manifest, HTTPS JSON, first inbox JSON and replay inbox JSON');
 console.log(JSON.stringify(verifyCatalogStaging(...files.map(file=>JSON.parse(readFileSync(file,'utf8')))),null,2));
}
