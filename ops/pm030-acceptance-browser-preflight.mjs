// Public read-only browser evidence. Strict staging origin allowlist; no credentials,
// no checkout, login, POST, or production navigation. Not E1-E6 acceptance.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const specs=[
 {id:'STY',origin:'https://jogjastay-interop-02.jogjawisata.workers.dev',title:/JogjaStay/i,selector:'#searchForm'},
 {id:'TRN',origin:'https://jogjatrans-interop-02.jogjawisata.workers.dev',title:/JogjaTrans/i,selector:'#main h1'},
 {id:'WIS',origin:'https://jogjawisata-interop-staging.vercel.app',title:/Wisata Jogja|JogjaWisata/i,selector:'#heroSearch'}
];
const allow=new Set(specs.map(x=>x.origin));
const results=[];
mkdirSync('pm030-browser-evidence',{recursive:true});
const browser=await chromium.launch({headless:true});
try{
 for(const spec of specs){
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:4,locale:'id-ID',timezoneId:'Asia/Jakarta',serviceWorkers:'block'});
  const r={app:spec.id,origin:spec.origin,timestamp:new Date().toISOString(),status:null,pass:false,blockedExternal:0,blockedWrites:0,pageErrors:0,apiResponses:[]};
  try{
   await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(!['GET','HEAD'].includes(req.method())){r.blockedWrites++;return route.abort();}
    if(!allow.has(u.origin)){r.blockedExternal++;return route.abort();}
    // Public pages and catalogue only. No account/staff/private booking reads.
    if(/\/(?:admin|staff|auth|logout|bookings|hotel-bookings|rental-bookings)(?:\/|$)/i.test(u.pathname)){return route.abort();}
    return route.continue();
   });
   const page=await context.newPage();
   page.on('pageerror',()=>r.pageErrors++);
   page.on('response',response=>{
    const u=new URL(response.url());
    if(allow.has(u.origin)&&u.pathname.startsWith('/api/')&&!r.apiResponses.some(x=>x.path===u.pathname&&x.status===response.status())){
      r.apiResponses.push({path:u.pathname,status:response.status()});
    }
   });
   const res=await page.goto(spec.origin+'/',{waitUntil:'domcontentloaded',timeout:45000});
   r.status=res?.status()??null;
   assert.equal(new URL(page.url()).origin,spec.origin);
   await page.locator(spec.selector).first().waitFor({state:'visible',timeout:45000});
   if(spec.id==='TRN')await page.waitForFunction(()=>!document.querySelector('#main h1')?.textContent?.includes('Memuat layanan rental'),{},{timeout:45000});
   assert.match(await page.title(),spec.title);
   // Capture only the public home page; no user account/session has been entered.
   await page.screenshot({path:'pm030-browser-evidence/'+spec.id+'-desktop.png',fullPage:false,timeout:30000,scale:'css'});
   await page.setViewportSize({width:390,height:844});
   await page.screenshot({path:'pm030-browser-evidence/'+spec.id+'-mobile.png',fullPage:false,timeout:30000,scale:'device'});
   r.capture={desktopCssWidth:1440,mobileCssWidth:390,mobilePixelWidth:1560,addressBarVisible:false};
   r.pass=r.status===200&&r.blockedWrites===0;
  }catch(e){r.errorCategory=e.name; }
  finally{await context.close();results.push(r);console.log(JSON.stringify(r));}
 }
}finally{
 await browser.close();
 writeFileSync('pm030-browser-evidence/results.json',JSON.stringify({scope:'public HTTPS browser preflight only; external assets and non-GET requests blocked; no actual transaction or formal E1-E6 credit',results},null,2));
}
assert.equal(results.length,3);assert.ok(results.every(r=>r.pass),'At least one public staging entrypoint needs review');
