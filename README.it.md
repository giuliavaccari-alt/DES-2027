# DES 2027 – Digital Heritage Documentation

*English version: [README.md](README.md). Dizionario dei campi, liste valori, relazioni e modello di importazione Excel: cartella [`docs/`](docs/). Versione archiviata: <https://doi.org/10.5281/zenodo.25715527>*

Versione web indipendente (HTML + CSS + JavaScript, senza server e senza dipendenze) del database FileMaker **DES_2027.fmp12**.

> **Versione dimostrativa.** Questa applicazione è un esempio di come può essere strutturato e di come funziona un sistema di documentazione digitale dei beni culturali. Non è un database condiviso né un archivio pubblico: chi la apre trova un record di esempio precompilato e può creare, modificare ed eliminare record liberamente. Tutto resta **nel suo browser, sul suo computer**: nulla viene inviato a un server o pubblicato, e nessun visitatore vede i record degli altri.

## Al primo avvio

- Compare una breve **introduzione** (italiano / inglese) che spiega lo scopo della demo. Si può nascondere con *Non mostrare più all'avvio* e riaprire da **≡ → About this demo…**.
- L'archivio contiene già il bene di esempio **HA-0001 – Lia** (calco in gesso, Accademia di Belle Arti di Firenze; dati, immagine e modello 3D dal Catalogo generale dei Beni Culturali e da Sketchfab) con due attività di fantasia (fotogrammetria e stampa 3D), due risorse digitali (modello master e modello per la stampa, derivato dal primo) e un restauro collegato ad attività e risorsa.
- **≡ → Reset demo data…** sostituisce i dati presenti nel browser con il record di esempio originale.
- Il pulsante **Evaluate** in alto a destra (e la voce *Evaluate the software…* del menu ≡, oltre al pulsante *Questionario* nell'introduzione) apre in una finestra il **questionario di valutazione** anonimo su Google Moduli: profilo, funzioni provate, System Usability Scale (SUS), valutazione del modello di documentazione e domande aperte. Le risposte vengono raccolte da Google Moduli, non dall'app. Per non dimenticarlo, l'app propone il questionario una volta per visita: quando il puntatore esce dalla pagina verso le schede o la chiusura del browser (dopo almeno 90 secondi di utilizzo), oppure dopo 6 minuti. Non compare se il questionario è già stato aperto nella visita, mentre si sta scrivendo in un campo, o se si è scelto *L'ho già compilato*. Link diretto: <https://docs.google.com/forms/d/e/1FAIpQLSfBW-ZiPrNFUfeYyQzrHET6bhqpgd4qOntDf2WuX0nmbzfSHA/viewform>

Per usare esempi diversi: inserisci i record nell'app, esporta con **≡ → Export backup (JSON)** e copia l'oggetto `db.data` del file esportato al posto di `data` in `js/demo-data.js`.

L'applicazione riproduce i formati, le relazioni, le liste valori, i calcoli e gli script del prototipo FileMaker:

| Formato FileMaker | Funzione |
|---|---|
| **Data_Entry_Sheet** | Scheda principale *Heritage Asset* con visualizzatori web (modello 3D / immagine ICCD), portali *Activity*, *Digital Resource*, *Restoration*, ricerca rapida, navigazione record |
| **Activity Detail** | Finestra scheda dell'attività; i pannelli *Photogrammetry*, *3D Scanner*, *3D Printing* compaiono in base ad *Activity Type* |
| **DIGITAL_RESOURCE** | Finestra scheda della risorsa digitale (versioni, derivazioni, file, geometria, texture, accesso) |
| **RESTORATION** | Finestra scheda del restauro con i portali di collegamento ad attività e risorse digitali |
| **Advanced_Search** | Ricerca avanzata in modo Trova con popover per tabella, richieste multiple **OR** e **NOT** |
| **Search_Results** | Elenco dei risultati con apertura del record |

## Pubblicazione su GitHub Pages

1. Crea un repository su GitHub e carica **tutto il contenuto di questa cartella** (`index.html`, `css/`, `js/`, `tools/`, `README.md`, `.nojekyll`).
2. Nel repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, scegli il branch `main` e la cartella `/ (root)`, poi **Save**.
3. Dopo circa un minuto l'app è online all'indirizzo `https://<utente>.github.io/<repository>/`.

L'app funziona anche in locale: basta aprire `index.html` con un doppio clic.

## Dove vengono salvati i dati

GitHub Pages ospita solo file statici, quindi i record sono salvati **nel browser** di chi usa l'app (IndexedDB). Ogni computer e ogni browser ha il proprio archivio.

Il menu **≡** in alto a destra (sulla barra nera) permette di:

- **Export backup (JSON)**: scarica l'intero archivio, inclusi i PDF dei campi contenitore;
- **Import backup (JSON)**: sostituisce i dati con un backup (per spostare i dati su un altro computer);
- **Import from Excel / CSV…**: importa beni, attività, risorse digitali e restauri da un file `.xlsx` o `.csv` (vedi sotto);
- **Download Excel import template**: scarica il modello Excel già pronto, con i menu a tendina delle liste valori;
- **Export all to Excel (.xlsx)**: esporta tutto in un file Excel con lo stesso formato del modello (si può modificare e reimportare);
- **Export … (CSV)**: esporta ogni tabella in CSV;
- **Delete all data**: svuota l'archivio (il record di esempio non viene ricaricato; per riaverlo usa *Reset demo data*).

Esporta un backup regolarmente: se si cancellano i dati di navigazione del browser, l'archivio locale viene perso.

## Telefono, tablet e browser

L'app funziona con i browser aggiornati (Safari, Chrome, Firefox, Edge) su Mac, Windows, iPhone, iPad e Android. **Si consiglia di usare la demo da computer**: è pensata per uno schermo ampio, come la scheda FileMaker originale (anche l'introduzione lo ricorda).

