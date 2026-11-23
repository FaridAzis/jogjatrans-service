// Real production browser smoke for five regions, with read-only provider APIs.
// No bookings, credentials, storage or fabricated response fixtures.
import {chromium} from 'playwright';
const base=process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev';
const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({locale:'id-ID',viewport:{width:1366,height:900}});
page.on('pageerror',e=>console.error('Browser script error:',e.message));
try{
  await page.goto(base+'/layanan',{waitUntil:'domcontentloaded',timeout:30000});
  for(const city of regions){
    await page.locator('#interopRegion').selectOption({label:city});
    await page.waitForFunction(()=>{
      const t=document.querySelector('#interopSourceHotel small')?.textContent||'';
      return /10 hotel/.test(t)||/Tidak terhubung/.test(t);
    },null,{timeout:20000});
    const count=await page.locator('#interopHotelResults .rental-offer-list li').count();
    const status=await page.locator('#interopSourceHotel small').innerText();
    if(count!==10)throw Error(city+': saw '+count+' hotels, status '+status);
    console.log('LULUS UI Hotel '+city+': '+count+' hotel cards visible');
  }
  console.log('5/5 partner hotel regions visible in real browser. No bookings made.');
}catch(e){
  console.error('GAGAL BROWSER:',e.stack||e.message);
  await page.screenshot({path:'hotel-browser-failure.png',fullPage:true}).catch(()=>{});
  process.exitCode=1;
}finally{await browser.close();}
