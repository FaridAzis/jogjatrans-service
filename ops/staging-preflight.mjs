// Read-only operator preflight. Never deploys, migrates, or reads secret values.
// Run only with the existing authorized Cloudflare staging operator credentials.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw Error('Set existing authorized credentials in your local environment; never paste them in chat.');
const root='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account);
const prod=new Set(['0f30817f-8752-4c67-8864-77565c5335c0','f125d151-21c3-4867-a0b8-bb3b01f90095']);
const specs=[
 {provider:'Stay',name:'jogjastay-interop-02',peer:'jogjatrans-interop-02',peerBinding:'TRANSPORT_SERVICE',candidate:'0ef74c6ec777c2ffbe9d3d471e50e539f15086d6',flags:['HOTEL_ORIGIN_CHECKOUT_ENABLED','HOTEL_ORIGIN_CANCEL_ENABLED','HOTEL_ORIGIN_RECOVERY_ENABLED','HOTEL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_LOG_ENABLED','BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','TRANSPORT_SIMULATED_PAYMENT_ENABLED','WISATA_INTEROP_CHECKOUT_ENABLED','LODGING_SIMULATED_PAYMENT_ENABLED','WEBHOOKS_ENABLED'],secrets:['LODGING_OFFER_SIGNING_KEY','TRANSPORT_PARTNER_TOKEN']},
 {provider:'Trans',name:'jogjatrans-interop-02',peer:'jogjastay-interop-02',peerBinding:'HOTEL_SERVICE',candidate:'d3e2d885ed80a44401ecabc7b5244a55c7152c7f',flags:['RENTAL_ORIGIN_CHECKOUT_ENABLED','RENTAL_ORIGIN_CANCEL_ENABLED','RENTAL_ORIGIN_RECOVERY_ENABLED','RENTAL_ORIGIN_REVIEW_RETRY_ENABLED','INTEROP_CANCEL_ENABLED','INTEROP_CORRELATION_ENABLED','INTEROP_LOG_ENABLED','BOOKING_EVENT_CANONICAL_ENABLED','BOOKING_EVENT_SYNC_ENABLED','CATALOG_EVENT_SYNC_ENABLED','INTEROP_SIMULATED_PAYMENT_ENABLED','HOTEL_DIRECT_BOOKING_ENABLED','WISATA_DIRECT_BOOKING_ENABLED'],secrets:['INTEROP_OFFER_SIGNING_KEY','INTEROP_PARTNER_HOTEL_TOKEN']}
];
async function get(path){
 const r=await fetch(root+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
 if(!r.ok)throw Error('Cloudflare read-only API HTTP '+r.status);
 const j=await r.json(); if(!j.success)throw Error('Cloudflare read-only API failure');
 return j.result;
}
function flag(b,name){
 const x=b.find(v=>v.name===name);
 if(!x)return 'unset';
 return x.type==='plain_text'&&['true','false'].includes(x.text)?x.text:'unverified';
}
async function inspect(s){
 const path='/workers/scripts/'+s.name;
 const name=s.name+'-demo-db';
 const [databases,settings,history]=await Promise.all([get('/d1/database?name='+encodeURIComponent(name)),get(path+'/settings'),get(path+'/deployments')]);
 const list=databases.filter(d=>d.name===name);
 const bindings=settings.bindings??[];
 const db=bindings.filter(b=>b.type==='d1');
 const peer=bindings.filter(b=>b.type==='service');
 const isolated=list.length===1&&!prod.has(list[0].uuid)&&db.length===1&&db[0].name==='DB'&&db[0].id===list[0].uuid;
 const peerIsolated=peer.length===1&&peer[0].name===s.peerBinding&&peer[0].service===s.peer;
 const versions=[...(history.deployments??history)].sort((a,b)=>b.created_on.localeCompare(a.created_on))[0]?.versions??[];
 const active=versions.length===1&&versions[0].percentage===100?versions[0]:null;
 let shaVerified=false, versionId=null;
 if(active){
  assert.match(active.version_id,/^[a-f0-9-]{36}$/i);
  versionId=active.version_id;
  const v=await get(path+'/versions/'+versionId);
  const message=v.annotations?.['workers/message']??'';
  shaVerified=message.includes(s.candidate);
 }
 const flags=Object.fromEntries(s.flags.map(k=>[k,flag(bindings,k)]));
 const secretPresence=Object.fromEntries(s.secrets.map(k=>[k,bindings.some(b=>b.name===k&&b.type==='secret_text')]));
 const scope=bindings.find(b=>b.name==='BOOKING_EVENT_SCOPE');
 const scopeSafe=!scope||(scope.type==='plain_text'&&scope.text==='staging');
 const peerOrigin='https://'+s.peer+'.jogjawisata.workers.dev';
 const wisataOrigin='https://jogjawisata-interop-staging.vercel.app';
 const originNames=s.provider==='Stay'?['TRANSPORT_ORIGIN','WISATA_API_BASE_URL','WISATA_INTEROP_ORIGIN']:['HOTEL_API_BASE_URL','WISATA_API_BASE_URL'];
 const originChecks=Object.fromEntries(originNames.map(k=>{const b=bindings.find(x=>x.name===k);return [k,!!b&&b.type==='plain_text'&&b.text===(k.startsWith('WISATA_')?wisataOrigin:peerOrigin)]}));
 return {provider:s.provider,worker:s.name,expectedDatabase:name,isolatedDatabase:isolated,isolatedPeer:peerIsolated,versionId,candidate:s.candidate,candidateAnnotationMatches:shaVerified,flags,scopeSafe,originChecks,secretPresence,preflightSafe:isolated&&peerIsolated&&scopeSafe&&Object.values(flags).every(v=>v==='false'||v==='unset')&&Object.values(originChecks).every(Boolean)};
}
const result={scope:'read-only configuration evidence, not acceptance',timestamp:new Date().toISOString(),providers:[]};
for(const s of specs){
 try{result.providers.push(await inspect(s));}
 catch(e){result.providers.push({provider:s.provider,worker:s.name,preflightSafe:false,error:e.message.startsWith('Cloudflare read-only API')?e.message:'Unable to verify staging configuration'});}
}
writeFileSync('cloudflare-staging-preflight.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
if(result.providers.some(x=>!x.preflightSafe))process.exitCode=1;
