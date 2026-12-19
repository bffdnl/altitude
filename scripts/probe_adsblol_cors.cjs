const { chromium } = require('playwright');
const fs = require('node:fs');
(async () => {
 const p=JSON.parse(fs.readFileSync('range-probe.json','utf8'));
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();
  // Serve an empty test page at the actual Altitude origin to isolate the browser CORS test.
  await page.route('https://bffdnl.github.io/altitude/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Altitude CORS test</title>'}));
  await page.goto('https://bffdnl.github.io/altitude/');
  const result=await page.evaluate(async p=>{
   try{
    const r=await fetch(p.url,{headers:{Range:'bytes='+p.offset+'-'+(p.offset+p.size-1)},credentials:'omit',signal:AbortSignal.timeout(30000)});
    if(r.status!==206){await r.body?.cancel();return {ok:false,status:r.status,reason:'Not partial content'};}
    const b=await r.arrayBuffer();
    const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
    return {ok:b.byteLength===p.size&&h===p.sha256,status:r.status,bytes:b.byteLength,sha256:h,contentRange:r.headers.get('Content-Range')};
   }catch(e){return {ok:false,error:String(e)}}
  },p);
  console.log('Browser CORS result: '+JSON.stringify(result)); 
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
