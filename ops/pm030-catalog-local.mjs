import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {loadFixtureDb} from './pm030-local-d1.mjs';
import {auditDirection} from './pm030-catalog-event-readonly.mjs';

const [packages,dependencies,python,reportPath]=process.argv.slice(2).map(value=>resolve(value));
assert.ok(packages&&dependencies&&python&&reportPath);
const manifest=readFileSync(resolve(packages,'source-shas.txt'),'utf8').trim();
assert.equal(manifest,[
  'stay 5cd4353bd4e95522d01a4eaf3cedab68a3a0399a',
  'trans fb5fb5aceec586a171aba58b93593d859d28d231',
  'wisata 50442e84425a71079462715dd6e714895264b90f',
].join('\n'));
const require=createRequire(dependencies+'/package.json');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {build:loadModule}=require('esbuild');
const names={STY:'hotel',TRN:'transport',WIS:'wisata'};
const ports={STY:8790,TRN:8792,WIS:8791};
const internalHosts={'jogjastay-interop-02.jogjawisata.workers.dev':'STY','jogjatrans-interop-02.jogjawisata.workers.dev':'TRN','jogjawisata-interop-staging.vercel.app':'WIS'};
const origins=Object.entries(internalHosts);
const ids=Object.keys(names);
const peers=id=>ids.filter(peer=>peer!==id);
const url=id=>'http://127.0.0.1:'+ports[id];
const token=()=>randomBytes(32).toString('hex');
const credentials=Object.fromEntries(ids.flatMap(sender=>peers(sender).map(receiver=>[sender+receiver,token()])));
const password=token();
const bindings=id=>({
  BOOKING_EVENT_SCOPE:'staging',CATALOG_EVENT_SYNC_ENABLED:'true',BOOKING_EVENT_SYNC_ENABLED:'false',
  BOOKING_EVENT_CANONICAL_ENABLED:'false',
  BOOKING_EVENT_FEED_KEYS:peers(id).map(peer=>names[peer]+':'+credentials[id+peer]).join(','),
  ...Object.fromEntries(peers(id).map(peer=>['BOOKING_EVENT_'+names[peer].toUpperCase()+'_TOKEN',credentials[peer+id]])),
});
const pulls=[];
function outbound(receiver){
  return async request=>{
    const target=new URL(request.url);
    const sender=internalHosts[target.hostname];
    if(!sender||sender===receiver||target.protocol!=='https:'||target.port||request.method!=='GET'||target.pathname!=='/api/v1/interop/catalog-events')
      return new Response('Outbound network disabled',{status:503});
    assert.equal(request.headers.get('authorization'),'Bearer '+credentials[sender+receiver]);
    pulls.push(sender+receiver);
    return fetch(url(sender)+target.pathname+target.search,{headers:request.headers,redirect:'error',signal:AbortSignal.timeout(8000)});
  };
}
const staySource=resolve(packages,'hotel'),transSource=resolve(packages,'transport');
const {outputFiles}=await loadModule({entryPoints:[resolve(staySource,'src/worker.mjs')],bundle:true,format:'esm',write:false});
const common={host:'127.0.0.1',d1Databases:{DB:'disposable-catalog'}};
const stay=new Miniflare(convertV4MiniflareOptions({...common,port:ports.STY,compatibilityDate:'2026-11-19',
  modules:true,script:outputFiles[0].text,outboundService:outbound('STY'),bindings:{...bindings('STY'),ADMIN_PASSWORD:password}}));
const build=resolve(packages,'build');
const trans=new Miniflare(convertV4MiniflareOptions({...common,port:ports.TRN,compatibilityDate:'2026-11-01',
  modulesRoot:build,modules:[{type:'ESModule',path:resolve(build,'index.js')},{type:'CompiledWasm',path:resolve(build,'index_bg.wasm')}],
  outboundService:outbound('TRN'),bindings:{...bindings('TRN'),JOGJATRANS_STAFF_PASSWORD:password}}));
