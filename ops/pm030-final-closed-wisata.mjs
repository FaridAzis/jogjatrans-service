// Isolated JogjaWisata staging project only. Do not use for the normal project.
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp',team='team_g40r9bEhsqcHxL9YzC0pyesl';
const name='jogjawisata-interop-staging',host=name+'.vercel.app',previous='dpl_32osyB4kLiga2assTC4C8sGHJJyX';
const sha='ca843d56bb921c329ab109544a06152b0f45c08d';
const token=process.env.VERCEL_STAGING_TOKEN;
assert.ok(token,'Protected Vercel staging token required');
const e={scope:'dedicated staging project only; no transaction activation',candidate:sha,previous,checks:[],result:'PENDING'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opts={}){
 const url=new URL(path,'https://api.vercel.com');
 assert.equal(url.origin,'https://api.vercel.com');url.searchParams.set('teamId',team);
 const r=await fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(45000),headers:{Authorization:'Bearer '+token,Accept:'application/json',...opts.headers}});
 assert.ok(r.ok,'Vercel API HTTP '+r.status+' '+url.pathname);const raw=await r.text();return raw?JSON.parse(raw):{};
}
async function getDeployment(id){return api('/v13/deployments/'+encodeURIComponent(id));}
async function verifyProject(){
 const p=await api('/v9/projects/'+project);
 assert.equal(p.id,project);assert.equal(p.name,name);assert.equal(p.accountId,team);
 const d=await api('/v9/projects/'+project+'/domains');
 assert.ok(Array.isArray(d.domains)&&d.domains.some(x=>x.name===host));
 assert.ok(d.domains.every(x=>x.name===host||(x.name.startsWith(name+'-')&&x.name.endsWith('.vercel.app'))),'Unexpected public domain; stop');
 const {envs}=await api('/v10/projects/'+project+'/env?decrypt=false');
 assert.ok(Array.isArray(envs));const selected=envs.filter(x=>x.target?.includes('production'));
 const plain=key=>{const a=selected.filter(x=>x.key===key);assert.equal(a.length,1,'Missing or ambiguous setting '+key);assert.equal(a[0].type,'plain');return a[0].value;};
 const required={WISATA_STAGING_ONLY:'true',TURSO_DATABASE_URL:'libsql://jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io',HOTEL_API_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',TRANSPORT_API_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',ADDON_HOTEL_URL:'https://jogjastay-interop-02.jogjawisata.workers.dev',ADDON_TRANSPORT_URL:'https://jogjatrans-interop-02.jogjawisata.workers.dev',BOOKING_EVENT_SCOPE:'staging',BOOKING_EVENT_STAGING_DIAGNOSTICS:'false',ADDON_ENABLED:'false',INTEROP_CANCEL_ENABLED:'false',BASKET_CANCEL_ENABLED:'false',BASKET_REVIEW_RETRY_ENABLED:'false',INTEROP_CORRELATION_ENABLED:'false',BOOKING_EVENT_CANONICAL_ENABLED:'false',BOOKING_EVENT_SYNC_ENABLED:'false',CATALOG_EVENT_SYNC_ENABLED:'false',BASKET_RECOVERY_ENABLED:'false'};
 for(const [key,value] of Object.entries(required))assert.ok(plain(key)===value,'Unexpected staging setting '+key);
 for(const key of ['TURSO_AUTH_TOKEN','SECRET_KEY','INTEROP_OFFER_SIGNING_KEY','PARTNER_KEYS'])assert.ok(selected.some(x=>x.key===key&&['encrypted','sensitive','secret'].includes(x.type)),'Missing existing protected binding '+key);
 for(const item of selected.filter(x=>/STAGING_E[46]|FAILPOINT|WEBHOOK_URLS/.test(x.key)))assert.ok(item.type==='plain'&&['','false'].includes(item.value),'Unexpected fault or webhook setting '+item.key);
}
function files(dir,base=''){
 return readdirSync(dir,{withFileTypes:true}).flatMap(x=>{
  const f=base?base+'/'+x.name:x.name,p=join(dir,x.name);
  assert.ok(!x.isSymbolicLink()&&!x.name.startsWith('.env')&&!f.startsWith('.git/')&&!f.endsWith('.sqlite')&&!f.endsWith('.db'),'Unexpected package entry');
  return x.isDirectory()?files(p,f):[{file:f,bytes:readFileSync(p)}];
 });
}
try{
 await verifyProject();
 const old=await getDeployment(host);assert.equal(old.id??old.uid,previous);assert.equal(old.projectId,project);assert.equal(old.readyState,'READY');
 e.checks.push('Exact staging project, prior alias, database, peers and closed gates verified');
 const entries=files('wisata');assert.ok(entries.some(x=>x.file==='app.py')&&entries.some(x=>x.file==='public/index.html')&&entries.some(x=>x.file==='vercel.json'));
 const cfg=JSON.parse(entries.find(x=>x.file==='vercel.json').bytes.toString());assert.ok(!cfg.crons?.length);
 const refs=[];
 for(let i=0;i<entries.length;i+=5)await Promise.all(entries.slice(i,i+5).map(async f=>{
  const digest=createHash('sha1').update(f.bytes).digest('hex');
  await api('/v2/now/files',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-vercel-digest':digest},body:f.bytes});
  refs.push({file:f.file,sha:digest,size:f.bytes.length});
 }));
 refs.sort((a,b)=>a.file.localeCompare(b.file));
 e.files=refs.length;e.checks.push('Reviewed source files uploaded by SHA1');
 await verifyProject();assert.equal((await getDeployment(host)).id??(await getDeployment(host)).uid,previous);
 // Vercel serving slot named production belongs ONLY to this dedicated non-production project.
 const d=await api('/v13/deployments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,project,target:'production',files:refs,meta:{githubCommitSha:sha,pm030Scope:'isolated-staging-closed'}})});
 e.deployment=d.id??d.uid;assert.match(e.deployment??'',/^dpl_/);
 let state;
 for(let i=0;i<90;i++){state=await getDeployment(e.deployment);if(['READY','ERROR','CANCELED'].includes(state.readyState))break;await sleep(10000);}
 assert.equal(state.readyState,'READY');assert.equal(state.projectId,project);assert.equal(state.meta?.githubCommitSha,sha);
 let alias;
 for(let i=0;i<24;i++){alias=await getDeployment(host);if((alias.id??alias.uid)===e.deployment)break;await sleep(5000);}
 assert.equal(alias.id??alias.uid,e.deployment,'Staging alias not assigned to exact reviewed candidate');
 await verifyProject();
 let ready=false;
 for(let i=0;i<12;i++){try{const r=await fetch('https://'+host+'/api/v1/readiness',{redirect:'error',signal:AbortSignal.timeout(45000)});const j=await r.json();if(r.status===200&&j.ready&&j.durableStorage&&j.simulation){ready=true;break;}}catch{}await sleep(10000);}
 assert.ok(ready,'Durable staging readiness failed; operator inspect before any further writes');
 for(const path of ['/','/api/v1/health','/api/v1/destinations']){const r=await fetch('https://'+host+path,{redirect:'error',signal:AbortSignal.timeout(45000)});assert.equal(r.status,200);}
 e.checks.push('Exact staging alias READY; durable readiness, home, health and destinations HTTP 200');
 e.result='PASS_CLOSED_DEPLOYMENT';
}finally{writeFileSync('pm030-final-wisata-deployment.json',JSON.stringify(e,null,2)+'\n');}
