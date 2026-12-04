import assert from 'node:assert/strict';

export const closedStaging = Object.freeze({
 STY:'3704bcef-0422-432b-84e0-e585a88460b8',
 TRN:'4edfc2f3-959c-41ae-9c0d-074bd0878653',
 WIS:'dpl_qWpsDn9wgC9GYCaMb1wyVBmZenDZ',
});
export const readerWindowKeys = Object.freeze([
 'BOOKING_EVENT_ITINERARY_READER_START_AT','BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT',
]);

export function verifyInactiveReaderWindow(vars, now=Date.now()){
 const [start,end]=readerWindowKeys.map(key=>vars[key]);
 if(start===undefined&&end===undefined)return;
 assert.ok([start,end].every(value=>typeof value==='string'&&/^\d{10}$/.test(value))&&
  Number(start)<Number(end)&&Number(end)*1000<=now,'A configured reader window has not ended or is invalid');
}

export function compareInboxBaseline(before,after){
 const keys=['STY>TRN','STY>WIS','TRN>STY','TRN>WIS','WIS>STY','WIS>TRN'];
 function read(report){
  assert.equal(report.scope,'INTERNAL_BOOKING_INBOX_BASELINE_SINGLE_PROBE');
  assert.equal(report.rows.length,keys.length);
  const list=report.rows.map(({from,to,cursor,ok})=>{
   assert.equal(ok,true);
   assert.ok(Number.isSafeInteger(cursor)&&(cursor===0||cursor>1_000_000_000_000));
   return [from+'>'+to,cursor];
  });
  assert.deepEqual(list.map(([key])=>key).sort(),keys);
  return Object.fromEntries(list);
 }
 const current=read(after);
 assert.deepEqual(current,read(before),'Inbox cursor changed after the pinned baseline');
 return current;
}
