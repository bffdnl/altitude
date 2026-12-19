const assert=require('node:assert/strict'),I=require('../js/identity');
const date='2026-01-15',q={number:'EN1234',day:date},db={EDDM:[0,0,'Munich','MUC'],LIRQ:[0,0,'Florence','FLR'],LIRP:[0,0,'Pisa','PSA']};
const raw={...q,origin:'MUC',destination:'FLR',registration:'I-TEST',hex:'abcdef',departureUTC:date+'T14:00:00Z',source:{publisher:'SYNTHETIC',url:'https://example.test/fixture',recordId:'fixture',retrievedAt:'2026-01-16T00:00:00Z'}};
const meta=I.record(raw,q,db);
const fixture={flight_id:'abcdef:'+date+'T14:02:00Z',icao24:'abcdef',registration:'I-TEST',callsign:'DLA1TW',start_airport_ident:'EDDM',end_airport_ident:'LIRP',start_ts:date+'T14:02:00Z'};
assert.equal(meta.origin,'EDDM');assert.equal(meta.destination,'LIRQ');
assert.equal(I.select([fixture],meta),fixture,'diversion and different callsign accepted');
assert.equal(I.select([fixture],{...meta,hex:''}),fixture,'registration resolves observed hex');
assert.equal(I.select([fixture],{...meta,registration:'I-NOPE'}),null);
assert.equal(I.select([fixture],{...meta,hex:'fffffe'}),null);
assert.equal(I.select([fixture, {...fixture,flight_id:'other'}],meta),null);
assert.equal(I.select([fixture],meta,true),null);
assert.equal(I.select([fixture],{...meta,departureUTC:''}),null);
assert.equal(I.select([fixture],{...meta,origin:'LIRQ'}),null);
assert.equal(I.select([fixture],{...meta,registration:'',hex:''}),null);
assert.equal(I.select([fixture],{...meta,cancelled:true}),null);
assert.equal(I.select([{...fixture,start_ts:date+'T15:00:00Z'},fixture],meta),fixture);
(async()=>{
 const calls=[],fetcher=async url=>{calls.push(url);return new Response(JSON.stringify(url.endsWith('manifest.json')?{schema:I.schema,days:{[date]:['EN']}}:{schema:I.schema,day:date,carrier:'EN',records:[raw]}))};
 const a=await I.lookup(q,db,fetcher,'https://example.test/altitude/');
 assert.equal(a.state,'found');assert.equal(a.rows[0].registration,'I-TEST');assert.equal(calls.length,2);
 assert.equal((await I.lookup({...q,day:'2021-01-01'},db,fetcher,'https://example.test/altitude/')).state,'unindexed');
 assert.equal(calls.length,3);assert.ok(calls[0].includes('/altitude/data/flight-index/'));
 console.log('identity tests passed')
})().catch(e=>{console.error(e);process.exitCode=1});
