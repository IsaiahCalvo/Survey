# Pass 65 GitHub return (copy bodies; do not post tokens)

## New issue — Walkthu

**Title:** [Audit-CrossApp] Home search cafe misses Café

**Body:**

**Severity:** medium

Pass 65, local e2e. Throwaway **P65ZIG307e**. Walkthu `e3d5943`. Did not use production. Nine walks for the throwaway owner (Café walk, cafe walk, W-2 / W-10 / W-100, twin names, empty address, address-only `Café Street`). A second throwaway owns **SECRET Café walk** — the owner must not see it.

**Steps**
1. Sign in as the throwaway owner. Home Documents.
2. Search `café`.
3. Search `cafe`.
4. Search `SECRET`.
5. Sort File descending. Reload with `café` still in the box.

**What went wrong**
`café` is **2 of 9** in **929 ms**: **Café walk** and **address only** (the address is Café Street). The count matches the list. `cafe` is **1 of 9**: only **cafe walk**. Café walk and Café Street drop out. `filterHomeWalkthroughs` / the search RPC path use `toLowerCase().includes` with no accent fold (same hole as Survey #2529, different app).

`SECRET` is **0 of 9** and **No documents match** — no leak. File ↓ is natural: **W-100, W-10, W-2**. Reload clears the box; the URL stays `/`.

**Expected**
Typing `cafe` should hit `Café` in the title and the address (or the empty copy should say search is accent-sensitive).

**Recommended fix**
Fold accents (NFD strip) on name, address, and the query in `filterHomeWalkthroughs` and `apps/web/src/lib/walkthrough-read-model/list.ts`. Same fold as Survey `matchesHomeSearch` once that lands.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass65

![café finds Café walk and Café Street, 2 of 9](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/90-walk-home-cafe.png?raw=true)

![cafe finds only the ascii cafe walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/91-walk-home-cafe-ascii.png?raw=true)

## New issue — Plot

**Title:** [Audit-CrossApp] Search Blocks does not filter tiles

**Body:**

**Severity:** medium

Pass 65, local e2e. Plot `2671aee1f` on **main**. Throwaway job **P65ZIG307eJob** (521 unplaced cameras plus blocks **Café Cam**, **CAM-2 Twin**, **CAM-10 Twin**). Did **not** click Sign in. Did **not** open P12Pass12Job.

**Steps**
1. Open Plot on `:5174`. Recent → **P65ZIG307eJob · P65ZIG307ePlot.plt** only.
2. In **Search Blocks**, type `Chair`.
3. Type `café`, then `cafe`, then `CAM-2`.
4. Open Camera Schedule.

**What went wrong**
The field takes the text. The Stencil still shows **all 16 tiles** every time (C, Café Cam, CAM-2 Twin, CAM-10 Twin, Chair, Table, Sofa, …). `data-stencil-search` is focused from the keymap and never read. There is no filter on `input`. Camera Schedule itself listed **521 rows in 958 ms** with tags **C-1-01 … C-1-521** (natural). That list has no search box either; this issue is the **Search Blocks** control that looks live and does nothing.

**Expected**
`Chair` should leave the Chair tile. `cafe` / `café` should leave Café Cam. `CAM-2` should leave CAM-2 Twin, not CAM-10 Twin unless you want substring (then say so). Empty query shows the full Stencil.

**Recommended fix**
On `input` / `search` of `[data-stencil-search]`, hide tiles whose `block.name` does not match (case- and accent-insensitive; token-match the CAM-2 vs CAM-10 case). Re-render the Stencil body from that query.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass65

![Chair in Search Blocks still shows Café Cam, CAM-2, CAM-10, doors](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/112-plot-search-chair.png?raw=true)

![Camera Schedule 521 rows, C-1-01 first](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/116-plot-camera-schedule.png?raw=true)

## Comment — Survey #2529

Pass 65, local e2e. Throwaway **P65ZIG307e**. Survey `ea0896ff0`. Did not use production. **509** live issues (520 seeded, 11 archived). Open Issues **1438 ms**.

New vs Pass 53: ascii **`cafe` was run**. It is still **0 rows** / **No issues match these filters** (**821 ms**). `café` still finds ISS-2 (**847 ms**). Documents: `café` is **1 file** (`café.pdf`); `cafe` is **1 file** (`cafe.pdf`) and does **not** include the accented name.

`ISS-10` is still a substring: **11 rows** in **679 ms**, newest first **ISS-109 … ISS-100**, ISS-10 at the bottom.

Also checked, not new to this issue: Overdue **27 = SQL 27**. Overdue+Started **20 = 20** (AND). Chips 73 / 219 / 217 = 509. Twins 2. ID sort is numeric (ISS-2 before ISS-10). Reload still drops Overdue and the query. `SECRET` from the other throwaway's project is **0** on Issues and Documents (no leak).

![ISS-10 search lists ISS-109 first, 11 rows](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/30-search-iss10.png?raw=true)

![cafe misses café on Issues](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/32-search-cafe-ascii.png?raw=true)

![cafe finds cafe.pdf and not café.pdf](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/71-docs-cafe-ascii.png?raw=true)

## Comment — Walkthu #850

Pass 65, local e2e. Throwaway walk **P65ZIG307e Café walk**, **220** pins including title **Café pin**. Walkthu `e3d5943`. Did not use production.

Search `Café pin`: **No results found** (**1317 ms**). Annotations: **No annotations yet. Marks you draw show up here.** Same gap as the original 100-pin walk, now with an accented Node title and 220 pins on the sheet. Home search for a pin title was not the Home check this pass (Home was walk titles only; see the new café-vs-cafe issue).

![Search Café pin, No results found, pins on the plan](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass65/shots/101-walk-search-pin.png?raw=true)

## Comment — Walkthu #840

Skip as repeat-only. Nine walks; Home `café` / `cafe` returned in **929 ms**. Did not re-measure the 100-RPC scan on a 200-walk library.
