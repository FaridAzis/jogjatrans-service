import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const a=js.indexOf('  // INTEROP_V8:'),b=js.indexOf('\n  function login(){',a);
const services=js.slice(a,b);
test('Hotel API called once in each refresh, without a duplicate racing request',()=>{
  assert.equal((services.match(/\{type:'hotel',url:/g)||[]).length,1);
  assert.equal((services.match(/\{type:'wisata',url:/g)||[]).length,1);
  assert.equal((services.match(/\{type:'transport',url:/g)||[]).length,1);
});
test('functional interoperability continues from rental confirmation without secret exposure',()=>{
  assert.match(js,/const addonFollowupUrl='\/layanan\?'/);
  assert.match(js,/vehicleId:vehicle\.id,type:vehicle\.type,startDate:values\.startDate,endDate:values\.endDate/);
  assert.match(js,/Cari Hotel & Wisata/);
  assert.doesNotMatch(js,/addonFollowupUrl[^\n]*accessToken/);
  assert.doesNotMatch(js,/addonFollowupUrl[^\n]*customerPhone/);
});
test('linked rental context opens hotel suggestions, preserving backend-owned booking flows',()=>{
  assert.match(services,/relatedVehicleId/);
  assert.match(services,/selectTab\(relatedVehicleId\?'hotel':'transport'\)/);
  assert.match(services,/state\.status\[spec\.type\]=state\[collectionKey\]\.length\?'ready':'empty'/);
  assert.match(services,/tidak membuat reservasi/);
});
