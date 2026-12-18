const assert=require('node:assert/strict');
const A=require('../js/adsb-aero'),C=require('../js/core');
const day='2026-11-18',start=Date.parse(day+'T14:15:00Z')/1000,id='300558:'+day+'T14:15:00Z';
const flight={flight_id:id,icao24:'300558',callsign:'DLA1TW',registration:'I-ADJR',start_ts:day+'T14:15:00Z',end_ts:day+'T14:18:00Z',start_airport_ident:'EDDM',end_airport_ident:null,raw_point_count:6,path:{type:'MultiLineString',coordinates:[[[11,48,1975],[11,47,5000]],[[10,45,9000],[10,44,5325]]]},timestamps:[[start,start+10],[start+100,start+180]],path_gs:[[[start,90],[start+5,120]],[[start+150,200]]]};
const q=A.query(day,'300558','DLA1934');
assert.deepEqual(q.body.match,{icao24:['300558']});assert.equal(q.body.window_days,1);assert.equal(q.body.include_path,false);assert.equal(q.body.limit,20);
assert.throws(()=>A.query('2026-02-31','300558',''));
assert.throws(()=>A.query(day,'',''));
const d=A.normalize(flight);
assert.equal(d.points.length,4);assert.equal(d.points[0].alt,1975);assert.equal(d.points[1].gs,120);assert.equal(d.points[2].gs,null);assert.equal(d.points[2].breakBefore,true);assert.equal(d.points[3].gs,200);assert.equal(d.observedArrival,null);
assert.throws(()=>A.normalize({...flight,timestamps:[[]]}));
assert.equal(A.candidates({flights:[flight]},q).length,1);
assert.equal(A.candidates({flights:[flight]},A.query(day,'','DLA1934')).length,0);
assert.equal(A.candidates({flights:[flight]},A.query(day,'','DLA1TW')).length,1);
assert.equal(C.parse('track,timestamp,lat,lon,break_before\nT,2026-11-18T14:15:00Z,48,11,true','t.csv')[0].points[0].breakBefore,true);
(async()=>{
 const items=new Map(),storage={getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)};
 let now=Date.now(),calls=0,mode='ok';
 const fetcher=async(url,opt)=>{calls++;if(mode==='limit')return new Response('',{status:429,headers:{'Retry-After':'60'}});if(url.endsWith('/query')){assert.equal(opt.method,'POST');assert.equal(JSON.parse(opt.body).include_path,false);return new Response(JSON.stringify({flights:[flight]}))}return new Response(JSON.stringify(flight))};
 const a=A.client({storage,fetcher,clock:()=>now});
 let r=await a.search(q);assert.equal(r.data.flights.length,1);assert.equal(r.cached,false);
 r=await a.search(q);assert.equal(r.cached,true);assert.equal(calls,1);
 await assert.rejects(a.detail(id),/Attendere/);now+=10001;
 r=await a.detail(id);assert.equal(r.data.points.length,4);assert.equal(r.cached,false);assert.equal(calls,2);
 r=await a.detail(id);assert.equal(r.cached,true);now+=10001;mode='limit';
 await assert.rejects(a.search(A.query(day,'300559','')),/429/);now+=11000;
 await assert.rejects(a.search(A.query(day,'300560','')),/sospesa/);assert.equal(calls,3);
 console.log('adsb.aero tests passed')
})().catch(e=>{console.error(e);process.exitCode=1});
