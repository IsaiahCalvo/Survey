# Pass 44 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P44ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 43.

---

## New issue — Plot

**Title:** [Audit-CrossApp] Issue PDF turns café into caf?, and with no sheets the button still runs with no file

**Labels:** audit

**Body:**

**Severity:** medium

Pass 44, local e2e. Plot `2671aee1f` on :5174. Did not click Sign in. Did not open the production ref. Throwaway **P44ZIG307e café plot**. Not P13.

**Steps**
1. New Project, name `P44ZIG307e café plot`. Desk still says **No Sheets yet**.
2. Click **Issue**. Dialog: **This Project has no Sheets to Issue.** Click **Issue PDF**.
3. Click the empty-desk **Add Sheet** (B1). Issue again: **This Issue is 1 Arch D Sheet.** Save the PDF. Open it.

**What went wrong**
With **0 sheets**, **Issue PDF** stays enabled. No download (waited **90 s**). After B1 exists, Issue PDF is **5 606 B** in **202 ms**, 1 Arch D page, drawing number B1. Extracted title is **`P44ZIG307e caf? plot`**. The é became `?`. The Eastern DataComm phone line also has a `?` where the UI uses a separator. The download *filename* still has café. Schedule Export .xlsx was not on the 0-row Camera/Door/Patching list.

**Expected**
Issue PDF disabled (or an error you can read) when there are no sheets. Accented project names stay café on the title block.

**Recommended fix**
Disable `[data-print-confirm]` when `issuedSheets.length === 0`. Encode the title-block string as WinAnsi-safe with a real fallback, or embed a Unicode face for the sheet name (the Issue path already loads fontkit for CJK).

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)

![0 sheets, Issue PDF still enabled](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/b52-issue.png?raw=true)

![1 sheet Issue dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/d31-issue.png?raw=true)

---

## Comment — Survey #2219 (annotated PDF still drops links; café markup not in the file)

**Body:**

Pass 44, local e2e. Olive Owner / Vera Viewer. Survey `ea0896ff0`. Did not use production. Throwaway **P44ZIG307e café sheet.pdf** (the clickable-link fixture, 1 page, 11 source annots).

Olive annotated PDF **17 104–17 105 B** in **287 ms**. Vera the same file in **438 ms** (viewer **can** Export PDF). Flattened **29 734 B** in **440 ms**. Opened both: **1 page**, `/Link` **0**, `/Annot` **0**. Café / 🔧 / `P44ZIG307e` **not** in the PDF bytes. Flattened pypdfAnnots **0** (source fields gone). Page text is still the fixture (“Interactive PDF test… https://claude.com”). PowerPoint **293 693 B** / **623 ms** / 1 slide: café in the **title**, slide image is the fixture page raster (source cloud/arrow), not the Survey café text box.

Share or export still has XFDF and review ZIP. XFDF waited **45 s** with no file (empty toast) even though Export PDF said **Pages with marks 1**. ZIP **90 s**, no file.

![Export PDF dialog, pages with marks 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/22-export-pdf-dialog.png?raw=true)

![Flattened PPTX page has fixture art, not café](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/pptx-page.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)

---

## Comment — Survey #2240 (Report is still not on the PDF; the issue report is a CSV)

**Body:**

Pass 44, local e2e. Olive Owner / Vera Viewer. Survey `ea0896ff0`. Did not use production. Throwaway **P44ZIG307e**.

On the open drawing, **Report** button count **0**. Share or export is Export PDF… / XFDF / ZIP / PDF tools — not a punch/photo PDF. The issue report that *does* exist is Issues **Export CSV** (**503 B**, **504 ms**, 2 rows, UTF-8 BOM). café and 🔧 survive. Most recent comment `comment café 🔧`. Created at **UTC minutes** (`2026-12-13T06:58`); filename local `2026-12-13 06-58`; due dates date-only. **No photo column**; AssetLinks empty even with a linked photo. Vera’s issue menu is only **Show archived issues (0)** — viewer **cannot** export that CSV. Vera **can** Documents **Export list**.

![Olive Issues, Export CSV in the list menu](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/d12-issues.png?raw=true)

![Vera viewer: no Export CSV](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/d20-vera-issues.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)

---

## Comment — Survey #2112 (Share or export still has no Excel; PPTX is there)

**Body:**

Pass 44, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production.

Share or export on the throwaway drawing: Projects, Templates, **Export PDF…**, **Export annotations (XFDF)**, **Export review package (ZIP)**, PDF tools…. No Excel / CSV in that menu. PowerPoint from the Export PDF dialog **did** download (**293 693 B**, **623 ms**, 1 slide). Documents **Export list** is a CSV of the **whole library** (5 rows this pass), not Excel.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #844 (Download PDF still no file; this pass Asset URL unavailable, 120 s)

**Body:**

Pass 44, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production. Throwaway walk **P44ZIG307e café walk** (2 Camera nodes, one photo count). Did not open Plot Sign in (production ref).

The plan chrome shows **Asset URL unavailable.** Share menu has Download PDF / PowerPoint / Excel / node list. **Download PDF** waited **120 s** with no file. **Download PowerPoint** the same. **Download Excel** (**2 938 B**, **579 ms**) and **node list CSV** (**285 B**, **212 ms**) did arrive. UI **New / Import** of the clickable-link fixture said **Could not prepare this upload.**

![Walk viewer, Asset URL unavailable](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass44/shots/c40-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1000 (Excel Floor is still the plan name; CSV Location column is empty)

**Body:**

Pass 44, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production. Throwaway **P44ZIG307e café walk**. Nodes titled `P44ZIG307e café node` and `P44ZIG307e 🔧 hatch`, SQL Location `Lobby café` / `Exam 🔧`, floor name `L1 café`.

Excel (**2 938 B**, **579 ms**): columns Floor, Pin/Node #, Title, Category/Device Type, Notes, Transcript excerpt, Status, Updated. **No Location.** Floor cells are **`L1 café`** (the plan name). Titles keep café and 🔧. Updated is UTC `2026-12-13T06:49:26.627931+00:00`. No photo blob in the xlsx.

CSV (**285 B**, **212 ms**, BOM): header **has** Location, Floor, Plan. Location cells **empty**. Floor empty. Plan = walk name. Photos count **1** / **0**. café and 🔧 in the Node column.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass44 (`MEASUREMENTS.md`)
