# Altitude — Architettura e portabilità

**Decisione di progetto: nessun middleware obbligatorio.** Altitude è un'applicazione web statica in HTML, CSS e JavaScript, ospitabile su GitHub Pages o sul server intranet del gestionale. Il repository è l'unità di distribuzione del codice. Non richiede Tavily, Cloudflare, estensioni, account dell'utilizzatore o chiavi API per le funzionalità di base. GitHub Actions è destinato ai test e alle eventuali elaborazioni batch consentite, non è un'API pubblica anonima per il runtime.

## Distinguere il codice dalle fonti di dati

Una ricostruzione storica richiede dati esterni: ADS-B, immagini satellitari e bollettini. I collegamenti diretti alle API pubbliche sono inevitabili finché i dati non sono acquisiti; non dipendono da un servizio intermedio gestito da Altitude. Se una fonte è indisponibile, limitata, priva di CORS o non autorizza il riuso, il dato rimane non acquisito. Nessun bypass, raccolta massiva o chiave segreta nel client.

| Modulo corrente | Compito | Portabilità |
| --- | --- | --- |
| `js/core.js` | parsing, normalizzazione e geometria | funzioni JavaScript riutilizzabili |
| `js/adsb-aero.js` | accesso e normalizzazione ADS-B | client con fetcher/storage iniettati, test unitari |
| `js/iem.js` | METAR/SPECI | client con fetcher/storage iniettati |
| `js/weather.js` | pianificazione/richieste WMS, prodotti | logica geometrico-temporale separata |
| `js/evidence.js` | provenienza, parsing TAF | funzioni JavaScript riutilizzabili |
| `js/identity.js` | ricerca indice storico, riscontro per aeromobile/origine/decollo UTC | fetch iniettato, test unitari |
| `scripts/build_flight_index.py` | partizioni statiche da export autorizzati; adattatore BTS USA | batch opzionale, non runtime |
| `js/flightera.js` | lettura locale di schede fornite dall'utente | nessuna connessione automatica a Flightera |
| `js/app.js` + HTML/CSS | interfaccia, orchestrazione e mappa | oggi dipende dal DOM; da separare prima di un'integrazione nativa |
| `data/` | geografia/aeroporti | snapshot locali, attribuzioni nel README |

Non sono richiesti servizi SaaS intermedi per aprire il programma. Integrazione futura: l'orchestratore dovrà ricevere un'interfaccia comune per ogni fornitore (ricerca numero/data, ricerca tracciato, acquisizione meteo, copertura), con adattatori sostituibili dal gestionale. L'eventuale accesso a una fonte già licenziata dallo studio potrà essere aggiunto senza mutare l'interfaccia utente. Questo contratto comune è un obiettivo, non è già implementato.

## Copertura, identità e affidabilità

- La scheda [adsb.aero](https://adsb.aero/api/docs) documenta un endpoint pubblico di copertura `/api/v1/data-range`. La verifica esplicita, registrata con URL, risposta e data UTC, mostra il periodo dichiarato dal singolo archivio; la cache vale 24 ore. Se il giorno è fuori range, non si invia una ricerca inutile a quel servizio. Questo non significa che il volo non esista o che altre fonti non lo abbiano.
- Un numero commerciale non equivale necessariamente al nominativo ADS-B. La ricerca commerciale non trasforma più IATA in callsign. L’indice deve riportare l’aeromobile storico; selezione automatica solo con HEX o registrazione esatti, origine e decollo UTC compatibili, candidato univoco non troncato. Non interpretare automaticamente una traccia come destinazione programmata.
- La copertura gratuita e integrale su tutti i giorni dal 2021 non è stata dimostrata; nessun limite globale arbitrario. Se il tracciato non è disponibile, consentire comunque l'analisi meteorologica indipendente per giorno e area.
- Le fonti secondarie non sono equivalenti a certificati o bollettini originali. Evidenziare dati osservati, dichiarati, derivati, mancanti e incongruenti, senza inferire causalità.

## Contratto di scambio con il gestionale

Il progetto JSON `altitude/v1` contiene metadati dichiarati, tracciati campionati, PNG georeferenziati, METAR e (nella v0.5-dev) segmenti TAF e registro delle acquisizioni. Il CSV/GeoJSON consente di esportare i campioni. Il registro separato `altitude/evidence/v1` contiene dati testuali ricevuti, riferimenti e impronte. Non è una cache centralizzata di fascicoli.

Il progetto salvato può essere riaperto senza riscaricare i dati che incorpora, selezionando anche la cartografia locale Natural Earth (risoluzione ridotta); il sito non è ancora una PWA offline completa. Il codice non deve includere casi reali, credenziali o dati non redistribuibili. Un'integrazione nel gestionale deve conservare provenienza, licenze e distinzione tra dato derivato e originale; la validazione della copia e l'eventuale conservazione con requisiti formali restano responsabilità del sistema ospitante.

## Criteri di accettazione

1. Ricerca da numero commerciale e data, tracciando ogni fonte; nessuna corrispondenza inventata.
2. Traccia reale distinta da aeroporti programmati/riportati e buchi temporali visibili.
3. Cataloghi e prodotti meteo selezionabili; orari UTC e copertura esplicita.
4. Fonti e payload salvabili con hash e limiti dichiarati, senza obbligo di login.
5. Collaudi con casi reali dal 2021 al presente, registrando anche insuccessi.
6. Nessun account o servizio intermedio obbligatorio nell'installazione di riferimento.
7. Adattatori testabili indipendentemente dal gestionale e interfaccia separabile.

**Stato:** prototipo con dati meteo, ADS-B e documentazione; identificazione commerciale storica automatica ancora incompleta. Nessuna pretesa di attestazione ufficiale o prova autonoma della causa di un dirottamento.

Il catalogo statico contiene il solo campione reale HA del 15/01/2023 (208 record) estratto da BTS. L’adattatore BTS è una prova limitata ai voli nazionali USA, non una soluzione per Air Dolomiti o altri voli europei. Senza una fonte autorizzata e indicizzata numero/data/aeromobile, non è possibile completare automaticamente il primo passaggio.

Import manuale v0.5.2: il link Flightera determina numero/data/origine. Il testo renderizzato è fornito esplicitamente dall’utente perché il sito non permette lettura cross-origin. Un eventuale HEX anagrafico ADSBDB / PlaneBase è candidato attuale distinto dall’identità storica. Verifica copertura prima di interrogare ADS-B e tenta meteo indipendente in assenza del tracciato. Nessun proxy o chiave.
