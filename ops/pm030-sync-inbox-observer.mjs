import assert from 'node:assert/strict';
import {appendFileSync,readFileSync} from 'node:fs';
const providers={STY:'hotel',TRN:'transport',WIS:'wisata'};
const receiverByName={STY:'jogjastay-interop-02',TRN:'jogjatrans-interop-02'};
const tursoHost='jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io';
const blockedD1s=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
const cutoff=1_000_000_000_000;
const iso=value=>typeof value==='string'&&value.endsWith('Z')&&Number.isFinite(Date.parse(value));
const sqlCursor="SELECT COALESCE(MAX(sequence),0) AS cursor FROM booking_event_inbox WHERE scope='staging' AND provider=? AND sequence>?";
const sqlEvents="SELECT sequence,json_extract(payload,'$.occurredAt') AS committedAt FROM booking_event_inbox WHERE scope='staging' AND provider=? AND sequence>? AND julianday(json_extract(payload,'$.occurredAt'))>=julianday(?) ORDER BY sequence LIMIT 1001";
const approvedSql=new Set([sqlCursor,sqlEvents]);

export function projectReceiptRows(from,to,observedAt,cursor,rows,start) {
 assert.ok(Object.hasOwn(providers,from)&&Object.hasOwn(providers,to)&&from!==to);
 assert.ok(iso(observedAt)&&iso(start)&&Number.isSafeInteger(cursor)&&(cursor===0||cursor>cutoff));
 assert.ok(Array.isArray(rows)&&rows.length<=1000,'Inbox observation exceeds bounded page limit');
 let previous=cutoff;
 const events=rows.map(r=>{
  assert.ok(Number.isSafeInteger(r.sequence)&&r.sequence>previous&&r.sequence<=cursor);
  assert.ok(iso(r.committedAt)&&Date.parse(r.committedAt)>=Date.parse(start)&&Date.parse(r.committedAt)<=Date.parse(observedAt));
  previous=r.sequence;
  return {id:providers[from]+':'+r.sequence,committedAt:r.committedAt};
 });
 return {from,to,observedAt,ok:true,cursor,events};
}

async function request(url,token,body) {
 const r=await fetch(url,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),headers:{
  Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})
 },...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Observer request failed');
 return r.json();
}
async function d1Reader(code) {
 const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env;
 assert.ok(account&&token);
 const worker=receiverByName[code],name=worker+'-demo-db';
 const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
 async function cf(path,body) {
  const r=await request(root+path,token,body);
  assert.equal(r.success,true);
  return r.result;
 }
 const rows=(await cf('/d1/database?name='+encodeURIComponent(name))).filter(x=>x.name===name);
 assert.ok(rows.length===1&&/^[a-f0-9-]{36}$/.test(rows[0].uuid)&&!blockedD1s.has(rows[0].uuid));
 const db=rows[0].uuid;
 const {bindings}=await cf('/workers/scripts/'+worker+'/settings');
 assert.ok(bindings.filter(b=>b.type==='d1').length===1&&bindings.some(b=>b.type==='d1'&&b.name==='DB'&&b.id===db));
 assert.ok(bindings.some(b=>b.type==='plain_text'&&b.name==='BOOKING_EVENT_SCOPE'&&b.text==='staging'));
 return async(sql,params)=>{
  assert.ok(approvedSql.has(sql));
  const r=await cf('/d1/database/'+db+'/query',{sql,params});
  assert.ok(r.length===1&&r[0]?.success===true);
  return r[0].results;
 };
}

async function wisataReader() {
 const {TURSO_STAGING_AUTH_TOKEN:token}=process.env;
 assert.ok(token);
 return async(sql,params)=>{
  assert.ok(approvedSql.has(sql));
  const r=await request('https://'+tursoHost+'/v2/pipeline',token,{requests:[
   {type:'execute',stmt:{sql,args:params.map(v=>typeof v==='number'?{type:'integer',value:String(v)}:{type:'text',value:v}),want_rows:true}},{type:'close'}
  ]});
  assert.ok(r.baton===null&&r.results?.length===2&&r.results.every(x=>x.type==='ok'));
  const o=r.results[0].response.result;
  assert.equal(o.affected_row_count,0);
  return o.rows.map(row=>Object.fromEntries(o.cols.map((col,i)=>[col.name,row[i].type==='integer'?Number(row[i].value):row[i].value])));
 };
}

async function tick(file,authorization){
 const now=Date.now();
 const {startUtc,endUtc,scope}=JSON.parse(readFileSync(authorization,'utf8'));
 assert.ok(scope==='INTERNAL_PROVIDER_INBOX_READ_ONLY'&&iso(startUtc)&&iso(endUtc),'An approved staging monitor window is required');
 const start=Date.parse(startUtc),end=Date.parse(endUtc);
 assert.ok(end-start===86400000&&start<=now&&now<end-45000,'Require an open 24-hour window and enough time to complete the cycle');
 assert.equal(process.env.PM030_INBOX_MONITOR_APPROVED,'true','Operator authorization required');
 const ticks=await Promise.all(Object.keys(providers).map(async to=>{
  const reader=await (to==='WIS'?wisataReader():d1Reader(to)).catch(()=>null);
  return Promise.all(Object.entries(providers).filter(([from])=>from!==to).map(async([from,peer])=>{
   try{
    assert.ok(reader);
    const latest=await reader(sqlCursor,[peer,cutoff]);
    assert.ok(latest.length===1);
    const events=await reader(sqlEvents,[peer,cutoff,startUtc]);
    const observedAt=new Date().toISOString();
    if(Date.parse(observedAt)>end)return null;
    // The MAX is read first. A concurrent new receipt above it is sampled on the next tick.
    return projectReceiptRows(from,to,observedAt,latest[0].cursor,events.filter(e=>e.sequence<=latest[0].cursor),startUtc);
   }catch{
    const observedAt=new Date().toISOString();
    return Date.parse(observedAt)<=end?{from,to,observedAt,ok:false,events:[]}:null;
   }
  }));
 }));
 const rows=ticks.flat().filter(Boolean);
 if(rows.length)appendFileSync(file,rows.map(row=>JSON.stringify(row)+'\n').join(''),{mode:0o600});
 console.log(JSON.stringify({scope:'six internal directions only',observed:rows.length,failed:rows.filter(r=>!r.ok).length}));
 if(rows.length!==6||rows.some(r=>!r.ok))process.exitCode=1;
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [file,auth]=process.argv.slice(2);
 assert.ok(file&&auth,'Usage: node pm030-sync-inbox-observer.mjs probes.ndjson approved-window.json');
 await tick(file,auth);
}
