import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync,writeFileSync} from 'node:fs';
const providers={
  STY:{name:'hotel',origin:'https://jogjastay-interop-02.jogjawisata.workers.dev'},
  TRN:{name:'transport',origin:'https://jogjatrans-interop-02.jogjawisata.workers.dev'},
  WIS:{name:'wisata',origin:'https://jogjawisata-interop-staging.vercel.app'},
};
const directions=Object.keys(providers).flatMap(sender=>Object.keys(providers).filter(x=>x!==sender).map(receiver=>({sender,receiver,ref:'CATALOG_READ_'+sender+'_TO_'+receiver})));
const types=new Set(['catalog.created','catalog.changed','catalog.deleted']);
const path='/api/v1/interop/catalog-events';
const pageSize=2;
export const catalogResource=Object.freeze({STY:'R0802',TRN:'SCOOPY',WIS:'66'});

export function validatePage(page,provider,after) {
  assert.ok(Array.isArray(page?.events)&&page.events.length<=pageSize&&typeof page.hasMore==='boolean');
  let cursor=after;
  for(const e of page.events){
    assert.ok(Number.isSafeInteger(e.sequence)&&e.sequence>cursor);
    assert.ok(e.provider===provider&&e.eventId===provider+':catalog:'+e.sequence&&types.has(e.type));
    assert.ok(typeof e.resourceId==='string'&&e.resourceId.length>0&&e.resourceId.length<=160);
    assert.ok(typeof e.priceChanged==='boolean'&&typeof e.capacityChanged==='boolean');
    assert.ok(typeof e.occurredAt==='string'&&Number.isFinite(Date.parse(e.occurredAt)));
    cursor=e.sequence;
  }
  assert.equal(page.nextCursor,cursor);
  if(page.hasMore)assert.equal(page.events.length,pageSize);
  return cursor;
}

export function approvedFixtures(record,start,end){
  assert.equal(record.scope,'INTERNAL_CATALOG_SYNTHETIC_HTTPS');
  assert.equal(Date.parse(record.startUtc),start);
  assert.equal(Date.parse(record.endUtc),end);
  assert.deepEqual(Object.keys(record.fixtures).sort(),Object.keys(providers).sort());
  for(const [sender,fixture] of Object.entries(record.fixtures)){
    assert.ok(Number.isSafeInteger(fixture.after)&&fixture.after>=0);
    assert.ok(Number.isSafeInteger(fixture.sequence)&&fixture.sequence>fixture.after);
    assert.equal(fixture.eventId,providers[sender].name+':catalog:'+fixture.sequence);
    assert.equal(fixture.resourceId,catalogResource[sender],'Unexpected catalog fixture for '+sender);
    assert.ok(types.has(fixture.type));
    assert.ok(Date.parse(fixture.occurredAt)>=start&&Date.parse(fixture.occurredAt)<end);
  }
  return record.fixtures;
}

