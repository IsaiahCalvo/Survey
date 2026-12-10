# Pass 19 — .kvjob zip vs importers

## Files on disk

| Zip | Bytes | Entries |
| --- | ---: | --- |
| Walkthru Pass 18 `Untitled walkthrough.kvjob` | 1513 | `package.json` 762, `library.json` `[]`, `pages/P01.pdf` 1854 |
| Walkthru Pass 19 with Camera pin | 2133 | `package.json` 1580, `library.json` 110 (Camera), `pages/P01.pdf`, `media/00c00301….png` |
| Survey P13 `survey-p13-walkthru.kvjob` | 24168 | `package.json` 607, `pages/f610e01e….pdf` 23183. **No** `library.json`, **no** `media/` |

Both apps write `format: kalvoe.job` version 1, `sourceApp`, `job`, `pages`, `items`, `annotations`, `media`. Walkthru also writes top-level `notes[]` and `library.json`.

## What each exporter puts in `items`

Walkthru (`walk-package.ts`): only nodes **with a Category**. Pin fields: `suiteId`, `tag`, `library.categoryName`, `pageId`, `position`, `location`, `mediaIds`, `notes[]`. Uncategorized nodes stay in Walkthru. Pass 18 zip had `items: []` because the walk had no categorized node. Pass 19 zip has the Camera pin plus its photo and note.

Survey (`surveyJobExport.js`): PDF pages + markup annotations only. `items: []`, `annotations: []`, `media: []`. Project issues, photos, and notes never enter the zip (Survey #2239 / #2108).

## What each importer reads

Walkthru `import-kvjob.ts` pin Zod: `pageId`, `tag`, `position`, `suiteId?`, `library.categoryName?`, `location?`. Manifest may be `manifest.json` **or** `package.json`. Extra keys (`notes`, `media`, `mediaIds`, `building`, `wing`, `floor`) are ignored. `annotations` is parsed only if the object matches that pin shape (markup ink is dropped). Media files are never opened.

Survey `jobPackage.js` **requires `package.json`** (a `manifest.json`-only zip fails). `jobToWalk`: items with a Category become nodes (tag, location, notes, building/wing/floor). Markup `annotations` become floor markups. `jobLeftOut` reports media / schedules / riser / noPage — it does **not** attach photos.

Plot: no kvjob parser in this SHA. Open… is a `.plt` list. Underlay `accept` is PDF + images.

## Land / drop matrix (this pass)

| Payload | In Walkthru zip (2133) | Survey receive | In Survey zip (24168) | Walkthru receive |
| --- | --- | --- | --- | --- |
| Floor PDF | yes P01 | **landed** Untitled walkthrough.pdf | yes clickable-link-test.pdf | uploaded then **rolled back** (preview attest) |
| Categorized pin | Camera / P19 Camera pin | **landed** surveyMarker + 1 mark | none | would land as node if import kept the walk |
| Pin location | IDF closet | **landed** | — | would land (`location` is in Zod) |
| Pin note | `notes: ["P19 walk note…"]` | **landed** marker.note.text | — | **dropped** (Zod strips `notes`) |
| Photo | `media/` PNG | **dropped** (Issues/Photos tables unchanged; extras.media only) | none | **dropped** (importer never reads `media/`) |
| Survey issues / photos / notes | n/a | n/a (already in P13, not in zip) | not in zip | never arrive |
| Package `notes[]` (PNG-as-PDF) | yes | not mapped | none | ignored |
