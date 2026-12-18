/* Altitude satellite replay: fixed Web Mercator footprint, bounded explicit acquisition. */
(function(root){
function make(C){
 const WORLD=20037508.342789244,endpoint='https://view.eumetsat.int/geoserver/wms';
 const nasaEndpoint='https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
 const products={
  infrared:{label:'Infrarossi · nubi giorno/notte',layers:['mtg_fd:ir105_hrfi','msg_fes:ir108']},
  colour:{label:'Nubi · colore satellitare',layers:['mtg_fd:rgb_geocolour','msg_fes:rgb_eview','msg_fes:rgb_natural']},
  fog:{label:'Nebbia / nubi basse',layers:['mtg_fd:rgb_fog','msg_fes:rgb_fog']},
  rain:{label:'Precipitazioni stimate · satellite (non radar)',layers:['mtg_fd:h40b','msg_fes:h60b']},
  'msg-ir':{label:'MSG / SEVIRI · IR 10,8 µm',layers:['msg_fes:ir108']},
  'msg-colour':{label:'MSG / SEVIRI · Nubi Europa (E-View)',layers:['msg_fes:rgb_eview']},
  'msg-natural':{label:'MSG / SEVIRI · Colore naturale (diurno)',layers:['msg_fes:rgb_natural']},
  'msg-airmass':{label:'MSG / SEVIRI · Masse d’aria',layers:['msg_fes:rgb_airmass']},
  'mtg-ir':{label:'MTG / FCI · IR 10,5 µm',layers:['mtg_fd:ir105_hrfi']},
  'mtg-colour':{label:'MTG / FCI · Geo Colour',layers:['mtg_fd:rgb_geocolour']},
  'nasa-imerg':{label:'NASA GIBS / IMERG · Precipitazioni stimate · 30 min',layers:['IMERG_Precipitation_Rate_30min'],url:nasaEndpoint}
 
 };
 function productUrl(kind,customUrl){return kind==='custom'?String(customUrl||'').trim():products[kind]?.url||endpoint}
 function frameMatches(frame,kind,customUrl,customLayer){
  if(!frame.series)return false;
  const url=productUrl(kind,customUrl),allowed=kind==='custom'?[String(customLayer||'').trim()]:products[kind]?.layers||[];
  if(!allowed.includes(frame.layer))return false;
  try{const [source]=JSON.parse(frame.series);return new URL(source).href===new URL(url).href}catch{return false}
 }
 function attribution(url){try{const host=new URL(url).hostname;if(host==='view.eumetsat.int')return '© EUMETSAT · ';if(host==='gibs.earthdata.nasa.gov')return 'NASA EOSDIS GIBS · '}catch{}return ''}
 function duration(s){const m=/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(s);return m?((+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0))*1000:0}
 function plan(dim,start,end,focus,maxFrames=12){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>48*3600000)throw Error('Intervallo meteo non valido o oltre 48 ore.');
  let steps=[],times=new Set(),earliest=null;
  function add(t){if(t>=start&&t<=end)times.add(t);else if(t<start&&(earliest===null||t>earliest))earliest=t}
  for(const item of String(dim||'').split(',')){
   const a=item.trim().split('/');
   if(a.length===1){const t=C.time(a[0]);if(t!==null)add(t)}
   else if(a.length===3){
    const lo=C.time(a[0]),hi=C.time(a[1]),step=duration(a[2]);
    // Do not request second-resolution or sub-minute catalog products.
    if(lo===null||hi===null||hi<lo||step<60000||step>30*60000||lo>end||hi<start-30*60000)continue;
    steps.push(step);let first=lo+Math.max(0,Math.floor((start-lo)/step))*step;
    for(let n=first;n<=Math.min(hi,end);n+=step)add(n);
   }
  }
  let full=[...times].sort((a,b)=>a-b);
  if(!steps.length&&full.length>1)steps=full.slice(1).map((t,i)=>t-full[i]).filter(x=>x>=60000&&x<=30*60000);
  const cadence=steps.length?Math.min(...steps):10*60000,hold=Math.min(cadence+1000,30*60000);
  if(earliest!==null&&start-earliest<=hold)full.unshift(earliest);
  const total=full.length;if(!total)return {times:[],total:0,hold,cadence};
  let f=Number.isFinite(focus)?focus:start;
  let index=full.findIndex(t=>t>=f);if(index<0)index=full.length-1;
  let offset=full.length<=maxFrames?0:Math.min(Math.max(0,index-Math.floor(maxFrames/2)),full.length-maxFrames);
  return {times:full.slice(offset,offset+maxFrames),total,hold,cadence,offset};
 }
 function choose(layers,kind,start,end,focus){
  for(const layer of products[kind]?.layers||[]){const info=layers.get(layer);if(!info)continue;const p=plan(info.dim,start,end,focus);if(p.total)return {layer,info,plan:p}}
  return null;
 }
 function region(b,z){
  const world=256*2**z,clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  if(![b.x,b.y,b.w,b.h].every(Number.isFinite)||b.w<=0||b.h<=0)throw Error('Mappa non pronta.');
  // A single rectangle cannot cross the antimeridian. Reject rather than wrap/misplace it.
  if(b.x<0||b.x+b.w>world)throw Error('Inquadrare una zona che non attraversi l’antimeridiano.');
  const x=b.x,x2=b.x+b.w,y=clamp(b.y,0,world),y2=clamp(b.y+b.h,0,world);
  if(y2<=y)throw Error('Area visibile non valida.');
  const [north,west]=C.inv(x,y,z),[south,east]=C.inv(x2,y2,z);
  const bounds=[west,south,east,north].map(v=>+v.toFixed(5));
  let scale=Math.min(1,960/Math.max(b.w,y2-y)),width=Math.max(1,Math.round(b.w*scale)),height=Math.max(1,Math.round((y2-y)*scale));
  return {bounds,width,height};
 }
 function request(url,layer,t,area){
  let u=new URL(url);if(u.protocol!=='https:')throw Error('WMS richiede HTTPS.');
  const [w,s,e,n]=area.bounds,x=lon=>lon*WORLD/180,y=lat=>Math.asinh(Math.tan(lat*Math.PI/180))*WORLD/Math.PI;
  if(!area.bounds.every(Number.isFinite)||w>=e||s>=n||w< -180||e>180||s< -85.05113||n>85.05113)throw Error('Estensione non valida.');
  for(const [k,v] of Object.entries({SERVICE:'WMS',VERSION:'1.1.1',REQUEST:'GetMap',LAYERS:layer,STYLES:'',SRS:'EPSG:3857',BBOX:[x(w),y(s),x(e),y(n)].join(','),WIDTH:area.width,HEIGHT:area.height,FORMAT:'image/png',TRANSPARENT:'TRUE',TIME:new Date(t).toISOString().replace('.000Z','Z')}))u.searchParams.set(k,v);
  return u.href
 }
 function select(frames,t,series,fallbackHold){
  if(!Number.isFinite(t))return null;
  return frames.filter(f=>(series===null||f.series===series)&&Number.isFinite(f.t)&&f.t<=t&&t-f.t<=(f.hold||fallbackHold)).sort((a,b)=>b.t-a.t)[0]||null
 }
 function retryUntil(value,now){const n=Number(value);if(value&&Number.isFinite(n)&&n>=0)return now+1000*n;const date=Date.parse(value||'');return Number.isFinite(date)?Math.max(now,date):now+86400000}
 return {endpoint,nasaEndpoint,products,productUrl,frameMatches,attribution,plan,choose,region,request,select,retryUntil};
}
if(typeof module==='object'&&module.exports)module.exports=make(require('./core'));else root.AltitudeWeather=make(root.AltitudeCore);
})(globalThis);
