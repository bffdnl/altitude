const assert=require('node:assert/strict'),E=require('../js/evidence.js'),C=require('../js/core.js');
const q=E.airlineQuery('EN1934');assert.ok(q.url.includes('query.wikidata.org'));assert.equal(q.suffix,'1934');assert.equal(E.airlineQuery('x;DROP'),null);
assert.deepEqual(E.airlineCandidates({results:{bindings:[{icao:{value:'DLA'}},{icao:{value:'DLA'}},{icao:{value:'BAD!'}}]}},q.suffix),['DLA1934']);
assert.throws(()=>E.airlineCandidates({},'123'));
const t=E.tafQuery('2021-11-18',['EDDM','LIRQ','EDDM']);assert.deepEqual(t.codes,['EDDM','LIRQ']);assert.equal(new Date(t.start).toISOString(),'2021-11-17T00:00:00.000Z');assert.equal(new Date(t.end).toISOString(),'2021-11-19T00:00:00.000Z');assert.throws(()=>E.tafQuery('2021-02-30',['EDDM']));
const csv='station,valid,fx_valid,fx_end_valid,raw,ftype,product_id\nEDDM,2021-11-17 23:00,2021-11-18 00:00,2021-11-18 12:00,"27012KT 9999 SCT030",FM,abc\nLIRQ,2021-11-18 00:00,2021-11-18 03:00,2021-11-18 06:00,"3000 TSRA",TEMPO,def\nKJFK,2021-11-18 00:00,2021-11-18 00:00,2021-11-18 12:00,"9999",FM,ghi\n';
const rows=E.tafParse(csv,t,C);assert.equal(rows.length,2);assert.equal(rows[1].type,'TEMPO');assert.equal(rows[0].forecastFrom,Date.parse('2021-11-18T00:00:00Z'));assert.throws(()=>E.tafParse('<html>blocked</html>',t,C));assert.deepEqual(E.tafParse('station,valid,raw\n',t,C),[]);
const a=E.entry({provider:'test',kind:'METAR',url:'https://example.test',raw:'sample',cached:true,sha256:'example'});assert.equal(a.raw,'sample');assert.equal(a.receivedAt,null);assert.equal(a.cached,true);assert.equal(a.outcome,'received');assert.ok(a.recordedAt);
console.log('Evidence tests passed');