export async function auditDirection({sender,receiver},token,read,fixture=null) {
  const {name,origin}=providers[sender];
  function url(after){return origin+path+'?'+new URLSearchParams({after:String(after),limit:String(pageSize)});}
  const result={sender,receiver,checks:[],delivery:'NOT_CHECKED_RECEIVER_INBOX'};
  async function checked(key,action) {
    try{const r=await action();result.checks.push({key,pass:true});return r;}
    catch(e){result.checks.push({key,pass:false,httpStatus:Number.isInteger(e?.httpStatus)?e.httpStatus:null});throw e;}
  }
  try{
    await checked('invalid-cursor',()=>read(url(-1),token,400));
    const after=fixture?.after??0;
    const first=await checked('authenticated-schema',async()=>{const r=await read(url(after),token,200);validatePage(r,name,after);return r;});
    const replay=await checked('same-cursor-replay',async()=>{const r=await read(url(after),token,200);validatePage(r,name,after);return r;});
    await checked('replay-consistent-prefix',()=>assert.ok(isDeepStrictEqual(replay.events.slice(0,first.events.length),first.events)));
    const next=await checked('next-page-monotonic',async()=>{const r=await read(url(first.nextCursor),token,200);validatePage(r,name,first.nextCursor);if(first.hasMore)assert.ok(r.events.length>0);return r;});
    if(fixture){
      let page=first,cursorBeforePage=after;
      for(let index=0;index<16;index++){
        if(page.events.some(e=>e.sequence>=fixture.sequence)||!page.hasMore)break;
        if(page===first){cursorBeforePage=first.nextCursor;page=next;continue;}
        const cursor=page.nextCursor;
        cursorBeforePage=cursor;
        page=await checked('bounded-fixture-page',async()=>{
          const result=await read(url(cursor),token,200);
          validatePage(result,name,cursor);
          return result;
        });
      }
      await checked('exact-approved-catalog-fixture',()=>{
        const event=page.events.find(e=>e.sequence===fixture.sequence);
        assert.ok(event&&event.eventId===fixture.eventId&&event.resourceId===fixture.resourceId&&
          event.type===fixture.type&&Date.parse(event.occurredAt)===Date.parse(fixture.occurredAt));
        result.fixture={eventId:event.eventId,sequence:event.sequence,occurredAt:event.occurredAt};
      });
      await checked('exact-approved-fixture-replay',async()=>{
        const repeated=page===first?replay:await read(url(cursorBeforePage),token,200);
        validatePage(repeated,name,cursorBeforePage);
        assert.deepEqual(repeated.events.find(e=>e.sequence===fixture.sequence),
          page.events.find(e=>e.sequence===fixture.sequence));
      });
    }
    result.firstCount=first.events.length;
    result.nextCount=next.events.length;
    result.result=first.events.length?'PASS_AUTHENTICATED_FEED_READ':'PARTIAL_NO_EXISTING_CATALOG_EVENT';
    result.paginationEvidence=first.hasMore?'NONEMPTY_NEXT_PAGE':'TERMINAL_CURSOR';
  }catch{result.result='FAIL_AUTHENTICATED_FEED_READ';}
  return result;
}

async function live() {
  const now=Date.now(),start=Date.parse(process.env.PM030_CATALOG_START_UTC??''),end=Date.parse(process.env.PM030_CATALOG_END_UTC??'');
  const tokens=directions.map(d=>process.env[d.ref]??'');
  const evidence={scope:'Six internal staging peer identities, catalog-events GET only. Pinned synthetic event identities. No consumer sync or mutations.',observedAt:new Date(now).toISOString(),results:[]};
  try{
    assert.ok(process.env.PM030_CATALOG_READONLY_APPROVED==='true'&&start<=now&&end-now>=120000&&end-start<=7200000,'Approved read-only window required');
    assert.ok(tokens.every(t=>/^[\x21-\x7e]{16,256}$/.test(t))&&new Set(tokens).size===directions.length,'Six independently scoped peer credentials required');
    const fixturePath=process.argv[3];
    assert.ok(fixturePath,'Supply the approved fixture manifest');
    const fixtures=approvedFixtures(JSON.parse(readFileSync(fixturePath,'utf8')),start,end);
    async function read(url,token,status) {
      assert.ok(Date.now()<end,'Read-only window ended');
      const r=await fetch(url,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json',Authorization:'Bearer '+token}});
      if(r.status!==status){await r.body?.cancel();throw Object.assign(Error('Unexpected feed response'),{httpStatus:r.status});}
      if(status!==200){await r.body?.cancel();return;}
      assert.match(r.headers.get('cache-control')??'',/(?:^|[ ,])no-store(?:$|[ ,])/i);
      return r.json();
    }
    evidence.results=await Promise.all(directions.map((d,i)=>auditDirection(d,tokens[i],read,fixtures[d.sender])));
    evidence.result=evidence.results.every(x=>x.result==='PASS_AUTHENTICATED_FEED_READ')?'PASS_SIX_FEED_READS':'INCOMPLETE_CATALOG_FEED_READS';
  }catch{evidence.result='BLOCKED_WINDOW_OR_PEER_CREDENTIALS';}
  writeFileSync('pm030-catalog-peer-get-redacted.json',JSON.stringify(evidence,null,2)+'\n');
  if(evidence.result!=='PASS_SIX_FEED_READS')process.exitCode=1;
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  assert.equal(process.argv[2],'--live','Import the checker locally, or use --live with approved scope');
  await live();
}
