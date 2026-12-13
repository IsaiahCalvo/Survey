# Pass 59 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p59-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped Survey #2240 / #2112 / #2540. Skipped Walkthu #1000 (Floor is the seeded name `L1`; Location was not seeded). Skipped Walkthu #844 overlapping-pins (no PDF came out). Skipped Plot #923 café encoding (ASCII name this pass; Issue PDF raster matches the empty Arch D sheet).

---

## New issue — Walkthu

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Download PDF fails with “Could not load confirmed imported PDF edits” even when the plan is on screen`

**Body:**

**Severity:** high

Pass 59, local e2e. Throwaway Pro user only (`e2e-p59-owner@example.test`). Walkthu `e3d5943` on :3000. Floor PDF **was** uploaded to `walkthrough-assets` (unlike Pass 44, which had no asset bytes). Did not use production. Did not open Plot Sign in or the production ref. Throwaway **P59ZIG307e walk**. Not a Vault tester.

**Steps**
1. Sign in. Open the throwaway walk. The letter sheet **P59 PAGE1 LETTER** paints, with two Camera pins and the yellow BR box.
2. Share menu → **Download PDF**. Wait.
3. Same menu → **Download PowerPoint (.pptx)**.

**What went wrong**
The plan is on screen. Excel (2 940 B / 523 ms) and the node-list CSV (299 B / 243 ms) download. PDF and PPTX do not.

After a few seconds the Share menu shows red:

- **Could not load confirmed imported PDF edits for this PDF.** (under Download PDF)
- **Could not export L1.** (under Download PowerPoint)

Console: `PdfExportError` from `fetchBoundedPdfSnapshotRows` (`snapshot-stream.ts`) on `GET /rest/v1/imported_pdf_annotation_edits` → **400**. Download PDF waited **90 s** with no file on the first try; the error is visible in **~8 s** if you keep the menu open.

This is not Walkthu #844 (a 100-Node PDF that *does* download, with overlapping labels). It is not Pass 44’s empty viewer (**Asset URL unavailable** / storage 400 on the floor copy). The floor asset is here; export still dies on the imported-edits snapshot.

**Expected**
Download PDF (and PPTX) should write a file of the plan that is already on screen. If there are no imported PDF edits, that snapshot should be an empty list, not a hard fail.

**Recommended fix**
Treat a missing/empty `imported_pdf_annotation_edits` table (or a 400 on that filter) as “no edits” and still assemble the marked-up plan. Do not block Download PDF on a side table the viewer did not need.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass59 (`MEASUREMENTS.md`)

![Plan on screen, two pins](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/shots/50-walk.png?raw=true)

![Share menu: Download PDF / PPTX still listed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/shots/51-walk-share.png?raw=true)

![Red: Could not load confirmed imported PDF edits; Could not export L1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/shots/52-walk-pdf-err.png?raw=true)

---

## Comment — Survey #2219

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2219

**Body:**

Pass 59, local e2e. Throwaway `e2e-p59-owner@example.test`. Survey `ea0896ff0`. Did not use production. Throwaway **P59ZIG307e sheet.pdf** (2 pages: letter + landscape). Olive-equivalent Pro seed. Marks on page 1: red pen, red rectangle, text box `P59-MARK`.

**What changed vs Pass 44:** the café/text-box miss is **stale for this build**. Annotated PDF **8 602 B** / **434 ms** / 2 pages. Flattened **3 305 B** / **402 ms**. `pdftotext` has **`P59-MARK`**, `P59 PAGE1 LETTER`, and `P59 PAGE2 LANDSCAPE`. pdftoppm of annotated page 1 matches the viewer: pen, rectangle, text box, yellow BR box, color and scale. Flattened page 1 looks the same (marks burned as content).

**What is still true:** `/Annot` **0**, `/Link` **0**, `/Ink` **0** on annotated and flattened. “Marks stay editable in Acrobat, Bluebeam and Survey” is still copy-only. Landscape page 2 is **792×612** (page size matches the sheet). This-page export while on page 2 is one landscape page (`…-annotated-p2.pdf`). Pages with marks exported page 1 only (`…-p1.pdf`).

Second viewer was pdftoppm. Dialog still says **Choose pages**, plus **Restrict editing**.

![Viewer page 1 with pen, rectangle, P59-MARK](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/shots/21-page1-marked.png?raw=true)

![Annotated PDF page 1 (pdftoppm) matches](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/rasters/01-ann-P59ZIG307e_sheet-annotated-1.png?raw=true)

![Export PDF dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass59/shots/30-export-dialog.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass59 (`MEASUREMENTS.md`)
