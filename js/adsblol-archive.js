/* ADSB.lol public archive import. ODbL 1.0; original member bytes retained in evidence. */
(function(root){
function factory(C){
 'use strict';
 const MAX_PACKET=16_000_000,MAX_MEMBER=10_000_000,MAX_JSON=32_000_000,DAY=86400000;
 const license='https://opendatacommons.org/licenses/odbl/1-0/';
 function date(day){const n=Date.parse(day+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==day)throw Error('Data UTC non valida.');return n}
 function settings(day,hex,dep,land){const start=date(day),h=String(hex).trim().toLowerCase(),a=C.time(dep),b=C.time(land);
  if(!/^[a-f0-9]{6}$/.test(h))throw Error('Serve l’HEX storico indicato dalla scheda del volo (non quello solo anagrafico).');
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>48*3600000)throw Error('Inserire decollo e atterraggio UTC dichiarati prima di selezionare la traccia.');
  const lo=Math.max(start,a-5*60000),hi=Math.min(start+DAY-1,b+5*60000);
  if(hi<=lo)throw Error('Il giorno UTC non coincide con gli orari del volo.');
  return {day,hex:h,start,lo,hi,dep:a,land:b,partial:a<start||b>=start+DAY};
 }
 async function inflate(bytes,format,limit){
  const r=new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();let chunks=[],size=0;
  try{while(true){const {done,value}=await r.read();if(done)break;size+=value.length;if(size>limit){await r.cancel();throw Error('File decompresso oltre il limite.');}chunks.push(value)}}
  finally{r.releaseLock()}
  const out=new Uint8Array(size);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length}return out;
 }
 async function readPacket(file){
  if(file.size<=0||file.size>MAX_PACKET)throw Error('Pacchetto ADSB.lol vuoto o troppo grande.');
  const bytes=new Uint8Array(await file.arrayBuffer());let data=bytes;
  if(bytes[0]===0x50&&bytes[1]===0x4b){
   const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=n=>v.getUint16(n,true),u32=n=>v.getUint32(n,true);let e=-1;
   for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break}
   if(e<0||u16(e+4)!==0||u16(e+6)!==0||u16(e+8)!==1||u16(e+10)!==1)throw Error('ZIP non valido: serve l’artefatto con un solo JSON.');
   const c=u32(e+16),cdSize=u32(e+12);
   if(c+46>e||c+cdSize!==e||u32(c)!==0x02014b50)throw Error('Indice ZIP non valido.');
   const flags=u16(c+8),method=u16(c+10),compressed=u32(c+20),size=u32(c+24),nameLen=u16(c+28),extraLen=u16(c+30),commentLen=u16(c+32),local=u32(c+42);
   if(c+46+nameLen+extraLen+commentLen!==e||flags&1||size>MAX_PACKET||compressed>MAX_PACKET||local+30>c||u32(local)!==0x04034b50)throw Error('ZIP non supportato o troppo grande.');
   const name=new TextDecoder().decode(bytes.subarray(c+46,c+46+nameLen));
   if(!/^adsblol-\d{4}-\d{2}-\d{2}-[0-9a-f]{6}\.json$/.test(name))throw Error('Artefatto ADSB.lol non riconosciuto.');
   const start=local+30+u16(local+26)+u16(local+28);
   if(start+compressed>c||u16(local+8)!==method)throw Error('Contenuto ZIP non valido.');
   const payload=bytes.subarray(start,start+compressed);
   data=method===0?payload:method===8?await inflate(payload,'deflate-raw',MAX_PACKET):null;
   if(!data||data.length!==size)throw Error('Compressione ZIP non supportata o file incompleto.');
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
 }
 async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')}
 async function verify(raw,q){
  const packet=JSON.parse(raw),s=packet.source;
  if(packet.schema!=='altitude/adsblol-archive/v1'||packet.day!==q.day||packet.hex!==q.hex)throw Error('Data o HEX dell’artefatto diversi dal caso selezionato.');
  const prefix='https://github.com/adsblol/globe_history_'+q.day.slice(0,4)+'/releases/tag/v'+q.day.replaceAll('-','.')+'-planes-readsb-';
  if(!s||!['prod-0','prod-1','staging-0','test-0','test-1'].some(p=>s.release===prefix+p)||s.license!==license||!new RegExp('(?:^|/)trace_full_'+q.hex+'\\.json(?:\\.gz)?$').test(s.member||'')||!Number.isSafeInteger(s.offset)||s.offset<0||!Number.isSafeInteger(s.size)||s.size<=0||s.size>MAX_MEMBER||!/^[a-f0-9]{64}$/.test(s.sha256||'')||!Array.isArray(s.assets)||!s.assets.length||s.assets.some(a=>!a||!Number.isSafeInteger(a.size)||a.size<=0||typeof a.url!=='string'||!a.url.startsWith(s.release.replace('/tag/','/download/')+'/'))||s.offset+s.size>s.assets.reduce((n,a)=>n+a.size,0))throw Error('Metadati archivio incoerenti.');
  if(typeof packet.data!=='string'||packet.data.length>Math.ceil(MAX_MEMBER/3)*4)throw Error('Payload non valido o troppo grande.');
  const bytes=Uint8Array.from(atob(packet.data),s=>s.charCodeAt(0));
  if(bytes.length!==s.size||await digest(bytes)!==s.sha256)throw Error('SHA-256 non corrispondente; file non importato.');
  const body=(bytes[0]===0x1f&&bytes[1]===0x8b)?await inflate(bytes,'gzip',MAX_JSON):bytes;
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));
  if(String(data.icao||data.hex||'').toLowerCase()!==q.hex||typeof data.timestamp!=='number'||!Number.isFinite(data.timestamp)||data.timestamp*1000<q.start||data.timestamp*1000>=q.start+DAY||!Array.isArray(data.trace)||!data.trace.length||data.trace.length!==s.pointCountDay)throw Error('Contenuto readsb: HEX, giornata o conteggio incoerenti.');
  const points=[],callsigns=new Set();let prev=-Infinity,boundary=false,stale=0,legBreaks=0;
  for(const r of data.trace){
   if(!Array.isArray(r)||!Number.isFinite(r[0]))continue;
   const t=Math.round((data.timestamp+r[0])*1000);
   if(t<q.lo||t>q.hi)continue;
   if(t<prev)throw Error('Ordine temporale anomalo nella traccia.');
   const flags=Number(r[6])||0;
   if(flags&2){boundary=true;legBreaks++}
   if(flags&1){boundary=true;stale++;continue} // don't plot a stale position as a fresh observation
   const p=C.point(r[1],r[2],t,r[3],r[4]);if(!p)continue;
   if(boundary&&points.length)p.breakBefore=true;
   points.push(p);boundary=false;prev=t;
   const call=r[8]?.flight;
   if(typeof call==='string'&&/^[A-Z0-9]{1,8}$/i.test(call.trim()))callsigns.add(call.trim().toUpperCase());
  }
  if(points.length<2)throw Error('Meno di due osservazioni valide nella finestra dichiarata; nessun tracciato importato.');
  const callList=[...callsigns];
  return {points:C.clean(points),callsigns:callList,observedCallsign:callList.length===1?callList[0]:null,observedRegistration:typeof data.r==='string'?data.r:null,source:s,hash:s.sha256,rawPointCount:data.trace.length,stale,legBreaks,partial:q.partial};
 }
 return {settings,readPacket,verify,license};
}
if(typeof module==='object'&&module.exports)module.exports=factory(require('./core.js'));else root.AltitudeArchive=factory(root.AltitudeCore);
})(globalThis);
