# Pass 19 — SHARED_ISSUER local harness, kvjob schemas, Plot picker

Local only. Official e2e (`supabase_db_survey-e2e`). `current_database=postgres`, `inet_server_addr IS NULL`. No production writes. Olive Owner. Throwaway P13 `0a6526ab-2f3f-4f88-b1fd-12537a127743`. Walk `a4f9269c-11ad-49c0-af8f-e83102687acc`. Seed untouched. Testers not deleted.

SHAs: Survey `c27c2d7c6` · Plot `2671aee1f` · Walkthu `29e3048e6`.

Local-only Walkthu harness (reverted, never committed): `suite-transfer.ts` `transferRequest` also allowed issuer host `sb.kalvoe.com` / `localhost` / `127.0.0.1`. Production `SHARED_ISSUER` check unchanged on the product branch.

## 1. Walkthru → Survey (harness on)

SQL before send: 1 Camera node `P19 Camera pin` @ IDF closet, 1 typed note, 1 media on that node. Survey P13: 7 issues, 4 photos, 1 PDF.

| Step | Time | Result |
| --- | ---: | --- |
| Download job file (.kvjob) | **119 ms** | `walkthu-with-pin.kvjob` **2133 bytes** (Pass 18 empty walk was **1513**) |
| Send and open Survey | **2068 ms** | Popup `https://survey.kalvoe.com/?project=P13&transfer=72ed57ac-…`. No alert. HTTP `200 POST` suite-transfer, `200 PUT` MinIO, `200 POST` commit |
| Survey receive (rewrote host to localhost:5173) | **9879 ms** | New doc **Untitled walkthrough.pdf** `602a06b5…`. Viewer opened the red floor PDF |

Receive SQL after: issues **7** (unchanged), photos **4** (unchanged), documents **2** (clickable-link-test.pdf + Untitled walkthrough.pdf). Annotation snapshot (gzip) holds `surveyMarkers` **P19 Camera pin**, `location` IDF closet, `note.text` **P19 walk note on camera**, `suiteId` `5017005a…`. Documents list: **1 mark**.

**Lands:** PDF page, categorized pin (tag, category Camera, location, node note).

**Drops:** Survey Issues tab, Photos tab, zip `media/*.png` (jobLeftOut counts media, does not attach), package-level `notes[]` (PNG-as-PDF warning).

## 2. Survey → Walkthru (same harness)

Transfer `7dcd5a74…` (24168 bytes, ready, Survey→walkthru) from Pass 17.

First try: **Free accounts are limited to 2 active documents.** Two Untitled walks. Archived throwaway `83cea0b9…` (not seed) so Olive had one active walk.

Retry **18873 ms**: UI **Couldn't open the walkthrough — your file uploaded, try again. (Could not verify the PDF preview.)**

SQL: walk `0f296e45…` named `clickable-link-test.pdf` created then `deleted_at` ~200 ms later (upload rollback after preview attest). Floor row left on the deleted walk. **0 nodes, 0 notes, 0 media.** Survey kvjob `items`/`annotations`/`media` were already empty, so even a kept walk would have had no pins.

## 3. Plot file picker

| Step | Time | Result |
| --- | ---: | --- |
| Open… | **~800 ms** | Dialog **Open PLT** listing `P12Pass12Job · P12Pass12Plot.plt`. **0** `input[type=file]` |
| Place / underlay `setInputFiles` Survey `.kvjob` | **3338 ms** | Toast **Plot can place a PDF or a still image…**. Underlay stayed `P12-220-pages.pdf`. No kvjob ingest |

Plot has no `.kvjob` reader. `accept` on underlay is PDF + raster only.

## Local vs production

Harness lived only in the Walkthu working tree and was reverted. Every write (transfer `72ed57ac`, Survey doc `602a06b5`, archived walk `83cea0b9`, rolled-back walk `0f296e45`) is on `supabase_db_survey-e2e`. Seed project/walk not changed.
