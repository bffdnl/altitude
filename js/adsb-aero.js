/* Explicit, bounded historical ADS-B requests. Data: adsb.lol, ODbL 1.0, via adsb.aero. */
(function(root){
function factory(C){
 'use strict';
 const base='https://adsb.aero/api/v1', license='https://opendatacommons.org/licenses/odbl/1-0/', prefix='altitude:aero:v1:', dayms=86400000, cooldown=10000;
 function query(day,hex,callsign,registration=""){
  const start=Date.parse(day+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(start)||new Date(start).toISOString().slice(0,10)!==day||start>Date.now())throw Error('Selezionare un giorno UTC valido.');
  hex=String(hex||'').trim().toLowerCase();callsign=String(callsign||'').trim().toUpperCase();registration=String(registration||'').trim().toUpperCase();
  if(hex&&!/^[a-f0-9]{6}$/.test(hex))throw Error('ICAO hex non valido.');
  if(!hex&&registration&&!/^[A-Z0-9-]{3,12}$/.test(registration))throw Error('Registrazione non valida.');
  if(!hex&&!registration&&!/^[A-Z0-9]{3,8}$/.test(callsign))throw Error('Inserire ICAO hex o callsign ICAO (3–8 caratteri). Il numero commerciale può essere diverso.');
  const body={match:hex?{icao24:[hex]}:registration?{registration_prefix:registration}:{callsign_prefix:callsign},end_date:new Date(start+dayms).toISOString(),window_days:1,limit:20,include_path:false};
  return {body,hex,callsign,registration,start,end:start+dayms,key:'query:'+day+':'+(hex|| (registration?'reg:'+registration:'call:'+callsign))};
 }
 function candidates(data,q){
  if(!Array.isArray(data?.flights))throw Error('Risposta elenco voli non riconosciuta.');
  return data.flights.filter(f=>{let start=C.time(f.start_ts);return typeof f.flight_id==='string'&&start!==null&&start>=q.start&&start<q.end&&(q.hex?String(f.icao24).toLowerCase()===q.hex:q.registration?String(f.registration||'').replace(/-/g,'').trim().toUpperCase()===q.registration.replace(/-/g,''):String(f.callsign).trim().toUpperCase()===q.callsign)}).sort((a,b)=>C.time(a.start_ts)-C.time(b.start_ts));
 }
 function normalizeCoverage(data){
  const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(Date.parse(d+'T00:00:00Z')).toISOString().slice(0,10)===d;
  if(!valid(data?.first_date)||!valid(data?.last_date)||data.first_date>data.last_date)throw Error('Intervallo storico ADS-B non riconosciuto.');
  return {first_date:data.first_date,last_date:data.last_date};
 }
 function detailPath(id){
  if(typeof id!=='string'||!/^[a-f0-9]{6}:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(id))throw Error('Identificativo volo non valido.');
  return base+'/flights/'+encodeURIComponent(id);
 }
 function normalize(f){
  const segs=f?.path?.coordinates,ts=f?.timestamps;
  if(f?.path?.type!=='MultiLineString'||!Array.isArray(segs)||!Array.isArray(ts)||segs.length!==ts.length)throw Error('Traiettoria assente o formato non riconosciuto.');
  const points=[];let previous=-Infinity;
  for(let i=0;i<segs.length;i++){
   const coords=segs[i],times=ts[i],speed=Array.isArray(f.path_gs?.[i])?f.path_gs[i]:[];
   if(!Array.isArray(coords)||!Array.isArray(times)||coords.length!==times.length)throw Error('Coordinate e timestamp non allineati.');
   let j=0,gs=null;
   for(let k=0;k<coords.length;k++){
    const c=coords[k],t=times[k];
    if(!Array.isArray(c)||typeof t!=='number'||!Number.isFinite(t)||t<=previous)throw Error('Campione o sequenza temporale non valida.');
    while(j<speed.length&&Array.isArray(speed[j])&&Number.isFinite(speed[j][0])&&speed[j][0]<=t){gs=C.num(speed[j][1]);j++}
    const p=C.point(c[1],c[0],t,c[2],gs); // provider altitude is already FEET
    if(!p||p.t===null)throw Error('Punto ADS-B non valido.');
    if(i>0&&k===0)p.breakBefore=true;
    points.push(p);previous=t;
   }
  }
  if(!points.length)throw Error('Nessun punto disponibile.');
  return {name:f.callsign||f.icao24||f.flight_id,points,source:'adsb.aero / adsb.lol (ODbL 1.0)',sourceUrl:detailPath(f.flight_id),license,provider:'adsb.aero',flightId:f.flight_id,observedCallsign:f.callsign||null,registration:f.registration||null,icao24:f.icao24||null,observedOrigin:f.start_airport_ident||null,observedArrival:f.end_airport_ident||null,rawPointCount:f.raw_point_count??null,pointCount:points.length};
 }
 function retryUntil(value,now){const n=Number(value);if(value&&Number.isFinite(n)&&n>=0)return now+n*1000;const t=Date.parse(value||'');return Number.isFinite(t)?Math.max(now,t):now+dayms}
 function client({storage,fetcher,clock=()=>Date.now(),signalFactory=()=>AbortSignal.timeout(25000)}){
  let pending=false;
  const get=k=>{try{return JSON.parse(storage.getItem(prefix+k))}catch{return null}};
  const put=(k,v)=>storage.setItem(prefix+k,JSON.stringify(v));
  async function load(key,url,body,validate){
   if(pending)throw Error('Richiesta ADS-B già in corso.');
   const now=clock(),cached=get('cache:'+key);
   if(cached&&typeof cached.raw==='string'&&Number.isFinite(cached.at)&&now-cached.at<(key==='range'||key.startsWith('query:')?dayms:30*dayms)){
    try{return {data:validate(JSON.parse(cached.raw)),raw:cached.raw,at:cached.at,cached:true}}catch{}
   }
   if((get('blocked')||0)>now)throw Error('Acquisizione ADS-B sospesa fino al '+new Date(get('blocked')).toISOString()+'.');
   const last=get('last');
   if(last!==null&&last+cooldown>now)throw Error('Attendere almeno '+Math.ceil((last+cooldown-now)/1000)+' s prima di una nuova richiesta ADS-B.');
   put('last',now);pending=true;
   try{
    const options={credentials:'omit',signal:signalFactory(),redirect:'error'};
    if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await fetcher(url,options);
    if(res.status===403||res.status===429){put('blocked',Math.max(now+cooldown,retryUntil(res.headers.get('Retry-After'),now)));throw Error('HTTP '+res.status+': acquisizione ADS-B sospesa. Nessun retry automatico.')}
    if(!res.ok)throw Error('HTTP '+res.status+'; nessun retry automatico.');
    const raw=await res.text();if(raw.length>1500000)throw Error('Risposta ADS-B troppo grande.');
    const data=validate(JSON.parse(raw)),at=clock();
    try{let keys=get('keys')||[];keys=keys.filter(k=>k!==key);keys.push(key);while(keys.length>12)storage.removeItem(prefix+'cache:'+keys.shift());put('keys',keys);put('cache:'+key,{at,raw});}catch{}
    return {data,raw,at,cached:false};
   }finally{pending=false}
  }
  function cachedCoverage(){const cached=get('cache:range');if(!cached||typeof cached.raw!=='string'||!Number.isFinite(cached.at)||clock()-cached.at>=dayms)return null;try{return {data:normalizeCoverage(JSON.parse(cached.raw)),raw:cached.raw,at:cached.at,cached:true}}catch{return null}}
  async function search(q){const range=cachedCoverage()?.data,day=new Date(q.start).toISOString().slice(0,10);if(range&&(day<range.first_date||day>range.last_date))throw Error('Giornata fuori dall’intervallo dichiarato di adsb.aero ('+range.first_date+' – '+range.last_date+'). Non interrogato; questo non esclude altri archivi.');return load(q.key,base+'/query',q.body,d=>({flights:candidates(d,q),possiblyTruncated:d.flights.length>=q.body.limit}))}
  return {coverage:()=>load('range',base+'/data-range',null,normalizeCoverage),cachedCoverage,search,detail:id=>load('detail:'+id,detailPath(id),null,d=>{if(d.flight_id!==id)throw Error('Identificativo restituito diverso da quello richiesto.');return normalize(d)})}
 }
 return {query,candidates,detailPath,normalize,normalizeCoverage,client,license};
}
if(typeof module==='object'&&module.exports)module.exports=factory(require('./core.js'));else root.AltitudeAero=factory(root.AltitudeCore);
})(globalThis);
