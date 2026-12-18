/* Local import of a user-supplied Flightera page. No network, hidden endpoints or bot bypass. */
(function(root){
function make(C){
 const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 function validate(number,day){number=String(number||'').trim().toUpperCase().replace(/\s+/g,'');const t=Date.parse(day+'T00:00:00Z');if(!/^[A-Z0-9]{2,3}\d{1,5}[A-Z]?$/.test(number)||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==day)throw Error('Inserire numero di volo e data validi.');return {number,day}}
 function airport(code,db){code=String(code||'').toUpperCase().trim();if(db[code]&&code.length===4)return code;let matches=Object.entries(db).filter(([,a])=>a[3]===code);return matches.length===1?matches[0][0]:''}
 function parse(text,number,day,db,structured=null){
  const q=validate(number,day);text=String(text||'').replace(/\r/g,'').replace(/\u00a0/g,' ');
  if(text.length>2000000)throw Error('Testo troppo grande. Copiare la singola scheda.');
  if(/Verifying…|Could not refresh/i.test(text)&&!structured?.flightNumber)throw Error('La scheda non è ancora caricata. Aprire normalmente Flightera e copiare il testo visibile.');
  const [y,m,d]=q.day.split('-'),dateRe=new RegExp('(?:'+Number(d)+'|'+d+')\\.?\\s*'+months[+m-1]+'[a-z]*\\.?\\s*'+y,'i');
  const first=text.split(/FREQUENTLY ASKED QUESTIONS|UPCOMING FLIGHTS|RECENT FLIGHTS|HISTORICAL FLIGHTS/i)[0];
  const title=first.slice(0,3500);
  const numberRe=new RegExp('(?:^|[^A-Z0-9])'+q.number+'(?:[^A-Z0-9]|$)','i');
  if(structured?.flightNumber&&String(structured.flightNumber).replace(/\s/g,'').toUpperCase()!==q.number)throw Error('Numero di volo diverso dalla ricerca.');
  if(!numberRe.test(title)&&!structured?.flightNumber)throw Error('Numero di volo non trovato nella scheda.');
  if(!dateRe.test(title)&&!String(structured?.url||'').endsWith('/'+q.day))throw Error('Data del volo non confermata nel testo; copiare la scheda del giorno esatto.');
  const pre=first.split(/\bDEPARTURE\b/i)[0];
  let codes=pre.split('\n').map(l=>l.trim()).filter(x=>/^[A-Z]{3}$/.test(x)&&airport(x,db));
  // JSON-LD is authoritative only for published scheduled airports; a pasted rendered page supplies details.
  let origin=airport(structured?.departureAirport?.iataCode||codes[0],db),destination=airport(structured?.arrivalAirport?.iataCode||codes[1],db);
  const div=/Diverted to\s+[^\n()]{1,100}\(([A-Z]{3})\)/i.exec(first);
  const alternate=div?airport(div[1],db):'';
  const reg=/(?:\bAIRCRAFT\s+|\bregistration(?:\s+for this flight is|\s*[:：])\s*)([A-Z0-9]{1,3}-[A-Z0-9]{2,6}|N\d{1,5}[A-Z]{0,2})(?=\s|$|[.,])/i.exec(first)?.[1]?.toUpperCase()||'';
  const identifiers=/IDENTIFIER([^\n]*(?:\n[^\n]*){0,2})/i.exec(first)?.[1]||'';
  const call=structured?.alternateName?.find(x=>/^[A-Z]{3}\d+[A-Z]?$/.test(x))||identifiers.match(/\b[A-Z]{3}\d+[A-Z]?\b/)?.[0]||'';
  const dep=first.split(/\bDEPARTURE\b/i)[1]?.split(/\bARRIVAL\b/i)[0]||'';
  const arr=first.split(/\bARRIVAL\b/i)[1]||'';
  function utc(block){const a=/\b([01]\d|2[0-3]):([0-5]\d)\s*UTC\b/i.exec(block);return a?q.day+'T'+a[1]+':'+a[2]:''}
  // Resolve only explicitly labelled UTC times with an unambiguous offset.
  function sameDay(block){
   const zones={UTC:0,GMT:0,CET:60,CEST:120,EET:120,EEST:180};
   const v=utc(block);if(!v)return '';
   const local=/\b(\d{1,2})\.?\s+([A-Za-z]{3,9})\s+(\d{2}):(\d{2})\s+(UTC|GMT|CET|CEST|EET|EEST)\b/i.exec(block);
   if(!local||+local[1]!==+d||local[2].slice(0,3).toLowerCase()!==months[+m-1])return '';
   const t=Date.parse(q.day+'T'+local[3]+':'+local[4]+':00Z')-zones[local[5].toUpperCase()]*60000;
   if(!Number.isFinite(t))return '';
   const iso=new Date(t).toISOString().slice(0,16);return iso.slice(11)===v.slice(11)?iso:'';
  }
  const departureUTC=sameDay(dep),landingUTC=''; // no inferred arrival
  const reportedLandingLocal=/Landed in [^\n]{1,100}? at (\d{1,2}:\d{2})\b/i.exec(first)?.[1]||'';
  if(!origin||!destination)throw Error('Aeroporti non identificati con sicurezza; usare i dati avanzati.');
  return {...q,origin,destination,alternate,registration:reg,callsign:call,departureUTC,landingUTC,diverted:!!div,notes:div?('Flightera: dirottamento riportato. '+(reportedLandingLocal?'Arrivo locale riportato: '+reportedLandingLocal+'. ':'')+'Orario UTC di arrivo effettivo non confermato.'):'Destinazioni da scheda Flightera; arrivo effettivo da verificare.'}
 }
 return {validate,airport,parse};
}
if(typeof module==='object'&&module.exports)module.exports=make(require('./core'));else root.AltitudeFlightera=make(root.AltitudeCore);
})(globalThis);
