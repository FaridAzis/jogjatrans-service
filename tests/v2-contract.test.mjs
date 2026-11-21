import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=path=>readFileSync(path,'utf8');
const vehicles=JSON.parse(read('web/catalog.json'));
const rust=read('src/lib.rs');
const sql=read('db/schema.sql');
const html=read('web/v2.html');
const js=read('web/v2.js');

test('katalog 100 kendaraan dan kategori tanpa motor sport',()=>{
  assert.equal(vehicles.length,100);
  assert.equal(vehicles.filter(v=>v.type==='motor').length,30);
  assert.equal(vehicles.filter(v=>v.type==='mobil').length,70);
  assert.equal(new Set(vehicles.map(v=>v.id)).size,100);
  for(const category of ['matic','maxi','retro','city-car','hatchback','sedan','mpv','suv','premium','van'])
    assert.equal(vehicles.filter(v=>v.category===category).length,10,category);
  assert.equal(vehicles.some(v=>v.category==='sport'),false);
  assert.equal(vehicles.filter(v=>v.type==='motor'&&v.driverDailyPrice>0).length,0);
});
test('id booking lama dan endpoint perjalanan tetap dipertahankan',()=>{
  for(const id of ['SCOOPY','NMAX','BRIO','AVANZA','HIACE'])assert.ok(vehicles.find(v=>v.id===id));
  for(const route of ['/api/v1/transport/bookings','/api/v1/integrations/hotels','/api/v1/integrations/wisata','/api/v1/rentals/bookings'])assert.ok(rust.includes(`"${route}"`),route);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS bookings/);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS rental_bookings/);
});
test('routing berbeda halaman, bukan satu halaman panjang',()=>{
  for(const path of ['/', '/mobil','/motor','/kendaraan','/reservasi','/cek-booking','/layanan','/login','/staff','/versi-lama'])assert.ok(rust.includes(`.get("${path}"`),path);
  assert.ok(html.includes('id="main"'));
  assert.ok(js.includes("'/kendaraan'"));
  assert.ok(js.includes("'/cek-booking'"));
});
test('stok efisien, sesi staf aman, dan foto punya sumber',()=>{
  assert.match(rust,/GROUP BY vehicle_id/);
  assert.match(rust,/staff_digest/);
  assert.match(rust,/HttpOnly; Secure; SameSite=Strict/);
  assert.match(sql,/staff_sessions/);
  assert.match(js,/commons\.wikimedia\.org/);
  assert.match(js,/photo\.source/);
});
