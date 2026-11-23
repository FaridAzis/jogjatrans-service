// Read-only check of HTML/JS bytes users receive from Cloudflare.
const root='https://jogjatrans-service.jogjawisata.workers.dev';
const routes=['/layanan','/static/v2.js','/static/v2.js?v=20261123-hotel-recovery',
 '/static/v2.js?v=20261123-hotel-recovery&check='+Date.now()];
let failed=0;
for(const path of routes){
 try{
  const r=await fetch(root+path,{cache:'no-store',headers:{'Cache-Control':'no-cache'}});
  const body=await r.text();
  const isHtml=path==='/layanan';
  const hasNew=isHtml?body.includes('v2.js?v=20261123-hotel-recovery'):body.includes('HOTEL_UI_RECOVERY_BEGIN');
  const looksCorrect=isHtml?body.includes('v2.js?v=20261123-hotel-recovery'):body.includes('loadHotelWithRecovery');
  console.log(path,JSON.stringify({http:r.status,bytes:body.length,cache:r.headers.get('cache-control'),
    etag:r.headers.get('etag'),age:r.headers.get('age'),hasNew,looksCorrect,
    script:isHtml?body.match(/<script[^>]+v2[.]js[^>]+>/)?.[0]:null}));
  if(!r.ok||!hasNew||!looksCorrect)failed++;
 }catch(e){console.error(path,e.message);failed++}
}
if(failed){console.error(failed+' asset responses do not contain latest Hotel code');process.exitCode=1}
else console.log('Assets served match latest GitHub code.');
