// Run the exact PM canonical checker in read-only mode using a fresh, temporary
// lodging QA identity. Never read an existing credential, never mutate bookings.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const name='jogjastay-interop-02',origin='https://'+name+'.jogjawisata.workers.dev';
const expected='0a66c07c-67e0-48b1-a854-dfc41c5a80a1';
const evidence={scope:'canonical HTTPS read-only, Stay only',candidate:'0ef74c6ec777c2ffbe9d3d471e50e539f15086d6',checker:'2b6e8f2f830761bbcf41d06a920dc1f538a052c1',checks:[],revoked:false};
const account=process.env.CLOUDFLARE_ACCOUNT_ID,api=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&api,'Protected staging credentials required');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
async function cf(path,method='GET',body){
 const r=await fetch(root+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+api,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(r.ok,'Cloudflare operation HTTP '+r.status);const j=await r.json();assert.ok(j.success,'Cloudflare operation failed');return j.result;
}
const deny=new Set(['f125d151-21c3-4867-a0b8-bb3b01f90095','0f30817f-8752-4c67-8864-77565c5335c0']);
let db,created=false;
const token=randomBytes(36).toString('base64url'),digest=createHash('sha256').update(token).digest('hex');
const identity='pm030-readonly-'+randomBytes(8).toString('hex');
async function query(sql,params=[]){
 assert.ok(db&&!deny.has(db),'Unsafe database');
 const r=await cf('/d1/database/'+db+'/query','POST',{sql,params});assert.ok(r[0]?.success===true,'D1 operation failed');return r[0];
}
async function counts(){
 const result={};for(const table of ['bookings','lodging_holds','lodging_simulated_payments'])result[table]=(await query('SELECT COUNT(*) AS n FROM '+table)).results[0].n;
 return result;
}
try{
 const list=(await cf('/d1/database?name='+name+'-demo-db')).filter(x=>x.name===name+'-demo-db');
 assert.ok(list.length===1&&!deny.has(list[0].uuid),'Dedicated staging D1 required');db=list[0].uuid;
 const settings=(await cf('/workers/scripts/'+name+'/settings')).bindings;
 const d1=settings.filter(x=>x.type==='d1'),peer=settings.filter(x=>x.type==='service');
 assert.ok(d1.length===1&&d1[0].name==='DB'&&d1[0].id===db,'Wrong staging DB');
 assert.ok(peer.length===1&&peer[0].name==='TRANSPORT_SERVICE'&&peer[0].service==='jogjatrans-interop-02','Wrong staging peer');
 const flag=k=>settings.find(x=>x.name===k&&x.type==='plain_text')?.text;
 assert.equal(flag('BOOKING_EVENT_SCOPE'),'staging');assert.equal(flag('LODGING_INTEROP_ENABLED'),'true','Lodging provider not active');
 for(const k of ['LODGING_SIMULATED_PAYMENT_ENABLED','INTEROP_CANCEL_ENABLED','BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','HOTEL_ORIGIN_CHECKOUT_ENABLED'])assert.equal(flag(k),'false','Unexpected activation: '+k);
 const h=await cf('/workers/scripts/'+name+'/deployments');
 const v=[...(h.deployments??h)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions;
 assert.ok(v?.length===1&&v[0].percentage===100&&v[0].version_id===expected,'Version changed; stop');
 const before=await counts();evidence.before=before;
 assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? OR token_hash=?',[identity,digest])).results[0].n,0);
 created=true;
 await query('INSERT INTO api_clients(name,token_hash,token_prefix,active) VALUES(?,?,?,1)',[identity,digest,token.slice(0,8)]);
 assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? AND token_hash=? AND active=1',[identity,digest])).results[0].n,1);
 // Child receives only its newly generated QA token, not deployment secrets.
 const env={PATH:process.env.PATH,HOME:process.env.HOME,INTEROP_PARTNER_TOKEN:token};
 const r=spawnSync(process.execPath,['contract/tools/interop-contract-check.mjs','--base',origin,'--read-only','--entity','lodging','--region','diy:kabupaten-sleman','--start','2026-12-20'],{env,encoding:'utf8',timeout:150000,maxBuffer:1024*1024});
 const safe=String(r.stdout??'').split('\n').filter(s=>/^(PASS|FAIL|SKIP)\s/.test(s)).map(s=>s.split(' - ')[0].trim());
 evidence.checks=safe;safe.forEach(s=>console.log(s));
 assert.equal(r.status,0,'Canonical read-only checker failed');
 assert.ok(safe.some(s=>s.includes('03 offers match schema')&&s.startsWith('PASS')));
 assert.deepEqual(await counts(),before,'Unexpected booking counts changed');
 evidence.result='PASS';
}finally{
 try{
  if(created){await query('UPDATE api_clients SET active=0 WHERE name=? AND token_hash=?',[identity,digest]);assert.equal((await query('SELECT COUNT(*) n FROM api_clients WHERE name=? AND token_hash=? AND active=1',[identity,digest])).results[0].n,0);evidence.revoked=true;}
 }finally{writeFileSync('pm030-stay-readonly.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));}
}
