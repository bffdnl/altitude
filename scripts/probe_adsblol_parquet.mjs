import { chromium } from 'playwright';
import { parquetReadObjects, parquetMetadata } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
const repo='alexisplacet/adsblol_globe_history',day='2023.03.27',hex='44ce66';
const root='https://huggingface.co';
const path='v'+day+'-planes-readsb-prod-0/traces_'+hex.slice(-2)+'.parquet';
const bytesMax=10*1024*1024;
const simple=(v)=>typeof v==='bigint'?v.toString():v instanceof Date?v.toISOString():ArrayBuffer.isView(v)?Array.from(v):v;
function hx(v){
 if(typeof v==='string')return v.toLowerCase();
 if(Array.isArray(v)||ArrayBuffer.isView(v))return Array.from(v,n=>Number(n).toString(16).padStart(2,'0')).join('');
 if(typeof v==='number'||typeof v==='bigint')return v.toString(16).padStart(6,'0');
 return '';
}
const list=await fetch(root+'/api/datasets/'+repo+'/tree/main?limit=1000',{signal:AbortSignal.timeout(15000)});
if(list.ok){
 const entries=await list.json();const dates=entries.filter(a=>a.type==='directory').map(a=>a.path).filter(x=>/^v\d{4}\.\d{2}\.\d{2}-planes-readsb-prod-0$/.test(x)).sort();
 console.log('Mirror coverage '+JSON.stringify({entries:dates.length,first:dates.at(0),last:dates.at(-1),more:!!list.headers.get('link'),hasTest:dates.includes('v'+day+'-planes-readsb-prod-0')}));
}else console.log('Mirror list HTTP '+list.status);
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.route('https://bffdnl.github.io/altitude/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Altitude mirror test</title>'}));
 await page.goto('https://bffdnl.github.io/altitude/');
 const data=await page.evaluate(async({url,bytesMax})=>{
  try{
   const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(45000)});
   if(!r.ok)return {ok:false,status:r.status};
   const reader=r.body.getReader(),chunks=[];let n=0;
   while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>bytesMax){await reader.cancel();return {ok:false,error:'file too big'}}chunks.push(Array.from(value))}
   return {ok:true,status:r.status,bytes:n,chunks,etag:r.headers.get('etag')};
  }catch(e){return {ok:false,error:String(e)}}
 },{url:root+'/datasets/'+repo+'/resolve/main/'+path,bytesMax});
 console.log('Browser fetch '+JSON.stringify({...data,chunks:undefined}));
 if(!data.ok)process.exitCode=2;
 else{
  const a=Uint8Array.from(data.chunks.flat());const rows=await parquetReadObjects({file:a.buffer,compressors});
  console.log('Parquet metadata '+JSON.stringify({rows:rows.length,keys:Object.keys(rows[0]||{}),types:Object.fromEntries(Object.entries(rows[0]||{}).map(([k,v])=>[k,v===null?'null':v?.constructor?.name||typeof v]))}));
  const candidates=rows.filter(r=>[r.icao,r.hex,r.icao24,r.aircraft_icao,r.aircraft_id].some(v=>hx(v)===hex));
  console.log('Matching rows '+JSON.stringify({count:candidates.length,first:candidates[0]?Object.fromEntries(Object.entries(candidates[0]).map(([k,v])=>[k,simple(v)])):null,last:candidates.at(-1)?Object.fromEntries(Object.entries(candidates.at(-1)).map(([k,v])=>[k,simple(v)])):null},(_,v)=>typeof v==='bigint'?v.toString():v).slice(0,6000));
  if(!candidates.length)process.exitCode=3;
 }
}finally{await browser.close()}
