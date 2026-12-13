# Pass 43 — search, filters and sorting at scale

Local e2e only. Olive Owner / Eddie Editor (Vault testers). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not open live Plot Sign in or the production ref. Throwaway **P43ZIG307e**. Harness patches were not applied to product trees.

## Seed

SQL insert of 500 issues **279 ms**. Live (unarchived) **489**. Tasks **20**. Documents **50** (two named `P43ZIG307e same.pdf`). Odd names: `café`, `🔧 hatch`, leading space + `leading`, two `twin`, 200-char `long-xxx…`. Archived ISS-490–ISS-500.

## Load / counts vs SQL

| Check | UI | SQL | Match |
| --- | --- | --- | --- |
| Open project | **719 ms** | — | — |
| Issue rows in DOM | **489** in **24 ms** wait | 489 live | yes |
| Unstarted / Started / Done chips | 70 / 210 / 209 | 70 / 210 / 209 | yes |
| Overdue chip | 26 rows **423 ms** | 26 (due & not done) | yes |
| Overdue + Started | 19 | 19 | yes |
| Created by me | 420 | 420 | yes |
| twin titles | 2 | 2 | yes |
| same.pdf | 2 files | 2 | yes |
| Default ID sort | ISS-489 … ISS-1 (numeric desc) | — | yes |
| ID asc | ISS-1, ISS-2, … ISS-10, ISS-11 | ISS-2 index 1, ISS-10 index 9 | numeric yes |
| Archived ISS-490 / ISS-500 | hidden | archived_at set | yes |

Chip counts and filter combos matched SQL. Empty query `zzz-no-match-p43` → **No issues match these filters**. Documents miss → **No documents match your search**.

## Search timings (client filter on the 489-row list unless noted)

| Query | Surface | Result | ms |
| --- | --- | --- | --- |
| `ISS-10` | Issues | **11 rows** (ISS-109…ISS-100, then ISS-10). Substring, not an ID token. | **96** |
| `café` | Issues | 1 row ISS-2 | **308** |
| `cafe` | Issues | **0**. Empty state. No accent fold. | instant empty (probe waited 8 s for `café`) |
| `🔧` | Issues | 1 row ISS-10 | **456** |
| `leading` | Issues | 1 row ISS-11 (leading space in title) | **232** |
| `twin` | Issues | 2 rows ISS-12 and ISS-13 | **250** |
| `long-xxx` | Issues | 1 row ISS-14 | **529** |
| `zzz-no-match-p43` | Issues | empty | **626** |
| `P43ZIG307e café` | Documents | 1 file `café.pdf` | **710** |
| `cafe` | Documents | **0 files** | **1132** |
| `P43ZIG307e same` | Documents | **2 files** same name | **1295** |
| `ISS-10` | Documents | **0 files** | **869** |
| `🔧` | Documents | 1 file | **1090** |
| `ISS-10` | Projects / Ctrl+K | **No projects match your search** | **521** |
| `P43ZIG307e proj` | Projects | 1 project | ~400 |
| `café` | Projects | no project (name has no café) | ~400 |
| `P43ZIG307e café.pdf` | Walkthu Documents | **No documents match** | **746** |
| `ISS-10` | Walkthu Documents | **No documents match** | **716** |
| `café` | Walkthu Documents | 1 walk `P43ZIG307e café walk` | **732** |
| `P43ZIG307e proj` | Walkthu Documents | miss (project name) | **717** |
| Plot local home | — | **no Search field**, no Sign in. Recent `P12Pass12Job` only. | — |

ID sort toggle **593 ms**. Summary asc put the leading-space title first (space < letters); innerText trims the space so ISS-11 looks like `P43ZIG307e leading`. Due sort listed dated rows (Dec 10) first.

## Persist

Overdue pressed + query `ISS-` (**26** rows) → reload → Overdue **false**, query **empty**, **489** rows. Filters are React state only. Walkthu and Plot do not inherit Survey chips. Walkthu Projects has its own Search projects box (3 fields counted; project name listed).

## Protected / cleanup

P13 Eddie **editor**. E2E Sample Project named. P19 pin **P19 Camera pin**. Throwaway projects/items/docs/walks **0** after cleanup. Did not delete `P12Pass12Job`.
