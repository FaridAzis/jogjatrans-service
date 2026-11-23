// Real browser smoke. No bookings, mutations, credentials or fake responses.
// After deployment, verify that live Hotel API results are actually rendered.
import {chromium} from 'playwright';
const base=process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({locale:'id-ID',viewport:{width:1366,height:900}});
page.on('pageerror',e=>console.error('Browser script error:',e.message));
page.on('console',m=>{if(m.type()==='error')console.error('Browser console:',m.text())});
let failed=false;
try{
 await page.goto(base+'/layanan',{waitUntil:'domcontentloaded',timeout:30000});
 await page.locator('#interopTabHotel').click({timeout:15000});
 for(const region of regions){
   await page.locator('#interopRegion').selectOption({label:region});
   await page.waitForFunction(() => {
     const n=document.querySelector('#interopSourceHotel small');
     const status=n?.textContent||'';
     return /10 hotel/.test(status)||/Tidak terhubung|data kosong/.test(status);
   },null,{timeout:20000});
   const source=(await page.locator('#interopSourceHotel').innerText()).replace(/\s+/g,' ').trim();
   const cards=await page.locator('#interopResults button[data-interop-pick]').count();
   const summary=await page.locator('#interopResultCount').innerText();
   if(cards!==10||summary!=='10 pilihan')throw new Error(
     region+': UI hanya '+cards+' kartu; hitungan '+summary+'; status sumber '+source);
   console.log('LULUS UI Hotel '+region+': '+cards+' hotel benar-benar tampil di browser');
 }
 console.log('5/5 wilayah Hotel terlihat di browser. Tidak ada booking dibuat.');
}catch(e){
 failed=true;
 console.error('GAGAL BROWSER:',e.stack||e.message);
 await page.screenshot({path:'hotel-browser-failure.png',fullPage:true}).catch(()=>{});
 process.exitCode=1;
}finally{await browser.close()}
