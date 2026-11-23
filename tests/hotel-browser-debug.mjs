import {chromium} from 'playwright';
const base='https://jogjatrans-service.jogjawisata.workers.dev';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({locale:'id-ID',viewport:{width:1366,height:900}});
const responses=[];
page.on('pageerror',e=>console.error('PAGEERROR',e.message));
page.on('console',m=>{if(m.type()==='error')console.error('CONSOLEERROR',m.text())});
page.on('response',async r=>{
 if(!r.url().includes('/api/v1/integrations/hotels'))return;
 try{
  const data=await r.json();
  responses.push({url:r.url(),status:r.status(),city:data.city,total:data.total,count:data.hotels?.length,error:data.message});
 }catch(e){responses.push({url:r.url(),status:r.status(),bodyError:e.message})}
});
try{
 await page.goto(base+'/layanan',{waitUntil:'domcontentloaded',timeout:30000});
 await page.locator('#interopTabHotel').click({timeout:15000});
 await page.locator('#interopRegion').selectOption({label:'Kota Yogyakarta'});
 await page.waitForTimeout(5000);
 const result=await page.evaluate(async()=>{
   const js=await (await fetch('/static/v2.js?v=20261123-hotel-recovery',{cache:'no-store'})).text();
   const text=selector=>document.querySelector(selector)?.textContent?.trim()||'<none>';
   return {script:document.querySelector('script[src*="v2.js"]')?.src,
     jsHasRecovery:js.includes('HOTEL_UI_RECOVERY_BEGIN'),jsHasStatusFix:js.includes('data kosong'),
     region:document.querySelector('#interopRegion')?.value,
     badge:text('#interopSourceHotel small'),
     badgeClass:document.querySelector('#interopSourceHotel')?.className,
     count:text('#interopResultCount'),resultText:text('#interopResults').slice(0,500),
     cardCount:document.querySelectorAll('#interopResults button[data-interop-pick]').length,
     tab:document.querySelector('.interop-tabs .is-active')?.dataset.interopTab,
     errorText:text('#interopFormMessage')};
 });
 console.log('DOM_DIAGNOSTIC',JSON.stringify(result));
 console.log('HOTEL_NETWORK',JSON.stringify(responses));
}finally{await browser.close();}
