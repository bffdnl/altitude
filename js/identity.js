/* Historic identity resolver. A commercial identifier is never synthesized into a callsign. */
(function(root){
function make(C,F){
 const schema='altitude/flight-index/v1',dir='data/flight-index/',maxBytes=2000000;
 const registration=x=>String(x||'').trim().toUpperCase().replace(/-/g,'');
 const hex=x=>String(x||'').trim().toLowerCase();
 const validReg=x=>/^[A-Z0-9]{3,12}$/.test(registration(x));
 const validHex=x=>/^[a-f0-9]{6}$/.test(hex(x));
 function utc(x){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?Z$/.test(x))return null;const t=Date.parse(x);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,x.length-1)===x.slice(0,-1)?t:null}
 function commercial(q){return /^([A-Z0-9]{2})(\d{1,5}[A-Z]?)$/.exec(q.number)}
 function record(r,q,db){
  if(r?.number!==q.number||r?.day!==q.day)throw Error('Record non corrispondente a volo e data.');
  if(r.registration&&!validReg(r.registration)||r.hex&&!validHex(r.hex))throw Error('Identificativo storico non valido.');
  const url=new URL(r.source?.url);
  if(url.protocol!=='https:'||url.username||url.password||!r.source?.publisher||!r.source?.retrievedAt||!r.source?.recordId)throw Error('Provenienza incompleta.');
  const origin=F.airport(r.origin,db),destination=F.airport(r.destination,db),alternate=F.airport(r.alternate,db);
  const t=utc(r.departureUTC);
  return {...r,origin,destination,alternate,hex:hex(r.hex),registration:String(r.registration||'').toUpperCase(),departureUTC:t===null?'':new Date(t).toISOString().slice(0,16),landingUTC:'',source:r.source,notes:String(r.notes||'')};
 }
 async function lookup(q,db,fetcher,base){
  const m=commercial(q);if(!m)return {state:'unsupported',attempts:[],rows:[]};
  const attempts=[];
  async function get(path){
   const url=new URL(dir+path,base).href,at=new Date().toISOString();
   try{
    const res=await fetcher(url,{credentials:'omit',signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!res.ok)throw Error('HTTP '+res.status);
    const raw=await res.text();if(raw.length>maxBytes)throw Error('Indice troppo grande.');
    const data=JSON.parse(raw);if(data.schema!==schema)throw Error('Schema indice non valido.');
    attempts.push({url,raw,at,outcome:'received'});return data;
   }catch(e){attempts.push({url,at,outcome:'non acquisito',details:e.message});return null}
  }
  const manifest=await get('manifest.json');
  if(!manifest)return {state:'error',attempts,rows:[]};
  const carrier=m[1],day=q.day;
  if(!Array.isArray(manifest.days?.[day])||!manifest.days[day].includes(carrier))return {state:'unindexed',attempts,rows:[]};
  const shard=await get(day+'/'+carrier+'.json');if(!shard)return {state:'error',attempts,rows:[]};
  try{
   if(shard.day!==day||shard.carrier!==carrier||!Array.isArray(shard.records))throw Error('Partizione non corrispondente.');
   const rows=shard.records.filter(r=>r?.number===q.number).map(r=>record(r,q,db));
   return {state:rows.length?'found':'not-found',attempts,rows};
  }catch(e){return {state:'error',attempts,rows:[],error:e.message}}
 }
 // Match by dated aircraft identity, observed departure airport and UTC take-off time.
 // Never compare observed destination to the scheduled destination: a diversion is possible.
 function matches(f,r){
  const t=C.time(r.departureUTC),start=C.time(f.start_ts);
  if(!Number.isFinite(t)||!Number.isFinite(start)||!r.origin||f.start_airport_ident!==r.origin||Math.abs(start-t)>600000)return false;
  if(!validHex(f.icao24))return false;
  if(r.hex&&(!validHex(r.hex)||hex(f.icao24)!==hex(r.hex)))return false;
  if(r.registration&&f.registration&&registration(f.registration)!==registration(r.registration))return false;
  return !!(r.hex||validReg(r.registration)&&registration(f.registration)===registration(r.registration));
 }
 function select(flights,r,truncated=false){
  if(truncated||!Array.isArray(flights)||r.cancelled)return null;
  const found=flights.filter(f=>matches(f,r));return found.length===1?found[0]:null;
 }
 return {lookup,record,select,matches,validHex,validReg,registration,schema};
}
if(typeof module==='object'&&module.exports)module.exports=make(require('./core'),require('./flightera'));else root.AltitudeIdentity=make(root.AltitudeCore,root.AltitudeFlightera);
})(globalThis);
