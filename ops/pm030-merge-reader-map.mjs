// Operator-only offline utility. No API calls, deployment, or secret logging.
// Input files must be regular private files (0600 or stricter) outside the repository.
// Output is created exclusively at 0600. Never commit any input/output file.
import {readFileSync,writeFileSync,lstatSync} from 'node:fs';
import {resolve} from 'node:path';
function mergeReaderMap(provider,oldMap,newToken){
 const peerLists={hotel:['transport','wisata'],transport:['hotel','wisata'],wisata:['hotel','transport']};
 const peers=peerLists[provider];
 if(!peers)throw Error('Invalid provider');
 const valid=v=>typeof v==='string'&&v.length>=32&&v.length<=256&&!/[\s\x00-\x1f\x7f,]/.test(v);
 if(!/^[a-f0-9]{64}$/.test(newToken))throw Error('New token must be 64 lowercase hex characters');
 if(typeof oldMap!=='string'||!oldMap.trim())throw Error('Original reader map required');
 const entries=oldMap.trim().split(',').map(s=>{const i=s.indexOf(':');if(i<1)throw Error('Invalid reader map entry');return [s.slice(0,i).trim(),s.slice(i+1).trim()];});
 const m=new Map();
 for(const [peer,value] of entries){if(![...peers,'itinerary'].includes(peer)||!valid(value)||m.has(peer)||[...m.values()].includes(value))throw Error('Original reader map invalid or duplicate');m.set(peer,value);}
 if(!peers.every(p=>m.has(p)))throw Error('Both prior provider readers must be preserved');
 if(m.has('itinerary')){if(m.get('itinerary')!==newToken)throw Error('Existing itinerary reader differs; explicit rotation approval required');return oldMap.trim();}
 if([...m.values()].includes(newToken))throw Error('New token must be distinct');
 return oldMap.trim()+',itinerary:'+newToken;
}
function tests(){
 const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
 for(const [provider,p,q] of [['hotel','transport','wisata'],['transport','hotel','wisata'],['wisata','hotel','transport']]){
  const old=p+':'+a+','+q+':'+b;
  const next=mergeReaderMap(provider,old,c);
  if(next!==old+',itinerary:'+c||mergeReaderMap(provider,next,c)!==next)throw Error('preservation or replay failed');
  for(const [map,token] of [[old,a],[p+':'+a,c],[old+',itinerary:'+a,c],[old+',itinerary:'+'d'.repeat(64),c],[old+',unknown:'+c,c],[old+', '+p+':'+c,c],[old,'bad']]){
   let rejected=false;try{mergeReaderMap(provider,map,token)}catch{rejected=true}if(!rejected)throw Error('Unsafe case not rejected');
  }
 }
 return 'PASS_OFFLINE_READER_MAP_MERGE: three providers, preservation, idempotency, rejection of duplicate/missing/conflicting readers';
}
function readPrivate(path){
 const s=lstatSync(path);
 if(!s.isFile()||s.isSymbolicLink()||(s.mode&0o077)!==0||s.size>16384)throw Error('Private regular file required');
 return readFileSync(path,'utf8').trim();
}
try{
 if(process.argv[2]==='--self-test')console.log(tests());
 else{
  const [provider,oldFile,tokenFile,out]=process.argv.slice(2);
  if(!provider||!oldFile||!tokenFile||!out||new Set([oldFile,tokenFile,out].map(p=>resolve(p))).size!==3)throw Error('Usage: node pm030-merge-reader-map.mjs hotel|transport|wisata old-private-file token-private-file new-private-file');
  const result=mergeReaderMap(provider,readPrivate(oldFile),readPrivate(tokenFile));
  writeFileSync(out,result+'\n',{mode:0o600,flag:'wx'});
  console.log('Reader map validated; prior entries preserved. Private output created. No staging configuration changed.');
 }
}catch(e){console.error(e.code?'Private file operation failed; no secret output':e.message);process.exitCode=1;}
