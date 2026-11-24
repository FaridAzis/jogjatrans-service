import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const schema = JSON.parse(readFileSync('crs-vocabulary.json','utf8'));
const rust = readFileSync('src/lib.rs','utf8');
const between=(start,end)=>rust.slice(rust.indexOf(start),rust.indexOf(end,rust.indexOf(start)));

test('CRS tim asli memiliki lima wilayah dan peta status',()=>{
  assert.equal(schema.version,'0.1.1');
  assert.equal(schema.regions.length,5);
  assert.equal(new Set(schema.regions.map(x=>x.conceptId)).size,5);
  assert.equal(schema.statusMappings.reservationState.transport.recorded,'requested');
});

test('Setiap alias wilayah dari kamus ada pada fungsi normalisasi Rust',()=>{
  const source=between('fn region(s: &str)', 'fn region_concept_id(');
  for(const item of schema.regions){
    for (const alias of [item.label,...item.aliases,item.providerRepresentation.wisata]) {
      const normalized=alias.trim().toLowerCase().replaceAll('-',' ').replaceAll('_',' ');
      assert.ok(source.includes(JSON.stringify(normalized)),`${item.label}: ${alias}`);
    }
    assert.match(source,new RegExp('=> Some\\('+JSON.stringify(item.label).replaceAll(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\)'));
  }
  assert.ok(!source.includes('"jogja" => Some('),'Jogja provinsi tidak boleh menjadi Kota Yogyakarta');
  assert.ok(!source.includes('"diy" => Some('),'DIY provinsi bukan Kota Yogyakarta');
});

test('CRS mengembalikan ID konsep, dan label provider Wisata sama dengan kamus',()=>{
  const concept=between('fn region_concept_id(', 'fn region_slug(');
  const slug=between('fn region_slug(', 'fn vehicle(');
  for(const r of schema.regions){
    assert.ok(concept.includes(`${JSON.stringify(r.label)} => Some(${JSON.stringify(r.conceptId)})`));
    assert.ok(slug.includes(`${JSON.stringify(r.label)} => ${JSON.stringify(r.providerRepresentation.wisata)}`));
  }
});

test('Status semua reservasi transport mendapat padanan CRS tanpa mengganti status asli',()=>{
  const fn=between('fn reservation_state(', 'fn booking_value(');
  for(const [legacy,standard] of Object.entries(schema.statusMappings.reservationState.transport)){
    assert.ok(fn.includes(`${JSON.stringify(legacy)} => ${JSON.stringify(standard)}`));
  }
  assert.ok(rust.includes('"status":r.status,"reservationState":reservation_state(&r.status)'));
  assert.ok(rust.includes('"status":b.status,"reservationState":reservation_state(&b.status)'));
  assert.ok(rust.includes('"paymentState":"not_applicable"'));
});

test('CRS membedakan pembayaran rental dan perjalanan lama secara eksplisit',()=>{
  const states=schema.statusMappings.paymentState;
  // Legacy transport alias refers only to transport_trip; do not apply it to rental.
  assert.equal(states.transport['*'],'not_applicable');
  assert.equal(states.transportTrip['*'],'not_applicable');
  assert.equal(states.vehicleRental.unpaid,'unpaid');
  assert.equal(states.vehicleRental.paid,'paid');
  assert.ok(schema.fieldConcepts.find(x=>x.conceptId==='common:payment-state').notes.includes('vehicle_rental'));
  const extras=readFileSync('src/rental_extras.rs','utf8');
  assert.match(extras,/value\["paymentState"\]=json!\(o\.payment_status\)/);
  assert.match(extras,/value\["paymentState"\]=json!\("unpaid"\)/);
  assert.match(extras,/input.status!="paid"/);
  assert.match(extras,/booking.status=="cancelled"/);
  // The route still uses a separate, token-authenticated payment/write endpoint.
  assert.ok(rust.includes('.get_async("/api/v1/transport/bookings/:id"'));
  assert.ok(rust.includes('.get_async("/api/v1/rentals/bookings/:id"'));
});

test('Endpoint health dan semantic ada serta mengirim JSON vocabulary yang sama',()=>{
  assert.ok(rust.includes('.get("/health"'));
  assert.ok(rust.includes('.get("/api/v1/health"'));
  assert.ok(rust.includes('.get("/api/v1/semantic"'));
  assert.ok(rust.includes('include_str!("../crs-vocabulary.json")'));
});

test('Katalog menambah metadata CRS tanpa mengubah tarif legacy dan stok',()=>{
  const vehicle=between('fn rental_vehicle_json(', 'async fn rental_catalog(');
  const option=between('fn option_json(', '#[derive(Deserialize,Serialize)]');
  for(const name of ['provider','entityType','resourceId','priceUnit','price','regionId'])assert.ok(vehicle.includes(`"${name}"`),`rental missing ${name}`);
  assert.ok(vehicle.includes('"regionId":null'));
  assert.ok(vehicle.includes('"priceUnit":"day"'));
  assert.ok(vehicle.includes('"priceType":"SIMULATED"'));
  assert.ok(vehicle.includes('"simulation":true'));
  const catalog=between('async fn rental_catalog(', '#[derive(Deserialize,Serialize)]');
  assert.ok(catalog.includes('"priceType":"SIMULATED"'));
  assert.ok(vehicle.includes('"unitsAvailable":remaining'));
  assert.ok(option.includes('"price":fare(v,orig,dest,pax)'), 'Legacy price total tidak berubah');
  assert.ok(option.includes('"unitPrice":fare(v,orig,dest,1)'), 'Harga satuan per orang/per trip');
  for(const name of ['originRegionId','destinationRegionId','priceUnit','resourceId'])assert.ok(option.includes(`"${name}"`));
});
