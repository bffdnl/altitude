/* Acquisition ledger: original decoded response text, not an attestation of origin. */
(function(root){
 const api={
  version:'0.5.1-dev',
  entry({provider,kind,url,method='GET',parameters=null,outcome='received',receivedAt,recordedAt,raw=null,sha256=null,details='',cached=false}){
   return {provider,kind,url,method,parameters,outcome,receivedAt:receivedAt||null,recordedAt:recordedAt||new Date().toISOString(),raw,sha256,details,cached:!!cached};
  },
  // The number/ICAO equivalence is only a hypothesis; Wikidata is not a historical schedule.
  airlineQuery(number){
   const m=/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/.exec(number);if(!m)return null;
   const query=`SELECT DISTINCT ?airline ?icao WHERE { ?airline wdt:P229 "${m[1]}"; wdt:P230 ?icao. } LIMIT 10`;
   return {url:'https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(query),suffix:m[2]};
  },
  airlineCandidates(data,suffix){
   if(!Array.isArray(data?.results?.bindings))throw Error('Risposta Wikidata non riconosciuta.');
   return [...new Set(data.results.bindings.map(x=>x.icao?.value).filter(x=>/^[A-Z]{3}$/.test(x)).map(x=>x+suffix))];
  },
  tafQuery(day,stations){
   const t=Date.parse(day+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==day||t>Date.now())throw Error('Giorno UTC non valido.');
   const codes=[...new Set(stations.map(s=>s.trim().toUpperCase()).filter(Boolean))].sort();
   if(!codes.length||codes.length>3||codes.some(c=>!/^[A-Z]{4}$/.test(c)))throw Error('Servono 1–3 ICAO validi.');
   const start=t-86400000,end=t+86400000;
   const p=new URLSearchParams({station:codes.join(','),sts:new Date(start).toISOString(),ets:new Date(end).toISOString(),fmt:'csv',tz:'UTC'});
   return {url:'https://mesonet.agron.iastate.edu/cgi-bin/request/taf.py?'+p,start,end,codes};
  },
  tafParse(raw,q,C){
   const clean=raw.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim()&&!l.startsWith('#')).join('\n');
   const head=clean.split('\n')[0].split(',').map(s=>s.replace(/"/g,'').trim());
   if(!['station','valid','raw'].every(x=>head.includes(x)))throw Error('Formato TAF non riconosciuto.');
   const rows=[],seen=new Set();for(const r of C.csvRows(clean)){
    const station=String(r.station||'').trim().toUpperCase(),t=C.time(r.valid),raw=String(r.raw||'').trim();
    if(!q.codes.includes(station)||!Number.isFinite(t)||t<q.start||t>=q.end||!raw)continue;
    const key=[station,t,raw,r.fx_valid,r.fx_end_valid,r.ftype].join('|');if(seen.has(key))continue;seen.add(key);
    rows.push({station,t,raw,forecastFrom:C.time(r.fx_valid),forecastTo:C.time(r.fx_end_valid),type:r.ftype||'',amendment:r.is_amendment||'',productId:r.product_id||'',source:q.url});
   }return rows.sort((a,b)=>a.t-b.t);
  }
 };if(typeof module==='object'&&module.exports)module.exports=api;else root.AltitudeEvidence=api;
})(globalThis);