const state=mkdtempSync(resolve('.','.pm030-catalog-'));
const app=spawn(python,['-c',readFileSync(new URL('./pm030-catalog-local-wisata.py',import.meta.url),'utf8')],{
  cwd:resolve(packages,'wisata'),env:{PATH:process.env.PATH,DB_PATH:resolve(state,'wisata-catalog.sqlite'),
    SECRET_KEY:token(),ADMIN_TOKEN:password,WEBHOOK_URLS:'',PM030_CATALOG_LOCAL:'true',...bindings('WIS')},
  stdio:['ignore','ignore','pipe'],
});
let startup='';
app.stderr.on('data',chunk=>{if(startup.length<5000)startup+=chunk.toString();});
const report={scope:'DISPOSABLE_ACTUAL_CATALOG_PEER_DELIVERY',approvedPackageArtifact:15628619813,observedAt:new Date().toISOString(),directions:[]};
async function call(id,path,{headers={},body,method=body?'POST':'GET',status=200}={}){
  const r=await fetch(url(id)+path,{method,headers:{Origin:url(id),...headers,...(body?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(12000),
    ...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(r.status,status,id+' '+path);
  return r;
}
async function ready(){
  for(let count=0;count<25;count++){
    if(app.exitCode!==null)throw Error(startup);
    if(await fetch(url('WIS')+'/api/v1/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false))return;
    await wait(200);
  }
  throw Error('Wisata local startup timed out');
}
async function login(id,path){
  const response=await call(id,path,{body:{username:'admin',password}});
  const cookie=response.headers.get('set-cookie')?.split(';',1)[0];
  assert.ok(cookie);
  return {Cookie:cookie};
}
async function collected(db){
  const {results}=await db.prepare('SELECT provider,payload FROM catalog_event_inbox ORDER BY provider,sequence').all();
  return {events:results.map(row=>JSON.parse(row.payload))};
}
async function proveDirections(outbox,inbox){
  for(const sender of ids)for(const receiver of peers(sender)){
    const direction=report.directions.find(x=>x.sender===sender&&x.receiver===receiver);
    const byId=new Map(inbox[receiver].events.filter(x=>x.provider===names[sender]).map(e=>[e.eventId,e]));
    assert.equal(byId.size,outbox[sender].events.length,sender+'→'+receiver);
    for(const event of outbox[sender].events)assert.deepEqual(byId.get(event.eventId),event);
    direction.persisted=byId.size;
    direction.delivery='PASS_PERSISTED_DISPOSABLE_INBOX';
  }
}
try{
  await ready();
  const dbStay=await stay.getD1Database('DB'),dbTrans=await trans.getD1Database('DB');
  await loadFixtureDb(dbStay,staySource,['schema.sql','seed.sql']);
  await loadFixtureDb(dbTrans,transSource,['schema.sql']);
  // Seeded room rows are disposable; add three catalog events via each app's own triggers.
  await dbStay.prepare('DELETE FROM catalog_event_outbox').run();
  for(const room of ['R0801','R0802','R0901'])
    await dbStay.prepare('UPDATE rooms SET price_per_night=price_per_night+1 WHERE id=?').bind(room).run();
  for(const vehicle of ['HONDA_VARIO_125','NMAX','SCOOPY'])
    await dbTrans.prepare("INSERT INTO rental_stock_overrides(vehicle_id,stock,updated_at) VALUES(?,3,datetime('now'))").bind(vehicle).run();
  for(const sender of ids)for(const receiver of peers(sender)){
    await call(sender,'/api/v1/interop/catalog-events?after=0&limit=2',{status:401});
    const read=async(remote,secret,status)=>{
      const target=new URL(remote);
      assert.equal(internalHosts[target.hostname],sender);
      const r=await call(sender,target.pathname+target.search,{status,headers:{Authorization:'Bearer '+secret}});
      if(status!==200)return;
      assert.match(r.headers.get('cache-control')??'',/no-store/i);
      return r.json();
    };
    const direction=await auditDirection({sender,receiver},credentials[sender+receiver],read);
    assert.equal(direction.result,'PASS_AUTHENTICATED_FEED_READ',sender+'→'+receiver);
    assert.equal(direction.paginationEvidence,'NONEMPTY_NEXT_PAGE');
    report.directions.push(direction);
  }
  const staff={STY:await login('STY','/api/v1/auth/login'),TRN:await login('TRN','/api/v1/staff/login'),WIS:{'X-Admin-Token':password}};
  const routes={STY:'/api/v1/admin/catalog-events',TRN:'/api/v1/staff/catalog-events',WIS:'/api/v1/admin/catalog-events'};
  const outbox=Object.fromEntries(await Promise.all(origins.map(async([,sender])=>[sender,await (await call(sender,'/api/v1/interop/catalog-events?after=0&limit=50',{
    headers:{Authorization:'Bearer '+credentials[sender+peers(sender)[0]]},
  })).json()])));
  const collect=async()=>({
    STY:await collected(dbStay),TRN:await collected(dbTrans),
    WIS:{events:(await (await call('WIS','/api/v1/admin/interop-monitor',{headers:staff.WIS})).json()).incomingCatalogEvents},
  });
  for(let attempt=0;attempt<2;attempt++){
    for(const receiver of ids)await call(receiver,routes[receiver]+'/sync',{method:'POST',headers:staff[receiver]});
    await proveDirections(outbox,await collect());
  }
  assert.deepEqual([...new Set(pulls)].sort(),['STYTRN','TRNSTY','WISSTY','WISTRN']);
  report.complete=true;
}catch(error){
  report.complete=false;
  report.error=error.message;
  process.exitCode=1;
}finally{
  const exit=once(app,'exit');
  if(app.exitCode===null){app.kill();await exit;}
  await Promise.allSettled([stay.dispose(),trans.dispose()]);
  rmSync(state,{recursive:true,force:true});
  writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
