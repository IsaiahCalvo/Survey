# Pass 53 — big real-world jobs (scale + 10 min heap)

Local e2e only. Olive Owner, Eddie Editor, Vera Viewer (Vault testers). Throwaway **P53ZIG307e job** seeded with SQL/REST on Kong `:54421` only: **500 issues**, **300 photos** (1×1 PNG bytes on recapture), **60-sheet PDF** (35 471 B), **200 Walkthu nodes**, **50 members** (owner + Eddie + Vera + 47 `e2e-p53-mNN@example.test` throwaways). Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Did not write production. Harness patches were not applied. Protected projects untouched (E2E Sample, P13 Eddie still editor, P19 pin). Throwaway project / extra users / walk **0** at the end. Did not post tokens or invite links.

First seed project `df4252c9-8159-4e8a-9cb6-1c3c2f040767` (timings, 10 min heap). Recapture project `a43bb5a0-fe07-41cb-9649-95ec913ace1a` (CSV, Send to Walkthru, Walkthu Open, Photos with bytes). Both wiped.

JWT 3600. Playwright Chromium `channel: chrome`, 1440×900.

## Seed (SQL/REST, local only)

| Row | Count |
| --- | ---: |
| issues | 500 |
| photos | 300 |
| photo links | 300 |
| members (chip) | 50 |
| PDF pages | 60 |
| walk nodes | 200 |
| extra auth users | 47 |

Walk nodes used `node_type_id NULL` (Olive does not own the Camera type; `apply_node_suite_fields` raises otherwise). No floor drawing attached.

## Timings

| Event | ms | Over 2 s |
| --- | ---: | --- |
| Olive Survey sign-in | 285 | |
| Hub ready (Vite DEV, 772 requests mostly modules) | 2439 | yes |
| Issues list 500 rows | 895 | |
| Scroll issues | 1644 | |
| Open ISS-1 | 490 | |
| Open ISS-500 | 604 | |
| Search `ISS-10` (11 rows) | 1102 | |
| Search `café` (1 row, ISS-12) | 620 | |
| Filter Assigned to me (Olive unassigned → 0) | 703 | |
| Photos tab, first seed, empty tiles | 2845 | yes |
| Photos tab, recapture, 300 signed thumbs | 2406 | yes |
| Activity tab | 1862 | |
| Manage team dialog open | 116 | |
| Open 60-sheet.pdf sheet 01 | 1244 | |
| Sheet 01 → 02 | 1287 | |
| Export CSV (Issues list options) | **1065** | |
| Send to Walkthru (hub, toast still Preparing) | 2697 | yes |
| Send to Plot (hub, no dialog in 2627 ms) | 2627 | yes |
| Walkthu Open 200-pin walk | 6106 | yes |
| Jump to sheet 60 | missed (stayed on sheet 01) | |

CSV file: `P53ZIG307e job - Issues Register - 2026-12-13 09-00.csv`.

## Long tasks / LoAF (jank over 100 ms)

| When | longtask ms | LoAF duration / blocking |
| --- | ---: | --- |
| First Issues load | **489** | 562 / 509 |
| Open ISS-1 | 256 | 270 / 213 |
| Search `ISS-10` | **299** | 329 / 266 |
| Photos (empty tiles) | 96 | 128 / 32 |
| Open 60-sheet.pdf | 147 | 151 / 100 |
| Scroll 500 rows | none recorded | |

## Heap (CDP usedJSHeapSize, MB)

| Label | used | total |
| --- | ---: | ---: |
| after first load | 146 | 149 |
| ten-min start (after GC) | 109 | 110 |
| lap 1 | 146 | 147 |
| t+2 min | 147 | 148 |
| t+5 min | 147 | 148 |
| t+10 min | 146 | 147 |

**No growth** over 10 minutes of tab switching on this signed-in desktop job (18 laps, 600 499 ms). Last frame is still the 60-sheet PDF sheet 01 (`80-after-10min.png`), not the hub.

## Network

Whole session (first harness, including 10 min): **3875** requests (Vite `other` dominates). REST **156**, storage **15**, functions **2**.

| REST table | count | note |
| --- | ---: | --- |
| rpc | 42 | 10 min loop |
| document_collaborators | 32 | presence/poll, not a one-click burst |
| document_presence | 17 | same |
| documents | 13 | |
| project_collaborators | 8 | `select=*` no limit |
| project_items | 2 | **one GET** for 500 rows (`limit=5000`) |
| project_photos | 3 | `limit=5000` |
| project_photo_links | 3 | `limit=20000` |
| project_item_events | 4 | open ISS-1 fired this **twice** |

Photos tab (first seed): 1 photos GET + 1 links GET (`limit=20000`) + 1 items GET + **3** `POST /storage/v1/object/sign/project-photos` (chunks of 100). Recapture: **300** `<img>` elements, **300 of 300**.

Open ISS-1: comments `limit=500` + two identical `project_item_events` GETs.

PDF open also posted analytics to a production ref (aborted on recapture). Wrote `'production ref'`, did not open it.

## Unbounded / no paging

- Issues: `project_items` `.limit(5000)`, UI `visible.map` every row. 500 `<div role=listitem>` still in the DOM after scroll.
- Photos: `.limit(5000)` / links `.limit(20000)`, no tile virtualize (300 imgs).
- Collaborators: `select('*')` no limit (50 members, one request — fine at 50).
- Walkthu nodes: details select has no page size (200 nodes this pass).
- Activity: **is** paged (`ACTIVITY_PAGE = 50`). First page is create events ISS-500…; not an unbounded dump.

N+1: not a per-row REST burst on Issues (1 GET). Photos signing is batched ×100. Duplicate `project_item_events` on issue open. `document_collaborators` ×32 is 10 min polling.

## Caption check (dropped)

- `00-olive-hub.png` = empty Documents load. Dropped.
- `53-pdf-page60.png` = still sheet **01**. Dropped.
- `62-send-plot.png` = Issues list, no Plot dialog. Dropped. Timing kept.
- First `40-photos-300.png` was overwritten with sheet 01 (same hash as `80`). Recaptured with 300 red thumbs.

## Cleanup

leftover P53 projects **0**, leftover `e2e-p53-m%` users **0**, leftover walks **0**. P13 Eddie **editor**. E2E Sample present, not archived. P19 pin title unchanged. Olive still `e2e-owner@example.com`.
