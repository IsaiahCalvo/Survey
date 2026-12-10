# Pass 19 — comment / issue text for Grok to post

GitHub comments from this agent are blocked (read-only). Post these as-is. No product PRs. No production writes.

---

## New issue — Plot (recommended)

**Repo:** IsaiahCalvo/Plot  
**Title:** `[Audit-CrossApp] Open… and Place floor plan reject a Survey .kvjob`

**Body:**

Pass 19, local e2e. Olive. Plot `2671aee1f`. Survey-made `.kvjob` is 24168 bytes (`format: kalvoe.job`, one PDF page, empty `items`/`annotations`/`media`). Did not write a new `.plt`.

**Steps**
1. Survey P13 → Send to Walkthru already produced `survey-p13-walkthru.kvjob` (24168 bytes).
2. Plot landing → **Open…**
3. Open a recent `.plt`, then **Place floor plan** / underlay and feed that `.kvjob` to the file input.

**What went wrong**
Open… is **Open PLT**: only `P12Pass12Job · P12Pass12Plot.plt`. Zero OS file inputs. It never offers `.kvjob`.

`setInputFiles` on `[data-underlay-file]` (accept PDF + raster) leaves the existing underlay (`P12-220-pages.pdf`) and toasts **Plot can place a PDF or a still image (JPEG, PNG, and other pictures the browser can show).**

This SHA has no kvjob importer. Sister: Plot #890 (`?transfer=` ignored). This path is the downloaded file, not the query string.

**Expected**
Plot opens the job package, or one sentence that Plot only opens `.plt` / PDF underlays.

**Recommended fix**
Either parse `kalvoe.job` the way Walkthru `import-kvjob.ts` / Survey `jobPackage.js` do, or hide Send to Plot / drop `.kvjob` from the file chooser copy.

**Severity**
high for the suite file hand-off. A Survey zip cannot enter Plot from Open… or Place.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass19 (shots `07-plot-open-dialog.png`, `15-plot-underlay-kvjob.png`, `SCHEMA-DIFF.md`)

---

## Comment — Walkthu #1012

Pass 19, local only. Olive. Walkthu `29e3048e6`. Did **not** commit the issuer patch to master.

A local-only harness let `sb.kalvoe.com` through `transferRequest` (reverted after the probe).

**Send to Survey then worked.** Download `.kvjob` 119 ms (2133 bytes with a Camera pin). Send 2068 ms: `200 POST` suite-transfer, `200 PUT` MinIO, popup `?project=&transfer=72ed57ac-…`. Survey receive 9879 ms: new **Untitled walkthrough.pdf**, snapshot marker **P19 Camera pin** + location IDF closet + note **P19 walk note on camera**. Issues 7 and photos 4 unchanged (media in the zip is counted, not attached).

**Survey → Walkthru still does not finish.** Same ready transfer `7dcd5a74` (24168 bytes). After the gate, Import showed **Couldn't open the walkthrough — your file uploaded, try again. (Could not verify the PDF preview.)** Walk `clickable-link-test.pdf` was created then `deleted_at` ~200 ms later (`registerFloorAssetAction` preview attest). 0 pins, which matches Survey’s empty `items` (Survey #2239). First try hit **Free accounts are limited to 2 active documents** (two Untitled walks).

The shared-account copy is still wrong for local e2e. After it is lifted, this stack’s next stop is PDF preview attest, then empty Survey items.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass19 (`01-walk-with-pin.png`, `02-send-survey-picker.png`, `04-survey-receive.png`, `11-walk-import-retry.png`, `12-survey-imported-pdf.png`, `MEASUREMENTS.md`)

---

## Comment — Plot #890

Pass 19, local. Plot `2671aee1f`. No `.plt` written.

Open… is still a **PLT** list (one recent job). No `?transfer=` handler. Feeding Survey’s 24168-byte `.kvjob` to Place / underlay toasts that Plot only places a PDF or a still image; the underlay stayed `P12-220-pages.pdf`.

Same gap as the transfer URL: Plot never reads `kalvoe.job`. Filed a sister issue for the file picker.

Evidence: `evidence/audit-cross-app/pass19/shots/07-plot-open-dialog.png`, `15-plot-underlay-kvjob.png`.

---

## Comment — Survey #2239

Pass 19 unzipped both zips and ran a real Walkthru → Survey receive (local issuer harness, reverted).

Survey’s 24168-byte `.kvjob` still has `items: []`, `annotations: []`, `media: []` — only `pages/*.pdf` + `package.json`. Walkthru’s importer would have nothing to pin even if import had kept the walk.

Walkthru’s 2133-byte zip **does** carry the Camera pin, note, and PNG. Survey receive **did** land the pin + location + node note as a survey marker (**1 mark** on Untitled walkthrough.pdf). It did **not** add a project issue or a Photos-tab row (still 7 / 4). `jobLeftOut` counts media; `sendWalkToProject` never attaches the zip photo.

So: Survey **export** still omits issues/photos/notes (#2239 / #2108). Survey **import** from Walkthru can land a categorized pin and its note, and still drops the photo and never creates Issues/Photos rows.

Evidence: `evidence/audit-cross-app/pass19/SCHEMA-DIFF.md`, `survey-24168.json`, `walkthu-with-pin.json`, shot `12-survey-imported-pdf.png`.

---

## Comment — Walkthu #743

Pass 19 schema vs `import-kvjob.ts` (Walkthu `29e3048e6`).

Walkthru zip with a Category node: `items[0]` has `notes`, `mediaIds`, `location`, plus `media/*.png` and `library.json`. The pin Zod still only keeps `pageId`, `tag`, `position`, `suiteId`, `library.categoryName`, `location`. Notes and media are stripped. `annotations` still has to look like a pin or it is ignored.

Survey’s 24168-byte zip has no items, so Survey → Walkthru cannot lose marks that were never packed (Survey #2239). The import that got past the shared-account gate then rolled back on PDF preview attest (#1012 follow-on); the partial walk was deleted.

Evidence: `evidence/audit-cross-app/pass19/SCHEMA-DIFF.md`, `walkthu-1513.json` (empty items), `walkthu-with-pin.json`.
