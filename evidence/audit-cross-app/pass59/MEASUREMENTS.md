# Pass 59 — what leaves the app looks right

Local e2e only. Throwaway **`e2e-p59-owner@example.test`** (`c59f0000-0000-4000-8000-000000000001`). Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p59%` auth **0**, `P59ZIG307e` projects **0**, storage leftovers **0**, Plot job folder removed). Did not post tokens or invite links. Token `P59ZIG307e`. JWT 3600.

Playwright Chromium `channel: chrome`. Exports opened with **pdftotext 24.02.0**, **pdfinfo**, and **pdftoppm** (second viewer). CSV/XLSX inspected for BOM, quotes, and `=HYPERLINK` / `=CMD`.

## Seed

Throwaway project **P59ZIG307e job**. Two-page PDF **P59ZIG307e sheet.pdf** (letter 612×792 “P59 PAGE1 LETTER” + yellow BR box; landscape 792×612 “P59 PAGE2 LANDSCAPE”). Markup on page 1: red pen, red rectangle, text box `P59-MARK`. Issues: `=HYPERLINK("http://example.test","p59")` with comment `=CMD("calc")`, and `Said "hello, world"`. Photo JPEG **EXIF Orientation 6** (encoded 480×240, TOP-EDGE / BOTTOM-EDGE). Walk **P59ZIG307e walk** with real `walkthrough-assets` PDF + JPEG and two Camera nodes (formula title + quoted comma). Plot throwaway **P59ZIG307eJob** / **P59ZIG307e plot**, one empty Arch D sheet B1.

## Files opened

| App | Export | Size | Time | Pages / rows | Marks / text | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Survey | Annotated PDF (all pages) | 8 602 B | **434 ms** | 2 | `/Annot` **0**, `/Link` **0**, `/Ink` **0**. **`P59-MARK` in pdftotext.** | p1 612×792 letter; p2 792×612 landscape. Filename `P59ZIG307e sheet-annotated.pdf`. pdftoppm p1 matches the screen (pen, rectangle, text, yellow BR box). |
| Survey | Flattened PDF | 3 305 B | **402 ms** | 2 | same needles; `/Annot` 0 | pdftoppm p1 **looks the same** as annotated (marks burned as page content). Filename `…-flattened.pdf`. |
| Survey | This page (viewer on p2) | 1 265 B | — | 1 | PAGE2 LANDSCAPE only | **792×612** landscape. Filename `…-annotated-p2.pdf`. Page-2 pen was not in the file (stroke not committed; do not treat as missing-page). |
| Survey | Pages with marks | 8 172 B | — | 1 | p1 only | Filename `…-annotated-p1.pdf`. Dialog count **Pages with marks 1**. |
| Survey | Issues CSV | 639 B | **547 ms** | 2 rows, UTF-8 BOM, CRLF | café n/a | Summary `'=HYPERLINK(...)` **prefixed**. Comment `'=CMD("calc")` **prefixed**. `Said ""hello, world""` quoted. AssetLinks empty. Filename `P59ZIG307e job - Issues Register - 2026-12-13 10-19.csv`. |
| Survey | Documents Export list | 202 B | **523 ms** | 1 row, BOM | Markups **3** | Filename `Drawing list 2026-12-13.csv` (no project name). |
| Survey | Photo Download | 6 268 B | **195 ms** | 480×240, EXIF 274=**6** | — | Filename `P59ZIG307e job photo 2026-12-13 1014.jpg`. Photos tab shows EXIF-applied portrait (red left). `ImageOps.exif_transpose` matches that thumbnail. Encoded pixels without EXIF are landscape. |
| Walkthu | Download PDF | — | **90 s** no file; error in **~8 s** | — | — | Plan **is** on screen. Red: **Could not load confirmed imported PDF edits for this PDF.** Also **Could not export L1.** Console `PdfExportError` + REST **400** on `imported_pdf_annotation_edits`. |
| Walkthu | Download PowerPoint | — | **45 s** no file | — | — | Same share menu. Same failure class as PDF. |
| Walkthu | Download Excel | 2 940 B | **523 ms** | 2 node rows | Title `=HYPERLINK(...)` as **inlineStr** (not a formula cell) | Filename `P59ZIG307e walk - nodes.xlsx`. Floor **L1**. No Location column. Quoted title `Said "hello, world"`. |
| Walkthu | Node list CSV | 299 B | **243 ms** | 2 rows, BOM, CRLF | `'=HYPERLINK` **prefixed** | Plan = walk name. Location empty (not seeded). Filename `P59ZIG307e walk - nodes.csv`. |
| Plot | Issue PDF (B1 empty Arch D) | 5 601 B | **224 ms** | 1 | `/Annot` 0 | Page **2592×1728** Arch D. Filename `P59ZIG307e plot.pdf`. pdftoppm matches the empty sheet + right title block. `Place floor plan` overlay is **not** in the file. pdftotext reverses vertical title-block glyphs (`teehS` / `1B`) — extractor artifact, raster is readable. **0** Sign in on landing. |

Share or export still has Export PDF… / XFDF / ZIP / PDF tools — **no Excel** (#2112, not re-filed). Export dialog: **Choose pages** (not Custom), **Restrict editing**, **Send to Walkthru / Send to Plot**.

## Screen vs file

- Survey page 1: red pen through “P59 PAGE1 LETTER”, closed red rectangle, `P59-MARK` box, yellow BR box. Annotated and flattened pdftoppm match that layout and color. Pass 44’s “café markup not in the file” is **stale for text/shapes/pen**; `/Annot` dictionaries are still **0** (#2219 remainder).
- Survey page 2 landscape size in the export matches the sheet (792×612). Viewer continuous-scroll still shows the bottom of letter page 1 above landscape page 2 — expected scroll, not an export miss.
- Photo: app thumbnail = EXIF-applied portrait. Download keeps Orientation 6. Not a bug.
- Plot Issue PDF: empty viewport + title block on the right, same as the sheet without the Place-floor-plan card.
- Walk Excel/CSV arrived; PDF/PPTX did not.

## Formula injection

| File | `=HYPERLINK` / `=CMD` |
| --- | --- |
| Survey Issues CSV | Apostrophe prefix (`csvCell`) |
| Walk node CSV | Apostrophe prefix |
| Walk Excel | `inlineStr` string, **no** `f` formula. Excel should treat as text. |

## Skipped (nothing new)

Survey #2240 (no photo column / Vera CSV), #2112 (no Excel in Share), #2540 (CSV dates). Walkthu #1000 (Excel has no Location; Floor here is the seeded floor name `L1`). Walkthu #844 overlapping-pins content (this walk never produced a PDF). Plot #923 café encoding (ASCII name this pass; raster looks right).

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p59%` users **0**. `P59ZIG307e` projects **0**. Walks **0**. Storage leftovers **0**. Plot `P59ZIG307eJob` removed. P19 pin id already **0** on Pass 57 (not this wipe).
