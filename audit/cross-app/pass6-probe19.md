# Pass 6 probe 19 — Survey export → Plot / Walkthru re-import

2026-12-07 16:41–16:44 UTC. Official local e2e. Olive Owner. Throwaway **P12 Survey 292665**. Original `P15-once-292665.pdf` left in place. Seed listed, not opened. HEADs unchanged (`ae1e379ef` / `85c5d4a` / `ea1562f`).

## Timings

| Step | Time | Result |
| --- | ---: | --- |
| Open P12 | 10559 ms | Files 1, Plot drawings 1 |
| Export annotated PDF | **835 ms** | `P15-once-292665-annotated.pdf` 17102 B |
| Send to Plot | 2526 ms to toast | “Preparing the project for Plot…” |
| Send to Walkthru | **7529 ms** | toast **The project transfer could not be completed.** `suite-transfer` **503** |
| Walkthru PDF upload | 5213 ms | **Could not prepare this upload.** Retry |
| Plot Place Floor Plan (set file) | ~5000 ms | **Plot couldn't reach its online file store.** `plot-job-file` **503** |

## What the annotated PDF keeps

Chrome viewer of the download: the pen cloud, arrow, purple stroke, red polyline, and rectangle **are baked onto the page**. Zero `/Annot` dictionaries — marks are flattened, not PDF comments.

![Exported annotated PDF in Chrome](p6p19b-export-pdf-chrome.png)

Survey editor before export:

![Survey editor with marks](p6p19-survey-editor.png)

## What is lost (product, even if the stack were up)

- **ISS-1** (`P8 tags notes photo`, label `p8-probe-tag`) is Survey-only. Not in the annotated PDF. Plot and Walkthru still have no Issues list. Same as [#2239](https://github.com/IsaiahCalvo/Survey/issues/2239).
- Walkthru P12: **Walkthroughs none linked yet.** Survey row is `P15-once-292665.pdf` with static copy **Send from Survey to import** (no transfer id). Plot row is leftover local name **P14LiveWrite**.
- Walkthru `/import` can take a Survey `.kvjob` (pages + pins). The importer **does not apply** `annotations[]`. Issues/photos are not in `exportSurveyJob`.

## What did not land (local stack)

- **Send to Plot** / **Send to Walkthru** call hosted `…/functions/v1/suite-transfer` → **503**. Same function BOOT_ERROR class as [#2186](https://github.com/IsaiahCalvo/Survey/issues/2186) / closed [#2172](https://github.com/IsaiahCalvo/Survey/issues/2172). No new ticket.
- Walkthru upload of the annotated PDF: **Could not prepare this upload** (`create_walkthrough_upload_scaffold`). Same local Walkthru save class as probe 11.
- Plot open of **P14LiveWrite**, then file set on Place Floor Plan: **Plot couldn't reach its online file store** (`plot-job-file` 503). Floor plan B01 stayed empty.

![Send to Plot preparing](p6p19b-after-send-plot.png)

![Send to Walkthru 503 toast](p6p19b-after-send-walk.png)

![Walkthru P12 no walk, Send from Survey to import](p6p19-walk-p12.png)

![Plot file-store 503](p6p19b-plot-set-file.png)

Olive still signed in. Original PDF still on P12.

JSON: `pass6-probe19.json` · `pass6-probe19b.json`. File: `p6p19-export.pdf`.
