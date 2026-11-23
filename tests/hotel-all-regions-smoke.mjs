// Read-only verification for all 5 DIY regions (no bookings or writes).
const trans=(process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev').replace(/\/$/,'');
const hotel=(process.env.HOTEL_BASE_URL||'https://jogjastay-hotel-service.jogjawisata.workers.dev').replace(/\/$/,'');
const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
let failed=0;
async function get(base,path){
  const response=await fetch(base+path,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
  const payload=await response.json().catch(()=>null);
  if(!response.ok)throw Error('HTTP '+response.status+': '+String(payload?.code||payload?.message||'unknown'));
  return payload;
}
for(const city of regions){
  const suffix='?city='+encodeURIComponent(city);
  try{
    const [direct,bridge]=await Promise.all([
      get(hotel,'/api/v1/hotels'+suffix),
      get(trans,'/api/v1/integrations/hotels'+suffix)
    ]);
    if(!Array.isArray(direct)||!Array.isArray(bridge?.hotels))throw Error('Bentuk JSON berbeda dari kontrak');
    const source=direct.filter(x=>x?.city===city&&typeof x?.hotelId==='string'&&x.hotelId&&typeof x?.name==='string'&&x.name);
    if(source.length===0)throw Error('Provider memiliki 0 hotel valid');
    if(source.length!==bridge.hotels.length||bridge.total!==bridge.hotels.length)throw Error('Jumlah hotel tidak konsisten; provider '+source.length+', JogjaTrans '+bridge.hotels.length);
    const ids=new Set(source.map(x=>x.hotelId));
    if(bridge.hotels.some(h=>h.city!==city||!ids.has(h.hotelId)))throw Error('ID/wilayah hotel tidak cocok');
    console.log('LULUS',city,':',bridge.hotels.length,'hotel ·',bridge.fetchPath||'gateway');
  }catch(error){failed++;console.error('GAGAL',city,':',error.message);}
}
if(failed)console.error(failed+'/5 wilayah gagal');
else console.log('5/5 wilayah lolos. Pemeriksaan GET saja, tanpa membuat booking.');
process.exitCode=failed?1:0;
