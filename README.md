# DES 2027 – Digital Heritage Documentation

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25722187.svg)](https://doi.org/10.5281/zenodo.25722187)
[![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC%20BY--NC%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc/4.0/)

**DES 2027 (Data Entry Sheet)** is a relational database for integrating the cataloguing of sculptural heritage with its 3D documentation. It was designed for the plaster cast collection of the Academy of Fine Arts of Florence. It links each heritage asset to:
- the documentation activities carried out on it (photogrammetry, 3D scanning, 3D printing);
- the digital resources those activities produce;
- the restoration treatments it has undergone.

This repository contains the **web version** of the FileMaker Pro prototype (`DES_2027.fmp12`). It is a standalone application in HTML, CSS and JavaScript, with no server, no installation and no external libraries.

- **Live demo:** <https://giuliavaccari-alt.github.io/DES-2027/> (best viewed on a computer)
- **Archived version (Zenodo):** <https://doi.org/10.5281/zenodo.25722187>
- **Data dictionary:** [`docs/`](docs/) (every table and field, value lists, relationships)
- Italian version of this file: [README.it.md](README.it.md)

> **Demo version.** The application is a working example of the proposed data model. It is not a shared database or a public repository. It opens with a pre-filled sample record, and users can freely create, edit and delete records. All data stay **in the user's own browser**: nothing is sent to a server, and no visitor can see anyone else's records.

---

## How to cite

> Vaccari, G. (2026). *DES 2027 – Digital Heritage Documentation (web demo)* (Version v1.1) [Software]. Zenodo. https://doi.org/10.5281/zenodo.25722187

---

## Quick start

**Online:** open <https://giuliavaccari-alt.github.io/DES-2027/>.

**Locally:** download the repository (*Code → Download ZIP*, or the archive on Zenodo), unzip it and double-click `index.html`. Any up-to-date browser works: Chrome, Firefox, Safari or Edge, on Windows, macOS or Linux. Nothing needs to be installed.

**On first launch:**
- A short **introduction** (English / Italian) explains the purpose of the demo. You can reopen it from **≡ → About this demo…**.
- The database already contains the sample heritage asset **HA-0001 – Lia**. It is a plaster cast from the Academy of Fine Arts of Florence, with catalogue data and image from the General Catalogue of Cultural Heritage (ICCD no. 0900450836) and its 3D model on Sketchfab.
- Linked to Lia are:
  - two fictitious activities: photogrammetry and 3D printing;
  - two digital resources: a master model, and a printable model derived from it;
  - one restoration, linked to the photogrammetry activity and to the master model.
- **≡ → Reset demo data…** restores the original sample record at any time.
- **≡ → Delete all data…** gives you an empty database to fill with your own records.

---

## Data model

The database consists of **six tables**. The four main tables are described in the [data dictionary](docs/data_dictionary.csv). The two join tables link restorations to the activities and digital resources that document them.

| Table | Fields* | Content |
|---|---|---|
| `HERITAGE_ASSET` | 76 | Catalogue data of the object (ICCD-aligned), 3D model and ICCD image (web viewers), loan, conservation status, notes |
| `ACTIVITY` | 79 | Documentation activities. General information (dates, operator, purpose, issues, methodological decisions) plus specific fields for **Photogrammetry**, **3D Scanner** or **3D Printing**, shown according to `Activity_Type` |
| `DIGITAL_RESOURCE` | 35 | Digital outputs: name, type, version, status, file format and size, geometry and texture, derivation, repository and access conditions |
| `RESTORATION` | 17 | Conservation treatments: dates, restorer, laboratory, intervention type, condition before and after, materials, report (PDF) |
| `RESTORATION_ACTIVITY` | 3 | Join table: restoration ↔ activity, with the documentation phase (e.g. pre-treatment) |
| `RESTORATION_DIGITAL_RESOURCE` | 3 | Join table: restoration ↔ digital resource, with the documentation phase |

\*Excluding the five system fields present in every table: primary key, and creation and modification timestamps and accounts.

```mermaid
erDiagram
    HERITAGE_ASSET ||--o{ ACTIVITY : "documented by (fk_Object)"
    HERITAGE_ASSET ||--o{ DIGITAL_RESOURCE : "has (fk_Heritage_Asset)"
    HERITAGE_ASSET ||--o{ RESTORATION : "undergoes (fk_Heritage_Asset)"
    ACTIVITY ||--o{ DIGITAL_RESOURCE : "produces (fk_Activity)"
    DIGITAL_RESOURCE ||--o{ DIGITAL_RESOURCE : "derived into (Related_Digital_Resource)"
    RESTORATION ||--o{ RESTORATION_ACTIVITY : "documented by (fk_Restoration)"
    ACTIVITY ||--o{ RESTORATION_ACTIVITY : "fk_Activity"
    RESTORATION ||--o{ RESTORATION_DIGITAL_RESOURCE : "documented by (fk_Restoration)"
    DIGITAL_RESOURCE ||--o{ RESTORATION_DIGITAL_RESOURCE : "fk_Digital_Resource"
```

**How records are linked:**
- Every record has a primary key, `ChiavePrimaria` (Italian for "primary key"), which is a unique identifier generated automatically.
- A heritage asset can have many activities, digital resources and restorations.
- Each digital resource records the activity that produced it and, if relevant, the resource it derives from. For example, *DR-02 3D printable model* is derived from *DR-01 master model*.
- A restoration can be linked to several activities and digital resources of the same asset, through the two join tables.
- Pop-up menus only offer records belonging to the same heritage asset.

**Codes** are generated as in FileMaker:
- `Heritage Asset ID` is a serial number (`HA-0001`, `HA-0002`…). It is required and unique, and a code is never reused, even after the record is deleted.
- Activities, digital resources and restorations are numbered within each asset (`A-01`, `DR-01`, `R-01`) by calculated fields.

### Documentation files ([`docs/`](docs/))

| File | Content |
|---|---|
| [`data_dictionary.csv`](docs/data_dictionary.csv) | One row per field (243): table, field name, data type (text, number, date, timestamp, container), field kind, key role, label shown on the layout, layout and section, input control, value list, auto-enter options or calculation formula, validation, visibility condition, description of keys, system and calculated fields |
| [`value_lists.csv`](docs/value_lists.csv) | The 24 value lists (controlled vocabularies): custom values, or the field they are drawn from |
| [`relationships.csv`](docs/relationships.csv) | The 12 relationships of the FileMaker relationship graph, with match conditions and create/delete options |
| [`import_template.xlsx`](docs/import_template.xlsx) | Empty Excel template for importing data: one sheet per table, with drop-down lists for the value lists |

The documentation files are generated from the structure exported from FileMaker (`js/spec.js`) by `node tools/make_dictionary.js`. Some field names keep the spelling of the original prototype (e.g. `Autor`, `Tecnique`, `Sofrware`), so that they match the FileMaker file exactly.

---

## Layouts and functions

The application reproduces the layouts, relationships, value lists, calculations and scripts of the FileMaker prototype.

| FileMaker layout | Function |
|---|---|
| **Data_Entry_Sheet** | Main *Heritage Asset* sheet with web viewers (3D model / ICCD image), *Activity*, *Digital Resource* and *Restoration* portals, quick search, record navigation |
| **Activity Detail** | Activity card window. The *Photogrammetry*, *3D Scanner* and *3D Printing* panels appear according to *Activity_Type* |
| **DIGITAL_RESOURCE** | Digital resource card window: versions, derivation, file, geometry, texture, access |
| **RESTORATION** | Restoration card window, with portals linking activities and digital resources |
| **Advanced_Search** | Advanced search in Find mode, with one popover per table and multiple **OR** / **NOT** requests |
| **Search_Results** | List of results; each row opens its record |

**Creating, editing and deleting records**
- **+** on the *HERITAGE ASSET* bar creates a new asset.
- **+** on *ACTIVITY*, *DIGITAL RESOURCE* and *RESTORATION* creates a linked record and opens it in a card window.
- **OPEN** opens the related record. **SAVE & CLOSE** or **X** save and close it.
- The bin runs the delete scripts, with the same checks as FileMaker. An asset that still has linked activities, resources or restorations cannot be deleted, and neither can a digital resource from which other models are derived.

**Searching**
- **Quick search:** type in *Search* and press the magnifier or Enter. It searches every field on the layout, portals included.
- **Advanced Research:** fill in the criteria in the popovers, then use **OR** / **NOT** / **Reset** / **Search**.
- FileMaker find operators are supported: `=` (empty), `==` (exact), `*`, `"phrase"`, `<`, `>`, `<=`, `>=`, `...` (range).

**Container fields** (*Global_Settings_PDF*, *Restoration_Report_PDF*) accept a file by click or drag and drop. The download button exports the file.

Dates use the `dd/mm/yyyy` format.

---

## Where data are stored, and how to export them

The application is a static website, so records are saved **in the browser** of whoever uses it, using IndexedDB. Each computer and each browser has its own database. The **≡** menu offers the following:

- **Export all to Excel (.xlsx)** exports every table in the same format as the import template. The file can be edited and imported again.
- **Export … (CSV)** exports one table as CSV.
- **Export backup (JSON)** saves the whole database, PDFs included. **Import backup (JSON)** restores it, for example on another computer.
- **Download Excel import template** downloads the template, with drop-down lists for the value lists.
- **Import from Excel / CSV…** imports heritage assets, activities, digital resources and restorations.

Export a backup regularly. Clearing the browser's data deletes the local database. Safari may also delete a site's data after about 7 days without visits.

### Importing from Excel

1. Fill in one row per record, using the template or your own file.
   - Columns are recognised by field name **or** by the label shown on the layout. Unrecognised columns are ignored.
   - CSV files are also accepted, with `,`, `;` or tab as separator.
2. In child sheets (activities, digital resources, restorations), the **Heritage Asset ID** column links each row to its asset.
3. Some fields can be left empty:
   - an empty *Heritage Asset ID* gets the next automatic code;
   - empty progressive numbers (*Activity_Number*, *Digital_Resource_Number*, *Restoration_Number*) are calculated as in FileMaker.
4. In digital resources, **Activity_Code** (e.g. `A-01`) and **Related_Digital_Resource_Code** (e.g. `DR-01`) link the resource to its activity and to the resource it derives from.
5. Choose an import mode:
   - **Add new records only**;
   - **Add new records and update existing ones**: empty cells do not overwrite existing values.

   A summary at the end lists the records added, updated and skipped, with the reason for each skipped record.

The `.xlsx` format is supported: Excel 2007 or later, LibreOffice, Numbers or Google Sheets. PDF files for container fields cannot be imported from Excel.

---

## Phones, tablets and browsers

- On a **computer**, the layouts are identical to the FileMaker ones. This is the recommended way to use the demo.
- On a **phone** (screens narrower than 760 px), the layouts are rearranged in a single column. This simplified view is meant for browsing and trying the demo.
- On a **tablet**, the full layout is scaled to the width of the screen.

---

## Evaluation questionnaire

The **Evaluate** button opens an anonymous evaluation questionnaire on Google Forms. It covers the user's profile, the functions tried, the System Usability Scale (SUS), an assessment of the documentation model, and open questions. Answers are collected by Google Forms, not by the application. Direct link: <https://docs.google.com/forms/d/e/1FAIpQLSfBW-ZiPrNFUfeYyQzrHET6bhqpgd4qOntDf2WuX0nmbzfSHA/viewform>

---

## Differences from FileMaker

- Accounts and privilege sets (Admin, Reviewer, Viewer) are not reproduced: anyone who opens the application has full access.
- "Document" windows opened from the restoration portals become overlapping card windows.
- The **≡** menu, with backup, import and export, does not exist in the prototype, where data are stored in the `.fmp12` file.

---

## Repository structure

```
index.html                 application page
css/app.css                rendering engine (base styles, phone layout)
css/theme-*.css            FileMaker themes, converted
css/local.css              local styles of every layout object
js/spec.js                 layouts, fields, relationships and value lists extracted from the FileMaker XML
js/app.js                  engine: data, relationships, calculations, scripts, search, import/export
js/xlsx-lite.js            reading/writing of Excel (.xlsx) and CSV files, no external libraries
js/demo-data.js            sample record, loaded on first launch and by "Reset demo data"
docs/                      data dictionary, value lists, relationships, Excel import template
tools/extract.py           generates spec.js and the CSS files from the FileMaker XML
tools/make_dictionary.js   generates the files in docs/ from spec.js
```

### Regenerating after a change in FileMaker

Export the FileMaker file again with **File → Save a Copy As → XML**, then run:

```bash
iconv -f UTF-16 -t UTF-8 DES_2027.xml > des.xml     # FileMaker XML is UTF-16
python3 tools/extract.py des.xml gen
cp gen/spec.js js/ && cp gen/theme-*.css gen/local.css css/
node tools/make_dictionary.js                         # updates docs/
```

New objects, fields, value lists and "hide object when" conditions are picked up automatically. New scripts must be added by hand in `js/app.js` (the `SCRIPTS` object).

---

## Credits

- **Concept, research and design; database structure and FileMaker prototype:** Giulia Vaccari
- **Context:** National PhD Programme in Cultural Heritage Science (Dottorato di Interesse Nazionale in Scienze del Patrimonio Culturale), curriculum *New Media per la Comunicazione e la Valorizzazione del Patrimonio Artistico*, 39th cycle (from a.y. 2023/2024)
- **Tutor:** Juri Ciani
- **3D model of "Lia":** Giulia Vaccari, Juri Ciani. CC BY-NC 4.0, hosted on Sketchfab (view only)
- **Heritage asset data and image:** [General Catalogue of Cultural Heritage](https://catalogo.beniculturali.it/detail/HistoricOrArtisticProperty/0900450836) (ICCD, Italian Ministry of Culture). The artwork is held by the Academy of Fine Arts of Florence.
- **Web version:** the conversion of the FileMaker prototype into HTML and JavaScript was carried out with the assistance of Claude (Anthropic), based on the design and specifications of Giulia Vaccari.

The activities, digital resources and restoration linked to the sample record are fictitious demo data.

## License

© 2027 Giulia Vaccari. This project is licensed under the **[Creative Commons Attribution-NonCommercial 4.0 International License (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/)**. You may share and adapt it with attribution (Giulia Vaccari, DES 2027), but not for commercial purposes. See [LICENSE](LICENSE).

Catalogue data and the image of the heritage asset from the General Catalogue of Cultural Heritage (ICCD) remain subject to the terms of their owners and are not covered by this license.
