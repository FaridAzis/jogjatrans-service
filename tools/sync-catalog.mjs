import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root=process.cwd();
const srcPath=resolve(root,'src/lib.rs');
const dataPath=resolve(root,'web/catalog.json');
const items=JSON.parse(readFileSync(dataPath,'utf8'));
const required=['id','name','type','category','transmission','seats','dailyPrice','driverDailyPrice','stock','description'];
if(!Array.isArray(items)||items.length<10)throw new Error('catalog.json tidak valid');
const ids=new Set();
for(const [i,v] of items.entries()){
  for(const k of required)if(v[k]===undefined||v[k]===null)throw Error(`Baris ${i}: ${k} belum diisi`);
  if(!/^[A-Z0-9_]+$/.test(v.id)||ids.has(v.id))throw Error(`ID kendaraan tidak valid/duplikat: ${v.id}`);
  ids.add(v.id);
  if(!['motor','mobil'].includes(v.type))throw Error('Jenis kendaraan tidak valid: '+v.name);
  if(!Number.isInteger(v.dailyPrice)||v.dailyPrice<0||!Number.isInteger(v.stock)||v.stock<0)throw Error('Harga atau stok tidak valid: '+v.name);
  if(v.type==='motor'&&v.driverDailyPrice!==0)throw Error('Motor harus tanpa sopir: '+v.name);
}
const s=x=>JSON.stringify(x);
const body=`const RENTAL_VEHICLES: [RentalVehicle; ${items.length}] = [\n${items.map(v=>`    RentalVehicle { id:${s(v.id)}, name:${s(v.name)}, kind:${s(v.type)}, category:${s(v.category)}, transmission:${s(v.transmission)}, seats:${v.seats}, daily_price:${v.dailyPrice}, driver_daily:${v.driverDailyPrice}, stock:${v.stock}, description:${s(v.description)} },`).join('\n')}\n];`;
const original=readFileSync(srcPath,'utf8');
const rex=/const RENTAL_VEHICLES: \[RentalVehicle; \d+\] = \[[\s\S]*?\n\];/;
if(!rex.test(original))throw Error('Blok RENTAL_VEHICLES di src/lib.rs tidak ditemukan. Tidak ada file diubah.');
const updated=original.replace(rex,body);
if(updated!==original)writeFileSync(srcPath,updated);
console.log(`Sinkron: ${items.length} model dari web/catalog.json → src/lib.rs`);
