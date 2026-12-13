# Pass 44 — exports and reports

Local e2e only. Olive Owner / Eddie Editor / Vera Viewer (Vault testers). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on :5174. Did not open live Plot Sign in or the production ref. Throwaway **P44ZIG307e**. Harness patches were not applied to product trees. Source PDF `debug/fixtures/clickable-link-test.pdf` (~23 183 B, 1 page, 11 pypdf annots / links).

## Seed

Throwaway project **P44ZIG307e café proj** (Olive owner, Eddie editor, Vera viewer). PDF **P44ZIG307e café sheet.pdf**. Issues ISS-1 `café` (overdue) and ISS-2 `🔧 hatch` (due +2). Comment `comment café 🔧`. Linked 1×1 PNG caption **P44ZIG307e café photo**. Walk **P44ZIG307e café walk** with two Camera nodes (`café` / `🔧`), Location SQL set, one photo on the café node. Plot job **P44ZIG307eJob** / **P44ZIG307e café plot**.

## Files opened

| App | Export | Size | Time | Pages / rows | café / 🔧 | Marks / photos | Dates |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Survey Olive | Annotated PDF | 17 105 B | **287 ms** | 1 | no / no | `/Link` 0, `/Annot` 0, pypdfAnnots 11 (source fields). Café markup not in bytes. | CreationDate source `D:20260422202438Z`; ModDate export `D:20261213064139Z` |
| Survey Vera | Annotated PDF | 17 105 B | **438 ms** | 1 | no / no | Same as Olive. Viewer **can** Export PDF. | same |
| Survey Olive | Flattened PDF | 29 734 B | **440 ms** | 1 | no / no | pypdfAnnots **0**. Source form fields dropped. Page text still the fixture. | ModDate `D:20261213064348Z` |
| Survey Olive | PowerPoint | 293 693 B | **623 ms** | 1 slide + `ppt/media/image-1-1.png` (248 841 B) | café in title; 🔧 no | Slide is a raster of the fixture page (cloud/arrow/scribble from the source PDF). Survey café text box not on the slide. | core.xml `2026-12-13T06:43:51Z` |
| Survey Olive | XFDF | — | 45 s timeout | — | — | Share menu lists it. Export dialog said **Pages with marks 1**. No download, empty toast. | — |
| Survey Olive | Review ZIP | — | 90 s timeout | — | — | Same: menu row present, no file. | — |
| Survey Olive | Issues CSV | 503 B | **504 ms** | 2 rows, UTF-8 BOM | yes / yes | Comment `comment café 🔧` on ISS-2. **No photo column**. AssetLinks empty. | Created/Updated `2026-12-13T06:58` **(UTC)** minutes. Due `2026-12-12` / `2026-12-15` date-only. Filename local `2026-12-13 06-58` |
| Survey Olive | Photo download | 70 B | **376 ms** | 1×1 PNG | café in filename | Bytes match the linked throwaway photo. | Filename `… photo 2026-12-13 0658.png` |
| Survey Olive | Documents Export list | 584 B | **190 ms** | **5 rows** (whole library, not just the throwaway) | café in PDF name | Markups column **0**. | Uploaded `2026-12-13` date-only |
| Survey Vera | Issues Export CSV | — | — | — | — | Menu is only **Show archived issues (0)**. Viewer **cannot**. | — |
| Survey Vera | Documents Export list | visible | — | — | — | Button count **1**. Viewer **can**. | — |
| Walkthu Olive | Download PDF | — | **120 s** no file | — | — | Viewer: **Asset URL unavailable.** | — |
| Walkthu Olive | Download PowerPoint | — | **120 s** no file | — | — | Same empty plan. | — |
| Walkthu Olive | Download Excel | 2 938 B | **579 ms** | 2 node rows | yes / yes | **No Location column.** Floor = plan name `L1 café`. Photo not attached (no image in xlsx). | `Updated` `2026-12-13T06:49:26.627931+00:00` |
| Walkthu Olive | Node list CSV | 285 B | **212 ms** | 2 rows, BOM | yes / yes | Header **has** Location, cells **empty**. Floor empty. Plan = walk name. Photos count **1** on café node, **0** on hatch. | no timestamp column |
| Plot local | Issue PDF (0 sheets) | — | **30–90 s** no file | 0 | — | Dialog: **This Project has no Sheets to Issue.** **Issue PDF stays enabled.** | — |
| Plot local | Issue PDF (B1 added) | 5 606 B | **202 ms** | 1 Arch D | **caf?** in title block (é → ?) | Empty sheet, no devices. Filename still has café. | — |
| Plot local | Schedule .xlsx | not shown | — | Camera/Door/Patching **0 rows** | — | Export .xlsx is on the open schedule table, not this 0-row list. | — |

Survey **Report** button count **0** on the PDF viewer. Share or export: Export PDF…, XFDF, review ZIP, PDF tools… — **no Excel**. Comments CSV checkbox absent (`commentCount` 0 on the drawing).

Walkthu UI **New / Import** of the same fixture: **Could not prepare this upload.** SQL-seeded walk still opened; Excel/CSV worked; PDF/PPTX did not (no floor asset bytes — storage copy 400).

## Viewer vs editor

Vera Viewer: **can** Export PDF (438 ms) and Documents **Export list**. **Cannot** Issues **Export CSV** (`canEdit` only). No New issue / Send to Plot on the project chrome.

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0**. P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. Plot jobs **P12Pass12Job** only (P44ZIG307eJob removed). Did not Sign in on live Plot.
