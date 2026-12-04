import assert from 'node:assert/strict';

export async function runE6Phase({provider,execute,rollback,diagnose}){
 assert.ok(['WIS','TRN'].includes(provider));
 const report={scenario:'E6',provider,result:'STARTED',restored:true,checkoutStarted:false};
 try{
  await execute(report);
 }catch(error){
  report.result='FAIL_E6_FLOW';
  if(diagnose)report.failedCheck=diagnose(error);
  if(Number.isInteger(error?.httpStatus))report.httpStatus=error.httpStatus;
  if(error?.apiCode)report.apiCode=error.apiCode;
 }
 let closure;
 try{closure=await rollback();}
 catch{closure={restored:false,providers:[]};}
 report.runtimeRestored=closure.restored===true;
 const passed=report.runtimeRestored&&report.restored&&['PASS_E6_HTTP_FLOW','PASS_TRN_E6_HTTP_FLOW'].includes(report.result);
 const safeToContinue=passed||(!report.checkoutStarted&&report.restored&&report.runtimeRestored);
 if(!passed&&['PASS_E6_HTTP_FLOW','PASS_TRN_E6_HTTP_FLOW'].includes(report.result))report.result='FAIL_E6_ROLLBACK';
 return {report,closure,passed,safeToContinue};
}
