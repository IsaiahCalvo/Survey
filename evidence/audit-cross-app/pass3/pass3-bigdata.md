# Pass 3 probe 4 — 50+ item walk through kvjob

2026-12-07 ~08:01 UTC. Official local e2e. Olive Owner. No production. No new accounts.

Local stack data: 54 extra Cameras nodes (BIG-01..BIG-54) plus photos on E2E Sample Walk, same category/floor as CAM-1. Service-role JWT `iss: supabase-demo`.

## Times and sizes

| step | time | size / count |
| --- | --- | --- |
| Walkthru `GET /api/walkthroughs/:id/kvjob` | 511 ms (browser) / 613 ms wall | 27,204 B, 58 files |
| Walkthru package | | 1 page, 55 items, 55 photos |
| `x-kvjob-nodes-left-out` | | 2 (uncategorized Node 2 and Node 3) |
| Plot `job import-kvjob` `--block Cameras=Verkada CD43` | 1,198 ms | 55 devices placed, 12 sheets |
| Plot `job export-kvjob` | 1,737 ms | 1,595,983 B, 69 files |
| Plot package | | 12 pages, 55 items, 55 photos |
| Survey From a job file, Walkthru kvjob | 8,150 ms **as recorded** (see correction) | From Walkthru · 1 drawing · 55 devices |
| Survey From a job file, Plot kvjob | 8,141 ms **as recorded** (see correction) | From Plot · 12 drawings · 55 devices |
| Kong `POST /functions/v1/suite-transfer` | 10,143 ms | HTTP 503 `BOOT_ERROR` Worker failed to boot |

**Correction (pass 4 probe 11, 08:36 UTC):** those ~8 s waits were this probe's `waitForEvent("filechooser", { timeout: 8000 })`. **From a job file** opens the dialog; it does not open the OS picker. Re-timed: dialog 85 ms; preview 44–98 ms (`JSZip.loadAsync`). See `evidence/audit-cross-app/pass4/pass4-probe11.md`.

## What held

Categorized pins and tiny JPEGs survive Walkthru → `.kvjob` → Plot import → Plot export. 55 = 55 = 55.

## What did not

- Uncategorized pins still omitted (#2189).
- E2E Doors has no Cameras, so Survey counts 55 and does not add markers (#2109 / #2189).
- Plot export is a full job sheet set (cover, legend, floor, camera schedules), so Survey sees 12 drawings for a one-page walk.
- suite-transfer is still the local Edge worker boot failure. Not reopened (#2172).
