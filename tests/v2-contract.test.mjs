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


test('Admin menangani konfirmasi rental secara aman dan Hotel terhubung internal',()=>{
  const cfg=read('wrangler.toml');
  assert.match(cfg,/\[\[services\]\][\s\S]*HOTEL_SERVICE/);
  assert.match(rust,/env\.service\("HOTEL_SERVICE"\)/);
  assert.match(rust,/staff_update_status/);
  assert.match(rust,/staff_authorized\(&db,&token\)/);
  assert.match(rust,/status IN \('recorded','contacted','confirmed'\)/);
  assert.match(js,/STATUS_LABEL/);
  assert.match(js,/customerWa/);
});


test('Inventory staf aman, stok booking dihitung, foto semua kartu punya fallback',()=>{
  const css=read('web/v2.css');
  const db=read('db/schema.sql');
  assert.ok(db.includes('CREATE TABLE IF NOT EXISTS rental_stock_overrides'));
  assert.ok(rust.includes('async fn staff_inventory'));
  assert.ok(rust.includes('async fn staff_update_stock'));
  assert.ok(rust.includes('staff_authorized(&db,&token)'));
  assert.ok(rust.includes('STOCK_RESERVED'));
  assert.ok(rust.includes('COALESCE((SELECT stock FROM rental_stock_overrides WHERE vehicle_id=?5),?14)'));
  assert.ok(js.includes('photoIllustration(model)'));
  assert.ok(js.includes('img.onerror=()=>{img.remove()}'));
  assert.ok(js.includes('data-stock-save'));
  assert.ok(css.includes('vehicle-photo-art'));
  assert.equal(vehicles.length,100);
});
