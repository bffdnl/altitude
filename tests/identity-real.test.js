/* A bounded published BTS extract, not a fictional flight and not a network query. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const I=require('../js/identity'),F=require('../js/flightera');
for(let i=0;i<8;i++)require('../data/airports-'+i+'.js');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const fetcher=async url=>new Response(fs.readFileSync(path.join(root,new URL(url).pathname.replace('/altitude/','')),'utf8'));
 const base='https://example.test/altitude/';
 const r=await I.lookup(F.validate('HA1','2023-01-15'),globalThis.AltitudeAirports,fetcher,base);
 assert.equal(r.state,'found');assert.equal(r.rows.length,1);
 assert.equal(r.rows[0].registration,'N380HA');assert.equal(r.rows[0].origin,'KLAX');assert.equal(r.rows[0].destination,'PHNL');assert.equal(r.rows[0].departureUTC,'2023-01-15T15:19');
 assert.match(r.rows[0].source.archiveSha256,/^[a-f0-9]{64}$/);
 assert.equal((await I.lookup(F.validate('EN1934','2026-11-18'),globalThis.AltitudeAirports,fetcher,base)).state,'unindexed');
 console.log('Real BTS sample identity lookup passed (no ADS-B claim)');
})().catch(e=>{console.error(e);process.exitCode=1});
