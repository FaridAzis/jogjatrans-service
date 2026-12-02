import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync('web/v2.js','utf8');
const start=source.indexOf('  function renderOriginReceipt(');
const end=source.indexOf('  async function loadOriginAddons(',start);
assert.ok(start>=0&&end>start);
const render=new Function('safe','money',source.slice(start,end)+'\nreturn renderOriginReceipt;')(String,String);
function receipt(status,state,paymentState){
 const root={innerHTML:'',closest:()=>null,querySelector:()=>null};
 render(root,{status,order:{rentalTotal:100,totalPrice:150,allocatedTotal:100,pendingAllocation:50,paymentState:'paid',recoveryAvailable:true},addons:[{provider:'hotel',state,paymentState,totalPrice:50,voucherCode:'FIXTURE-PROOF'}]},()=>{},null,null,null);
 return root.innerHTML;
}
test('cancelled receipt never offers recovery or active booking proof',()=>{
 const html=receipt('CANCELLED','CANCELLED','paid');
 assert.match(html,/Pesanan dibatalkan/);
 assert.doesNotMatch(html,/data-origin-reconcile|Jangan membuat pembayaran baru|FIXTURE-PROOF/);
});
test('unknown confirmation retains reconciliation without exposing proof',()=>{
 const html=receipt('UNKNOWN','UNKNOWN','paid');
 assert.match(html,/data-origin-reconcile/);
 assert.doesNotMatch(html,/FIXTURE-PROOF/);
});
test('paid confirmed line retains booking proof',()=>{
 assert.match(receipt('CONFIRMED','CONFIRMED','paid'),/Bukti pemesanan FIXTURE-PROOF/);
});
