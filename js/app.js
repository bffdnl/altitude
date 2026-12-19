'use strict';
const C=AltitudeCore,W=AltitudeWeather,$=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg',colors=['#59dff4','#ffcb71','#ae9bff','#87e3a8','#ff8eb6','#e8ed92'];
const airportFallback={EDDM:[48.3538,11.7861,'Monaco'],LIRP:[43.6839,10.3927,'Pisa'],LIPE:[44.5354,11.2887,'Bologna'],LIRQ:[43.8100,11.2051,'Firenze'],LIRF:[41.8003,12.2389,'Roma Fiumicino'],LIMC:[45.6306,8.7281,'Milano Malpensa'],LIML:[45.4451,9.2767,'Milano Linate'],LIPZ:[45.5053,12.3519,'Venezia'],LIME:[45.6739,9.7042,'Bergamo'],LIRN:[40.886,14.291,'Napoli'],LIPX:[45.3957,10.8885,'Verona'],LIMJ:[44.4133,8.8375,'Genova'],LIRJ:[42.7603,10.2394,'Elba'],LIRH:[41.545,12.909,'Frosinone'],LIRA:[41.7994,12.5949,'Ciampino']};
const airports={...airportFallback,...globalThis.AltitudeAirports};
let audit=[],tafs=[],auditEpoch=0;
let tracks=[],frames=[],metars=[],demo=false,now=null,min=null,max=null,playing=null,center=[43.85,10.7],zoom=7,drag=null,capLayers=new Map(),capUrl='',wmsImage=null,wmsKey='',weatherActual=null,weatherPending=false,wmsLastRequest=0,wmsTimer=null,wmsBlocked=false;
let seriesController=null,seriesEpoch=0,activeSeries=null,capAt=0,capPending=null,catalogCache=new Map(),weatherBoundsOverride=null,photoErrorKey=null;
const fields=['caseName','origin','destination','alternate','routeSource','notes','flightNumber','callsign','registration','aircraftSource','departureUTC','landingUTC','archiveDate','hex','hexCandidate','wmsUrl','wmsLayer','wmsStep','opacity','flightDate','weatherProduct','weatherFrom','weatherTo'];
const iso=t=>t===null||!Number.isFinite(t)?'—':new Date(t).toISOString().replace('.000Z','Z'),format=t=>iso(t).replace('T',' ').replace('Z',' UTC');
function status(s,bad=false){$('status').textContent=s;$('status').classList.toggle('error',bad)}
function elem(tag,text,cls){let a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a}
function svg(tag,attrs={},text){let el=document.createElementNS(ns,tag);for(let [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text!==undefined)el.textContent=text;return el}
function getCase(){return Object.fromEntries(fields.map(k=>[k,$(k).value]))}
function stop(){if(playing)clearInterval(playing);playing=null;$('play').textContent='▶ Play'}
function setRange(reset=false){let all=tracks.filter(t=>t.active).flatMap(t=>t.points).filter(p=>p.t!==null).map(p=>p.t);min=all.reduce((a,b)=>a===null?b:Math.min(a,b),null);max=all.reduce((a,b)=>a===null?b:Math.max(a,b),null);let declared=false,extended=false;const a=C.time($('departureUTC').value),b=C.time($('landingUTC').value);if(Number.isFinite(a)&&Number.isFinite(b)&&b>a&&b-a<=48*3600000){if(min===null){min=a;max=b;declared=true}else if(a<=max&&b>=min){extended=a<min||b>max;min=Math.min(min,a);max=Math.max(max,b)}}const o=weatherBoundsOverride;if(o){if(min===null){min=o[0];max=o[1];declared=true}else{min=Math.min(min,o[0]);max=Math.max(max,o[1]);extended=true}}$('replayBasis').textContent=declared?'REPLAY UTC · ORARI DICHIARATI, SENZA TRACCIA':extended?'REPLAY UTC · CAMPIONI + INTERVALLO DICHIARATO':'REPLAY UTC · CAMPIONI ADS-B';if(o)$('replayBasis').textContent=all.length?'REPLAY UTC · TRACCIA + INTERVALLO METEO':'REPLAY UTC · INTERVALLO METEO (NO TRACCIA)';if(min===null)$('replayBasis').textContent='REPLAY UTC · NESSUN INTERVALLO';if(reset||now===null||now<min||now>max)now=min;$('timeline').disabled=min===null||min===max;$('timeline').min=min??0;$('timeline').max=max??1;$('timeline').step=1;$('start').textContent=format(min);$('end').textContent=format(max);stop()}
function mapBounds(){let m=$('map'),w=m.clientWidth,h=m.clientHeight,[x,y]=C.merc(...center,zoom);return {w,h,x:x-w/2,y:y-h/2}}
function project(lat,lon,b){let [x,y]=C.merc(lat,lon,zoom),world=256*2**zoom;while(x-b.x-b.w/2>world/2)x-=world;while(x-b.x-b.w/2<-world/2)x+=world;return [x-b.x,y-b.y]}
const isLocalFile=location.protocol==='file:';
function baseMessage(){
 const pane=$('tiles'),style=$('baseStyle').value,enabled=$('baseEnabled').checked,el=$('baseStatus');
 const nodes=[...pane.children],ok=nodes.filter(i=>i.dataset.state==='ok').length,bad=nodes.filter(i=>i.dataset.state==='error').length,pending=nodes.length-ok-bad;
 let msg='',warn=false;
 if(!enabled)msg='Cartografia disattivata';
 else if(style==='offline')msg='Natural Earth · base geografica offline, dettaglio ridotto';
 else if(isLocalFile&&['street','dark'].includes(style)){msg='OpenStreetMap richiede HTTP/HTTPS: avvia Altitude con il server locale o GitHub Pages.';warn=true;}
 else if(pending)msg=`Caricamento cartografia · ${ok}/${nodes.length} tessere`;
 else if(bad){msg=`${ok? 'Cartografia parziale':'Cartografia online non disponibile'} · ${bad} tessere mancanti · Natural Earth di riserva`;warn=true;}
 else if(ok)msg=style==='satellite'?'NASA Blue Marble · mosaico geografico statico'+(zoom>8?' · ingrandimento oltre la risoluzione nativa':''):'OpenStreetMap · cartografia reale';
 else msg='Nessuna tessera visibile';
 el.textContent=msg;el.classList.toggle('base-warning',warn);
}
function drawTiles(b){
 let pane=$('tiles'),style=$('baseStyle').value,attrib=$('baseAttribution');pane.dataset.style=style;
 if(!$('baseEnabled').checked||style==='offline'||(isLocalFile&&['street','dark'].includes(style))){pane.replaceChildren();attrib.textContent=$('baseEnabled').checked?'Natural Earth (base offline)':'Cartografia disattivata';baseMessage();return;}
 const satellite=style==='satellite';
 attrib.innerHTML=satellite?'<a href="https://earthdata.nasa.gov/data/tools/gibs" target="_blank" rel="noopener">NASA/GSFC GIBS · Blue Marble</a> · Natural Earth (riserva)':'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · Natural Earth (riserva)';
 let z=satellite?Math.min(zoom,8):zoom,scale=2**(zoom-z),size=256*scale,n=2**z,seen=new Set();
 for(let x=Math.floor(b.x/size);x<=Math.floor((b.x+b.w)/size);x++)for(let y=Math.max(0,Math.floor(b.y/size));y<=Math.min(n-1,Math.floor((b.y+b.h)/size));y++){
  let key=`${satellite?'nasa':'osm'}/${z}/${x}/${y}`;seen.add(key);let im=[...pane.children].find(i=>i.dataset.key===key);
  if(!im){im=new Image();im.dataset.key=key;im.dataset.state='pending';im.alt='';im.draggable=false;let wrapped=(x%n+n)%n;im.onload=()=>{im.dataset.state='ok';if(im.isConnected)baseMessage()};im.onerror=()=>{im.dataset.state='error';if(im.isConnected)baseMessage()};pane.append(im);im.src=satellite?`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${z}/${y}/${wrapped}.jpeg`:`https://tile.openstreetmap.org/${z}/${wrapped}/${y}.png`;}
  im.style.width=size+'px';im.style.height=size+'px';im.style.left=`${x*size-b.x}px`;im.style.top=`${y*size-b.y}px`;
 }
 for(let im of [...pane.children])if(!seen.has(im.dataset.key))im.remove();baseMessage();
}
function line(el,ps,b,color,dash=false){let seg=[],prev=null;function flush(){if(seg.length>1)el.append(svg('polyline',{points:seg.map(p=>project(p.lat,p.lon,b).join(',')).join(' '),fill:'none',stroke:color,'stroke-width':dash?2:3,'stroke-opacity':dash?.45:1,'stroke-dasharray':dash?'5 5':'none','stroke-linejoin':'round','stroke-linecap':'round'}));seg=[]}for(let p of ps){if(prev&&(p.breakBefore||(p.t!==null&&prev.t!==null&&p.t-prev.t>300000)||Math.abs(p.lon-prev.lon)>180))flush();seg.push(p);prev=p}flush()}
function observedAt(t,at){const p=C.last(t.points,at);if(!p||at>t.points.at(-1).t||at-p.t>300000)return null;const next=t.points.find(x=>x.t>at);return next?.breakBefore&&at>p.t?null:p}
function drawVectors(b){let el=$('vectors');el.replaceChildren();el.setAttribute('viewBox',`0 0 ${b.w} ${b.h}`);for(let t of tracks.filter(t=>t.active)){let timed=t.points.every(p=>p.t!==null);if(!timed||$('showFull').checked){line(el,t.points,b,t.color,true);if(timed&&t.provider==='adsb.aero'){let p=t.points.at(-1),[x,y]=project(p.lat,p.lon,b);el.append(svg('circle',{cx:x,cy:y,r:5,fill:'none',stroke:t.color,'stroke-width':2}),svg('text',{x:x+8,y:y+14,fill:t.color,'font-size':10,'paint-order':'stroke',stroke:'#101925','stroke-width':3},'Ultimo punto ADS-B'));}}if(timed&&now!==null){let ps=t.points.filter(p=>p.t<=now);line(el,ps,b,t.color);let p=observedAt(t,now);if(p){let [x,y]=project(p.lat,p.lon,b);el.append(svg('circle',{cx:x,cy:y,r:6,fill:t.color,stroke:'#122231','stroke-width':2}),svg('text',{x:x+9,y:y-9,fill:'#fff','font-size':11,'paint-order':'stroke',stroke:'#101925','stroke-width':3},t.name))}}}if($('showAirports').checked)for(let [id,col] of [['origin','#c7d4e5'],['destination','#ffcb71'],['alternate','#87e3a8']]){let code=$(id).value.toUpperCase(),a=airports[code];if(!a)continue;let [x,y]=project(a[0],a[1],b);el.append(svg('rect',{x:x-5,y:y-5,width:10,height:10,rx:2,fill:'#142331',stroke:col,'stroke-width':2}),svg('text',{x:x+9,y:y+4,fill:col,'font-size':11,'paint-order':'stroke',stroke:'#101925','stroke-width':3},`${code} ${a[2]} · ${id==='origin'?'partenza':id==='destination'?'prevista':'arrivo dichiarato'}`))}}
function clearWeather(msg){$('weatherPane').replaceChildren();wmsKey='';wmsImage=null;weatherActual=null;weatherPending=false;$('weatherStatus').textContent=msg;$('weatherAttribution').textContent='Meteo non attivo';$('satStamp').textContent=msg;$('satStamp').classList.remove('active');}
function updateFrameStrip(){
 const el=$('frameStrip'),coverage=$('frameCoverage');const list=frames.filter(f=>activeSeries===null||f.series===activeSeries).sort((a,b)=>a.t-b.t);
 // Do not recreate thumbnail images on every replay tick.
 const sig=list.map(f=>f.id).join('|');if(el.dataset.sig!==sig){el.dataset.sig=sig;el.replaceChildren();coverage.hidden=!list.length;coverage.textContent=list.length?(list.length===1?'1 fotogramma disponibile':list.length+' fotogrammi disponibili')+' · '+iso(list[0].t).slice(0,16).replace('T',' ')+(list.length>1?' → '+iso(list.at(-1).t).slice(0,16).replace('T',' '):'')+' UTC':'';for(const f of list){let button=elem('button');button.type='button';button.dataset.frame=String(f.id);button.title=format(f.t)+' · '+f.source;let im=elem('img');im.alt='';im.src=f.data;button.append(im,elem('span',iso(f.t).slice(11,16)+' UTC'));button.onclick=()=>change(f.t);el.append(button);}}
 for(const b of el.children){const active=String(weatherActual?.id)===b.dataset.frame;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')}
}
function weather(b){
 const opacity=+$('opacity').value/100;$('opacityValue').textContent=Math.round(opacity*100)+'%';
 if(!$('wmsEnabled').checked){clearWeather('Satellite disattivato.');return}
 if(now===null){clearWeather('Imposta l’intervallo UTC.');return}
 const f=W.select(frames,now,activeSeries,Math.max(1,+$('wmsStep').value||10)*60000*2);
 if(!f){clearWeather('Nessuna immagine storica pertinente all’orario.');return}
 const [west,south,east,north]=f.bounds,[x,y]=project(north,west,b),[x2,y2]=project(south,east,b);
 if(x2<=x||y2<=y||x2<0||y2<0||x>b.w||y>b.h){clearWeather('Fuori dall’area acquisita. Inquadra la rotta o carica la nuova area.');return}
 const key='frame:'+f.id;if(photoErrorKey===key){clearWeather('Immagine locale non decodificabile.');return}
 if(wmsKey!==key){clearWeather('Visualizzazione frame…');wmsKey=key;wmsImage=new Image();wmsImage.alt='';wmsImage.onerror=()=>{if(wmsKey===key){photoErrorKey=key;clearWeather('Immagine locale non decodificabile.');updateFrameStrip()}};wmsImage.src=f.data;$('weatherPane').append(wmsImage)}
 Object.assign(wmsImage.style,{left:x+'px',top:y+'px',width:(x2-x)+'px',height:(y2-y)+'px',opacity});
 const delay=Math.floor((now-f.t)/60000);
 weatherActual={type:f.request?'WMS salvato':'locale',id:f.id,time:iso(f.t),source:f.source,bounds:f.bounds,request:f.request||null,acquired:f.acquired||null,hash:f.hash||null};
 $('weatherStatus').textContent='Frame '+format(f.t)+' · '+delay+' min prima del replay · '+f.source+' · '+(f.request?'Orario WMS richiesto, il servizio può restituire il più vicino.':'Timestamp dichiarato dall’utente.')+(f.layer==='IMERG_Precipitation_Rate_30min'?' · Stima di pioggia/neve; trasparenza non certifica assenza di precipitazioni.':'');
 $('weatherAttribution').textContent=f.source;$('satStamp').textContent=iso(f.t).slice(0,16).replace('T',' ')+' UTC'+(f.request?' richiesto':'')+' • '+delay+' min prima\n'+(f.product||f.source);$('satStamp').classList.add('active');
}
function refreshSatellite(){weather(mapBounds());updateFrameStrip()}
function cancelSatellite(){if(seriesController)seriesController.abort();seriesController=null;seriesEpoch++;$('cancelSeries').disabled=true;$('loadSeries').disabled=false;$('retryWms').disabled=false;$('weatherProgress').hidden=true;}
function abortableDelay(ms,signal){return new Promise((ok,no)=>{if(signal.aborted){no(Error('Acquisizione annullata.'));return}let timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);ok()},ms);function cancel(){clearTimeout(timer);no(Error('Acquisizione annullata.'))}signal.addEventListener('abort',cancel,{once:true})})}
function blockKey(url){return 'altitude:wms:blocked:'+new URL(url).hostname}
function weatherBlock(url){try{return Math.max(+(localStorage.getItem(blockKey(url))||0),new URL(url).hostname==='view.eumetsat.int'?+(localStorage.getItem('altitude:wms:blocked')||0):0)}catch{return 0}}
function setWeatherBlock(url,until){try{localStorage.setItem(blockKey(url),String(until))}catch{}}
function publishCatalog(url,map){capLayers=map;capUrl=url;capAt=Date.now();const sel=$('preset');sel.replaceChildren(new Option('Seleziona prodotto','custom'));for(let [n,v] of map)sel.add(new Option(v.title+' · '+n,n));if(map.has($('wmsLayer').value))sel.value=$('wmsLayer').value;$('wmsInfo').textContent=map.size+' prodotti temporali EPSG:3857. Catalogo verificato.';return map}
function updateProductHint(){const kind=$('weatherProduct').value;$('productHint').textContent=kind==='nasa-imerg'?'NASA GIBS · Stima satellitare di precipitazioni, non radar né fotografia delle nubi. Intervalli di 30 min; disponibilità da catalogo.':kind==='custom'?'WMS personalizzato · Configura servizio e layer nelle impostazioni avanzate.': 'EUMETSAT · '+(W.products[kind]?.label||'')+' · Disponibilità verificata per l’orario UTC.';}
function capabilitiesUrl(url){const u=new URL(url);for(const [k,v] of Object.entries({SERVICE:'WMS',REQUEST:'GetCapabilities',VERSION:'1.1.1'}))u.searchParams.set(k,v);return u.href}
async function getCatalog(url){
 const cached=catalogCache.get(url);if(cached&&Date.now()-cached.at<3600000)return publishCatalog(url,cached.map);
 if(capPending)throw Error('Catalogo già in acquisizione.');
 if(weatherBlock(url)>Date.now())throw Error('Servizio WMS temporaneamente sospeso fino a '+new Date(weatherBlock(url)).toISOString());
 const u=new URL(url);if(u.protocol!=='https:')throw Error('Usare HTTPS');
 for(let [k,v] of Object.entries({SERVICE:'WMS',REQUEST:'GetCapabilities',VERSION:'1.1.1'}))u.searchParams.set(k,v);
 capPending=true;try{
 const res=await fetch(u,{signal:AbortSignal.timeout(20000),credentials:'omit'});
 if(res.status===403||res.status===429){setWeatherBlock(url,Math.max(Date.now()+3000,W.retryUntil(res.headers.get('Retry-After'),Date.now())));throw Error('HTTP '+res.status+': WMS sospeso.')}
 if(!res.ok)throw Error('HTTP '+res.status);
 const raw=await res.text();if(raw.length>(url===W.nasaEndpoint?15000000:3000000))throw Error('Catalogo troppo grande.');
 let xml=new DOMParser().parseFromString(raw,'application/xml');if(xml.querySelector('parsererror'))throw Error('XML WMS non valido');let map=new Map();
 for(let l of xml.getElementsByTagNameNS('*','Layer')){
  let direct=(el,name)=>[...el.children].find(c=>c.localName===name),n=direct(l,'Name')?.textContent;if(!n)continue;let dim=null,nearest=false,srs=[];
  for(let p=l;p&&p.localName==='Layer';p=p.parentElement){if(!dim){let d=[...p.children].find(c=>['Extent','Dimension'].includes(c.localName)&&c.getAttribute('name')?.toLowerCase()==='time'&&c.textContent.trim());if(d){dim=d.textContent.trim();nearest=d.getAttribute('nearestValue')==='1'}}
   srs.push(...[...p.children].filter(c=>['SRS','CRS'].includes(c.localName)).flatMap(c=>c.textContent.trim().split(/\s+/)))
  }
  if(dim&&srs.includes('EPSG:3857'))map.set(n,{title:direct(l,'Title')?.textContent||n,dim,nearest})
 }
 if(!map.size)throw Error('Nessun layer temporale EPSG:3857 trovato.');
 if(catalogCache.size>=8)catalogCache.delete(catalogCache.keys().next().value);catalogCache.set(url,{map,at:Date.now()});
 return publishCatalog(url,map)
 }finally{capPending=null}
}
async function imageData(blob,area,allowTransparent=false){
 if(!/^image\/png(?:;|$)/i.test(blob.type)||blob.size<20||blob.size>2500000)throw Error('Risposta WMS non PNG o troppo grande.');
 const bitmap=await createImageBitmap(blob);try{
 if(bitmap.width!==area.width||bitmap.height!==area.height)throw Error('Dimensione WMS diversa dalla richiesta.');
 let canvas=document.createElement('canvas');canvas.width=Math.min(32,bitmap.width);canvas.height=Math.min(32,bitmap.height);let ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
 if(!data.some((v,i)=>i%4===3&&v>0)){if(!allowTransparent)throw Error('Frame WMS trasparente: nessun dato nell’area.');}
 }finally{bitmap.close()}
 const buf=await blob.arrayBuffer();const encoded=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;reader.readAsDataURL(blob)});
 return {data:encoded,hash:await hash(buf)}
}
async function acquireSatellite(){
 if(seriesController)return;
 if(min===null||max===null){$('seriesStatus').textContent='Prima importa una traccia o imposta un intervallo meteo UTC.';$('weatherPeriod').open=true;return}
 const kind=$('weatherProduct').value,url=W.productUrl(kind,$('wmsUrl').value);
 if(weatherBlock(url)>Date.now()){$('seriesStatus').textContent='WMS sospeso fino a '+new Date(weatherBlock(url)).toISOString();return}
 stop();let ctrl=new AbortController();seriesController=ctrl;const epoch=++seriesEpoch;const panel=$('seriesStatus'),btn=$('loadSeries'),progress=$('weatherProgress');btn.disabled=true;$('retryWms').disabled=true;$('cancelSeries').disabled=false;progress.hidden=false;progress.value=0;progress.max=1;
 let loaded=0,lastRequest=null;try{
 
 const area=W.region(mapBounds(),zoom),start=weatherBoundsOverride?.[0]??min,end=weatherBoundsOverride?.[1]??max,focus=now;
 panel.textContent='Verifica catalogo storico…';const layers=await getCatalog(url);if(ctrl.signal.aborted||epoch!==seriesEpoch)return;
 let selection=kind==='custom'?(()=>{let layer=$('wmsLayer').value.trim(),info=layers.get(layer);return info?{layer,info,plan:W.plan(info.dim,start,end,focus)}:null})():W.choose(layers,kind,start,end,focus);
 if(!selection||!selection.plan.times.length)throw Error('Nessun fotogramma storico disponibile nel catalogo per questo prodotto e intervallo.');
 const {layer,info,plan}=selection;await recordEvidence({provider:W.attribution(url),kind:'Catalogo WMS e selezione',url:capabilitiesUrl(url),details:'Layer '+layer+' · '+plan.times.length+' frame richiesti su '+plan.total+' disponibili. Dimensione temporalità pubblicata dal catalogo: '+info.dim.slice(0,2000)+(info.dim.length>2000?' (estratto)':'')+' · timestamp richiesto, non verificato sul sensore'});if(epoch!==seriesEpoch)return;const series=JSON.stringify([url,layer,area.bounds,area.width,area.height]);
 $('wmsUrl').value=url;$('wmsLayer').value=layer;$('preset').value=layer;activeSeries=series;$('wmsEnabled').checked=true;photoErrorKey=null;
 let selected=plan.times;progress.max=selected.length;panel.textContent='Acquisizione di '+selected.length+' frame / '+plan.total+' disponibili.';
 for(let t of selected){
  if(ctrl.signal.aborted||epoch!==seriesEpoch)return;
  const existing=frames.find(f=>f.series===series&&f.t===t);
  if(!existing){
   if(frames.filter(f=>f.request).length>=48)throw Error('Limite locale di 48 fotogrammi raggiunto. Rimuovi quelli non necessari dalle impostazioni avanzate.');
   const delay=3000-(Date.now()-wmsLastRequest);if(delay>0)await abortableDelay(delay,ctrl.signal);if(ctrl.signal.aborted)return;
   wmsLastRequest=Date.now();panel.textContent='Acquisizione '+(loaded+1)+'/'+selected.length+' · '+format(t);
   const request=W.request(url,layer,t,area);lastRequest=request;const res=await fetch(request,{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(30000)]),credentials:'omit'});
   if(res.status===403||res.status===429){setWeatherBlock(url,Math.max(Date.now()+3000,W.retryUntil(res.headers.get('Retry-After'),Date.now())));throw Error('HTTP '+res.status+': WMS sospeso, nessun altro tentativo.')}
   if(!res.ok)throw Error('HTTP '+res.status+': acquisizione interrotta.');
   const value=await imageData(await res.blob(),area,kind==='nasa-imerg');if(ctrl.signal.aborted||epoch!==seriesEpoch)return;
   frames.push({id:'wms-'+Date.now()+'-'+loaded,t,bounds:area.bounds,series,layer,product:info.title,hold:plan.hold,source:W.attribution(url)+info.title,request,acquired:new Date().toISOString(),...value});
  }
  loaded++;progress.value=loaded;listWeather();refreshSatellite();
 }
 panel.textContent=loaded+'/'+selected.length+' frame pronti. '+(plan.total>selected.length?'Finestra limitata: sposta il cursore e carica la finestra successiva. ':'')+'Replay e zoom non effettuano nuove richieste.';
 refresh();
 }catch(e){if(epoch===seriesEpoch){panel.textContent=(ctrl.signal.aborted?'Acquisizione interrotta.':e.message)+' · '+loaded+' frame pronti; nessun retry automatico.';refreshSatellite();await recordEvidence({provider:W.attribution(url),kind:'Sequenza meteo WMS',url:lastRequest||capabilitiesUrl(url),outcome:ctrl.signal.aborted?'interrotto':'non completato',details:e.message+' · '+loaded+' frame pronti'})}}
 finally{if(epoch===seriesEpoch){seriesController=null;btn.disabled=false;$('retryWms').disabled=false;$('cancelSeries').disabled=true;progress.hidden=true}}
}
$('loadSeries').onclick=acquireSatellite;$('retryWms').onclick=acquireSatellite;
$('cancelSeries').onclick=()=>{cancelSatellite();$('seriesStatus').textContent='Acquisizione interrotta; i fotogrammi già ricevuti restano disponibili.'};
$('weatherProduct').onchange=()=>{cancelSatellite();const kind=$('weatherProduct').value;updateProductHint();const matching=frames.filter(f=>W.frameMatches(f,kind,$('wmsUrl').value,$('wmsLayer').value));const current=matching.filter(f=>f.t<=now&&now-f.t<=(f.hold||600000)).sort((a,b)=>b.t-a.t)[0];activeSeries=(current||matching.at(-1))?.series||'no-series';$('seriesStatus').textContent=matching.length?'Serie già acquisita. Se manca un frame all’orario corrente, carica la sequenza.':'Carica la sequenza del prodotto selezionato.';refreshSatellite()};
$('fullWeatherDay').onclick=()=>{const t=Date.parse(($('archiveDate').value||$('flightDate').value)+'T00:00:00Z');if(!Number.isFinite(t)||t>Date.now()){status('Giorno UTC non valido.',true);return}weatherBoundsOverride=[t,t+86400000-1000];$('weatherFrom').value=iso(t).slice(0,16);$('weatherTo').value=iso(t+86400000-1000).slice(0,16);setRange(true);refresh();$('seriesStatus').textContent='Giornata UTC impostata. Acquisizione in finestre limitate, secondo disponibilità del catalogo.'};
$('setWeatherPeriod').onclick=()=>{const a=C.time($('weatherFrom').value),b=C.time($('weatherTo').value);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>48*3600000){status('Intervallo meteo UTC valido, massimo 48 ore.',true);return}weatherBoundsOverride=[a,b];setRange(true);refresh();$('seriesStatus').textContent='Intervallo meteo impostato. Carica sequenza.'};