- Sul **computer** le schede sono identiche a quelle di FileMaker.
- Sul **telefono** (schermi larghi meno di 760 px) le schede si dispongono su **una colonna**: etichetta sopra il campo, stessi colori e stili, sezioni lette nell'ordine della scheda, portali come elenchi e schede correlate a tutto schermo. È una versione semplificata per consultare e provare la demo.
- Sul **tablet** la scheda completa viene ridotta alla larghezza dello schermo e si ingrandisce con due dita.
- Su schermi stretti e touch il menu ≡ e il pulsante **Evaluate** si spostano in basso a destra.
- I dati restano **nel browser del dispositivo** su cui vengono creati: aprendo il sito prima dal telefono e poi dal computer, sul computer si ritrova il record di esempio, non i record inseriti dal telefono.
- Safari (iPhone, iPad e Mac) può cancellare i dati salvati da un sito dopo circa 7 giorni senza visite: al ritorno il visitatore ritrova il record di esempio.

## Importazione da Excel

1. Menu **≡ → Download Excel import template**: il file ha un foglio per tabella (`HERITAGE_ASSET`, `ACTIVITY`, `DIGITAL_RESOURCE`, `RESTORATION`) e un foglio `Instructions`.
2. Compila una riga per record. Puoi anche usare un tuo file Excel: le colonne vengono riconosciute dal nome del campo **o dall'etichetta mostrata nella scheda** (es. "Asset Name", "Catalogue Number"); le colonne non riconosciute sono ignorate. Sono accettati anche i file CSV (separatore `,` `;` o tabulazione).
3. Menu **≡ → Import from Excel / CSV…**: per ogni foglio l'app propone la tabella di destinazione (dal nome del foglio, anche in italiano: *Beni*, *Attività*, *Restauri*…, o dalle colonne) e mostra quali colonne verranno importate. Scegli la modalità e premi **Import**; al termine compare il riepilogo (aggiunti / aggiornati / saltati, con il motivo).

