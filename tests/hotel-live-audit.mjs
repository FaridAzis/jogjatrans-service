// Live audit: read-only source vs gateway comparison for all five DIY regions.
// Run on GitHub Actions runner; does not use tokens, mutate bookings, or fabricate data.
const stay=process.env.STAY_URL||'https://jogjastay-hotel-service.jogjawisata.workers.dev';
const trans=process.env.TRANS_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
async function get(url){
 const r=await fetch(url,{headers:{Accept:'application/json','Cache-Control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(15000)});
 const body=await r.text();
 if(!r.ok)throw Error('HTTP '+r.status+' '+body.slice(0,160));
 try{return JSON.parse(body)}catch{throw Error('non-JSON '+body.slice(0,160))}
}
let failures=0;
for(const city of regions){
 try{
  const query='?city='+encodeURIComponent(city)+'&audit='+Date.now();
  const [a,b]=await Promise.all([get(stay+'/api/v1/hotels'+query),get(trans+'/api/v1/integrations/hotels'+query)]);
  if(!Array.isArray(a)||!Array.isArray(b.hotels))throw Error('invalid response shape');
  const sourceIds=new Set(a.map(h=>String(h.hotelId)));
  const gatewayIds=new Set(b.hotels.map(h=>String(h.hotelId)));
  const onlySource=[...sourceIds].filter(id=>!gatewayIds.has(id));
  const onlyGateway=[...gatewayIds].filter(id=>!sourceIds.has(id));
  const sourceMismatch=a.filter(h=>h.city!==city).length;
  const gatewayMismatch=b.hotels.filter(h=>h.city!==city).length;
  const identical=a.length===b.hotels.length&&!onlySource.length&&!onlyGateway.length&&!sourceMismatch&&!gatewayMismatch;
  console.log((identical?'LULUS':'GAGAL')+' '+city+': sumber='+a.length+', gateway='+b.hotels.length+
    ', onlySource='+JSON.stringify(onlySource)+', onlyGateway='+JSON.stringify(onlyGateway)+
    ', wrongCity='+sourceMismatch+'/'+gatewayMismatch);
  if(!identical||a.length<10)failures++;
 }catch(e){failures++;console.error('GAGAL '+city+': '+e.message)}
}
if(failures){console.error(failures+' pemeriksaan bermasalah');process.exitCode=1}
else console.log('5/5 wilayah cocok. Tidak ada data yang diubah.');