function drawFallback(b){let el=$("fallbackMap");el.replaceChildren();el.setAttribute("viewBox",`0 0 ${b.w} ${b.h}`);if(!$("baseEnabled").checked)return;for(let ring of globalThis.AltitudeWorld||[]){let pts=ring.map(p=>project(p[1],p[0],b));if(pts.some((p,i)=>i&&Math.abs(p[0]-pts[i-1][0])>128*2**zoom))continue;let xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);if(Math.max(...xs)<0||Math.min(...xs)>b.w||Math.max(...ys)<0||Math.min(...ys)>b.h)continue;el.append(svg("polygon",{points:pts.map(p=>p.join(",")).join(" "),fill:"#3b5055",stroke:"#71878c","stroke-width":1}))}}
function drawMap(){let b=mapBounds();drawFallback(b);drawTiles(b);drawVectors(b);weather(b);$('mapCoords').textContent=`${center[0].toFixed(3)}, ${center[1].toFixed(3)} · zoom ${zoom}`}
function fit(){let ps=tracks.filter(t=>t.active).flatMap(t=>t.points);if($('showAirports').checked)ps=ps.concat(['origin','destination','alternate'].map(k=>airports[$(k).value.trim().toUpperCase()]).filter(Boolean).map(a=>({lat:a[0],lon:a[1]})));if(!ps.length)return;let a=ps.map(p=>p.lat),o=ps.map(p=>p.lon);center=[(Math.min(...a)+Math.max(...a))/2,(Math.min(...o)+Math.max(...o))/2];let b=mapBounds();for(let z=12;z>=2;z--){let p=C.merc(Math.max(...a),Math.min(...o),z),q=C.merc(Math.min(...a),Math.max(...o),z);if(q[0]-p[0]<b.w*.8&&q[1]-p[1]<b.h*.8){zoom=z;break}}drawMap()}
function chart(){let el=$('profile');el.replaceChildren();let all=tracks.filter(t=>t.active).flatMap(t=>t.points).filter(p=>p.t!==null&&p.alt!==null);if(!all.length||min===null){el.append(svg('text',{x:20,y:90,fill:'#91a5b8','font-size':13},'Nessuna quota con timestamp disponibile'));return}let hi=Math.max(1000,...all.map(p=>p.alt)),lo=Math.min(0,...all.map(p=>p.alt)),x=t=>60+(t-min)/Math.max(1,max-min)*720,y=a=>155-(a-lo)/(hi-lo)*140;for(let i=0;i<=4;i++){let a=lo+(hi-lo)*i/4;el.append(svg('line',{x1:60,x2:780,y1:y(a),y2:y(a),stroke:'#35495c'}),svg('text',{x:52,y:y(a)+4,'text-anchor':'end',fill:'#91a5b8','font-size':11},Math.round(a)))}for(let t of tracks.filter(t=>t.active)){let seg=[],prev=null;function flush(){if(seg.length>1)el.append(svg('polyline',{points:seg.join(' '),fill:'none',stroke:t.color,'stroke-width':2}));seg=[]}for(let p of t.points){if(p.t===null||p.alt===null||p.breakBefore||(prev!==null&&p.t-prev>300000))flush();if(p.t!==null&&p.alt!==null)seg.push(`${x(p.t)},${y(p.alt)}`);prev=p.t}flush()}if(now!==null)el.append(svg('line',{x1:x(now),x2:x(now),y1:8,y2:160,stroke:'#fff','stroke-dasharray':'3 3'}));el.append(svg('text',{x:60,y:174,fill:'#91a5b8','font-size':11},iso(min).slice(11,19)),svg('text',{x:780,y:174,fill:'#91a5b8','font-size':11,'text-anchor':'end'},iso(max).slice(11,19)))}
async function recordEvidence(data,epoch=auditEpoch){
 const sha256=typeof data.raw==='string'?await hash(new TextEncoder().encode(data.raw)):data.sha256||null;
 if(epoch!==auditEpoch)return;const item=AltitudeEvidence.entry({...data,sha256});audit.push(item);renderAudit();
}
function renderAudit(){const el=$('auditList');el.replaceChildren();if(!audit.length)el.append(elem('p','Nessuna nuova acquisizione registrata. I progetti precedenti possono non contenere i payload originali.','muted'));
 for(const a of audit){const d=elem('div',undefined,'source');d.append(elem('strong',a.provider+' · '+a.kind+' · '+a.outcome),elem('div',a.details||''),elem('div',`Richiesta: ${a.method} ${a.url||'importazione locale'} · Acquisizione UTC: ${a.receivedAt||'non disponibile'} · Registrazione UTC: ${a.recordedAt}${a.cached?' · cache':''}`,'muted'),elem('div','SHA-256 del testo UTF-8 conservato: '+(a.sha256||'non disponibile'),'muted'));if(a.parameters)d.append(elem('div',JSON.stringify(a.parameters),'muted'));if(typeof a.raw==='string'){const b=elem('button','Scarica risposta conservata');b.onclick=()=>download('altitude-fonte-'+(audit.indexOf(a)+1)+'.txt',a.raw,'text/plain;charset=utf-8');d.append(b)}el.append(d)}
}
function renderTafs(){const el=$('tafList');el.replaceChildren();if(!tafs.length)return;const grouped=new Map();for(const f of tafs){const key=[f.station,f.t,f.productId].join('|');if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(f)}for(const rows of grouped.values()){const f=rows[0];const d=elem('div',undefined,'source');d.append(elem('strong',f.station+' · TAF emesso '+format(f.t)),elem('div','Previsione, non osservazione. Segmenti restituiti dall’archivio IEM.','muted'));for(const r of rows)d.append(elem('div',`${r.type||'Segmento'} · ${format(r.forecastFrom)} – ${format(r.forecastTo)} · ${r.raw}`));el.append(d)}}
function renderSources(){let el=$('sources');el.replaceChildren();for(let t of tracks){let d=elem('div',undefined,'source');d.append(elem('strong',t.name),elem('div',`${t.source} · ${t.points.length} punti · ${t.points.filter(p=>p.t!==null).length} con timestamp`),elem('div',`Acquisito: ${t.acquired||'non indicato'} · SHA-256: ${t.hash||'non disponibile'}`,'muted'));if(t.provider==='adsb.aero')d.append(elem('div',`adsb.lol · ODbL 1.0 via adsb.aero · ${t.sourceUrl||''} · ${t.rawPointCount??'n/d'} campioni originali dichiarati dal fornitore; ${t.points.length} punti semplificati.`,'muted'));if(t.provider==='adsblol.archive')d.append(elem('div',(t.sourceUrl||'')+' · '+(t.archiveDetails||''),'muted'));el.append(d)}for(let f of frames)el.append(elem('div',`${f.source} · ${format(f.t)} · ${f.request||'Frame importato'} · Acquisito: ${f.acquired||'non indicato'} · Area WGS84 ${f.bounds.join(', ')} · SHA-256: ${f.hash||'non disponibile'}`,'source'));const groups=new Map();for(const m of metars){const k=(m.source||'Fonte non indicata')+' · '+(m.acquired||'Acquisizione non indicata');groups.set(k,(groups.get(k)||0)+1)}for(const [k,count] of groups)el.append(elem('div',`METAR / SPECI: ${count} · ${k}`,'source'));if(weatherActual)el.append(elem('div',`Meteo visualizzato: ${JSON.stringify(weatherActual)}`,'source'));let e=$('evidence');e.replaceChildren();let c=getCase();if(c.flightNumber||c.callsign||c.registration||c.hex)e.append(elem('p',`Identificazione dichiarata: ${c.flightNumber||'—'} · ${c.callsign||'—'} · ${c.registration||'—'} · ICAO ${c.hex||'—'} · Fonte: ${c.aircraftSource||'non indicata'}`));if(c.hexCandidate)e.append(elem('p','HEX anagrafico attuale (ADSBDB / PlaneBase): '+c.hexCandidate+'. Non verificato per la data del volo; non prova identità storica.'));if(c.departureUTC||c.landingUTC)e.append(elem('p',`Orari dichiarati UTC: decollo ${c.departureUTC||'—'} · atterraggio ${c.landingUTC||'—'}. Non derivati dal tracciato.`));e.append(elem('p',`Destinazione prevista: ${c.destination||'non indicata'} · Atterraggio dichiarato: ${c.alternate||'non indicato'}`),elem('p',`Fonte: ${c.routeSource||'non indicata'}. ${c.notes}`));if(c.destination&&c.alternate&&c.destination.toUpperCase()!==c.alternate.toUpperCase())e.append(elem('p','Destinazioni dichiarate differenti: possibile dirottamento, da verificare su documentazione indipendente.'));if(demo)e.append(elem('p','CASO SINTETICO — non utilizzabile come prova.','demo'));for(let t of tracks.filter(t=>t.active)){if(t.provider==='adsb.aero'){e.append(elem('p',`Riscontro ADS-B: ${t.observedCallsign||'n/d'} · ${t.registration||'n/d'} · ICAO ${t.icao24||'n/d'} · partenza associata ${t.observedOrigin||'non identificata'} · arrivo associato ${t.observedArrival||'non identificato'}. Associazioni del fornitore, non piano di volo.`));if(c.callsign&&t.observedCallsign&&c.callsign.trim().toUpperCase()!==t.observedCallsign.trim().toUpperCase())e.append(elem('p','Callsign dichiarato e osservato differenti: verificare corrispondenza attraverso registrazione, ICAO e orari.'));}let p=t.points.at(-1);e.append(elem('p',`${t.name}: ultimo punto ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)} · ${format(p.t)} · quota ${p.alt??'n/d'} ft (non equivale a prova di atterraggio).`))}}
function refresh(){updateProductHint();let c=getCase();$('titleCase').textContent=c.caseName||'Nuovo caso';$('caseType').textContent=demo?'DATI SINTETICI':tracks.length?'DATI IMPORTATI':(c.flightNumber||c.destination||c.alternate)?'METADATI · NESSUNA TRACCIA':'NESSUN DATO';$('caseType').classList.toggle('demo',demo);$('clock').textContent=format(now);if(now!==null){$('timeline').value=now;$('jump').value=new Date(now).toISOString().slice(0,19)}else $('jump').value='';let t=tracks.find(t=>t.active&&t.points.every(p=>p.t!==null)),p=t&&now!==null?C.last(t.points,now):null;let recent=t&&now!==null&&observedAt(t,now);let vals=[tracks.filter(t=>t.active).length,recent&&p.alt!==null?Math.round(p.alt)+' ft':'—',recent&&p.gs!==null?Math.round(p.gs)+' kt':'—',p?iso(p.t).slice(11,19)+' UTC':'—'];[...$('metrics').querySelectorAll('strong')].forEach((el,i)=>el.textContent=vals[i]);drawMap();updateFrameStrip();renderFlightSummary();chart();renderSources();renderMetars();renderAudit();renderTafs()}
function listTracks(){let el=$('tracksList');el.replaceChildren();for(let t of tracks){let d=elem('div',undefined,'track-row'),l=elem('label',undefined,'check'),ck=elem('input');ck.type='checkbox';ck.checked=t.active;ck.onchange=()=>{t.active=ck.checked;setRange();refresh()};let name=elem('span',`${t.name} · ${t.points.length} pt${t.points.every(p=>p.t!==null)?'':' · senza replay'}`);name.style.color=t.color;l.append(ck,name);let del=elem('button','×');del.title='Rimuovi';del.onclick=()=>{tracks=tracks.filter(x=>x!==t);setRange();listTracks();refresh()};d.append(l,del);el.append(d)}}
async function hash(buf){try{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',buf))].map(x=>x.toString(16).padStart(2,'0')).join('')}catch{return null}}
async function importTracks(files){let errors=[];for(let f of files){try{let buf=await f.arrayBuffer(),bytes=buf;if(f.name.toLowerCase().endsWith('.gz'))bytes=await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();let raw=new TextDecoder().decode(bytes),ts=C.parse(raw,f.name);if(/\.csv(?:\.gz)?$/i.test(f.name)&&C.csvRows(raw).some(r=>r.demo==='true')||/\.(?:geo)?json(?:\.gz)?$/i.test(f.name)&&JSON.parse(raw)?.features?.some(f=>f.properties?.demo===true))demo=true;if(!ts.length)throw Error('Nessun punto valido');let h=await hash(buf);for(let t of ts){if(t.points.some(p=>p.t===null))t.points=t.points.map(p=>({...p,t:null}));tracks.push({...t,color:colors[tracks.length%colors.length],active:true,source:f.name,acquired:new Date().toISOString(),hash:h})}}catch(e){errors.push(f.name+': '+e.message)}}setRange(true);listTracks();fit();refresh();status(errors.length?errors.join(' · '):'Tracciati importati.',!!errors.length)}
function renderMetars(){let el=$('metarList');el.replaceChildren();let rows=metars.filter(m=>now===null||m.t!==null&&m.t<=now&&now-m.t<=3*3600000).sort((a,b)=>b.t-a.t).slice(0,20);if(!rows.length)el.textContent=metars.length?'Nessun bollettino nelle 3 ore precedenti.':'Nessun bollettino importato.';for(let m of rows)el.append(elem('div',`${format(m.t)} · ${m.station} · ${m.raw}`,'source'))}
function listWeather(){let el=$('weatherList');el.replaceChildren();for(let f of frames){let d=elem('div',undefined,'source');d.append(elem('span',`${format(f.t)} · ${f.source} `));let b=elem('button','×');b.onclick=()=>{frames=frames.filter(x=>x!==f);listWeather();refresh()};d.append(b);el.append(d)}}
function download(name,data,type='application/json'){let u=URL.createObjectURL(new Blob([data],{type})),a=elem('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function projectFile(){return {schema:'altitude/v1',appVersion:AltitudeEvidence.version,audit,tafs,exported:new Date().toISOString(),demo,case:getCase(),tracks,frames,metars,now,weatherSnapshot:weatherActual,activeSeries,weatherBoundsOverride,warning:'Non operativo. Destinazione e cause devono essere verificate indipendentemente.'}}
function reset(force=false){if(!force&&!confirm('Svuotare il caso? I dati non salvati saranno persi.'))return false;stop();cancelSatellite();clearAero();auditEpoch++;$('archiveStatus').textContent='Importa il pacchetto del giorno e dell’HEX selezionato.';audit=[];tafs=[];tracks=[];frames=[];metars=[];activeSeries=null;weatherBoundsOverride=null;photoErrorKey=null;$('seriesStatus').textContent='Inquadra la rotta e carica il satellite storico.';demo=false;now=null;for(let k of ['caseName','origin','destination','alternate','routeSource','notes','flightNumber','callsign','registration','aircraftSource','departureUTC','landingUTC','archiveDate','hex','hexCandidate','flightDate','weatherFrom','weatherTo'])$(k).value='';$('flighteraUrl').value='';$('flighteraText').value='';previewFlightera();$('flightLookupStatus').textContent='Inserisci un link Flightera oppure numero e data.';$('wmsEnabled').checked=true;clearWeather('Nessun dato meteo attivo.');setRange(true);listTracks();listWeather();refresh();return true}
$('tracksInput').onchange=e=>{if(demo&&!reset())return;importTracks([...e.target.files]);e.target.value=''};
$('demo').onclick=()=>{if(tracks.length&&!reset())return;reset(true);demo=true;$('caseName').value='Demo · Pisa → Bologna';$('origin').value='LIRF';$('destination').value='LIRP';$('alternate').value='LIPE';$('routeSource').value='Scenario simulato';$('notes').value='Tracciato sintetico. Nessuna osservazione meteorologica reale associata.';let b=Date.parse('2026-01-15T14:00:00Z'),coords=[[41.80,12.24,0,20],[42.05,12.1,9000,230],[42.6,11.7,21000,350],[43.0,11.1,16000,310],[43.35,10.65,8500,220],[43.57,10.40,2500,160],[43.60,10.53,5000,190],[43.79,10.68,9000,240],[44.02,10.94,9000,230],[44.25,11.12,5000,180],[44.42,11.25,2000,150],[44.5354,11.2887,0,15]];tracks=[{name:'DEMO01',source:'Dati sintetici Altitude',acquired:new Date().toISOString(),active:true,color:colors[0],points:coords.flatMap((p,i)=>{if(i===coords.length-1)return [C.point(p[0],p[1],b+i*300000,p[2],p[3])];let q=coords[i+1];return Array.from({length:5},(_,j)=>C.point(p[0]+(q[0]-p[0])*j/5,p[1]+(q[1]-p[1])*j/5,b+i*300000+j*60000,p[2]+(q[2]-p[2])*j/5,p[3]+(q[3]-p[3])*j/5))})}];setRange(true);listTracks();fit();refresh();status('Demo caricata: dati esclusivamente sintetici.')};
$('capabilities').onclick=async()=>{const button=$('capabilities');button.disabled=true;try{await getCatalog($('wmsUrl').value.trim())}catch(e){$('wmsInfo').textContent=e.message}finally{button.disabled=false}};
$('preset').onchange=()=>{if($('preset').value!=='custom'){$('wmsLayer').value=$('preset').value;$('weatherProduct').value='custom';$('weatherProduct').dispatchEvent(new Event('change'));const i=capLayers.get($('preset').value);if(i)$('wmsInfo').textContent='Tempi pubblicati: '+i.dim.slice(0,350)}};
$('addWeather').onclick=async()=>{try{let f=$('weatherFile').files[0],t=C.time($('weatherTime').value),b=$('weatherBounds').value.split(',').map(Number),source=$('weatherSource').value.trim();if(!f||t===null||b.length!==4||!b.every(Number.isFinite)||b[0]>=b[2]||b[1]>=b[3]||b[0]<-180||b[2]>180||b[1]<-85||b[3]>85||!source)throw Error('Compilare immagine, UTC, estensione valida e fonte.');if($('weatherProjection').value!=='3857')throw Error('Prima riproiettare l’immagine in EPSG:3857 (es. QGIS).');let data=await new Promise((ok,no)=>{let r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(f)});activeSeries=null;$('wmsEnabled').checked=true;frames.push({id:Date.now(),t,bounds:b,source,data,acquired:new Date().toISOString(),hash:await hash(await f.arrayBuffer())});listWeather();refresh();status('Frame aggiunto.')}catch(e){status(e.message,true)}};
$('metarInput').onchange=async e=>{try{let f=e.target.files[0];if(!f)return;let rows=C.csvRows((await f.text()).split('\n').filter(l=>!l.startsWith('#')).join('\n'));let m=rows.map(r=>({station:r.station||r.icao||'',t:C.time(r.valid||r.timestamp||r.time),raw:r.metar||r.raw||r.raw_text||'',source:f.name})).filter(r=>r.station&&r.t!==null&&r.raw);if(!m.length)throw Error('CSV METAR non riconosciuto (station, valid, metar)');metars.push(...m);refresh();status(`${m.length} bollettini importati.`)}catch(e){status(e.message,true)}e.target.value=''};
$('openAdsbTrace').onclick=()=>{const confirmed=$('hex').value.trim(),h=(confirmed||$('hexCandidate').value).trim().toLowerCase(),d=$('archiveDate').value;if(!/^[a-f0-9]{6}$/.test(h)||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d+'T00:00:00Z'))){status('Inserire ICAO hex e giorno UTC validi.',true);return}const url=new URL('https://globe.adsbexchange.com/');url.searchParams.set('icao',h);url.searchParams.set('showTrace',d);window.open(url.href,'_blank','noopener,noreferrer');status('Storico aperto sul fornitore: '+(confirmed?'HEX storico dichiarato/osservato. ':'HEX anagrafico attuale, non verificato per la data. ')+'Disponibilità da verificare; nessuna traccia acquisita.')};
$('extractArchive').onclick=()=>{
 try{
  const day=$('archiveDate').value,h=$('hex').value.trim().toLowerCase();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'2023-02-16'||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||Date.parse(day+'T00:00:00Z')>=Date.now()-Date.now()%86400000||!/^([a-f0-9]{6})$/.test(h))throw Error('Servono giorno UTC concluso dal 16/02/2023 e HEX storico, non il solo HEX anagrafico.');
  $('archiveStatus').textContent='Parametri Run workflow: day = '+day+' · hex = '+h+' · replica = auto. Scarica l’artefatto ZIP dalla pagina del run.';
  window.open('https://github.com/bffdnl/altitude/actions/workflows/extract-adsblol.yml','_blank','noopener,noreferrer');
 }catch(e){$('archiveStatus').textContent=e.message;status(e.message,true)}
};
$('archivePacket').onchange=async e=>{
 const input=e.target,file=input.files[0];if(!file)return;
 const info=$('archiveStatus'),epoch=auditEpoch,form=()=>[$('archiveDate').value,$('hex').value,$('departureUTC').value,$('landingUTC').value].join('|'),key=form();input.disabled=true;
 try{
  if(demo)throw Error('Svuotare il caso sintetico prima di importare dati reali.');
  const q=AltitudeArchive.settings($('archiveDate').value,$('hex').value,$('departureUTC').value,$('landingUTC').value);
  info.textContent='Verifica integrità e selezione delle osservazioni…';
  const raw=await AltitudeArchive.readPacket(file),r=await AltitudeArchive.verify(raw,q);
  if(epoch!==auditEpoch||form()!==key)return;
  const flightId='adsblol-archive:'+q.day+':'+q.hex+':'+q.lo+':'+q.hi;
  if(tracks.some(t=>t.flightId===flightId))throw Error('Traccia già presente nel progetto.');
  const name=($('flightNumber').value||q.hex)+' · ADSB.lol';
  let discrepancy=r.observedRegistration&&$('registration').value&&AltitudeIdentity.registration(r.observedRegistration)!==AltitudeIdentity.registration($('registration').value);
  const details='Estratto per HEX e orari dichiarati ±5 min, '+r.points.length+' di '+r.rawPointCount+' punti giornalieri; '+r.stale+' posizioni stale escluse; '+r.legBreaks+' marker inizio segmento; callsign osservati: '+(r.callsigns.join(', ')||'non disponibili')+'. '+(q.partial?'Solo parte del volo nel giorno UTC selezionato. ':'')+(discrepancy?'Matricola nell’archivio diversa da quella dichiarata; verificare. ':'')+'Associazione temporale, non certificazione del volo o dell’atterraggio. SHA-256 del membro: '+r.hash+'.';
  await recordEvidence({provider:'ADSB.lol (ODbL 1.0)',kind:'Import archivio storico',url:r.source.release,method:'IMPORT',raw,receivedAt:r.source.retrievedAt,parameters:{day:q.day,hex:q.hex,fromUTC:iso(q.lo),toUTC:iso(q.hi),member:r.source.member,offset:r.source.offset,size:r.source.size,sha256:r.hash,method:r.source.method,observedCallsigns:r.callsigns,archiveRegistration:r.observedRegistration,partial:q.partial},details,cached:r.source.method==='HTTP Range'},epoch);
  if(epoch!==auditEpoch||form()!==key)return;
  tracks.push({name,points:r.points,source:'ADSB.lol · ODbL 1.0 · archivio '+q.day+' · estratto orario',sourceUrl:r.source.release,license:AltitudeArchive.license,provider:'adsblol.archive',flightId,icao24:q.hex,observedCallsign:r.observedCallsign,observedCallsigns:r.callsigns,registration:r.observedRegistration,rawPointCount:r.rawPointCount,archiveDetails:details,hash:r.hash,acquired:new Date().toISOString(),active:true,color:colors[tracks.length%colors.length]});
  const first=r.points[0].t,last=r.points.at(-1).t;
  weatherBoundsOverride=[Math.min(first,q.dep)-10*60000,Math.max(last,q.land)+20*60000];$('weatherFrom').value=iso(weatherBoundsOverride[0]).slice(0,16);$('weatherTo').value=iso(weatherBoundsOverride[1]).slice(0,16);
  setRange(true);listTracks();fit();refresh();
  info.textContent=details;status('Traccia ADSB.lol importata. '+(discrepancy||r.callsigns.length>1?'Verifica le incongruenze prima di proseguire. ':'')+'Carica o aggiorna la sequenza satellitare sulla rotta.');
 }catch(err){if(epoch===auditEpoch){info.textContent=err.message;status(err.message,true)}}finally{input.value='';input.disabled=false}
};
let aeroClient=null,aeroFlights=[],aeroKey=null,aeroEpoch=0,aeroTruncated=false;
function clearAero(){aeroEpoch++;aeroFlights=[];aeroKey=null;aeroTruncated=false;$('aeroResults').replaceChildren(new Option('—',''));$('aeroResults').disabled=true;$('aeroCandidate').hidden=true;$('loadAero').disabled=true;$('aeroStatus').textContent='Nessuna ricerca avviata.';}
function searchKey(){return [$('archiveDate').value,$('hex').value.trim().toLowerCase(),$('callsign').value.trim().toUpperCase(),$('registration').value.trim().toUpperCase()].join('|')}
function candidateLabel(f){return `${f.callsign||'nominativo n/d'} · ${format(C.time(f.start_ts))} · ${f.start_airport_ident||'?'} → ${f.end_airport_ident||'?'}`}
function aeroSelection(){let f=aeroFlights.find(x=>x.flight_id===$('aeroResults').value);$('loadAero').disabled=!f;$('aeroCandidate').hidden=!f;if(f)$('aeroCandidate').textContent=`${f.registration||'Registrazione n/d'} · ICAO ${f.icao24} · fine osservazioni ${format(C.time(f.end_ts))} · arrivo associato: ${f.end_airport_ident||'non identificato'} · ${f.point_count??'?'} punti. Non è una verifica della destinazione prevista.`;}
$('aeroResults').onchange=aeroSelection;
for(const k of ['archiveDate','hex','callsign','registration'])$(k).addEventListener('change',clearAero);
function weatherStations(){return [...new Set([$('origin').value,$('destination').value,$('alternate').value,...tracks.flatMap(t=>[t.observedOrigin,t.observedArrival])].filter(Boolean).map(s=>s.trim().toUpperCase()))].slice(0,3)}
function getAero(){return aeroClient||(aeroClient=AltitudeAero.client({storage:window.localStorage,fetcher:(...args)=>fetch(...args)}))}
$('checkAeroCoverage').onclick=async()=>{
 const b=$('checkAeroCoverage'),info=$('aeroCoverage'),epoch=auditEpoch;b.disabled=true;
 try{const r=await getAero().coverage();if(epoch!==auditEpoch)return;
  info.textContent='adsb.aero: '+r.data.first_date+' – '+r.data.last_date+' UTC · '+(r.cached?'cache locale':'archivio interrogato')+' · non garantisce il singolo volo.';
  await recordEvidence({provider:'adsb.aero',kind:'Copertura archivio',url:'https://adsb.aero/api/v1/data-range',raw:r.raw,cached:r.cached,receivedAt:new Date(r.at).toISOString(),details:'Intervallo pubblicato; non prova la copertura di ogni volo'},epoch);
 }catch(e){if(epoch===auditEpoch){info.textContent=e.message;await recordEvidence({provider:'adsb.aero',kind:'Copertura archivio',url:'https://adsb.aero/api/v1/data-range',outcome:'non acquisito',details:e.message},epoch)}}finally{b.disabled=false}
};
$('searchAero').onclick=async()=>{
 clearAero();const id=aeroEpoch,key=searchKey(),button=$('searchAero');button.disabled=true;
 try{
  if(demo)throw Error('Svuotare il caso sintetico prima di cercare voli reali.');
  const q=AltitudeAero.query($('archiveDate').value,$('hex').value,$('callsign').value,$('registration').value);
  $('aeroStatus').textContent='Verifica cache / ricerca ADS-B…';
  const cachedRange=getAero().cachedCoverage();
  if(cachedRange&&!audit.some(a=>a.kind==='Copertura archivio'&&a.raw===cachedRange.raw)){
   await recordEvidence({provider:'adsb.aero',kind:'Copertura archivio',url:'https://adsb.aero/api/v1/data-range',raw:cachedRange.raw,cached:true,receivedAt:new Date(cachedRange.at).toISOString(),details:'Intervallo in cache consultato prima della ricerca; non prova la copertura di ogni volo'});
  }
  if(id!==aeroEpoch||key!==searchKey()||demo)return;
  const r=await getAero().search(q);
  if(id===aeroEpoch&&key===searchKey())await recordEvidence({provider:'adsb.aero / adsb.lol',kind:'Ricerca ADS-B',url:'https://adsb.aero/api/v1/query',method:'POST',parameters:q.body,raw:r.raw,receivedAt:new Date(r.at).toISOString(),cached:r.cached,details:r.data.flights.length+' candidati; associazioni non equivalenti a un piano di volo'});
  if(id!==aeroEpoch||key!==searchKey()||demo)return;
  aeroFlights=r.data.flights;aeroKey=key;aeroTruncated=r.data.possiblyTruncated;
  const sel=$('aeroResults');sel.replaceChildren(new Option('Seleziona un volo',''));
  for(const f of aeroFlights)sel.add(new Option(candidateLabel(f),f.flight_id));
  sel.disabled=!aeroFlights.length;
  $('aeroStatus').textContent=(r.cached?'Cache locale':'Risposta adsb.aero')+' · '+aeroFlights.length+' voli. '+(r.data.possiblyTruncated?'Limite risultati raggiunto; nessun’altra richiesta automatica. ': '')+(aeroFlights.length?'Confrontare ICAO/orario e selezionare un volo.':'Nessun risultato esatto: copertura o identificativo non garantiti.');
 }catch(e){if(id===aeroEpoch){$('aeroStatus').textContent=e.message;status(e.message,true);await recordEvidence({provider:'adsb.aero / adsb.lol',kind:'Ricerca ADS-B',method:'POST',url:'https://adsb.aero/api/v1/query',outcome:'non acquisito',details:e.message})}}finally{button.disabled=false}
};
$('loadAero').onclick=async()=>{
 const id=aeroEpoch,key=searchKey(),selected=$('aeroResults').value,info=$('aeroStatus');
 if(!selected||key!==aeroKey||demo)return;
 if(tracks.some(t=>t.flightId===selected)){info.textContent='Traccia già presente nel progetto.';return}
 $('loadAero').disabled=true;$('searchAero').disabled=true;$('aeroResults').disabled=true;
 try{
  info.textContent='Verifica cache / acquisizione della traccia scelta…';
  const r=await getAero().detail(selected);
  if(id!==aeroEpoch||key!==searchKey()||demo)return;
  const t=r.data,h=await hash(new TextEncoder().encode(r.raw)),candidate=aeroFlights.find(f=>f.flight_id===selected);
  if(!candidate||!AltitudeIdentity.validHex(t.icao24)||String(t.icao24).toLowerCase()!==String(candidate.icao24).toLowerCase()||candidate.registration&&t.registration&&AltitudeIdentity.registration(candidate.registration)!==AltitudeIdentity.registration(t.registration)||candidate.start_airport_ident&&t.observedOrigin&&candidate.start_airport_ident!==t.observedOrigin)throw Error('Dettaglio ADS-B incoerente con il candidato: traccia non importata.');
  if(id!==aeroEpoch||key!==searchKey()||demo)return;
  tracks.push({...t,color:colors[tracks.length%colors.length],active:true,acquired:new Date(r.at).toISOString(),hash:h});
  await recordEvidence({provider:'adsb.aero / adsb.lol',kind:'Tracciato ADS-B',url:t.sourceUrl,raw:r.raw,receivedAt:new Date(r.at).toISOString(),cached:r.cached,details:t.points.length+' campioni normalizzati; ODbL 1.0; arrivo associato dal fornitore, non prova di atterraggio'});
  setRange(true);listTracks();fit();refresh();
  info.textContent=(r.cached?'Cache locale':'Risposta adsb.aero')+' · '+t.points.length+' punti · '+(t.observedArrival?'arrivo associato: '+t.observedArrival:'arrivo non identificato')+'. Non viene dedotto l’atterraggio.';
  status('Traccia storica importata. Metadati dichiarati conservati; verificare il riscontro ADS-B.');

 }catch(e){if(id===aeroEpoch){info.textContent=e.message;status(e.message,true);await recordEvidence({provider:'adsb.aero / adsb.lol',kind:'Tracciato ADS-B',url:AltitudeAero.detailPath(selected),outcome:'non acquisito',details:e.message})}}finally{$('searchAero').disabled=false;if(id===aeroEpoch){$('aeroResults').disabled=!aeroFlights.length;aeroSelection()}}
};
function renderFlightSummary(){
 const el=$('flightSummary'),c=getCase();el.replaceChildren();
 if(!c.flightNumber&&!c.origin&&!c.destination){el.textContent='Nessun volo selezionato';return}
 el.append(elem('strong',(c.flightNumber||'Volo')+' · '+(c.flightDate||c.archiveDate||'data n/d')), elem('small',c.aircraftSource?.startsWith('Ipotesi di ricerca:')?'RICERCA ADS-B · identità commerciale non confermata':c.routeSource==='Destinazione programmata non verificata'?'Identificazione in corso · identità commerciale non confermata':''),elem('div',(c.origin||'?')+' → '+(c.destination||'?')+' · prevista'),elem('div','Arrivo riportato: '+(c.alternate||'non identificato')),elem('small','Arrivo associato ADS-B: '+(tracks.find(t=>t.active&&t.icao24===c.hex)?.observedArrival||'n/d')+' (non prova di atterraggio)'),elem('small','Aeromobile: '+(c.registration||'non identificato')+' · HEX '+((c.hex?c.hex+(c.aircraftSource?.includes('Flightera')&&!tracks.some(t=>t.active&&t.icao24===c.hex)?' (riportato dalla scheda, non verificato ADS-B)':''):'')|| (c.hexCandidate?c.hexCandidate+' (anagrafico attuale, non verificato)':'n/d'))+' · Callsign osservato: '+(tracks.find(t=>t.active&&t.icao24===c.hex)?.observedCallsign||'n/d')));
}
function lookupCurrent(q,epoch){return epoch===auditEpoch&&!demo&&$('flightNumber').value===q.number&&$('flightDate').value===q.day}
async function resolveAircraft(q,epoch,meta){
 const info=$('flightLookupStatus');
 if(meta.cancelled){info.textContent+=' Fonte: volo cancellato; nessuna ricerca ADS-B automatica.';return}
 if(!AltitudeIdentity.validHex(meta.hex)&&!AltitudeIdentity.validReg(meta.registration)){info.textContent+=' Aeromobile effettivo non identificato: nessuna ricerca per callsign ipotetico.';return}
 if(!meta.departureUTC||meta.departureConfirmed===false||!meta.origin){info.textContent+=' Decollo UTC effettivo o origine non confermati: verifica manuale necessaria.';return}
 $('advancedAero').open=true;
 const initialKey=searchKey();
 let range=getAero().cachedCoverage();
 if(!range){
  await $('checkAeroCoverage').onclick();if(!lookupCurrent(q,epoch)||initialKey!==searchKey())return;
  range=getAero().cachedCoverage();
  if(!range){info.textContent+=' Copertura ADS-B non verificabile: ricerca automatica interrotta. '+$('aeroCoverage').textContent;return}
  if($('archiveDate').value>=range.data.first_date&&$('archiveDate').value<=range.data.last_date){
   info.textContent+=' Copertura disponibile; attendo il limite tra richieste ADS-B.';await new Promise(ok=>setTimeout(ok,10050));
  }
 }
 if(!lookupCurrent(q,epoch)||initialKey!==searchKey())return;
 if($('archiveDate').value<range.data.first_date||$('archiveDate').value>range.data.last_date){info.textContent+=' Data fuori copertura adsb.aero ('+range.data.first_date+' – '+range.data.last_date+'). Nessuna ricerca sprecata. Usa l’archivio ADSB.lol per i giorni disponibili.';if($('hex').value&&$('archiveDate').value>='2023-02-16')$('archiveAssist').open=true;return}
 await $('searchAero').onclick();
 if(!lookupCurrent(q,epoch))return;
 const f=AltitudeIdentity.select(aeroFlights,meta,aeroTruncated);
 if(!f){info.textContent+=' Nessuna corrispondenza univoca per aeromobile, origine e orario (±10 min); verifica i candidati. '+$('aeroStatus').textContent;if($('hex').value&&$('archiveDate').value>='2023-02-16')$('archiveAssist').open=true;return}
 $('aeroResults').value=f.flight_id;aeroSelection();
 const key=searchKey(),aeroId=aeroEpoch,selected=f.flight_id;
 info.textContent+=' Riscontro aeromobile/origine/orario; acquisizione dettaglio HEX '+f.icao24+' dopo la pausa prevista.';
 await recordEvidence({provider:'Altitude',kind:'Correlazione storica',url:'https://adsb.aero/api/v1/query',parameters:{commercial:q.number,day:q.day,registration:meta.registration||null,hex:meta.hex||null,origin:meta.origin,departureUTC:meta.departureUTC,toleranceMinutes:10,matchedFlightId:selected,observedHex:f.icao24,observedCallsign:f.callsign||null},details:'Unico candidato compatibile nell’elenco non troncato; arrivo programmato NON usato come filtro. Non certifica la corrispondenza.'},epoch);
 await new Promise(ok=>setTimeout(ok,10050));
 if(!lookupCurrent(q,epoch)||key!==searchKey()||aeroId!==aeroEpoch||$('aeroResults').value!==selected)return;
 await $('loadAero').onclick();if(!lookupCurrent(q,epoch)||aeroId!==aeroEpoch)return;
 const imported=tracks.find(t=>t.flightId===selected);if(!imported){info.textContent+=' Dettaglio non acquisito.';return}
 // The observed dated hex is preferred to any current registry mapping.
 $('hex').value=imported.icao24;
 if(!$('registration').value&&imported.registration)$('registration').value=imported.registration;
 clearAero(); // the query key changed; preserve imported track, invalidate old candidate list
 const a=imported.points[0]?.t,z=imported.points.at(-1)?.t;
 if(Number.isFinite(a)&&Number.isFinite(z)&&z>a&&z-a<47*3600000){weatherBoundsOverride=[Math.min(a,C.time(meta.departureUTC)??a)-10*60000,Math.max(z,C.time(meta.landingUTC)??z)+20*60000];$('weatherFrom').value=iso(weatherBoundsOverride[0]).slice(0,16);$('weatherTo').value=iso(weatherBoundsOverride[1]).slice(0,16);setRange(true);refresh()}
 info.textContent='Traccia importata; sequenza satellite con contesto prima/dopo i campioni. Callsign osservato: '+(imported.observedCallsign||'n/d')+' · HEX '+imported.icao24+'. Corrispondenza compatibile, non certificata.';
 await Promise.all([acquireSatellite(),(async()=>{if(weatherStations().length){await $('fetchMetar').onclick();if(lookupCurrent(q,epoch))await $('fetchTaf').onclick()}})()]);
}
function applyIdentity(meta,source){
 for(const name of ['origin','destination','alternate','registration','callsign','hex','hexCandidate','departureUTC','landingUTC','notes'])$(name).value=meta[name]||'';
 if(meta.departureConfirmed===false){$('departureUTC').value='';if(meta.departureUTC)$('notes').value+=' Orario non qualificato come decollo (UTC): '+meta.departureUTC+'.';}
 $('routeSource').value=source;$('aircraftSource').value=source;
 $('archiveDate').value=meta.departureUTC?meta.departureUTC.slice(0,10):$('flightDate').value;
 const dep=C.time(meta.departureUTC),land=C.time(meta.landingUTC),day=Date.parse($('archiveDate').value+'T00:00:00Z');
 if(Number.isFinite(dep)){weatherBoundsOverride=[dep-10*60000,Number.isFinite(land)&&land>dep&&land-dep<47*3600000?land+20*60000:dep+120*60000]}
 else if(Number.isFinite(day))weatherBoundsOverride=[day,day+86400000-1000];
 if(weatherBoundsOverride){$('weatherFrom').value=iso(weatherBoundsOverride[0]).slice(0,16);$('weatherTo').value=iso(weatherBoundsOverride[1]).slice(0,16)}
 setRange(true);fit();refresh();
}
async function flightLookup(){
 const q=AltitudeFlightera.validate($('flightNumber').value,$('flightDate').value),info=$('flightLookupStatus'),button=$('reconstruct');
 if(Date.parse(q.day+'T00:00:00Z')>Date.now())throw Error('Data futura: ricerca storica non possibile.');
 if((tracks.length||frames.length||audit.length||metars.length||tafs.length)&&!reset())return;
 // invalidate pending lookups, even when no data have yet been loaded
 if(demo)reset(true);clearAero();const epoch=++auditEpoch;button.disabled=true;
 $('flightNumber').value=q.number;$('flightDate').value=q.day;$('caseName').value=q.number+' · '+q.day;$('archiveDate').value=q.day;
 for(const field of ['origin','destination','alternate','registration','callsign','hex','hexCandidate','aircraftSource','routeSource','departureUTC','landingUTC','notes'])$(field).value='';
 $('routeSource').value='Destinazione programmata non verificata';refresh();
 try{
  info.textContent='Ricerca storica nell’indice per numero commerciale e data locale…';
  const result=await AltitudeIdentity.lookup(q,airports,(...args)=>fetch(...args),document.baseURI);
  if(!lookupCurrent(q,epoch))return;
  for(const a of result.attempts)await recordEvidence({provider:'Indice statico Altitude',kind:'Identificazione storica: indice',url:a.url,raw:a.raw,receivedAt:a.at,outcome:a.outcome,details:a.details||'Indice di fonti indicizzate, non archivio universale.'},epoch);
  if(!lookupCurrent(q,epoch))return;
  if(result.rows.length!==1){
   info.textContent=result.rows.length>1?'Più record storici per volo/data; non viene selezionato un aeromobile automaticamente.':result.state==='unindexed'?'Data/compagnia non indicizzata: identificazione storica non disponibile.':result.state==='not-found'?'Nessun record nell’indice consultato; non prova che il volo non sia avvenuto.':result.state==='unsupported'?'Formato numero commerciale non supportato dall’indice.':'Indice non acquisito o non valido.';
   info.textContent+=' Nessun callsign dedotto. Puoi importare una fonte indipendente o recuperare il meteo per area/data.';$('lookupAssist').open=true;return;
  }
  const meta=result.rows[0],source=meta.source.publisher+' · '+meta.source.url+' · '+meta.source.recordId;
  await recordEvidence({provider:meta.source.publisher,kind:'Record storico indicizzato',url:meta.source.url,raw:JSON.stringify(meta.source.originalRow||meta),receivedAt:meta.source.retrievedAt,parameters:{recordId:meta.source.recordId,flight:q.number,day:q.day,archiveSha256:meta.source.archiveSha256||null,originTimeZone:meta.source.originTimeZone||null,departureUTCMethod:meta.source.departureUTCMethod||null},details:'Estratto indicizzato da fonte dichiarata; SHA del testo normalizzato, non autenticazione della fonte.'},epoch);
  if(!lookupCurrent(q,epoch))return;applyIdentity(meta,source);info.textContent='Record storico trovato: '+(meta.registration||meta.hex||'aeromobile non indicato')+'.';await resolveAircraft(q,epoch,meta);
 }catch(e){if(lookupCurrent(q,epoch)){info.textContent=e.message;$('lookupAssist').open=true}}finally{button.disabled=false}
}
$('flightSearchForm').onsubmit=e=>{e.preventDefault();flightLookup().catch(err=>$('flightLookupStatus').textContent=err.message)};
function previewFlightera(){
 const input=$('flighteraUrl'),info=$('flighteraPreview'),open=$('openFlightera');
 open.disabled=true;
 if(!input.value.trim()){info.textContent='Incolla il link: numero, data e partenza saranno riconosciuti automaticamente.';return}
 try{const q=AltitudeFlightera.source(input.value.trim());info.textContent=q.number+' · '+q.day+' · partenza '+q.origin+(airports[q.origin]?' · '+airports[q.origin][2].replace(/ \([A-Z]{2}\)$/,'')+(airports[q.origin][3]?' ('+airports[q.origin][3]+' / '+q.origin+')':''):'')+' · link riconosciuto; matricola e destinazione verranno estratte dal testo della scheda.';open.disabled=false}
 catch(e){info.textContent=e.message}
}
$('flighteraUrl').addEventListener('input',previewFlightera);
$('openFlightera').onclick=()=>{try{const q=AltitudeFlightera.source($('flighteraUrl').value.trim());window.open(q.url,'_blank','noopener,noreferrer')}catch(e){$('flighteraPreview').textContent=e.message}};
let registrationClient=null;
async function currentHexCandidate(q,epoch,meta){
 if(meta.cancelled||!meta.registration||$('hex').value||!AltitudeIdentity.validReg(meta.registration))return;
 const url=AltitudeRegistration.url(meta.registration),info=$('flightLookupStatus');
 try{
  if(!registrationClient)registrationClient=AltitudeRegistration.client({storage:window.localStorage,fetcher:(...args)=>fetch(...args)});
  const r=await registrationClient.lookup(meta.registration);if(!lookupCurrent(q,epoch))return;
  await recordEvidence({provider:'ADSBDB / PlaneBase',kind:'Anagrafica attuale aeromobile',url:r.url,raw:r.raw,cached:r.cached,receivedAt:new Date(r.at).toISOString(),details:'Matricola corrispondente; HEX attuale '+r.hex+' non verificato alla data storica, non usato come identità storica.'},epoch);
  if(!lookupCurrent(q,epoch))return;$('hexCandidate').value=r.hex;$('advancedAero').open=true;refresh();info.textContent+=' HEX anagrafico candidato '+r.hex+' (non datato). Apri lo storico ADS-B per verificare la disponibilità.';
 }catch(e){if(lookupCurrent(q,epoch)){info.textContent+=' HEX anagrafico non acquisito.';await recordEvidence({provider:'ADSBDB / PlaneBase',kind:'Anagrafica attuale aeromobile',url,outcome:'non acquisito',details:e.message},epoch)}}
}
async function weatherWithoutTrack(q,epoch,meta){
 if(!lookupCurrent(q,epoch)||tracks.length||!meta.origin||!meta.destination)return;
 $('flightLookupStatus').textContent+=' Meteo in acquisizione per gli aeroporti e l’intervallo dichiarato/provvisorio, senza ricostruire una rotta fittizia.';
 await recordEvidence({provider:'Altitude',kind:'Contesto meteo senza traccia',url:null,parameters:{origin:meta.origin,destination:meta.destination,alternate:meta.alternate||null,utcInterval:weatherBoundsOverride?.map(iso)||null},details:meta.landingUTC?'Intervallo del volo riportato dalla fonte, con margini. Nessuna traccia osservata.':'Intervallo meteo provvisorio, non durata effettiva del volo. Nessuna traccia osservata.'},epoch);
 if(!lookupCurrent(q,epoch))return;
 await Promise.all([acquireSatellite(),(async()=>{if(weatherStations().length){await $('fetchMetar').onclick();if(lookupCurrent(q,epoch))await $('fetchTaf').onclick()}})()]);
}
async function importFlightera(){
 const b=$('parseFlightera'),paste=$('pasteFlightera'),info=$('flightLookupStatus');
 if(b.disabled)return;b.disabled=true;paste.disabled=true;
 try{
  const input=$('flighteraUrl').value.trim(),raw=$('flighteraText').value;
  if(!raw.trim())throw Error('Il solo link non contiene la matricola: apri la scheda, copia il testo visibile e incollalo.');
  const q=input?AltitudeFlightera.source(input):AltitudeFlightera.validate($('flightNumber').value,$('flightDate').value);
  if(Date.parse(q.day+'T00:00:00Z')>Date.now())throw Error('Data futura: ricerca storica non possibile.');
  const src=input?q.url:'Flightera · testo fornito dall’utente',parsed=input?AltitudeFlightera.parseLink(input,raw,airports):AltitudeFlightera.parse(raw,q.number,q.day,airports);
  if(tracks.length||frames.length||audit.length||metars.length||tafs.length||demo){if(!reset())return}else{clearAero();cancelSatellite();weatherBoundsOverride=null;now=null;}
  $('flighteraUrl').value=input;$('flighteraText').value=raw;previewFlightera();
  $('flightNumber').value=q.number;$('flightDate').value=q.day;$('caseName').value=q.number+' · '+q.day;
  const epoch=++auditEpoch;
  await recordEvidence({provider:'Flightera (testo fornito dall’utente)',kind:'Metadati dichiarati',url:src,raw,parameters:{flight:q.number,day:q.day,origin:parsed.origin,destination:parsed.destination,registration:parsed.registration||null,reportedHex:parsed.hex||null,departureUTC:parsed.departureUTC||null,landingUTC:parsed.landingUTC||null},details:'Testo copiato dall’utente; volo/data confrontati con la scheda, origine confrontata con il link se fornito. Origine non autenticata automaticamente. '+parsed.notes},epoch);
  if(!lookupCurrent(q,epoch))return;applyIdentity(parsed,src);
  info.textContent='Scheda importata: '+(parsed.registration||'matricola non riconosciuta')+' · '+parsed.origin+' → '+parsed.destination+'.';
  await resolveAircraft(q,epoch,parsed);
  if(!lookupCurrent(q,epoch))return;
  if(!tracks.length){await currentHexCandidate(q,epoch,parsed);await weatherWithoutTrack(q,epoch,parsed)}
 }catch(e){info.textContent=e.message;status(e.message,true)}finally{b.disabled=false;paste.disabled=false}
}
$('parseFlightera').onclick=importFlightera;
$('pasteFlightera').onclick=async()=>{
 try{if(!navigator.clipboard?.readText)throw Error('Lettura appunti non disponibile');const raw=await navigator.clipboard.readText();if(!raw.trim())throw Error('Appunti vuoti');$('flighteraText').value=raw;await importFlightera()}
 catch(e){$('flighteraText').focus();$('flightLookupStatus').textContent='Incolla il testo nel campo con Ctrl+V o Comando+V, poi premi Ricostruisci volo.'}
};

let iemClient=null;
$('fetchMetar').onclick=async()=>{
 const b=$('fetchMetar'),info=$('iemStatus');b.disabled=true;let metarQuery=null;const epoch=auditEpoch;
 try{
  if(demo)throw Error('Svuotare il caso sintetico prima di acquisire osservazioni reali.');
  const q=metarQuery=AltitudeIEM.query($('archiveDate').value,weatherStations());
  const caseKey=JSON.stringify([$('archiveDate').value,weatherStations(),$('flightNumber').value,$('flightDate').value]);
  if(!iemClient)iemClient=AltitudeIEM.client({storage:window.localStorage,fetcher:(...args)=>fetch(...args)});
  info.textContent='Verifica cache / richiesta IEM in corso…';
  const r=await iemClient.load(q);
  if(demo||epoch!==auditEpoch||caseKey!==JSON.stringify([$('archiveDate').value,weatherStations(),$('flightNumber').value,$('flightDate').value]))throw Error('Il caso è cambiato durante la richiesta: dati non importati. Ripetere per usare la cache.');
  await recordEvidence({provider:'Iowa Environmental Mesonet',kind:'METAR / SPECI',url:q.url,receivedAt:new Date(r.at).toISOString(),raw:r.raw,cached:r.cached,details:r.rows.length+' osservazioni archiviate; controlli di qualità limitati'});
  const keys=new Set(metars.map(m=>m.station+'|'+m.t+'|'+m.raw));
  let added=0;
  for(const m of r.rows){const key=m.station+'|'+m.t+'|'+m.raw;if(!keys.has(key)){keys.add(key);metars.push({...m,acquired:new Date(r.at).toISOString()});added++;}}
  const counts=q.codes.map(code=>code+': '+r.rows.filter(m=>m.station===code).length).join(' · ');
  info.textContent=(r.cached?'Cache locale':'Risposta IEM')+' · '+counts+' · '+added+' nuovi. Zero risultati non equivale a condizioni favorevoli.';
  refresh();status(r.rows.length?'METAR disponibili; fonte IEM, osservazioni non validate.':'Nessun bollettino restituito per la richiesta.');
 }catch(e){if(epoch===auditEpoch){info.textContent=e.message+' — In caso di errore di rete/CORS usare l’archivio IEM e importare il CSV. Nessun retry automatico.';status(e.message,true);if(metarQuery)await recordEvidence({provider:'Iowa Environmental Mesonet',kind:'METAR / SPECI',url:metarQuery.url,outcome:'non acquisito',details:e.message},epoch)}}
 finally{b.disabled=false;}
};
let tafPending=false,tafLast=0,tafBlocked=0;
$('fetchTaf').onclick=async()=>{const b=$('fetchTaf'),info=$('tafStatus'),epoch=auditEpoch;let q;
 if(tafPending)return;b.disabled=true;tafPending=true;
 try{if(demo)throw Error('Svuotare il caso sintetico.');q=AltitudeEvidence.tafQuery($('archiveDate').value,weatherStations());
 if(Date.now()<tafBlocked||Date.now()-tafLast<30000)throw Error('Attendere: limite di frequenza TAF. Nessun retry automatico.');
 tafLast=Date.now();info.textContent='Richiesta TAF storici…';const res=await fetch(q.url,{credentials:'omit',signal:AbortSignal.timeout(20000),redirect:'error'});if([403,429].includes(res.status))tafBlocked=AltitudeIEM.retryUntil(res.headers.get('Retry-After'),Date.now());if(!res.ok)throw Error('HTTP '+res.status);
 const raw=await res.text();if(raw.length>2000000)throw Error('Risposta TAF troppo grande.');if(epoch!==auditEpoch)return;const rows=AltitudeEvidence.tafParse(raw,q,C);await recordEvidence({provider:'Iowa Environmental Mesonet',kind:'TAF',url:q.url,raw,receivedAt:new Date().toISOString(),details:rows.length+' segmenti di previsione archiviati; copertura internazionale non garantita'},epoch);
 if(epoch!==auditEpoch)return;const keys=new Set(tafs.map(f=>JSON.stringify(f)));for(const f of rows){const k=JSON.stringify(f);if(!keys.has(k)){keys.add(k);tafs.push(f)}}info.textContent=q.codes.map(c=>c+': '+rows.filter(f=>f.station===c).length).join(' · ')+' segmenti. Zero dati non significa assenza di fenomeni.';renderTafs();
 }catch(e){if(epoch===auditEpoch){info.textContent=e.message+' · nessun retry automatico.';if(q)await recordEvidence({provider:'Iowa Environmental Mesonet',kind:'TAF',url:q.url,outcome:'non acquisito',details:e.message},epoch)}}finally{b.disabled=false;tafPending=false;}};
$('iem').onclick=()=>open('https://mesonet.agron.iastate.edu/request/download.phtml','_blank','noopener');$('archive').onclick=()=>{let h=($('hex').value||$('hexCandidate').value).trim(),d=$('archiveDate').value;if(!/^[a-fA-F0-9]{6}$/.test(h)||!d){status('Inserire data UTC e ICAO hex valido.',true);return}open('https://www.adsb.lol/docs/open-data/historical','_blank','noopener');status(`Cerca il giorno ${d}, file trace_full_${h.toLowerCase()}.json; istruzioni nel README.`)};
$('exportEvidence').onclick=()=>download('altitude-fonti.json',JSON.stringify({schema:'altitude/evidence/v1',appVersion:AltitudeEvidence.version,exported:new Date().toISOString(),demo,case:getCase(),audit,tafs,metars,tracks:tracks.map(({points,...t})=>({...t,pointCount:points.length})),frames:frames.map(({data,...f})=>f),cartography:{selected:$('baseStyle').value,airportMetadata:'OurAirports, snapshot 18 dicembre 2026; coordinate indicative',airportSource:'https://ourairports.com/data/',base:'OpenStreetMap / NASA GIBS Blue Marble / Natural Earth secondo selezione; non immagini del meteo storico'},method:'Dati originali testuali ricevuti o forniti; immagini PNG incluse nel progetto completo. Nessuna attestazione di autenticità.'},null,2));
$('save').onclick=()=>download('altitude-project.json',JSON.stringify(projectFile(),null,2));$('projectInput').onchange=async e=>{try{let o=JSON.parse(await e.target.files[0].text());if(o.schema!=='altitude/v1'||!Array.isArray(o.tracks)||!Array.isArray(o.frames)||!Array.isArray(o.metars))throw Error('Progetto non riconosciuto');if(!reset())return;for(let k of fields)if(o.case?.[k]!==undefined)$(k).value=String(o.case[k]);tracks=o.tracks.map((t,i)=>({...t,points:C.clean(t.points.map(p=>(()=>{let q=C.point(p.lat,p.lon,p.t,p.alt,p.gs);return q&&p.breakBefore?{...q,breakBefore:true}:q})())),color:colors[i%colors.length],active:t.active!==false})).filter(t=>t.points.length);frames=o.frames.filter(f=>/^data:image\/(png|jpeg|webp);base64,/.test(f.data)&&Array.isArray(f.bounds)&&f.bounds.length===4&&f.bounds.every(Number.isFinite));metars=o.metars;audit=Array.isArray(o.audit)?o.audit.filter(a=>a&&typeof a.provider==='string'&&typeof a.kind==='string').slice(0,1000):[];tafs=Array.isArray(o.tafs)?o.tafs.filter(f=>f&&typeof f.station==='string'&&typeof f.raw==='string'&&Number.isFinite(f.t)):[];demo=!!o.demo;activeSeries=typeof o.activeSeries==='string'&&frames.some(f=>f.series===o.activeSeries)?o.activeSeries:(frames.find(f=>f.series)?.series||null);if(Array.isArray(o.weatherBoundsOverride)&&o.weatherBoundsOverride.length===2&&o.weatherBoundsOverride.every(Number.isFinite)&&o.weatherBoundsOverride[1]>o.weatherBoundsOverride[0]&&o.weatherBoundsOverride[1]-o.weatherBoundsOverride[0]<=48*3600000)weatherBoundsOverride=o.weatherBoundsOverride;if(!$('flightDate').value)$('flightDate').value=$('archiveDate').value;$('wmsEnabled').checked=true;$('seriesStatus').textContent=frames.length?frames.length+' fotogrammi dal progetto salvato; nessun download necessario.':'Carica sequenza satellitare.';setRange(true);if(Number.isFinite(o.now)&&min!==null)now=Math.max(min,Math.min(max,o.now));listTracks();listWeather();fit();refresh();status('Progetto aperto. Immagini salvate disponibili senza nuove richieste.')}catch(e){status(e.message,true)}e.target.value=''};
$('exportCsv').onclick=()=>{let rows=['track,timestamp,latitude,longitude,altitude_ft,speed_kt,source,demo,break_before,license,flight_id'];for(let t of tracks)for(let p of t.points)rows.push([t.name,p.t===null?'':iso(p.t),p.lat,p.lon,p.alt,p.gs,t.source,demo,!!p.breakBefore,t.license||'',t.flightId||''].map(C.csvEscape).join(','));download('altitude-traces.csv',rows.join('\n'),'text/csv')};$('exportGeo').onclick=()=>download('altitude-traces.geojson',JSON.stringify({type:'FeatureCollection',features:tracks.flatMap(t=>t.points.map(p=>({type:'Feature',geometry:{type:'Point',coordinates:[p.lon,p.lat]},properties:{name:t.name,timestamp:p.t===null?null:iso(p.t),alt:p.alt,gs:p.gs,source:t.source,demo,break_before:!!p.breakBefore,license:t.license||null,flight_id:t.flightId||null}})))},null,2),'application/geo+json');$('print').onclick=()=>{renderSources();window.print()};$('reset').onclick=()=>reset();
function change(t){if(min===null)return;now=Math.max(min,Math.min(max,t));refresh()};$('timeline').oninput=e=>change(+e.target.value);$('jump').onchange=e=>{let t=C.time(e.target.value);if(t!==null)change(t)};$('back').onclick=()=>change(now-60000);$('forward').onclick=()=>change(now+60000);$('play').onclick=()=>{if(playing){stop();return}if(min===null||min===max)return;if(now>=max)change(min);$('play').textContent='❚❚ Pausa';playing=setInterval(()=>{change(now+250*(+$('speed').value));if(now>=max)stop()},250)};
for(let k of [...fields,'wmsEnabled','showFull','showAirports','baseEnabled'])$(k).addEventListener('change',()=>{if(k==='departureUTC'||k==='landingUTC')setRange();refresh()});$('opacity').oninput=refreshSatellite;$('zoomIn').onclick=()=>{zoom=Math.min(17,zoom+1);drawMap()};$('zoomOut').onclick=()=>{zoom=Math.max(2,zoom-1);drawMap()};$('fit').onclick=fit;
if(isLocalFile)$('baseStyle').value='satellite';$('baseStyle').onchange=drawMap;$('retryTiles').onclick=()=>{$('tiles').replaceChildren();drawMap()};
let map=$('map');map.addEventListener('pointerdown',e=>{if(e.target.closest('button,a'))return;drag={x:e.clientX,y:e.clientY,c:C.merc(...center,zoom)};map.setPointerCapture(e.pointerId)});map.addEventListener('pointermove',e=>{if(!drag)return;center=C.inv(drag.c[0]-(e.clientX-drag.x),drag.c[1]-(e.clientY-drag.y),zoom);center[0]=Math.max(-80,Math.min(80,center[0]));center[1]=((center[1]+540)%360)-180;drawMap()});for(let e of ['pointerup','pointercancel'])map.addEventListener(e,()=>{if(drag){drag=null;drawMap()}});map.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(2,Math.min(17,zoom+(e.deltaY<0?1:-1)));drawMap()},{passive:false});map.addEventListener('keydown',e=>{if(e.key==='+'||e.key==='=')$('zoomIn').click();if(e.key==='-')$('zoomOut').click()});new ResizeObserver(drawMap).observe(map);$('archiveDate').value=new Date().toISOString().slice(0,10);$('flightDate').value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);refresh();

