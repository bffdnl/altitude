/* Import of a single user-selected rendered Flightera card. No network or hidden endpoints. */
(function(root){
function make(){
 const months=[['jan','gen'],['feb'],['mar'],['apr'],['may','mag'],['jun','giu'],['jul','lug'],['aug','ago'],['sep','set'],['oct','ott'],['nov'],['dec','dic']];
 function validate(number,day){number=String(number||'').trim().toUpperCase().replace(/\s+/g,'');const t=Date.parse(day+'T00:00:00Z');if(!/^[A-Z0-9]{2,3}\d{1,5}[A-Z]?$/.test(number)||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==day)throw Error('Inserire numero di volo e data validi.');return {number,day}}
 function source(url){
  let u;try{u=new URL(url)}catch{throw Error('URL Flightera non valido.')}
  const p=u.pathname.split('/').filter(Boolean);
  if(u.protocol!=='https:'||u.port||u.username||u.password||!['flightera.net','www.flightera.net'].includes(u.hostname)||p.length!==6||!['en','it'].includes(p[0])||p[1]!=='flight_details'||!/^([A-Z0-9]{4})$/i.test(p[4]))throw Error('Aprire la singola scheda Flightera in italiano o inglese.');
  return {...validate(p[3],p[5]),origin:p[4].toUpperCase(),url:u.origin+u.pathname}
 }
 function airport(code,db){code=String(code||'').toUpperCase().trim();if(db[code]&&code.length===4)return code;let matches=Object.entries(db).filter(([,a])=>a[3]===code);return matches.length===1?matches[0][0]:''}
 // Only the bounded payload supplied intentionally by the extension is accepted.
 function bridge(hash){
  const prefix='#altitude-import=';
  if(!String(hash||'').startsWith(prefix))return null;
  if(hash.length>60000)throw Error('Trasferimento troppo grande.');
  let p;try{p=JSON.parse(decodeURIComponent(hash.slice(prefix.length)))}catch{throw Error('Trasferimento non valido.')}
  if(p?.version!==1||typeof p.text!=='string'||p.text.length>12000||!p.text.trim())throw Error('Trasferimento non valido.');
  const q=source(p.url),m=p.scheduled;
  let structured={url:q.url};
  if(m&&m.flightNumber===q.number&&/^[A-Z]{3}$/.test(m.departureIata)&&/^[A-Z]{3}$/.test(m.arrivalIata)){
   structured={url:q.url,flightNumber:q.number,departureAirport:{iataCode:m.departureIata},arrivalAirport:{iataCode:m.arrivalIata},alternateName:Array.isArray(m.identifiers)?m.identifiers.filter(x=>typeof x==='string'&&/^[A-Z]{3}\d+[A-Z]?$/.test(x)).slice(0,3):[]};
  }
  return {...q,text:p.text,structured};
 }
 function parse(text,number,day,db,structured=null){
  const q=validate(number,day);text=String(text||'').replace(/\r/g,'').replace(/\u00a0/g,' ');
  if(text.length>2000000)throw Error('Testo troppo grande. Copiare la singola scheda.');
  const [y,m,d]=q.day.split('-'),monthPattern=months[+m-1].join('|'),dateRe=new RegExp('(?:'+Number(d)+'|'+d+')\\.?\\s*(?:'+monthPattern+')[a-z]*\\.?\\s*'+y,'i');
  const first=text.split(/FREQUENTLY ASKED QUESTIONS|UPCOMING FLIGHTS|RECENT FLIGHTS|HISTORICAL FLIGHTS|DOMANDE FREQUENTI|PROSSIMI VOLI|VOLI RECENTI|VOLI STORICI/i)[0];
  const title=first.slice(0,3500),numberRe=new RegExp('(?:^|[^A-Z0-9])'+q.number+'(?:[^A-Z0-9]|$)','i');
  if(structured?.url){const s=source(structured.url);if(s.number!==q.number||s.day!==q.day)throw Error('Scheda non corrispondente a volo e data.')}
  if(structured?.flightNumber&&String(structured.flightNumber).replace(/\s/g,'').toUpperCase()!==q.number)throw Error('Numero di volo diverso dalla ricerca.');
  if(!numberRe.test(title)&&!structured?.flightNumber)throw Error('Numero di volo non trovato nella scheda.');
  if(!dateRe.test(title)&&!structured?.url)throw Error('Data del volo non confermata nel testo; copiare la scheda del giorno esatto.');
  // Never treat a generic loading shell as a rendered record.
  if(/Verifying…|Could not refresh|Impossibile aggiornare/i.test(text)&&!/(?:\bDEPARTURE\b|\bPARTENZA\b)[\s\S]{0,800}\bUTC\b/i.test(first))throw Error('La scheda non è ancora caricata. Aprire normalmente Flightera e attendere i dati del volo.');
  const pre=first.split(/\b(?:DEPARTURE|PARTENZA)\b/i)[0];
  const routeBlock=pre.split(/\b(?:IDENTIFIER|IDENTIFICATORE)\b/i).at(-1);
  const codes=[...new Set(routeBlock.split('\n').map(l=>l.trim()).filter(x=>/^[A-Z]{3}$/.test(x)&&airport(x,db)))];
  const origin=airport(structured?.departureAirport?.iataCode||codes[0],db),destination=airport(structured?.arrivalAirport?.iataCode||codes[1],db);
  if(structured?.url&&origin!==source(structured.url).origin)throw Error('Aeroporto di partenza non corrispondente alla scheda.');
  const div=/(?:Diverted to|Dirottat[oa] (?:a|su|verso))\s+[^\n()]{1,100}\(([A-Z]{3})\)/i.exec(first);
  const alternate=div?airport(div[1],db):'';
  const reg=/(?:\b(?:AIRCRAFT|AEROMOBILE)\s+|\b(?:registration(?:\s+for this flight is|\s*[:：])|registrazione(?:\s+specifica dell.aeromobile per questo volo è|\s*[:：]))\s*)([A-Z0-9]{1,3}-[A-Z0-9]{2,6}|N\d{1,5}[A-Z]{0,2})(?=\s|$|[.,])/i.exec(first)?.[1]?.toUpperCase()||'';
  const identifiers=/(?:IDENTIFIER|IDENTIFICATORE)([^\n]*(?:\n[^\n]*){0,2})/i.exec(first)?.[1]||'';
  const call=structured?.alternateName?.find(x=>/^[A-Z]{3}\d+[A-Z]?$/.test(x))||identifiers.match(/\b[A-Z]{3}\d+[A-Z]?\b/)?.[0]||'';
  const dep=first.split(/\b(?:DEPARTURE|PARTENZA)\b/i)[1]?.split(/\b(?:ARRIVAL|ARRIVO)\b/i)[0]||'';
  // Read only a paired local and UTC clock, and keep the scheduled clock separate.
  function pairedTime(block,days){
   const zones={UTC:0,GMT:0,CET:60,CEST:120,EET:120,EEST:180};
   const v=/\b([01]\d|2[0-3]):([0-5]\d)\s*UTC\b/i.exec(block);if(!v)return '';
   const local=/\b(\d{1,2})\.?\s+([A-Za-z]{3,9})\s+([01]\d|2[0-3]):([0-5]\d)\s+(UTC|GMT|CET|CEST|EET|EEST)\b/i.exec(block);
   if(!local)return '';
   for(const candidate of days){
    const [,month,date]=candidate.split('-');
    if(+local[1]!==+date||!months[+month-1].includes(local[2].slice(0,3).toLowerCase()))continue;
    const t=Date.parse(candidate+'T'+local[3]+':'+local[4]+':00Z')-zones[local[5].toUpperCase()]*60000;
    const utc=new Date(t).toISOString().slice(0,16);if(utc.slice(11)===v[1]+':'+v[2])return utc;
   }
   return '';
  }
  const arr=first.split(/\b(?:ARRIVAL|ARRIVO)\b/i)[1]?.split(/\b(?:AIRCRAFT|AEROMOBILE|AIRLINE|COMPAGNIA AEREA)\b/i)[0]||'';
  const cancelled=pre.split('\n').some(line=>/^(?:Cancelled|Canceled|Cancellato|Annullato)$/i.test(line.trim()));
  const departureUTC=pairedTime(dep,[q.day]),departureConfirmed=!cancelled&&/\b(?:Took off|Decollato|Decollata)\b/i.test(dep);
  const landed=!cancelled&&/\b(?:Landed|Atterrat[oa])\b/i.test(arr);
  const dayStart=Date.parse(q.day+'T00:00:00Z');
  const possibleArrivalDays=[-1,0,1,2].map(n=>new Date(dayStart+n*86400000).toISOString().slice(0,10));
  const arrivalTime=landed?pairedTime(arr,possibleArrivalDays):'';
  const arrivalDelta=Date.parse(arrivalTime+'Z')-Date.parse(departureUTC+'Z');
  const landingUTC=departureConfirmed&&arrivalTime&&arrivalDelta>0&&arrivalDelta<48*3600000?arrivalTime:'';
  const reportedLandingLocal=/(?:Landed in [^\n]{1,100}? at|Atterrat[oa] a [^\n]{1,100}? alle) (\d{1,2}:\d{2})\b/i.exec(first)?.[1]||'';
  if(!origin||!destination)throw Error('Aeroporti non identificati con sicurezza; usare i dati avanzati.');
  return {...q,origin,destination,alternate:alternate||(!div&&landingUTC?destination:''),registration:reg,callsign:call,departureUTC,departureConfirmed,landingUTC,cancelled,diverted:!!div,notes:(div?'Flightera: dirottamento riportato. ':'Destinazioni da scheda Flightera. ')+(reportedLandingLocal?'Arrivo locale riportato: '+reportedLandingLocal+'. ':'')+(departureConfirmed?'Decollo riportato. ':'Orario di partenza non qualificato come decollo. ')+(landingUTC?'Arrivo UTC riportato; non verifica ADS-B.':'Orario UTC di arrivo effettivo non confermato.') }
 }
 function parseLink(url,text,db){
  const q=source(url),meta=parse(text,q.number,q.day,db);
  if(meta.origin!==q.origin)throw Error('Aeroporto di partenza della scheda copiato non corrispondente al link.');
  return {...meta,url:q.url};
 }
 return {validate,source,airport,parse,bridge,parseLink};
}
if(typeof module==='object'&&module.exports)module.exports=make();else root.AltitudeFlightera=make();
})(globalThis);
