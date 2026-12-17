const assert=require('node:assert/strict');
const D=require('../js/iem.js');
const q=D.query('2026-01-15',['LIRQ','LIRP','EDDM','LIRQ']);
const raw='station,valid,metar\nLIRQ,2026-01-15 14:00,LIRQ TEST\nLIRQ,2026-01-15 14:00,LIRQ TEST\nLIRP,2026-01-16 00:00,LIRP OUTSIDE';
assert.deepEqual(q.codes,['EDDM','LIRP','LIRQ']);
assert.equal(new URL(q.url).searchParams.get('day2'),'16');
assert.equal(D.parse(raw,q).length,1);
assert.throws(()=>D.query('2026-02-30',['LIRQ']));
assert.throws(()=>D.query('2026-01-15',[]));
assert.throws(()=>D.parse('<html>error</html>',q));
function store(){const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
(async()=>{
 let now=Date.parse('2026-01-17T00:00:00Z'),calls=0;
 const c=D.client({storage:store(),clock:()=>now,fetcher:async()=>{calls++;return {ok:true,status:200,text:async()=>raw}}});
 assert.equal((await c.load(q)).cached,false);
 assert.equal((await c.load(q)).cached,true);
 assert.equal(calls,1);
 await assert.rejects(c.load(D.query('2026-01-14',['LIRQ'])),/30 secondi/);
 let blockedCalls=0;
 const b=D.client({storage:store(),clock:()=>now,fetcher:async()=>{blockedCalls++;return {ok:false,status:429,headers:{get:()=> '120'}}}});
 await assert.rejects(b.load(q),/429/);now+=60000;
 await assert.rejects(b.load(q),/sospesa/);assert.equal(blockedCalls,1);
 assert.equal(D.retryUntil('120',now),now+120000);
 console.log('IEM tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
