import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('web/v2.js','utf8');
const begin=js.indexOf('  // INTEROP_V8:'),end=js.indexOf('\n  function login(){',begin);
const app=js.slice(begin,end);
test('Hotel results use plural state.hotels, matching rendered Hotel tab',()=>{
 assert.match(app,/const collectionKey=spec\.type==='hotel'\?'hotels':spec\.type/);
 assert.match(app,/const getRows=type=>type==='hotel'\?state\.hotels/);
 assert.match(app,/state\[collectionKey\]=spec\.type==='transport'\?/);
 assert.match(app,/state\.status\[spec\.type\]=state\[collectionKey\]\.length\?'ready':'empty'/);
 assert.match(app,/state\[collectionKey\]=\[\];state\.status\[spec\.type\]='error'/);
 assert.doesNotMatch(app,/state\[spec\.type\]=/);
});
test('mapping covers Hotel, Wisata and Rental keys as seen by renderResults',()=>{
 const source=app.match(/const collectionKey=(spec\.type==='hotel'\?'hotels':spec\.type);/);
 assert.ok(source,'Collection key logic missing');
 const map=new Function('spec','return '+source[1]);
 assert.equal(map({type:'hotel'}),'hotels');
 assert.equal(map({type:'wisata'}),'wisata');
 assert.equal(map({type:'transport'}),'transport');
});
