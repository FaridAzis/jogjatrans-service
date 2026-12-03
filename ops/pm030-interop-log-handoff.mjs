// Encrypted handoff helper; no remote mutations. Import into approved staging rotation only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const tokenNames=Object.freeze(['INTEROP_LOG_HOTEL_TOKEN','INTEROP_LOG_TRANSPORT_TOKEN','INTEROP_LOG_WISATA_TOKEN']);
export const providerSecretName='INTEROP_LOG_READ_TOKEN';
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
 assert.deepEqual(Object.keys(tokens).sort(),[...tokenNames].sort());
 assert.ok(Object.values(tokens).every(v=>/^[A-Za-z0-9_-]{48}$/.test(v)));
 assert.equal(new Set(Object.values(tokens)).size,3);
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
