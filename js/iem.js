/* Altitude: bounded, explicit IEM acquisition. No polling, credentials or automatic retries. */
(function(root){const make=function factory(C){
 'use strict';
 const endpoint='https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py', prefix='altitude:iem:v1:', cooldown=30000, dayms=86400000;
 function query(day,stations){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Selezionare un giorno UTC valido.');
  const start=Date.parse(day+'T00:00:00Z');
  if(!Number.isFinite(start)||new Date(start).toISOString().slice(0,10)!==day||start>Date.now())throw Error('Giorno UTC non valido o futuro.');
  const codes=[...new Set(stations.map(x=>String(x).trim().toUpperCase()).filter(Boolean))].sort();
  if(!codes.length||codes.length>3||codes.some(x=>!/^[A-Z]{4}$/.test(x)))throw Error('Inserire da 1 a 3 aeroporti ICAO validi.');
  const end=start+dayms,a=new Date(start),b=new Date(end);
  const params=[...codes.map(s=>['station',s]),...Object.entries({data:'metar',year1:a.getUTCFullYear(),month1:a.getUTCMonth()+1,day1:a.getUTCDate(),year2:b.getUTCFullYear(),month2:b.getUTCMonth()+1,day2:b.getUTCDate(),tz:'Etc/UTC',format:'onlycomma',latlon:'no',elev:'no',missing:'M',trace:'T',direct:'no'}),['report_type','3'],['report_type','4']];
  return {url:endpoint+'?'+params.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&'),start,end,codes,key:day+':'+codes.join(',')};
 }
 function parse(raw,q){
  const clean=raw.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim()&&!l.startsWith('#')).join('\n');
  const headers=clean.split('\n')[0].split(',').map(s=>s.trim().toLowerCase());
  if(!['station','valid','metar'].every(k=>headers.includes(k)))throw Error('Risposta IEM non riconosciuta: nessun dato importato.');
  const seen=new Set(),rows=[];
  for(const r of C.csvRows(clean)){
   const station=String(r.station||'').trim().toUpperCase(),t=C.time(r.valid),raw=String(r.metar||'').trim();
   if(!q.codes.includes(station)||!Number.isFinite(t)||t<q.start||t>=q.end||!raw||raw==='M')continue;
   const key=station+'|'+t+'|'+raw;if(seen.has(key))continue;seen.add(key);rows.push({station,t,raw,source:q.url});
  }
  return rows.sort((a,b)=>a.t-b.t);
 }
 function retryUntil(value,now){const seconds=Number(value);if(value&&Number.isFinite(seconds)&&seconds>=0)return now+seconds*1000;const date=Date.parse(value||'');return Number.isFinite(date)?Math.max(now,date):now+dayms;}
 function client({storage,fetcher,clock=()=>Date.now(),signalFactory=()=>AbortSignal.timeout(20000)}){
  let pending=false;
  const get=k=>{try{return JSON.parse(storage.getItem(prefix+k))}catch{return null}};
  const put=(k,v)=>storage.setItem(prefix+k,JSON.stringify(v));
  async function load(q){
   if(pending)throw Error('Richiesta IEM già in corso.');
   const now=clock(),cached=get('cache:'+q.key);
   if(cached&&typeof cached.raw==='string'&&Number.isFinite(cached.at)&&now-cached.at<(q.end>now-dayms?3600000:30*dayms))return {rows:parse(cached.raw,q),raw:cached.raw,at:cached.at,cached:true};
   if((get('blocked')||0)>now)throw Error('Acquisizione IEM sospesa fino al '+new Date(get('blocked')).toISOString()+'.');
   if((get('last')||0)+cooldown>now)throw Error('Attendere almeno 30 secondi tra le richieste IEM.');
   put('last',now);pending=true;
   try{
    const response=await fetcher(q.url,{credentials:'omit',signal:signalFactory(),redirect:'error'});
    if(response.status===429||response.status===403){put('blocked',Math.max(now+cooldown,retryUntil(response.headers.get('Retry-After'),now)));throw Error('HTTP '+response.status+': acquisizione sospesa. Nessun tentativo automatico.');}
    if(!response.ok)throw Error('HTTP '+response.status+'; nessun tentativo automatico.');
    const raw=await response.text();if(raw.length>2000000)throw Error('Risposta IEM troppo grande.');
    const rows=parse(raw,q),at=clock();
    if(rows.length){
     try{let keys=get('keys')||[];keys=keys.filter(k=>k!==q.key);keys.push(q.key);while(keys.length>20)storage.removeItem(prefix+'cache:'+keys.shift());put('keys',keys);put('cache:'+q.key,{at,raw});}catch{}
    }
    return {rows,raw,at,cached:false};
   }finally{pending=false}
  }
  return {load};
 }
 return {query,parse,retryUntil,client};
};if(typeof module==='object'&&module.exports)module.exports=make(require('./core.js'));else root.AltitudeIEM=make(root.AltitudeCore);})(typeof globalThis!=='undefined'?globalThis:this);

