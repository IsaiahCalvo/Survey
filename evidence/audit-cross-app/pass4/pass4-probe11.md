# Pass 4 probe 11 — Survey From a job file timing

Local e2e 2026-12-07 08:36 UTC. Olive Owner. Survey-first session. No Add job (preview only). No production.

Pass 3 probe 4 recorded **8,150 ms** and **8,141 ms** to preview. That wait was the probe, not the product: `waitForEvent("filechooser", { timeout: 8000 })` on **From a job file**. That button opens `WalkthruHandoffDialog` (`setJobTargetProject`). The OS picker is **Pick a file** inside the dialog (`data-job-file-pick` / `data-job-file-input`).

## Measured

| Step | Time |
| --- | --- |
| Dialog **Add a job file** after From a job file | 85 ms |
| First preview, 2,173 B Walkthru kvjob (1 device) | 98 ms |
| Second preview, same file | 50 ms |
| 27,204 B Walkthru kvjob (55 devices) | 59 ms |
| 698,727 B Plot kvjob (8 drawings, 1 device) | 44 ms |
| Node `openJobFile` same files | 22 / 6 / 14 ms |
| Node `jobToWalk` | 0–1 ms |

Vite module hits on first pick: `WalkthruHandoffDialog.jsx` 179 ms, `jobPackage.js` 41 ms, `jszip.js` 11 ms, shared `jobPackage.js` 11 ms.

## Line on the product path

`src/Dashboard.jsx` `openJobFile` (dynamic `import('./suite/jobPackage.js')`, then `open` + `jobToWalk`). Zip parse is `JSZip.loadAsync` in `supabase/functions/_shared/suite/jobPackage.js`. That path is tens of milliseconds. Did not file a timing issue.

## Still true (not timing)

55-device Walkthru preview: **From Walkthru · 1 drawing · 55 devices**. Template E2E Doors / Installation: **Cameras** is **Not in this Module**. Same skip as #2189 / #2109. Did not click Add job.

## Slowest real cross-app step this watch (for comparison)

Plot sign-in ~5.4 s (probe 7). Local `suite-transfer` is 10 s then 503 BOOT_ERROR (#2172, local, not reopened).
