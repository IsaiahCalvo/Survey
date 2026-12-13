# Pass 65 — search, filter and sort correctness

Local e2e only. Throwaway **`e2e-p65-owner@example.test`** and **`e2e-p65-other@example.test`**. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present, P19 pin intact. Throwaways wiped (`e2e-p65%` auth **0**, `P65ZIG307e` projects **0**, Plot jobs only **P12Pass12Job**). Did not post tokens or invite links.

**How:** Vite dev **5173 / 3000 / 5174**. Playwright Chromium `channel: chrome`. Seed: 520 issues (509 live), 24 documents, 9 owner walks + 1 secret walk, 220 nodes, Plot throwaway job with 521 unplaced devices + Café Cam / CAM-2 Twin / CAM-10 Twin blocks. Second throwaway owns **SECRET Café** (issues + walk + pdf) that the owner must not see.

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

## Survey Issues (509 live, open **1438 ms**)

Chips Unstarted **73** / Started **219** / Done **217** = **509** = SQL live. Overdue **27 = SQL 27**. Overdue+Started **20 = 20** (AND). Twins **2**. Empty title sorts first as **No summary**. ID sort ISS-1…ISS-12 is numeric (**ISS-2 before ISS-10**).

| Query | Rows | ms | Note |
| --- | ---: | ---: | --- |
| `ISS-10` | **11** | 679 | ISS-109…ISS-100 then ISS-10. Same as #2529 |
| `café` | **1** | 847 | ISS-2 |
| `cafe` | **0** | 821 | empty. Pass 53 did not re-run ascii |
| `twin` | **2** | 760 | ISS-13 and ISS-12 |
| `SECRET` | **0** | 938 | no leak of the other user's issue |
| `zzz-no-match-p65` | **0** | 899 | empty state |

Reload dropped Overdue (`true` → `false`) and `ISS-`. URL stayed `/`. Already in #2529.

## Survey Documents

`café` → **1 file** `P65ZIG307e café.pdf`. `cafe` → **1 file** `P65ZIG307e cafe.pdf` and **not** the accented name. `SECRET` → **0 files**, **No documents match your search**. `ISS-` → ISS-2, ISS-10, ISS-100 (3 files). File sort on that slice stayed ISS-2 / ISS-10 / ISS-100 (numeric).

## Walkthru Home (9 documents)

`café` (**929 ms**): **2 of 9** — Café walk + address-only (address `Café Street`). Count matches the list. No SECRET. `cafe` (**929 ms**): **1 of 9** — ascii `cafe walk` only; Café walk and Café Street gone. `SECRET`: **0 of 9**, **No documents match.** File ↓ natural: **W-100, W-10, W-2**. Reload cleared `café`; URL stayed `/`.

## Walkthru viewer (220 pins)

Search `Café pin`: **No results found** (**1317 ms**). PDF `café` / `cafe` / `ISS-10` also empty (Search is PDF text; active floor is the raster). Annotations: **No annotations yet.** Same as #850, now at 220 pins with an accented title.

## Plot (did not click Sign in; opened only `P65ZIG307eJob`)

Landing listed P12 and P65. Opened P65 only. **Search Blocks** with `Chair`, `café`, `cafe`, `CAM-2`: still **16 tiles** every time (C, Café Cam, CAM-2 Twin, CAM-10 Twin, Chair, Sofa, …). Input has no filter. Camera Schedule **521 rows in 958 ms**, tags **C-1-01 … C-1-521** (natural). No schedule search box. Did not open P12.

## Attest (after wipe)

```
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed|pro|active
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
P19 Camera pin
e2e-p65% users=0  P65ZIG307e projects=0
Plot-jobs: P12Pass12Job only
```
