/* Browser integration: synthetic fixtures only. No requests to external data providers. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright'),zlib=require('node:zlib');
const root=path.join(__dirname,'..'),date='2026-01-15',start=Date.parse(date+'T14:00:00Z'),id='abcdef:'+date+'T14:00:00Z';
const flight={flight_id:id,icao24:'abcdef',callsign:'TEST01',registration:'N123AB',start_ts:date+'T14:00:00Z',end_ts:date+'T14:15:00Z',start_airport_ident:'EDDM',end_airport_ident:null,point_count:4,raw_point_count:8,path:{type:'MultiLineString',coordinates:[[[11.78,48.34,1800],[11.5,47.9,10000]],[[11.2,45.4,9000],[10.61,43.72,5300]]]},timestamps:[[start/1000,start/1000+120],[start/1000+420,start/1000+900]],path_gs:[[[start/1000,90]],[[start/1000+420,250]]]};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH6sAAAAASUVORK5CYII=','base64');
// A valid opaque PNG of the requested dimensions, generated without external dependencies.
function pngOf(w,h){
 const crc=b=>{let c=0xffffffff;for(let v of b){c^=v;for(let i=0;i<8;i++)c=c>>>1^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0};
 const chunk=(type,data)=>{const a=Buffer.from(type),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE(crc(Buffer.concat([a,data])));return Buffer.concat([len,a,data,sum])};
 const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
 const raster=Buffer.alloc((w*3+1)*h,100);for(let y=0;y<h;y++)raster[y*(w*3+1)]=0;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raster)),chunk('IEND',Buffer.alloc(0))]);
}
const capability=`<?xml version="1.0"?><WMT_MS_Capabilities version="1.1.1"><Capability><Layer><SRS>EPSG:3857</SRS><Layer><Name>mtg_fd:ir105_hrfi</Name><Title>Test IR</Title><Extent name="time">${date}T14:00:00Z/${date}T14:30:00Z/PT10M,2023-05-30T11:00:00Z/2023-05-30T12:30:00Z/PT30M</Extent></Layer></Layer></Capability></WMT_MS_Capabilities>`;
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}: {})});
 try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
 const errors=[],counts={query:0,detail:0,iem:0,cap:0,frame:0,nasaCap:0,nasaFrame:0,registry:0};page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),headers={'access-control-allow-origin':'*'};
  if(u.hostname==='altitude.test'){
   if(u.pathname==='/data/flight-index/manifest.json')return r.fulfill({json:{schema:'altitude/flight-index/v1',days:{[date]:['EN']}}});
   if(u.pathname==='/data/flight-index/'+date+'/EN.json')return r.fulfill({json:{schema:'altitude/flight-index/v1',day:date,carrier:'EN',records:[{number:'EN1234',day:date,origin:'EDDM',destination:'LIRQ',hex:'abcdef',registration:'N123AB',departureUTC:date+'T14:00:00Z',source:{publisher:'SYNTHETIC TEST',url:'https://example.test/fixture',recordId:'fixture',retrievedAt:date+'T15:00:00Z'}}]}});
   const f=path.join(root,u.pathname==='/'?'index.html':u.pathname.slice(1));return r.fulfill({path:f});
  }
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'}});
  if(u.hostname==='api.adsbdb.com'){counts.registry++;return r.fulfill({json:{response:{aircraft:{registration:'N123AB',mode_s:'ABCDEF',icao_type:'A319'}}},headers});}
  if(u.hostname==='adsb.aero'){
    if(u.pathname.endsWith('/data-range'))return r.fulfill({json:{first_date:'2025-06-16',last_date:'2026-12-17'},headers});
    if(u.pathname.endsWith('/query')){counts.query++;assert.equal(r.request().postDataJSON().include_path,false);return r.fulfill({json:{flights:[flight]},headers})}
    counts.detail++;return r.fulfill({json:flight,headers});
  }
  if(u.hostname==='mesonet.agron.iastate.edu'&&u.pathname.endsWith('/taf.py')){const d=u.searchParams.get('sts')?.startsWith('2023')?'2023-05-30':date;return r.fulfill({contentType:'text/csv',body:'station,valid,fx_valid,fx_end_valid,raw,ftype\nEDDM,'+d+' 12:00,'+d+' 13:00,'+d+' 18:00,27012KT 9999,FM\n',headers})}
  if(u.hostname==='mesonet.agron.iastate.edu'){counts.iem++;return r.fulfill({contentType:'text/csv',body:'station,valid,metar\nEDDM,'+(u.searchParams.get('year1')==='2023'?'2023-05-30':date)+' 14:00,EDDM 151400Z 27015KT 9999 SCT030\n',headers})}
  if(u.hostname==='gibs.earthdata.nasa.gov'&&u.pathname.startsWith('/wms/')){
   if(u.searchParams.get('REQUEST')==='GetCapabilities'){counts.nasaCap++;return r.fulfill({contentType:'application/xml',body:capability.replace('mtg_fd:ir105_hrfi','IMERG_Precipitation_Rate_30min').replace('Test IR','IMERG Test').replace('14:30:00Z/PT10M','15:30:00Z/PT30M'),headers})}
   counts.nasaFrame++;assert.equal(u.searchParams.get('LAYERS'),'IMERG_Precipitation_Rate_30min');assert.match(u.searchParams.get('TIME'),/T\d\d:(00|30):00Z$/);return r.fulfill({contentType:'image/png',body:pngOf(+u.searchParams.get('WIDTH'),+u.searchParams.get('HEIGHT')),headers});
  }
  if(u.hostname==='view.eumetsat.int'){
   if(u.searchParams.get('REQUEST')==='GetCapabilities'){counts.cap++;return r.fulfill({contentType:'application/xml',body:capability,headers})}
   counts.frame++;return r.fulfill({contentType:'image/png',body:pngOf(+u.searchParams.get('WIDTH'),+u.searchParams.get('HEIGHT')),headers});
  }
  return r.fulfill({contentType:'image/png',body:png,headers});
 });
 await page.goto('https://altitude.test/',{waitUntil:'domcontentloaded'});
 await page.selectOption('#baseStyle','offline');
 await page.evaluate(()=>{document.querySelector('#advancedCase').open=true;document.querySelector('#advancedAero').open=true});
 await page.fill('#flightNumber','TEST123');await page.fill('#callsign','TEST99');
 await page.fill('#origin','EDDM');await page.fill('#destination','LIRQ');await page.fill('#alternate','LIRP');
 await page.fill('#archiveDate',date);await page.fill('#hex','abcdef');
 await page.fill('#departureUTC',date+'T14:00');await page.fill('#landingUTC',date+'T14:20');
 await page.click('#searchAero');await page.waitForFunction(()=>document.querySelector('#aeroResults').options.length===2);
 await page.selectOption('#aeroResults',id);assert.match(await page.textContent('#aeroCandidate'),/non identificato/);
 await page.evaluate(()=>localStorage.removeItem('altitude:aero:v1:last')); // simulate elapsed request interval
 await page.click('#loadAero');await page.waitForFunction(()=>document.querySelector('#tracksList').textContent.includes('4 pt'));
 assert.match(await page.textContent('#evidence'),/Callsign dichiarato e osservato differenti/);
 assert.match(await page.textContent('#replayBasis'),/INTERVALLO DICHIARATO/);
 await page.fill('#jump',date+'T14:05');await page.dispatchEvent('#jump','change');
 assert.equal(await page.locator('#vectors circle[fill="#59dff4"]').count(),0,'no aircraft marker in explicit gap');
 await page.fill('#jump',date+'T14:18');await page.dispatchEvent('#jump','change');
 assert.equal(await page.locator('#vectors circle[fill="#59dff4"]').count(),0,'no aircraft marker after last point');
 await page.click('#fetchMetar');await page.waitForFunction(()=>document.querySelector('#iemStatus').textContent.includes('EDDM: 1'));
 await page.click('#loadSeries');await page.waitForFunction(()=>document.querySelector('#seriesStatus').textContent.includes('3/3 frame pronti'),{},{timeout:20000});
 assert.equal(await page.locator('#frameStrip button').count(),3);
 await page.click('#frameStrip button:nth-child(2)');assert.match(await page.textContent('#satStamp'),/14:10 UTC/);
 await page.click('#zoomIn');await page.click('#zoomOut');await page.click('#forward');
 assert.equal(counts.frame,3,'no additional weather network on replay or zoom');
 const dlPromise=page.waitForEvent('download');await page.click('#save');const dl=await dlPromise;const exported=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
 assert.equal(exported.tracks[0].points[2].breakBefore,true);assert.equal(exported.metars.length,1);assert.equal(exported.frames.length,3);assert.equal(exported.tracks[0].observedArrival,null);assert.equal(exported.audit.filter(a=>a.kind==='Ricerca ADS-B').length,1);assert.ok(exported.audit.some(a=>a.kind==='METAR / SPECI'&&a.raw.includes('EDDM')&&a.sha256));assert.ok(exported.audit.some(a=>a.kind==='Tracciato ADS-B'&&a.raw.includes('abcdef')&&a.sha256));
 await page.setInputFiles('#projectInput',{name:'test-project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exported))});
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Progetto aperto'));
 assert.equal(await page.evaluate(()=>projectFile().tracks[0].points[2].breakBefore),true);
 assert.equal(counts.query,1);assert.equal(counts.detail,1);assert.equal(counts.iem,1);assert.equal(counts.cap,1);assert.equal(counts.frame,3);assert.equal(await page.locator('#frameStrip button').count(),3);
 // A second workflow: copy a single flight card, exact registration, automatic matching and satellite.
 await page.evaluate(()=>{document.querySelector('#lookupAssist').open=true;localStorage.removeItem('altitude:aero:v1:last')});
 await page.fill('#flighteraUrl','https://www.flightera.net/en/flight_details/Test-Munich-Florence/EN1234/EDDM/'+date);
 assert.match(await page.textContent('#flighteraPreview'),/EN1234.*EDDM/);
 await page.fill('#flighteraText','EN1234\n15. Jan 2026\nMUC\nFLR\nDEPARTURE\n15 Jan 15:00 CET\n14:00 UTC\nTook off\nARRIVAL\nDiverted to Pisa (PSA)\nAIRCRAFT N123AB\nIDENTIFIER DLA1234');
 await page.click('#parseFlightera');
 await page.waitForFunction(()=>document.querySelector('#flightLookupStatus').textContent.includes('Traccia importata; sequenza satellite'),{},{timeout:45000});
 assert.equal(await page.inputValue('#origin'),'EDDM');assert.equal(await page.inputValue('#alternate'),'LIRP');
 await page.waitForFunction(()=>document.querySelector('#seriesStatus').textContent.includes('4/4 frame pronti'),{},{timeout:25000});
 assert.equal(await page.locator('#frameStrip button').count(),4);assert.equal(counts.query,2);
 await page.waitForFunction(()=>projectFile().tafs.length===1);assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='TAF'&&a.raw&&a.sha256)));
 // A project with nine historical frames must show all thumbnails, including those after 15:00, even on a narrow desktop.
 const nine=JSON.parse(JSON.stringify(exported));nine.case.landingUTC=date+'T15:39';nine.now=start+80*60000;nine.frames=Array.from({length:9},(_,i)=>({...nine.frames[0],id:'nine-'+i,t:start+(10+i*10)*60000,hold:601000}));
 const oldFrames=counts.frame;await page.setViewportSize({width:970,height:900});
 await page.setInputFiles('#projectInput',{name:'nine-frames.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(nine))});
 await page.waitForFunction(()=>document.querySelectorAll('#frameStrip button').length===9);
 assert.match(await page.textContent('#frameCoverage'),/9 fotogrammi disponibili.*15:30 UTC/);
 assert.equal(await page.evaluate(()=>{const el=document.querySelector('#frameStrip'),r=el.getBoundingClientRect();return [...el.children].every(b=>b.getBoundingClientRect().right<=r.right+1&&b.getBoundingClientRect().left>=r.left-1)}),true,'all thumbnails must be visible without horizontal scrolling');
 await page.click('#frameStrip button:nth-child(9)');assert.match(await page.textContent('#satStamp'),/15:30 UTC/);
 await page.fill('#jump',date+'T15:39');await page.dispatchEvent('#jump','change');assert.match(await page.textContent('#satStamp'),/15:30 UTC/);
 assert.equal(counts.frame,oldFrames,'imported project must not request new satellite images');
 // Changing the weather product does not change the replay or request new images.
 const oldClock=await page.textContent('#clock'),oldCoords=await page.textContent('#mapCoords');
 await page.selectOption('#weatherProduct','nasa-imerg');
 assert.equal(await page.textContent('#clock'),oldClock);assert.equal(await page.textContent('#mapCoords'),oldCoords);
 assert.equal(await page.locator('#frameStrip button').count(),0);
 assert.equal(counts.nasaCap,0);assert.equal(counts.nasaFrame,0);
 await page.click('#loadSeries');
 await page.waitForFunction(()=>document.querySelector('#seriesStatus').textContent.includes('4/4 frame pronti'),{},{timeout:25000});
 assert.equal(counts.nasaCap,1);assert.equal(counts.nasaFrame,4);assert.equal(await page.textContent('#clock'),oldClock);
 assert.match(await page.textContent('#weatherAttribution'),/NASA/);
 await page.selectOption('#weatherProduct','infrared');
 assert.equal(await page.locator('#frameStrip button').count(),9);assert.equal(await page.textContent('#clock'),oldClock);
 await page.selectOption('#weatherProduct','nasa-imerg');
 assert.equal(await page.locator('#frameStrip button').count(),4);assert.equal(counts.nasaFrame,4);
 await page.evaluate(()=>{tafLast=0}); // simulate elapsed TAF rate limit after the auto acquisition
 await page.click('#fetchTaf');await page.waitForFunction(()=>document.querySelector('#tafStatus').textContent.includes('EDDM: 1'));assert.ok(await page.evaluate(()=>projectFile().tafs.length===1));assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='TAF'&&a.raw&&a.sha256)));
 const beforeUnknown=counts.query;await page.evaluate(()=>localStorage.removeItem('altitude:aero:v1:last'));await page.fill('#flightNumber','ZZ123');await page.fill('#flightDate',date);await page.click('#reconstruct');await page.waitForFunction(()=>document.querySelector('#flightLookupStatus').textContent.includes('non indicizzata'));assert.equal(counts.query,beforeUnknown,'no callsign inference request');assert.equal(await page.inputValue('#destination'),'');assert.match(await page.textContent('#flightSummary'),/identità commerciale non confermata/);
 await page.evaluate(()=>localStorage.removeItem('altitude:aero:v1:last'));await page.click('#checkAeroCoverage');await page.waitForFunction(()=>document.querySelector('#aeroCoverage').textContent.includes('2025-06-16'));const beforeRange=counts.query;
 await page.evaluate(()=>{document.querySelector('#advancedAero').open=true});await page.fill('#hex','abcdef');await page.fill('#archiveDate','2021-11-18');await page.click('#searchAero');await page.waitForFunction(()=>document.querySelector('#aeroStatus').textContent.includes('fuori dall’intervallo'));assert.equal(counts.query,beforeRange);assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='Copertura archivio'&&a.raw)));
 // The exact historical index uses HEX even though the callsign is unrelated.
 await page.evaluate(()=>localStorage.removeItem('altitude:aero:v1:last'));
 await page.fill('#flightNumber','EN1234');await page.fill('#flightDate',date);await page.click('#reconstruct');
 await page.waitForFunction(()=>document.querySelector('#flightLookupStatus').textContent.includes('Traccia importata; sequenza satellite'),{},{timeout:45000});
 assert.equal(await page.inputValue('#hex'),'abcdef');assert.equal(await page.inputValue('#destination'),'LIRQ');
 assert.match(await page.textContent('#flightSummary'),/TEST01/);
 assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='Correlazione storica'&&a.parameters.observedHex==='abcdef')));
 assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='Record storico indicizzato'&&a.sha256)));
 // A link for an older flight must import the metadata, never query an out-of-range ADS-B archive.
 await page.waitForFunction(()=>!document.querySelector('#reconstruct').disabled,{},{timeout:45000});
 await page.selectOption('#weatherProduct','infrared');await page.evaluate(()=>{tafLast=0;localStorage.removeItem('altitude:iem:v1:last')});
 await page.fill('#flighteraUrl','https://www.flightera.net/en/flight_details/Test-Munich-Florence/EN1234/EDDM/2023-05-30');
 await page.fill('#flighteraText','Test Airline EN1234\nMay 30, 2023\nMUC\nFlag for de\nMunich\n→\n1h 36m\nFLR\nFlag for it\nFlorence\nTook off\nTue, May 30, 13:0912:45\nLanded\nTue, May 30, 14:4514:30\nRecent flights: 2 on time, 3 late\nOriginal departure\n12:45 CEST\nOriginal arrival\n14:30 CEST\nAIRCRAFT\nAirbus A319\nHex code\nABCDEF\nAIRCRAFT\nN123AB\nRecent Flights\nIDENTIFIER\nEN1234\nDLA1234\nAIRLINE\nTest Airline');
 const beforeOld=counts.query,beforeRegistry=counts.registry;
 await page.click('#parseFlightera');
 await page.waitForFunction(()=>document.querySelector('#flightLookupStatus').textContent.includes('Meteo in acquisizione per gli aeroporti'),{},{timeout:45000});
 assert.equal(counts.query,beforeOld);
 assert.equal(await page.inputValue('#flightDate'),'2023-05-30');
 assert.equal(await page.inputValue('#registration'),'N123AB');
 assert.equal(await page.inputValue('#hex'),'abcdef');
 assert.equal(await page.inputValue('#hexCandidate'),'');
 assert.equal(counts.registry,beforeRegistry,'no registry lookup when the card reports HEX');
 assert.equal(await page.inputValue('#landingUTC'),'2023-05-30T12:45');
 await page.waitForFunction(()=>projectFile().audit.some(a=>a.kind==='Contesto meteo senza traccia'));
 await page.waitForFunction(()=>document.querySelector('#seriesStatus').textContent.includes('4/4 frame pronti'),{},{timeout:25000});
 await page.waitForFunction(()=>projectFile().metars.length===1&&projectFile().tafs.length===1);
 assert.equal(await page.evaluate(()=>projectFile().tracks.length),0);assert.match(await page.textContent('#replayBasis'),/NO TRACCIA/);


 // Import a bounded daily ADSB.lol packet into the old-flight case, not the entire aircraft rotation.
 const zlib=require('node:zlib'),cryptoPkg=require('node:crypto'),base=Date.parse('2023-05-30T00:00:00Z')/1000;
 const sourceBytes=zlib.gzipSync(Buffer.from(JSON.stringify({icao:'abcdef',r:'N123AB',timestamp:base,trace:[[30000,51,9,35000,300,0,0,null,{flight:'PREV'}],[40200,48.35,11.79,1000,150,0,0,null,{flight:'DLA1234'}],[45000,43.81,11.20,'ground',10,0,0,null,{flight:'DLA1234'}],[50000,49,10,25000,300,0,0,null,{flight:'NEXT'}]]})));
 const release='https://github.com/adsblol/globe_history_2023/releases/tag/v2023.05.30-planes-readsb-prod-0';
 const packet={schema:'altitude/adsblol-archive/v1',day:'2023-05-30',hex:'abcdef',source:{release,assets:[{size:10240,url:release.replace('/tag/','/download/')+'/mock.tar'}],license:'https://opendatacommons.org/licenses/odbl/1-0/',member:'./traces/ef/trace_full_abcdef.json',offset:512,size:sourceBytes.length,sha256:cryptoPkg.createHash('sha256').update(sourceBytes).digest('hex'),pointCountDay:4,method:'HTTP Range',retrievedAt:'2026-12-19T10:00:00Z'},data:sourceBytes.toString('base64')};
 await page.evaluate(()=>{document.querySelector('#advancedAero').open=true;document.querySelector('#archiveAssist').open=true});
 await page.setInputFiles('#archivePacket',{name:'adsblol-2023-05-30-abcdef.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
 await page.waitForFunction(()=>projectFile().tracks.length===1);
 assert.ok(await page.evaluate(()=>projectFile().tracks[0].points.length===2&&projectFile().tracks[0].observedCallsign==='DLA1234'));
 assert.ok(await page.evaluate(()=>projectFile().audit.some(a=>a.kind==='Import archivio storico'&&a.raw&&a.sha256)));
 assert.match(await page.textContent('#archiveStatus'),/2 di 4 punti/);
 assert.equal(await page.inputValue('#destination'),'LIRQ');

 assert.deepEqual(errors,[]);console.log('Browser integration passed',counts);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
