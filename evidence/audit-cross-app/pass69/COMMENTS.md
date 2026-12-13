# Pass 69 GitHub return (copy bodies; do not post tokens)

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Survey Print is Ctrl+P on a drawing only: Issues and comments print as a black Letter screenshot, and mixed-size sheets become Letter`

**Body:**

**Severity:** medium

Pass 69, local e2e. Olive Owner. Throwaway **P69ZIG307e**. Survey `ea0896ff0`. Known 6-page letter/A4/tabloid PDF with a **180 pt / 2.50 in** 10' line. Did not use production. Not P13.

**Steps**
1. Open the project Files, Issues (14 rows), and ISS-1 with a long comment and a photo. Browser Save as PDF.
2. Open the drawing. Share or export. Ctrl+P. Wait until `data-browser-print-ready`. Save as PDF.
3. Turn dark pages on (`data-dark-pages=on`). Print again.

**What went wrong**
Projects, Issues and the comment thread have **no Print**. More on Issues is Export CSV. Share or export on the drawing is Export PDF / XFDF / ZIP / PDF tools — **no Print**. Those three hub surfaces print as **one Letter page** of the dark UI (sidebar, New / Import, Send to Plot, Olive Owner). avg RGB ≈ 33, **darkFrac 0.87–0.92**. No project name / date / page X of Y. The long comment is **clipped**; there is no page 2. The Assignee column is clipped. There is no project report.

Ctrl+P on the drawing **does** hide chrome and print white paper. The 10' line measures **2.57 in** (near 1:1). Dark pages invert on screen and print **white**. The custom Print panel (Letter / Tabloid / A4 / Arch D) is compiled **off** (`PRINT_PANEL_ENABLED = false` in `PDFViewer.jsx`). All six sheets come out **Letter**, including the tabloid page. Rotated pages are Letter landscape 11×8.5. Walkthru has Print in its Share menu. Plot’s print is Issue (Arch D). Survey hub has neither.

Not #2219 (annotated export links). This is browser print and the disabled paper-size panel.

**Expected**
A Print on Share or export that uses the existing panel (paper size, markups). Issues / comments / a project report should print as a light, paginated document with a header, not a screenshot of the chrome. Mixed-size sets should keep Tabloid / A4 or say they will be fitted to Letter.

**Recommended fix**
Set `PRINT_PANEL_ENABLED` true on web, or add Print to Share or export that calls `BrowserPrintDocument`. Add `@media print` for the hub that hides the sidebar and paginates the issues table and the comment thread.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass69

![Share or export has no Print](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/31-share-export.png?raw=true)

![Issues list browser print is a black Letter screenshot](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/survey-issues-list-raster.png?raw=true)

![Comment thread clipped, photo thumb, still chrome](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/survey-comment-thread-raster.png?raw=true)

![Drawing Ctrl+P: white Letter, chrome off, 10' line ~2.57 in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/survey-drawing-ctrlp-raster.png?raw=true)

## New issue — Walkthu

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Walkthru browser print keeps the dark Home rail and shrinks a 10' line to 1.92 in`

**Body:**

**Severity:** medium

Pass 69, local e2e. Olive. Throwaway **P69ZIG307e walk**. Walkthu `e3d5943`. Same letter PDF as Survey (180 pt line = **2.50 in** at 1:1). Did not use production.

**Steps**
1. Open the walk. Share menu: Download PDF and Print.
2. Browser Save as PDF of the open walk.