Regole:

- **Heritage Asset ID** vuoto → viene assegnato il codice automatico successivo; se indicato, viene usato quel codice.
- Nei fogli di attività, risorse digitali e restauri la colonna **Heritage Asset ID** collega la riga al suo bene (deve esistere nell'app o nello stesso file). Le righe con un codice inesistente vengono saltate e segnalate.
- I numeri progressivi (*Activity_Number*, *Digital_Resource_Number*, *Restoration_Number*) vuoti vengono calcolati come in FileMaker (massimo del bene + 1).
- Nelle risorse digitali, **Activity_Code** (es. `A-01`) e **Related_Digital_Resource_Code** (es. `DR-01`) collegano attività e risorsa di derivazione dello stesso bene.
- Date: celle data di Excel oppure testo `gg/mm/aaaa`. I valori delle liste (es. *photogrammetry*) vengono uniformati alla lista (*Photogrammetry*); per *On Loan* sono accettati sì/si/yes/x.
- Modalità **Add new records only**: i codici già presenti vengono saltati. Le righe senza codice vengono sempre aggiunte come nuovi record, quindi reimportando due volte lo stesso file senza codici si creano dei doppioni.
- Modalità **Add new records and update existing ones**: i record con lo stesso codice vengono aggiornati; le celle vuote non cancellano i valori esistenti.
- I file PDF dei campi contenitore non si importano da Excel: si inseriscono nella scheda.
- È supportato il formato `.xlsx` (Excel 2007 e successivi, LibreOffice, Numbers, Google Fogli). Il vecchio `.xls` va salvato prima come `.xlsx` o CSV.

## Funzionamento (come in FileMaker)

- **+** su *HERITAGE ASSET* crea un nuovo bene con *Heritage Asset ID* seriale (`HA-0001`, `HA-0002`, …); il campo è obbligatorio e univoco (con possibilità di forzare, come in FileMaker).
- Come il numero di serie di FileMaker, **un codice già assegnato non viene mai riassegnato**, anche se il bene viene eliminato: eliminando HA-0003, il bene successivo sarà HA-0004. Il contatore tiene conto anche dei codici digitati a mano o importati (dopo HA-0050 viene HA-0051). Solo quando l'archivio è completamente vuoto la numerazione riparte da HA-0001.
- **+** su *ACTIVITY*, *DIGITAL RESOURCE* e *RESTORATION* esegue gli script *New Activity*, *New Digital Resource* e *New Restoration*: crea il record collegato con numero progressivo (A-01, DR-01, R-01) e lo apre in una finestra scheda 1100 × 750.
- **OPEN** nei portali apre il record correlato nella finestra scheda; **SAVE & CLOSE** o la **X** salvano e chiudono.
- Il cestino esegue gli script di eliminazione con gli stessi controlli: un Heritage Asset con attività, risorse o restauri collegati non può essere eliminato, e una Digital Resource con modelli derivati nemmeno.
- Nel restauro, **+** aggiunge una riga al portale; si sceglie fase e attività/risorsa (solo quelle dello stesso bene), **OPEN** la apre e la **X** rimuove solo il collegamento.
- **Ricerca rapida**: digita nel campo *Search* e premi la lente (o Invio); cerca in tutti i campi presenti nel formato, portali compresi. La **X** azzera la ricerca.
- **Advanced Research**: compila i criteri nei popover; **OR** aggiunge una richiesta, **NOT** aggiunge una richiesta di omissione, **Reset** ricomincia, **Search** esegue. Sono supportati gli operatori di ricerca FileMaker: `=` (vuoto), `==` (corrispondenza esatta), `*`, `"frase"`, `<`, `>`, `<=`, `>=`, `…` / `...` (intervallo).
- I campi **contenitore** (*Global_Settings_PDF*, *Restoration_Report_PDF*) accettano un file con clic o trascinamento; il PDF viene mostrato nel campo e il pulsante di download esporta il file.
- Date nel formato `gg/mm/aaaa`.

## Differenze rispetto a FileMaker

- Gli account e i set di privilegi (Admin, Reviewer, Viewer) non sono riprodotti: chi apre l'app ha accesso completo.
- Le finestre "documento" (aperte dai portali del restauro) diventano finestre scheda sovrapposte.
- In ricerca avanzata, quando esistono più richieste, sotto i pulsanti NOT/OR compare una piccola barra per scorrerle (in FileMaker questa informazione è nella barra di stato).
- Il menu **≡** per backup ed esportazione non esiste nel prototipo: in FileMaker i dati sono nel file `.fmp12`.

## Struttura

```
index.html                 pagina dell'app
css/app.css                motore di visualizzazione (stili di base)
css/theme-*.css            temi FileMaker convertiti (Illuminato, Blu Apex)
css/local.css              stili locali di ogni oggetto dei formati
js/spec.js                 formati, campi, relazioni e liste valori estratti dall'XML
js/app.js                  motore: dati, relazioni, calcoli, script, ricerca, importazione
js/xlsx-lite.js            lettura/scrittura di file Excel (.xlsx) e CSV, senza librerie esterne
js/demo-data.js            record di esempio caricato al primo avvio e da "Reset demo data"
tools/extract.py           generatore di spec.js e dei CSS dall'XML di FileMaker
```

### Aggiornare dopo una modifica in FileMaker

Se modifichi il file FileMaker, esporta di nuovo **File → Salva una copia come → XML** e rigenera:

```bash
iconv -f UTF-16 -t UTF-8 DES_2027.xml > des.xml     # l'XML di FileMaker è in UTF-16
python3 tools/extract.py des.xml gen
cp gen/spec.js js/ && cp gen/theme-*.css gen/local.css css/
```

Nuovi oggetti, campi, liste valori e condizioni "nascondi oggetto" vengono ripresi automaticamente. Eventuali nuovi script vanno aggiunti a mano in `js/app.js` (oggetto `SCRIPTS`).

## Crediti

- **Ideazione, ricerca e progettazione; struttura del database e prototipo FileMaker:** Giulia Vaccari
- **Contesto:** Dottorato di Interesse Nazionale in Scienze del Patrimonio Culturale – curriculum *New Media per la Comunicazione e la Valorizzazione del Patrimonio Artistico*, 39° ciclo (dall'a.a. 2023/2024)
- **Tutor:** Juri Ciani
- **Modello 3D di "Lia":** Giulia Vaccari, Juri Ciani – licenza [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), ospitato su Sketchfab (solo visualizzazione)
- **Dati e immagine del bene:** [Catalogo generale dei Beni Culturali](https://catalogo.beniculturali.it/detail/HistoricOrArtisticProperty/0900450836) – ICCD, Ministero della Cultura; opera conservata presso l'Accademia di Belle Arti di Firenze
- **Versione web:** conversione in HTML e JavaScript del prototipo FileMaker realizzata con Claude (Anthropic), su progetto e indicazioni di Giulia Vaccari

Attività, risorse digitali e restauro collegati al record di esempio sono dati dimostrativi di fantasia.

© 2027 Giulia Vaccari – uso non commerciale. Nell'app i crediti sono in **≡ → Credits…** e nell'introduzione.

## Licenza

Questo progetto è distribuito con licenza **[Creative Commons Attribuzione – Non commerciale 4.0 Internazionale (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/deed.it)**: puoi condividerlo e modificarlo citando l'autrice (Giulia Vaccari, DES 2027), ma non usarlo a scopo commerciale. Il testo è nel file [LICENSE](LICENSE).

I dati e l'immagine del bene provenienti dal Catalogo generale dei Beni Culturali (ICCD) restano soggetti alle condizioni dei rispettivi titolari e non sono coperti da questa licenza.

