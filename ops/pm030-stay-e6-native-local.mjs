import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {loadFixtureDb} from './pm030-local-d1.mjs';
import {runStay,observeScheduledRecovery} from './pm030-staging-e1.mjs';

const [packages,dependencies,python,output]=process.argv.slice(2).map(x=>resolve(x));
const manifest=readFileSync(resolve(packages,'source-shas.txt'),'utf8');
assert.ok(manifest.includes('stay 5cd4353bd4e95522d01a4eaf3cedab68a3a0399a')&&manifest.includes('wisata 50442e84425a71079462715dd6e714895264b90f'));
const require=createRequire(dependencies+'/package.json');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {build}=require('esbuild');
const hotelSource=resolve(packages,'hotel'),transportSource=resolve(packages,'transport'),built=resolve(packages,'build');
const origin={hotel:'https://jogjastay-interop-02.jogjawisata.workers.dev',transport:'https://jogjatrans-interop-02.jogjawisata.workers.dev',wisata:'https://jogjawisata-interop-staging.vercel.app'};
const local={hotel:'http://127.0.0.1:8790',transport:'http://127.0.0.1:8792',wisata:'http://127.0.0.1:8791'};
const secret=()=>randomBytes(32).toString('hex');
const tokens={stayTrans:secret(),stayWisata:secret(),wisataStay:secret(),wisataTrans:secret()};
async function partner(request,sender){
 const expected=new URL(origin[sender]),actual=new URL(request.url);
 if(expected.origin!==actual.origin||!actual.pathname.startsWith('/api/v1/interop/'))return new Response(null,{status:503});
 const response=await fetch(local[sender]+actual.pathname+actual.search,{method:request.method,headers:request.headers,
  ...(request.method==='POST'?{body:await request.text()}:{}),redirect:'error',signal:AbortSignal.timeout(8000)});
 return new Response(await response.arrayBuffer(),{status:response.status,headers:response.headers});
}
const common={host:'127.0.0.1',d1Databases:{DB:'disposable-native-e1'}};
const state=mkdtempSync(resolve('.','.pm030-e6-native-local-'));
const {outputFiles}=await build({entryPoints:[resolve(hotelSource,'src/worker.mjs')],bundle:true,format:'esm',write:false});
const hotelOptions=(id='')=>convertV4MiniflareOptions({...common,port:8790,compatibilityDate:'2026-11-19',d1Persist:resolve(state,'d1'),
 modules:true,script:outputFiles[0].text,outboundService:req=>partner(req,'wisata'),
 bindings:{BOOKING_EVENT_SCOPE:'staging',HOTEL_ORIGIN_CHECKOUT_ENABLED:'true',HOTEL_ORIGIN_CANCEL_ENABLED:'true',
  HOTEL_ORIGIN_RECOVERY_ENABLED:'true',HOTEL_ORIGIN_STAGING_E6_ENABLED:id?'true':'false',HOTEL_ORIGIN_STAGING_E6_BOOKING_ID:id,
  WISATA_INTEROP_CHECKOUT_ENABLED:'true',WISATA_INTEROP_ORIGIN:origin.wisata,WISATA_PARTNER_TOKEN:tokens.stayWisata,
  INTEROP_CANCEL_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true'},
});
const hotel=new Miniflare(hotelOptions());
const pythonSource=readFileSync(new URL('./pm030-catalog-local-wisata.py',import.meta.url),'utf8');
const app=spawn(python,['-c',pythonSource],{cwd:resolve(packages,'wisata'),env:{PATH:process.env.PATH,DB_PATH:resolve(state,'wisata-catalog.sqlite'),
 SECRET_KEY:secret(),ADMIN_TOKEN:secret(),PARTNER_KEYS:'hotel:'+tokens.stayWisata,INTEROP_OFFER_SIGNING_KEY:secret(),
 WEBHOOK_URLS:'',PM030_CATALOG_LOCAL:'true',INTEROP_DURABLE_STORAGE:'true',INTEROP_CANCEL_ENABLED:'true',
 BOOKING_EVENT_SCOPE:'staging',ADDON_ALLOW_LOCAL:'1',ADDON_ENABLED:'true',ADDON_HOTEL_URL:local.hotel,ADDON_TRANSPORT_URL:local.transport,
 ADDON_HOTEL_TOKEN:tokens.wisataStay,ADDON_TRANSPORT_TOKEN:tokens.wisataTrans,INTEROP_CORRELATION_ENABLED:'true',BASKET_CANCEL_ENABLED:'true',
 },stdio:'ignore'});
const probeLog=[];
function client(provider){
 return async(path,{method='GET',status=200,body,headers={}}={})=>{
  const options={method,headers:{Origin:origin[provider],...headers,...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})};
  const endpoint='/api/v1'+path;
  const r=provider==='hotel'?await hotel.dispatchFetch(origin.hotel+endpoint,options):await fetch(local.wisata+endpoint,options);
  const data=await r.json();
  probeLog.push({provider,path,code:data.code??data.error?.code??null,http:r.status});
  assert.equal(r.status,status,provider+' '+path+' '+JSON.stringify(data.code??data.error?.code??null));
  return data;
 };
}
const report={scope:'DISPOSABLE_NATIVE_STAY_E6_EXACT_REVIEWED_CANDIDATES',packageArtifact:15628619813,observedAt:new Date().toISOString(),cases:[]};
try{
 let ready=false;
 for(let tries=0;tries<30;tries++){
  assert.equal(app.exitCode,null);
  if(await fetch(local.wisata+'/api/v1/health').then(r=>r.ok).catch(()=>false)){ready=true;break;}
  await wait(200);
 }
 assert.equal(ready,true);
 const h=await hotel.getD1Database('DB');
 await loadFixtureDb(h,hotelSource,['schema.sql','seed.sql']);
 const stay=client('hotel'),wisata=client('wisata');
 const evidence={provider:'STY'};
 try{
  await runStay({stay,wisata,date:'2027-02-21',nextDate:'2027-02-23',
   identity:{name:'PM030-STY-E6-6021',email:'pm030-sty-e6-6021@example.test'},evidence,
   recovery:{
    scopeFault:async id=>hotel.setOptions(hotelOptions(id)),
    observe:async(initial,read,id)=>{
     const db=await hotel.getD1Database('DB');
     const config=await hotel.getWorker();
     const state=()=>db.prepare('SELECT state,attempts,deadline_ms AS deadlineMs FROM hotel_origin_recovery WHERE booking_id=?').bind(id).first();
     assert.equal((await state()).attempts,0);
     await db.prepare('UPDATE hotel_origin_recovery SET next_attempt_ms=? WHERE booking_id=?').bind(Date.now()-1,id).run();
     const scheduled=await config.scheduled({cron:'*/2 * * * *'});
     assert.equal(scheduled.outcome,'ok');
     return observeScheduledRecovery({initial,read,state,expectedUnknownPeer:'wisata',beforeDeadline:deadline=>Date.now()<deadline});
    },
   }});
  evidence.result='PASS_DISPOSABLE_STY_E6_SCHEDULED';
 }catch(error){
  evidence.result='FAIL';
  evidence.diagnostic=error.message;
  evidence.line=error.stack?.split('\n').slice(0,8).join('\n');
  evidence.recent=probeLog.slice(-6);
  process.exitCode=1;
 }
 report.cases.push(evidence);
}finally{
 if(app.exitCode===null){const stopped=once(app,'exit');app.kill();await stopped;}
 await hotel.dispose();
 rmSync(state,{recursive:true,force:true});
 writeFileSync(output,JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
}
