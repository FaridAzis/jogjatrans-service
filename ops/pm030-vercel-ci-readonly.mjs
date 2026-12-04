import {writeFileSync} from 'node:fs';
import {closedStaging} from './pm030-postrotation-baseline.mjs';

const token=process.env.VERCEL_STAGING_TOKEN;
const team='team_g40r9bEhsqcHxL9YzC0pyesl';
const project='prj_zmCIx1f1ETAUPvtOL85tamzOsvTp';
const alias='jogjawisata-interop-staging.vercel.app';
const checks={
 project:'/v9/projects/'+project,
 deployment:'/v13/deployments/'+closedStaging.WIS,
 alias:'/v13/deployments/'+alias,
 domains:'/v9/projects/'+project+'/domains',
 envMetadata:'/v10/projects/'+project+'/env?decrypt=false',
};

async function probe(check,path){
 if(!token)return {check,status:'MISSING_SECRET'};
 const url=new URL(path,'https://api.vercel.com');
 url.searchParams.set('teamId',team);
 try{
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
  const status=response.status;
  const requestId=response.headers.get('x-vercel-id');
  await response.body?.cancel();
  return {check,status,requestId:/^[a-zA-Z0-9:_-]{1,160}$/.test(requestId??'')?requestId:null};
 }catch{return {check,status:'NETWORK_ERROR'};}
}

const results=await Promise.all(Object.entries(checks).map(([check,path])=>probe(check,path)));
const evidence={scope:'STAGING_VERCEL_READ_ONLY_PERMISSION_MATRIX',
 result:results.every(row=>row.status===200)?'PASS_READ_ACCESS':'BLOCKED_READ_ACCESS',results};
// This read-access report is independent of the fixture audit. E1 retains its
// own runtime identity, environment and deployment checks before mutation.
writeFileSync('pm030-vercel-ci-readonly.json',JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify(evidence));
