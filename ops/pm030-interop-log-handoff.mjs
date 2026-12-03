// Encrypted handoff helper; no remote mutations. Import into approved staging rotation only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const tokenNames=Object.freeze(['INTEROP_LOG_HOTEL_TOKEN','INTEROP_LOG_TRANSPORT_TOKEN','INTEROP_LOG_WISATA_TOKEN']);
export const providerSecretName='INTEROP_LOG_READ_TOKEN';
const stagingLogReaders = {
 INTEROP_LOG_HOTEL_TOKEN:'https://jogjastay-interop-02.jogjawisata.workers.dev',
 INTEROP_LOG_TRANSPORT_TOKEN:'https://jogjatrans-interop-02.jogjawisata.workers.dev',
 INTEROP_LOG_WISATA_TOKEN:'https://jogjawisata-interop-staging.vercel.app'
};

function validateReaders(tokens){
 assert.deepEqual(Object.keys(tokens).sort(),[...tokenNames].sort());
 assert.ok(Object.values(tokens).every(value=>/^[A-Za-z0-9_-]{48}$/.test(value)),'Invalid reader format');
 assert.equal(new Set(Object.values(tokens)).size,3,'Reader credentials must be distinct');
}

export async function verifyLogReaders(tokens,request=fetch){
 validateReaders(tokens);
 const evidence=[];
 for(const name of tokenNames){
  const url=new URL('/api/v1/interop/log?limit=1',stagingLogReaders[name]);
  const check=async(url,token,status)=>{
   const headers={Accept:'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   let response;
   try{
    response=await request(url.href,{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
   }catch{throw Error('Log reader request failed for '+name);}
   assert.equal(response.status,status,'Unexpected log reader HTTP status for '+name);
   if(status===200){
    try{return await response.json();}catch{throw Error('Invalid log response JSON for '+name);}
   }
   await response.body?.cancel();
  };
  await check(url,null,401);
  await check(url,randomBytes(36).toString('base64url'),401);
  const page=await check(url,tokens[name],200);
  const validPage=page=>{
   assert.ok(Array.isArray(page?.logs)&&page.logs.length<=1&&typeof page.hasMore==='boolean','Invalid log page for '+name);
   assert.ok(page.logs.length?/^\d{20}$/.test(page.nextCursor)&&page.logs[0].log_id===page.nextCursor:
    page.nextCursor===null&&!page.hasMore,'Invalid log cursor for '+name);
  };
  validPage(page);
  if(page.nextCursor){
   url.searchParams.set('after',page.nextCursor);
   const next=await check(url,tokens[name],200);
   validPage(next);
   assert.ok(!page.hasMore||next.logs.length,'Missing log page for '+name);
   if(next.nextCursor)assert.ok(next.nextCursor>page.nextCursor,'Log cursor failed to advance for '+name);
  }
  evidence.push({reader:name,authenticated:200,anonymous:401,unrecognized:401,
   pagination:page.nextCursor?'VERIFIED':'NO_LOG_SAMPLE'});
 }
 return evidence;
}

export function validateRecipient(recipient){
 assert.match(recipient??'',/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/,'A confirmed native age public recipient is required');
}
export function newLogReaders(){
 const values=Object.fromEntries(tokenNames.map(name=>[name,randomBytes(36).toString('base64url')]));
 assert.equal(new Set(Object.values(values)).size,3);
 return values;
}
export function encryptedHandoff({recipient,tokens,output}){
 validateRecipient(recipient);
 assert.match(output,/^[A-Za-z0-9_-]+\.age$/,'Use a local ciphertext-only output');
 assert.ok(!existsSync(output),'Never overwrite an existing encrypted handoff');
 validateReaders(tokens);
 // No raw token file, shell interpolation, command-line token, or console output.
 const input=JSON.stringify({scope:'staging-only interop log read',tokens});
 const r=spawnSync('age',['--encrypt','--recipient',recipient,'--output',output],{input,encoding:'utf8',stdio:['pipe','ignore','pipe'],timeout:30000});
 assert.equal(r.status,0,'Encryption failed; no credential may be installed');
 assert.ok(existsSync(output),'Encrypted handoff missing; no credential may be installed');
 return output;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert.equal(process.argv[2],'--self-test','Helper cannot be invoked to generate live credentials directly');
 const a=newLogReaders(),b=newLogReaders();
 assert.deepEqual(Object.keys(a),tokenNames);
 assert.equal(new Set([...Object.values(a),...Object.values(b)]).size,6);
 assert.throws(()=>validateRecipient(''));
 assert.throws(()=>validateRecipient('AGE-SECRET-KEY-1FAKE'));
 assert.throws(()=>encryptedHandoff({recipient:'invalid',tokens:a,output:'test.age'}));
 console.log('PASS_LOG_HANDOFF_HELPER_SELFTEST (no live credentials generated or installed)');
}
