/* Public ADSBDB / PlaneBase current aircraft metadata. Not a historical registry. */
(function(root){
function make(I){
 const prefix='altitude:registration:',day=86400000;
 function normalize(reg,data){
  const a=data?.response?.aircraft;
  if(!a||I.registration(a.registration)!==I.registration(reg)||!I.validHex(a.mode_s))throw Error('Risposta matricola/HEX non corrispondente.');
  return {hex:String(a.mode_s).toLowerCase(),registration:a.registration,type:a.icao_type||''};
 }
 function url(reg){if(!I.validReg(reg))throw Error('Matricola non valida.');return 'https://api.adsbdb.com/v0/aircraft/'+encodeURIComponent(String(reg).trim().toUpperCase());}
 function client({fetcher,storage,clock=()=>Date.now()}){
  let pending=false;
  const get=k=>{try{return JSON.parse(storage.getItem(prefix+k))}catch{return null}};
  const set=(k,v)=>{try{storage.setItem(prefix+k,JSON.stringify(v))}catch{}};
  async function lookup(reg){
   const link=url(reg),key=I.registration(reg),now=clock(),c=get('cache:'+key);
   if(c&&now-c.at<7*day&&typeof c.raw==='string'){try{return {...normalize(reg,JSON.parse(c.raw)),raw:c.raw,at:c.at,url:link,cached:true}}catch{}}
   if(pending||now<(get('blocked')||0)||get('last')!==null&&now-get('last')<10000)throw Error('Ricerca anagrafica sospesa o troppo ravvicinata.');
   set('last',now);pending=true;try{
    const res=await fetcher(link,{credentials:'omit',signal:AbortSignal.timeout(15000),redirect:'error'});
    if([403,429].includes(res.status)){const h=res.headers.get('Retry-After'),n=h&&/^\d+$/.test(h)?now+Number(h)*1000:Date.parse(h||'');set('blocked',Number.isFinite(n)?Math.max(n,now+10000):now+day)}
    if(!res.ok)throw Error('ADSBDB HTTP '+res.status+'; nessun retry.');
    const raw=await res.text();if(raw.length>64000)throw Error('Risposta anagrafica troppo grande.');
    const data=normalize(reg,JSON.parse(raw)),at=clock();const keys=(get('keys')||[]).filter(k=>k!==key);keys.push(key);while(keys.length>30){try{storage.removeItem(prefix+'cache:'+keys.shift())}catch{break}}set('keys',keys);set('cache:'+key,{raw,at});
    return {...data,raw,at,url:link,cached:false};
   }finally{pending=false}
  }
  return {lookup};
 }
 return {url,normalize,client};
}
if(typeof module==='object'&&module.exports)module.exports=make(require('./identity'));else root.AltitudeRegistration=make(root.AltitudeIdentity);
})(globalThis);
