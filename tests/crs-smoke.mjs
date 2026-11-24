// Smoke read-only (tidak menciptakan reservasi baru).
const base=(process.env.BASE_URL||'').replace(/\/$/,'');
if(!/^https:\/\//.test(base))throw new Error('Set BASE_URL ke https://... domain JogjaTrans produksi.');
const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
const plusTwo=new Date(Date.now()+172800000).toISOString().slice(0,10);
let failures=0;
async function check(label,path,verify){
  try{
    const response=await fetch(base+path,{headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const body=await response.json();verify(body);
    console.log(`LULUS ${label} (${response.status})`);
  }catch(e){failures++;console.error(`GAGAL ${label}: ${e.message}`)}
}
await check('GET /api/v1/health','/api/v1/health',x=>{if(x.status!=='ok')throw Error('status != ok')});
await check('GET /api/v1/semantic','/api/v1/semantic',x=>{
  if(x.version!=='0.1.1'||x.regions?.length!==5||!x.statusMappings)throw Error('CRS belum sesuai v0.1.1');
  if(x.statusMappings.paymentState?.transportTrip?.['*']!=='not_applicable'||x.statusMappings.paymentState?.vehicleRental?.unpaid!=='unpaid'||x.statusMappings.paymentState?.vehicleRental?.paid!=='paid')throw Error('Mapping CRS payment rental/trip belum sesuai');
});
await check('Rental catalog CRS',`/api/v1/rentals/vehicles?startDate=${tomorrow}&endDate=${plusTwo}&type=all`,x=>{
  if(!Array.isArray(x.vehicles)||!x.vehicles.length)throw Error('Tidak ada katalog');
  if(x.priceType!=='SIMULATED'||x.simulation!==true)throw Error('Metadata harga simulasi tidak tersedia');
  for(const v of x.vehicles){
  if(v.provider!=='transport'||v.entityType!=='vehicle_rental'||v.regionId!==null||v.priceUnit!=='day'||v.price!==v.dailyPrice)throw Error('Field CRS rental tidak konsisten');
  if(v.priceType!=='SIMULATED'||v.simulation!==true||v.currency!=='IDR'||v.totalPrice!==x.days*(v.dailyPrice+(v.withDriver?v.driverDailyPrice:0)))throw Error('Tarif rental simulasi tidak konsisten');
  }
});
await check('Transport options CRS',`/api/v1/transport/options?origin=Sleman&destination=Bantul&date=${tomorrow}&passengers=2`,x=>{
  if(!Array.isArray(x.options)||!x.options.length)throw Error('Opsi kosong');
  for(const v of x.options){
    if(v.entityType!=='transport_trip'||v.originRegionId!=='diy:kabupaten-sleman'||v.destinationRegionId!=='diy:kabupaten-bantul')throw Error('Wilayah CRS tidak cocok');
    if(v.priceUnit!==(v.perPerson?'person':'trip'))throw Error('Unit tarif salah');
    if(v.price!==v.unitPrice*(v.perPerson?2:1))throw Error('Harga total legacy tidak konsisten dengan unitPrice');
  }
});
if(failures){console.error(`${failures} pemeriksaan gagal.`);process.exitCode=1}
else console.log('4/4 smoke API selesai. Tidak ada pemesanan dibuat.');
