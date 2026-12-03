import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {loadFixtureDb} from './pm030-local-d1.mjs';
import {runStay,runWisata} from './pm030-staging-e1.mjs';

const [packages,dependencies,python,output]=process.argv.slice(2).map(x=>resolve(x));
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
const {outputFiles}=await build({entryPoints:[resolve(hotelSource,'src/worker.mjs')],bundle:true,format:'esm',write:false});
const hotel=new Miniflare(convertV4MiniflareOptions({...common,port:8790,compatibilityDate:'2026-11-19',
 modules:true,script:outputFiles[0].text,outboundService:req=>partner(req,'wisata'),
 serviceBindings:{TRANSPORT_SERVICE:req=>partner(req,'transport')},
 bindings:{BOOKING_EVENT_SCOPE:'staging',LODGING_INTEROP_ENABLED:'true',LODGING_SIMULATED_PAYMENT_ENABLED:'true',
  LODGING_OFFER_SIGNING_KEY:secret(),TRANSPORT_INTEROP_ENABLED:'true',TRANSPORT_ORIGIN:origin.transport,TRANSPORT_PARTNER_TOKEN:tokens.stayTrans,
  TRANSPORT_SIMULATED_PAYMENT_ENABLED:'true',HOTEL_ORIGIN_CHECKOUT_ENABLED:'true',HOTEL_ORIGIN_CANCEL_ENABLED:'true',
  WISATA_INTEROP_CHECKOUT_ENABLED:'true',WISATA_INTEROP_ORIGIN:origin.wisata,WISATA_PARTNER_TOKEN:tokens.stayWisata,
  INTEROP_CANCEL_ENABLED:'true',INTEROP_CORRELATION_ENABLED:'true'},
}));
const trans=new Miniflare(convertV4MiniflareOptions({...common,port:8792,compatibilityDate:'2026-11-01',modulesRoot:built,
 modules:[{type:'ESModule',path:resolve(built,'index.js')},{type:'CompiledWasm',path:resolve(built,'index_bg.wasm')}],
 outboundService:()=>new Response(null,{status:503}),bindings:{BOOKING_EVENT_SCOPE:'staging',
 INTEROP_SIMULATED_PAYMENT_ENABLED:'true',INTEROP_CANCEL_ENABLED:'true',INTEROP_CANCEL_REFUND_PERCENT:'90',
 INTEROP_OFFER_SIGNING_KEY:secret(),INTEROP_PARTNER_HOTEL_TOKEN:tokens.stayTrans,INTEROP_PARTNER_WISATA_TOKEN:tokens.wisataTrans},
}));
const state=mkdtempSync(resolve('.','.pm030-acceptance-local-'));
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
const report={scope:'DISPOSABLE_NATIVE_E1_EXACT_REVIEWED_CANDIDATES',packageArtifact:15628619813,observedAt:new Date().toISOString(),cases:[]};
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
 await h.prepare('INSERT INTO api_clients(name,token_hash,token_prefix) VALUES(?,?,?)')
  .bind('fixture-wisata',createHash('sha256').update(tokens.wisataStay).digest('hex'),'local').run();
 await loadFixtureDb(await trans.getD1Database('DB'),transportSource,['schema.sql']);
 const stay=client('hotel'),wisata=client('wisata');
 const makeIdentity=provider=>({name:'PM030-'+provider+'-E1-LOCAL',email:'pm030-'+provider.toLowerCase()+'-e1-local@example.test'});
 for(const [provider,call,date] of [['STY',runStay,'2027-02-21'],['WIS',runWisata,'2027-02-25']]){
  const evidence={provider};
  try{
   await call({stay,wisata,date,nextDate:'2027-02-23',identity:makeIdentity(provider),evidence});
   evidence.result='PASS';
  }catch(error){
   evidence.result='FAIL';
   evidence.diagnostic=error.message;
   evidence.line=error.stack?.split('\n').find(l=>l.includes('pm030-staging-e1.mjs'))?.trim();
   evidence.recent=probeLog.slice(-6);
   process.exitCode=1;
  }
  report.cases.push(evidence);
 }
}finally{
 if(app.exitCode===null){const stopped=once(app,'exit');app.kill();await stopped;}
 await Promise.allSettled([hotel.dispose(),trans.dispose()]);
 rmSync(state,{recursive:true,force:true});
 writeFileSync(output,JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
}