**What went wrong**
Share has **Print** (Survey’s drawing Share does not). Download PDF and Print both stop with *Could not load confirmed imported PDF edits for this PDF.* (same as #1055 — commented there).

Browser print still has `@media print` only for dark-pages/grid, **not** for chrome. The PDF is Letter, **Home** rail and the tab stay, darkFrac **0.62**. The 10' red line measures **1.92 in** on that page (shrunk into the leftover white). The pin on the line **does** print. Survey Ctrl+P of the same file is white Letter, line **2.57 in**, chrome off.

Not #1055 (export fail). This is what Ctrl+P / Save as PDF does when Print cannot build the blob.

**Expected**
The same chrome-free, 1:1 sheet Survey already prints, or Print should succeed and send that PDF to the dialog.

**Recommended fix**
Reuse Survey’s `body > *:not([data-browser-print-document]) { display: none }` for a walk print document, or make Print’s blob path the only print (and fix #1055).

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass69

![Share menu Print next to Download PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/42-walk-share.png?raw=true)

![Browser print still has the Home rail; plan is shrunk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/walk-browser-print-raster.png?raw=true)

## New issue — Plot

**Repo:** IsaiahCalvo/Plot
**Title:** `[Audit-CrossApp] Plot File has no Print; Issue PDF is Arch D, browser print is a Letter screenshot of STENCIL chrome`

**Body:**

**Severity:** medium

Pass 69, local e2e. Throwaway **P69ZIG307ePlot** in **P69ZIG307eJob**. Plot `2671aee1f`. Did **not** click live Plot Sign in. Did not use the production ref. Did not open P12Pass12Job.

**Steps**
1. New Project, Add Sheet B1. Open File. Note Issue in the title bar.
2. Click **Issue** → Issue PDF.
3. Browser Save as PDF of the open sheet. Press Ctrl+P.

**What went wrong**
File is Rename / Save / Add a Sheet / New / Open. **No Print.** The print control is the **Issue** button (tooltip Ctrl+P). Issue PDF is **Arch D 36×24**, white, title block has the job name, **Sheet in Set 1 of 1**, Drawing Size Arch D, Drawing Scale **None**. That is the shop-drawing print.

Browser print of the same sheet is **Letter 8.5×11** with STENCIL, SHEET, Place floor plan, and the Issue button. The Arch D sheet is cropped. Local web Ctrl+P did **not** open Issue (`__printCalls` 0). Survey Ctrl+P hides chrome. Walkthru has a Print row. Plot’s browser print does neither.

Not #923 (café encoding / empty-set download). This is browser print vs Issue paper size.

**Expected**
Ctrl+P and File → Print should open Issue (or print the Arch D pages). Browser Save as PDF of the desk should not be the published print.

**Recommended fix**
Bind Ctrl+P on web to `#print-set`. Hide chrome in `@media print`, or tell people Issue PDF is the print.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass69

![File menu: no Print; Issue is the title-bar button](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/51-plot-file.png?raw=true)

![Issue dialog: every page is Arch D](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/52-plot-issue-dialog.png?raw=true)

![Issue PDF raster, Arch D title block](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/plot-issue-raster.png?raw=true)

![Browser print: Letter chrome, sheet cropped](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass69/shots/plot-browser-print-raster.png?raw=true)

## Comment — Walkthu #1055

Pass 69, local e2e. Olive. Walkthu `e3d5943`. Throwaway **P69ZIG307e walk** with a real floor asset on screen (letter known PDF, pin on the 10' line). Did not use production.

Share → **Download PDF** and **Print** both stay on the menu and show *Could not load confirmed imported PDF edits for this PDF.* `printCalls` stayed **0**. No blob. Same string as this ticket, now on a signed-in walk that already paints the plan. Survey Ctrl+P of the same PDF succeeded (6 Letter pages).

Shot `43-walk-download-fail.png`. Evidence pass69.

## Skipped

- #2219 annotated export links: did not re-run Export PDF….
- #844 / #725 100-Node overlapping print: this walk had **one** pin.
- #923 café encoding: this job name is ASCII. Empty viewport still issued a 5600-byte Arch D file, which is the empty-sheet path working, not a new miss.
- #926 Plot scale: Issue title block **Drawing Scale None** on an unplaced sheet. Expected without Place / calibrate.
- #806 Camera Schedule wrap: no schedule this pass.
- Repeat-only notes with nothing new: skipped.
- Survey drawing Ctrl+P chrome-hide and 1:1 line **worked**. Dark pages printed white. No ticket for that path.
