# Pass 53 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers / E2E Sample / P13 / P19 left intact. Throwaway **P53ZIG307e job** (500 issues, 300 photos, 60-sheet PDF, 200 walk nodes, 50 members) removed. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links.

Skip comments that would only say “not retested.” Skipped #2498 (title path not re-run). Skipped #2154 (Flattened PDF export; this pass exported Issues CSV in 1065 ms). Skipped #2480 (New / Import N+1; only 4 projects here). Skipped #2230 (60-sheet first page was 1244 ms on a warm Vite tab). Skipped Plot #897 (landing listed P12Pass12Job and was **not opened**).

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] A 500-issue / 300-photo job renders every row and tile; Photos takes 2.4 s`

**Body:**

Pass 53, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P53ZIG307e job**: 500 issues, 300 photos, 60-sheet PDF, 200 walk pins, 50 members.

**Steps**
1. Open the throwaway → Issues. Time first paint, count DOM rows, record long tasks. Scroll the list.
2. Open Photos. Count tiles and `createSignedUrls` calls.
3. Open ISS-1 and ISS-500. Search `ISS-10`. Export CSV. Send to Walkthru from the hub.
4. Leave the 60-sheet PDF open and switch tabs for 10 minutes. Heap snapshots.

**What went wrong**
Issues loads with **one** REST GET (`project_items` `limit=5000`) in **895 ms**, then paints **all 500 rows** (`visible.map` in `ProjectItemsPanel.jsx`). First-load long task **489 ms** (LoAF 562 ms, blocking 509 ms). After a 1644 ms scroll, all 500 `role=listitem` nodes are still in the DOM.

Photos is over 2 s even with tiny PNGs: **2406 ms** to **300 of 300** (300 `<img>`). First seed without bytes was **2845 ms** of empty tiles — signing still ran. Network: photos `limit=5000`, links `limit=20000`, **3** `POST /storage/v1/object/sign/project-photos` (chunks of 100). No tile window.

Send to Walkthru from the hub stayed on **Preparing the project for Walkthru…** at **2697 ms**. CSV of 500 issues did finish in **1065 ms** (`P53ZIG307e job - Issues Register - 2026-12-13 09-00.csv`).

Heap after load **146 MB**. After GC **109 MB**, then lap 1 **146 MB**, t+10 min **146 MB**. No leak on this signed-in desktop loop (no ink). Hub-ready **2439 ms** was Vite modules (772 requests); ignore for product.

Activity **is** paged (`ACTIVITY_PAGE = 50`). Collaborators `select=*` has no limit but 50 members were one request.

**Expected**
A real job this size should page or virtualize Issues and Photos. Photos should be under 2 s and should not sign 300 thumbs the list will not show. Send should finish or show progress past “Preparing…”.

**Recommended fix**
Window Issues (`visible.map` → a viewport slice). Page Photos (and stop `limit=20000` links on first paint; sign only on-screen thumbs). Keep the batched signer. Do not raise the 5000-item cap without a window.

**Severity**
high for a field job of this size. First paint hitch and a 2.4 s Photos tab.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass53 (`MEASUREMENTS.md`)

![500 issue rows, chip 50 members](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/10-issues-500.png?raw=true)

![Scrolled list still around ISS-328, no window](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/11-issues-scrolled.png?raw=true)

![Photos 300 of 300, every tile mounted](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/40-photos-300.png?raw=true)

![Send to Walkthru still Preparing at 2.7 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/61-send-walkthu.png?raw=true)

---

## Comment — Survey #2529

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2529

**Body:**

Pass 53, local e2e. Olive. Survey `ea0896ff0`. 500 live issues on throwaway **P53ZIG307e job** (not the Pass 43 489). Did not use production.

New: `ISS-10` is still a substring. **11 rows** in **1102 ms**, newest first **ISS-109 … ISS-100**, ISS-10 at the bottom. Client filter long task **299 ms** (LoAF 329 / blocking 266). Exact code search is still missing, and at 500 rows it hitches.

`café` (with the accent) still finds **ISS-12** in **620 ms**. Ascii `cafe` was not re-run.

![ISS-10 search lists ISS-109 first, 11 rows](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/30-search-iss-10.png?raw=true)

![café finds ISS-12](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/31-search-cafe.png?raw=true)

---

## Comment — Survey #2453

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2453

**Body:**

Pass 53, local e2e. Olive signed in on desktop (1440×900), not `/mobile` guest ink. Survey `ea0896ff0`. Throwaway **P53ZIG307e job** (500 issues, 60-sheet PDF). Did not use production.

New: **10 minutes of normal use did not grow the JS heap.** After first load **146 MB**, after GC **109 MB**, lap 1 **146 MB**, t+2 **147**, t+5 **147**, t+10 **146**. 18 laps of Issues / Files / the open PDF. Last frame is still sheet 01 of the 60-sheet PDF.

This is the opposite of the phone-draw climb (+74 MB). No new ink this pass. The leak in #2453 still looks tied to strokes, not to holding a 500-issue project.

![60-sheet PDF sheet 01 still open after 10 min](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/80-after-10min.png?raw=true)

---

## Comment — Walkthu #767

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/767

**Body:**

Pass 53, local e2e. Olive. Walkthu `e3d5943`, Survey `ea0896ff0`. 200 nodes on throwaway **P53ZIG307e walk** (SQL, `node_type_id` null, no floor drawing). Did not use production. Did not click Survey **Open walk** (that URL is a production ref).

New runtime, not just the source count: Walkthu home listed the walk; **Open** reached the viewer in **6106 ms** (over 2 s). Chrome says **Up to date / Start / 100%**. The canvas is empty — there is no floor asset, so the 200 pins are not painted. Survey Files already showed **1 drawing · 200 nodes · 200 Default nodes** and a 50-person team rail.

So a 200-node walk **does** open locally, slowly, and the pin layer has nothing to mount without a plan. Still no windowing proof on a drawn floor. Details still load every node (no page size).

![Survey Files: 60-sheet PDF, 200 nodes, team rail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/50-files-60sheet.png?raw=true)

![Walkthu Open, 6.1 s, empty viewer](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass53/shots/71-walk-200pins.png?raw=true)
