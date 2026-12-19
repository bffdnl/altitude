const assert=require('node:assert/strict'), F=require('../js/flightera'), R=require('../js/registration');
const db={LIRQ:[43,11,'Florence','FLR'],EBBR:[50,4,'Brussels','BRU'],EDDM:[48,11,'Munich','MUC'],MAPX:[0,0,'Other','MAP']};
const link='https://www.flightera.net/en/flight_details/Test-Florence-Brussels/XX123/LIRQ/2023-05-30';
const card='MAP\nAPI\nXX123\nIDENTIFIER XX123 XXX123\nFLR\nBRU\n30. May 2023\nDEPARTURE\n30 May 13:09 CEST\n11:09 UTC\nTook off\n11:30 CEST\nARRIVAL\n30 May 14:45 CEST\n12:45 UTC\nLanded\n13:20 CEST\nAIRCRAFT\nAirbus A319\nAIRCRAFT OO-XYZ';
const data=F.parseLink(link,card,db);
assert.equal(data.number,'XX123');assert.equal(data.day,'2023-05-30');assert.equal(data.origin,'LIRQ');assert.equal(data.destination,'EBBR');
assert.equal(data.registration,'OO-XYZ');assert.equal(data.departureUTC,'2023-05-30T11:09');assert.equal(data.landingUTC,'2023-05-30T12:45');assert.equal(data.alternate,'EBBR');
assert.equal(data.departureConfirmed,true);
assert.equal(F.parseLink(link,card.replace('Took off','Scheduled'),db).departureConfirmed,false);
assert.equal(F.parseLink(link,card.replace('Landed','Scheduled'),db).landingUTC,'');
assert.equal(F.parseLink(link,card.replace('30 May 14:45 CEST\n12:45 UTC','31 May 00:45 CEST\n22:45 UTC'),db).landingUTC,'2023-05-30T22:45');
assert.throws(()=>F.parseLink(link,card.replace('30. May 2023','29. May 2023'),db));
assert.throws(()=>F.parseLink(link,card.replace('FLR','MUC'),db));
assert.throws(()=>F.parseLink(link,'' ,db));
assert.throws(()=>F.source(link.replace('www.flightera.net','www.flightera.net.evil.example')));
assert.equal(R.normalize('OO-XYZ',{response:{aircraft:{registration:'OO-XYZ',mode_s:'ABCDEF'}}}).hex,'abcdef');
assert.throws(()=>R.normalize('OO-XYZ',{response:{aircraft:{registration:'OO-ABC',mode_s:'ABCDEF'}}}));
(async()=>{let calls=0;const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const client=R.client({storage,fetcher:async url=>{calls++;assert.ok(url.endsWith('/OO-XYZ'));return new Response(JSON.stringify({response:{aircraft:{registration:'OO-XYZ',mode_s:'ABCDEF'}}}))}});
 assert.equal((await client.lookup('OO-XYZ')).hex,'abcdef');assert.equal((await client.lookup('OO-XYZ')).cached,true);assert.equal(calls,1);
 console.log('Manual link and candidate registry tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});

// New Flightera format: synthetic details, same layout as reported clipboard.
const modernLink='https://www.flightera.net/en/flight_details/Test-Florence-Brussels/XX123/LIRQ/2023-05-22';
const modernCard=`Skip to content
MAP
SEARCH
API
EN
Synthetic Airline XX123
May 22, 2023
Share
Arrived 43 min late
FLR
Flag for it
Florence
→
1h 26m
937km / 582mi
BRU
Flag for be
Brussels
Took off
Mon, May 22, 12:3611:30
Landed
Mon, May 22, 14:0313:20
Recent flights: 2 on time, 3 late (15+ min)
What happened to this flight
Original departure
11:30 CEST
Original arrival
13:20 CEST
AIRCRAFT
Airbus A319
Hex code
ABCDEF
AIRCRAFT
OO-XYZ
More Information
→
This aircraft on 22 May
This flight
12:36–14:03
XX123
FLR → BRU
Recent Flights
Landed
Mon, 30 Nov
Hex code
123456
AIRCRAFT
OO-WWW
IDENTIFIER
XX123
XXX123
AIRLINE
Synthetic Airline
FREQUENTLY ASKED QUESTIONS`;
const modern=F.parseLink(modernLink,modernCard,db);
assert.deepEqual([modern.day,modern.origin,modern.destination,modern.registration,modern.hex,modern.callsign,modern.departureUTC,modern.landingUTC],['2023-05-22','LIRQ','EBBR','OO-XYZ','abcdef','XXX123','2023-05-22T10:36','2023-05-22T12:03']);
assert.throws(()=>F.parseLink(modernLink.replace('05-22','05-30'),modernCard,db),/2023-05-22.*2023-05-30/);
assert.throws(()=>F.parseLink(modernLink,modernCard.replace('FLR\nFlag','MUC\nFlag'),db),/partenza/);
assert.equal(F.parseLink(modernLink,modernCard.replace('11:30 CEST','11:30'),db).departureUTC,'');
assert.equal(F.parseLink(modernLink,modernCard.replace('12:3611:30','12:3611:31'),db).departureUTC,'');
assert.equal(F.parseLink(modernLink,modernCard.replace('Hex code\nABCDEF','Hex code\nABCDEF\nHex code\n123456'),db).hex,'');
assert.equal(F.parseLink(modernLink,modernCard.replace('Mon, May 22, 12:3611:30','Tue, May 23, 12:3611:30'),db).departureUTC,'');
console.log('Modern Flightera layout tests passed');
