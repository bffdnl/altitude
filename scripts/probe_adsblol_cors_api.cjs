const { chromium }=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();
  await page.route('https://bffdnl.github.io/altitude/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Altitude CORS test</title>'}));
  await page.goto('https://bffdnl.github.io/altitude/');
  const result=await page.evaluate(async()=>{
    const url='https://api.github.com/repos/adsblol/globe_history_2023/releases/assets/101292476';
    try{
      const r=await fetch(url,{headers:{Accept:'application/octet-stream',Range:'bytes=363830784-363920088'},credentials:'omit',signal:AbortSignal.timeout(30000)});
      if(r.status!==206){const contentType=r.headers.get('Content-Type');await r.body?.cancel();return {ok:false,status:r.status,contentType}}
      const b=await r.arrayBuffer();
      const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
      return {ok:b.byteLength===89305&&h==='dc0c6acf10396027994290abb5feed29f0d55f78fd8ccce9e9ffc8ae26a06f91',bytes:b.byteLength,status:r.status,sha256:h};
    }catch(e){return {ok:false,error:String(e)}}
  });
  console.log('Official asset API browser test: '+JSON.stringify(result));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
