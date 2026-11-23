import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const js=readFileSync('web/v2.js','utf8');
const a=js.indexOf('// HOTEL_UI_RECOVERY_BEGIN');
const b=js.indexOf('// HOTEL_UI_RECOVERY_END',a);
assert.ok(a>0&&b>a,'Hotel UI recovery helper harus ada');
const body=js.slice(a,b).replace('// HOTEL_UI_RECOVERY_BEGIN','');
const make=api=>new Function('api',body+'\nreturn loadHotelWithRecovery;')(api);
const hotel=(city,id='H11')=>({hotelId:id,name:'Hotel Contoh',city,area:'Area'});
const sample=city=>({city,hotels:[hotel(city)],total:1});
const url='/api/v1/integrations/hotels?city=Sleman';

test('Hotel tersedia: tampil dari API, satu request dan no-store',async()=>{
 const calls=[];
 const fn=make(async(u,opts)=>{calls.push({u,opts});return sample('Sleman')});
 const result=await fn(url,'Sleman');
 assert.equal(result.hotels.length,1);
 assert.equal(calls.length,1);
 assert.equal(calls[0].opts.cache,'no-store');
});

test('Hotel sempat 0 lalu pulih: retry dengan cache busting',async()=>{
 const calls=[];
 const fn=make(async(u)=>{calls.push(u);return calls.length===1?{city:'Sleman',hotels:[],total:0}:sample('Sleman')});
 assert.equal((await fn(url,'Sleman')).hotels.length,1);
 assert.equal(calls.length,2);
 assert.match(calls[1],/jt_refresh=/);
});

test('Hotel respons 502 sementara dipulihkan tanpa merusak Wisata/Rental',async()=>{
 let n=0;
 const fn=make(async()=>{if(++n===1){const e=new Error('HTTP 502');e.status=502;throw e;}return sample('Sleman')});
 assert.equal((await fn(url,'Sleman')).total,1);
 assert.equal(n,2);
 assert.match(js,/spec.type==='hotel'\?await loadHotelWithRecovery\(spec.url,region\):await api\(spec.url,\{cache:'no-store'\}\)/);
});

test('Hotel seluruh retry kosong menimbulkan error; tidak dianggap daftar 0 yang sukses',async()=>{
 let calls=0;
 const fn=make(async()=>{calls++;return {city:'Sleman',hotels:[],total:0}});
 await assert.rejects(fn(url,'Sleman'),/mengembalikan 0 hotel/);
 assert.equal(calls,3);
 assert.match(js,/Muat ulang dari API/);
});

test('Hotel salah wilayah dan format rusak ditolak',async()=>{
 const mismatch=make(async()=>({city:'Bantul',hotels:[hotel('Bantul')],total:1}));
 await assert.rejects(mismatch(url,'Sleman'),/wilayah berbeda/);
 const corrupt=make(async()=>({city:'Sleman',hotels:[{hotelId:'',name:'x',city:'Sleman'}],total:1}));
 await assert.rejects(corrupt(url,'Sleman'),/tidak valid/);
 const count=make(async()=>({city:'Sleman',hotels:[hotel('Sleman')],total:0}));
 await assert.rejects(count(url,'Sleman'),/Jumlah hotel tidak konsisten/);
});

test('HTTP 400 tidak dicoba ulang tanpa alasan',async()=>{
 let n=0;const fn=make(async()=>{n++;const e=new Error('HTTP 400');e.status=400;throw e;});
 await assert.rejects(fn(url,'Sleman'),/HTTP 400/);
 assert.equal(n,1);
});

test('Hotel tetap satu spesifikasi API, tidak ada booking lintas layanan palsu',()=>{
 const area=js.slice(js.indexOf('// INTEROP_V8:'),js.indexOf('\n  function login(){'));
 assert.equal((area.match(/\{type:'hotel',url:/g)||[]).length,1);
 assert.doesNotMatch(area,/method:'POST'/);
 assert.match(area,/selectTab\(relatedVehicleId\?'hotel':'transport'\)/);
});
