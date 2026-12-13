# Pass 43 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P43ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 42.

---

## New issue — Survey

**Title:** [Audit-CrossApp] Searching ISS-10 also lists ISS-109, and cafe does not find café

**Labels:** audit

**Body:**

**Severity:** medium

Pass 43, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P43ZIG307e**. Not P13. Seed: 500 issues (489 live), 50 documents, odd names (café, emoji, leading space, twin titles, 200-char summary).

**Steps**
1. Open the throwaway → Issues (489 rows, **719 ms** to open, chips Unstarted 70 / Started 210 / Done 209 = SQL).
2. Search `ISS-10`.
3. Search `café`, then `cafe`.
4. Documents: search `P43ZIG307e café`, then `cafe`.

**What went wrong**
`ISS-10` is a substring match on the code. The list is **11 rows**, newest first: **ISS-109 … ISS-100**, then ISS-10 at the bottom. ISS-2 vs ISS-10 **is** numeric when you sort the ID column (ISS-1, ISS-2, … ISS-10). The search box does not use that token.

`café` finds ISS-2 in **308 ms**. `cafe` finds **0** and shows **No issues match these filters**. Documents is the same: `P43ZIG307e café.pdf` is **1 file** (**710 ms**); `cafe` is **0 files**. `filterItems` / `matchesHomeSearch` use `toLowerCase().includes` with no accent fold.

Emoji `🔧`, leading-space `leading`, two `twin` rows, and the 200-char title all matched. Empty `zzz-no-match-p43` is the right empty state. Overdue **26 = SQL 26**. Overdue+Started **19 = 19**. Created by me **420 = 420**. Reload drops Overdue and the query (React state only).

**Expected**
An exact issue code (`ISS-10`) should rank or filter that ID, not every code that contains the digits. Typing `cafe` should hit `café` (or the empty copy should say search is accent-sensitive).

**Recommended fix**
In `filterItems`, match `itemCode` as a token (equals / starts-with after the prefix), not `includes`. Fold accents (NFD strip) on title + query, and do the same in `matchesHomeSearch`.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass43 (`MEASUREMENTS.md`)

![ISS-10 search lists ISS-109 first](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/30-search-iss10.png?raw=true)

![cafe misses café on Issues](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/32-search-cafe-ascii.png?raw=true)

![cafe misses café.pdf on Documents](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/71-docs-cafe-ascii.png?raw=true)

---

## Comment — Survey #2472 (Documents search is still filename/tags only; cafe does not fold café)

**Body:**

Pass 43, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P43ZIG307e**, 50 documents.

Documents search `ISS-10` → **No documents match your search** (**869 ms**, 0 files). The project has ISS-10. Filename `P43ZIG307e café` hits **1 file** in **710 ms**. ASCII `cafe` hits **0**. Two rows named `P43ZIG307e same.pdf` both list (**1295 ms**, SQL 2). Emoji filename `🔧` hits 1 file.

Same hole as this ticket: Documents does not search issue codes or project names. Accent fold is extra: `matchesHomeSearch` is `toLowerCase().includes` only.

![Documents ISS-10 empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/73-docs-iss10-miss.png?raw=true)

![café.pdf hits](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/70-docs-cafe.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass43 (`MEASUREMENTS.md`)

---

## Comment — Survey #2499 (Ctrl+K still project names only; Walkthu Documents still misses the Survey PDF)

**Body:**

Pass 43, local e2e. Olive Owner / Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P43ZIG307e**. Did not open Plot Sign in (production ref).

Survey Projects / Ctrl+K `ISS-10` → **No projects match your search** (**521 ms**). `P43ZIG307e proj` hits 1. `café` on Projects is empty (the project name has no café).

Walkthu Documents `P43ZIG307e café.pdf` → **No documents match** (**746 ms**). `ISS-10` empty (**716 ms**). `café` hits the walk **P43ZIG307e café walk** (**732 ms**), not the Survey PDF. Project name on Walkthu Documents also misses; Walkthu Projects lists `P43ZIG307e proj`.

Each search box still only sees its own table.

![Survey Projects ISS-10 empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/80-ctrlk-iss10.png?raw=true)

![Walkthu café finds the walk, not the PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/92-walk-search-cafe.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass43 (`MEASUREMENTS.md`)

---

## Comment — Survey #2244 (Plot still has no search; Walkthu still cannot find a Survey issue or PDF)

**Body:**

Pass 43, local e2e. Plot `2671aee1f` on :5174. Did not click Sign in. Did not open the production ref. Recent remains `P12Pass12Job` only. **No Search field** (`getByPlaceholder(/search/i)` count **0**).

Walkthu Documents `ISS-10` → **No documents match** (**716 ms**). `P43ZIG307e café.pdf` empty (**746 ms**). Eddie can see the throwaway on Walkthu Projects by name, not by issue code.

Same as this ticket: you cannot find a Survey file or issue from Plot or Walkthu search.

![Plot local home, no search](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/10-plot-no-search.png?raw=true)

![Walkthu ISS-10 empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/91-walk-search-iss10.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass43 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #840 (Home search still walks name/address; this pass 1 walk, ~720 ms)

**Body:**

Pass 43, local e2e. Eddie Editor. Walkthu `e3d5943`. Did not use production. One throwaway walk **P43ZIG307e café walk**.

Walkthu Documents search is still name (and address) on walks, not Survey PDFs or issue codes. UI timings on this 1-walk library: `café` **732 ms** (hit), `ISS-10` **716 ms** (empty), `P43ZIG307e café.pdf` **746 ms** (empty). This pass did not count RPC round trips. The product path is still the scan in `list.ts` (up to 100 batches) with no `q` in the RPC — same as this ticket. A 500-issue Survey seed does not change Walkthu Home; it only adds one walk row.

![Walkthu ISS-10 empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass43/shots/91-walk-search-iss10.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass43 (`MEASUREMENTS.md`)
