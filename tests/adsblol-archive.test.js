const assert=require('node:assert/strict');
const cryptoNode=require('node:crypto'),zlib=require('node:zlib');
const A=require('../js/adsblol-archive.js');
(async()=>{
 const q=A.settings('2023-03-27','abcdef','2023-03-27T10:00:00Z','2023-03-27T11:00:00Z');
 const raw=gzipPacket();
 function gzipPacket(){return zlib.gzipSync(Buffer.from(JSON.stringify({icao:'abcdef',timestamp:1679875200,trace:[[100,43,11,0,0,0,0,null,{flight:'OLD'}],[36000,43,11,0,5,0,0,null,{flight:'ABC123'}],[36100,44,12,10000,300,0,1],[36200,45,13,20000,300,0,2],[39600,46,14,0,5],[70000,50,16,30000,200,0,0,null,{flight:'NEXT'}]]})))}
 const digest=cryptoNode.createHash('sha256').update(raw).digest('hex'),release='https://github.com/adsblol/globe_history_2023/releases/tag/v2023.03.27-planes-readsb-prod-0';
 const packet={schema:'altitude/adsblol-archive/v1',day:q.day,hex:q.hex,source:{release,license:A.license,member:'./traces/ef/trace_full_abcdef.json',offset:512,size:raw.length,sha256:digest,pointCountDay:6,assets:[{size:10240,url:release.replace('/tag/','/download/')+'/example.tar'}]},data:raw.toString('base64')};
 const text=JSON.stringify(packet),r=await A.verify(text,q);
 assert.equal(r.points.length,3);assert.equal(r.stale,1);assert.equal(r.observedCallsign,'ABC123');assert.equal(r.points[1].breakBefore,true);assert.equal(r.rawPointCount,6);
 await assert.rejects(A.verify(text,{...q,hex:'aabbcc'}),/Data o HEX/);
 await assert.rejects(A.verify(JSON.stringify({...packet,source:{...packet.source,sha256:'0'.repeat(64)}}),q),/SHA-256/);
 assert.equal(await A.readPacket(new Blob([text])),text);
 // ZIP test: use a tiny one-entry ZIP, central directory, deflate-raw
 const name=Buffer.from('adsblol-2023-03-27-abcdef.json'),payload=zlib.deflateRawSync(Buffer.from(text)),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt32LE(payload.length,18);local.writeUInt32LE(Buffer.byteLength(text),22);local.writeUInt16LE(name.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(8,10);central.writeUInt32LE(payload.length,20);central.writeUInt32LE(Buffer.byteLength(text),24);central.writeUInt16LE(name.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+payload.length,16);
 assert.equal(await A.readPacket(new Blob([local,name,payload,central,name,end])),text);
 console.log('ADSB.lol packet tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
