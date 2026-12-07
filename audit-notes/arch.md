# Architecture audit notes

Auditor pass. Notes only. No product code. No PR.

Branch: `audit/arch`
Evidence: `qa-evidence` → [pass 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/MEASUREMENTS.md), [pass 2](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass2/MEASUREMENTS.md), [pass 3](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass3/MEASUREMENTS.md)
Date: 2026-12-07

## Coverage (this pass)

- Module structure (PDFViewer 46,011 lines; AppShell 6,956; SVG 11,185; PAL 9,705 still in viewer graph)
- Bundle size and load time (live Kalvoe `ae1e379ef` + Vercel `c16d19248`)
- Dual host / Vercel Hobby CDN (HTML `max-age=0`, 90% cap, deploy polls)
- Canvas / markup: page-window culling only; LightweightAnnotationOverlay always mounted; Fabric always in viewer chunk
- Data model / sync: Yjs WAL SoT + leftover YDocProvider + document_annotations 193 MB (proposed, not applied)
- OpenAI STT / live talk pricing in code (no live billed calls)
- Tests / CI cascade (100 runs in 35 minutes, 81 workflow_run)
- Dead / duplicated: Walkthru vendor 9,206 lines (14 byte-identical); three phone shells; two pdf-lib packages; diagnostics in home bundle
- Compared Walkthru (`master` ea1562f) and Plot (`claude/gallant-brahmagupta-12ilw6`)

## Searched issues before filing

- `[Audit-Arch]` in Survey and Walkthu: none
- `label:audit` on Survey: none
- Closed #1685 (Hobby commercial-use → CF Pages): still relevant as **new facts** (surveytool.app still on Vercel; HTML uncached; dual-origin drift). Comment, do not reopen as commercial-use.
- Closed #1917 is a connector **bug**, not the leftover dual-sync architecture.

## Pass 1 report (2026-12-07)

Evidence: https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/MEASUREMENTS.md

Survey issues:

- https://github.com/IsaiahCalvo/Survey/issues/2116 dual hosts (high)
- https://github.com/IsaiahCalvo/Survey/issues/2117 home 3 MB JS (high)
- https://github.com/IsaiahCalvo/Survey/issues/2118 uncached HTML / Vercel CDN (high)
- https://github.com/IsaiahCalvo/Survey/issues/2119 PDFViewer 46,011 lines (high)
- https://github.com/IsaiahCalvo/Survey/issues/2120 viewer 2.8 MB + Fabric (high)
- https://github.com/IsaiahCalvo/Survey/issues/2121 no in-page SVG culling (high)
- https://github.com/IsaiahCalvo/Survey/issues/2122 OpenAI live talk / STT (high)
- https://github.com/IsaiahCalvo/Survey/issues/2123 two sync systems (high)
- https://github.com/IsaiahCalvo/Survey/issues/2124 193 MB leftover rows (medium)
- https://github.com/IsaiahCalvo/Survey/issues/2125 three phone shells (medium)
- https://github.com/IsaiahCalvo/Survey/issues/2126 Actions cascade (high)
- https://github.com/IsaiahCalvo/Survey/issues/2127 speed tests never fail (medium)
- https://github.com/IsaiahCalvo/Survey/issues/2128 debug loggers in prod (medium)
- https://github.com/IsaiahCalvo/Survey/issues/2129 triple .kvjob packer (high)
- https://github.com/IsaiahCalvo/Survey/issues/2130 two pdf-lib packages (low)

Pass 2:

- https://github.com/IsaiahCalvo/Survey/issues/2154 flattened export 9 s (high)
- https://github.com/IsaiahCalvo/Survey/issues/2153 STT 94 s / 4 MB JSON (medium)

Walkthru:

- https://github.com/IsaiahCalvo/Walkthu/issues/777 vendor copy of Survey (high)
- https://github.com/IsaiahCalvo/Walkthu/issues/778 .kvjob unpacker copy (high)

Plot:

- https://github.com/IsaiahCalvo/Plot/issues/748 .kvjob packer copy (high)

Comment (new facts only) on closed https://github.com/IsaiahCalvo/Survey/issues/1685

What's next if runtime remains:

- Measure in-page SVG draw time on a fixture with thousands of marks (signed-out `?testPdf=` if the Vite server is up)
- Confirm whether `doc_yjs_state` 18 MB is still unused after Nov/Dec connector work
- Count realtime channels on an open document (needs a local fixture, not live sign-in)
- Plot duplication beyond kvjob
- Fallow dead-code pass (`npm run audit:dead`) without deleting

## Pass 2 report (2026-12-07)

Evidence: https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass2/MEASUREMENTS.md (`c2c9ad509`)

Harness: Vite `127.0.0.1:5178`, Playwright Chromium 156, 1440×900, `?testPdf=` mock auth. No live sign-in. Docker not installed, so no local Supabase; Realtime counted from code, not live sockets. No paid STT.

Interaction timings:

| Path | Number | File? |
| --- | --- | --- |
| Open 1-page PDF (first Vite compile) | 4323 ms to first canvas | comment on #2120 — includes PDFViewer compile |
| Open Package 2 (6.1 MB, 36 pages) | 4304–4742 ms | same |
| First pen mark | 253 ms clean / 311 ms with 2000 overlay objects | no — not slow here |
| 40 strokes median | 172 ms | no |
| Undo | 129–151 ms | no |
| Pan/zoom, 2000 overlay objects, paint off | ~60 fps, p95 16.7 ms | no on this VM |
| 2000 SVG nodes injected | append 15 ms, layout 23 ms, one 50 ms idle frame, pan ~60 fps | comment on #2121 |
| Export print-fidelity 12p flattened | 165 ms | no |
| Export Package 2 flattened | **9063 ms** | https://github.com/IsaiahCalvo/Survey/issues/2154 |
| STT local mock 85 KB JSON | p50 83 ms | no |
| STT worst-case client wait | **94 s** (30+1+30+3+30) | https://github.com/IsaiahCalvo/Survey/issues/2153 |

Closed issues rechecked:

- #2116–#2130 still **open**.
- #2145 closed `not_planned` as duplicate of #2125. Three shells still exist. Do **not** reopen; Expo numbers go on #2125.
- #1685 stays closed (commercial-use decision). Dual host is #2116.

Plot beyond `.kvjob`: `src/suite/kalvoe-shared-auth-storage.ts` (Walkthru has a copy; Survey uses `KALVOE_AUTH_KEY` in `src/supabaseClient.js`). Not a second packer. Other Plot `[Audit-Arch]` tickets (#764–#774) already cover bundle/CDN/giant files.

Fallow `npm run audit:dead` not run this pass (done in pass 3).

## Pass 3 report (2026-12-07)

Evidence: https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass3/MEASUREMENTS.md

Docker still not installed. No live sign-in. Production preview has no `?testPdf=`.

Fallow 3.54.0: **1253** findings, 42 unused files. Real leftover product files: `src/home/hubControls.js`, `src/utils/hooks.js`. `src/tools/*` are free-tool MPA entries (false unused). `react-scan` is DEV-only; not in `dist/`. Circular: `DialogCard` ↔ `HubShell` ↔ `HelpSupportDialog`.

Hashed `vite build` + `vite preview` vs Vite DEV home:

- DEV `/`: DCL 53 ms, **13.1 MB** unminified JS, heap 61 MB
- Preview `/`: DCL 42 ms / load 113 ms, **1.12 MB** encoded / 3.40 MB decoded, heap 10 MB
- `PDFViewer-CFRP7PSF.js` 2.15 MB (gzip 651 kB); dynamic `import` parse **145–161 ms**
- DEV first PDF open 2.5–4.3 s is compile + first page, not the hashed parse. Preview cannot open a PDF without a signed-in document.

Dense real pen (trusted mouse):

- 500 strokes: 133–154 s. Pan **52 fps / 150 ms hitch** once, then **61 fps** on a video rerun. Eraser arm 426–471 ms. Overlay paint-on stays **CSS hidden** (`visible={suspendFullSvgForProxy}` only for the zoom proxy).
- 2000 strokes: Chromium **Target crashed** (~4:40). Second try finished the loop then crashed in `page.evaluate`. No pan FPS at 2000.

30 s collaborator poll vs realtime-only (code, not sockets): already has `postgres_changes`. Steady-state **1 SELECT / 30 s** = 120/hour/open doc (comment still says 240). **10 users → 192k reads/month; 50 → 960k.** Dropping the interval → ~8k / 40k. **$0** either way on Pro (poll is not Realtime messages; peak connections unchanged).

Flatten worker (#2154): Node load 569 ms + save 525 ms; flatten with 0 Survey marks 847 ms. Browser Flattened still **9063 ms**. Worker saves **~9 s of main-thread jank**; wall clock stays ~9 s. This job has 0 Survey marks and 3055 native annotations — skip-Survey-bake does not hit it.

New issue: https://github.com/IsaiahCalvo/Survey/issues/2165 leftover `hubControls.js` + `hooks.js` (low)

Closed: #2145 and #1685 only. Do not reopen.

## Prioritized savings list

Effort: low = hours in one file; medium = a few files + a test; high = split a giant module or a migration.

| Pri | Fix | Expected saving | Effort | Issue |
| ---: | --- | --- | --- | --- |
| 1 | Cache HTML / drop the Vercel Hobby origin so Expo and the site share one cached document | Stops ~90% of Hobby CDN hits; Expo cold start no longer waits on `max-age=0` HTML (15 s shell timeout) | medium | #2116 #2118 |
| 2 | Split `PDFViewer.jsx` and load Fabric only with the eraser | ~2.8 MB viewer parse; Fabric out of first open; safer diffs | high | #2119 #2120 |
| 3 | Cut home JS (diagnostics, unused loggers, pdf-lib duplicate) | ~3 MB first visit → closer to 1 MB; fewer TTI ms | medium | #2117 #2128 #2130 |
| 4 | Default Groq STT; do not run a second transcribe on live talk | STT 50 → 12 µ$/s (~76% of clip $); live talk drops the extra transcribe (~$1.50 / 15 min hold is the realtime model) | low | #2122 |
| 5 | Send STT audio as binary; one retry; timeout ~8 s | Worst wait 94 s → one hang ~8 s; ~33% less JSON; fewer 413s on 4 MB clips | low | #2153 |
| 6 | Flattened export off the main thread (`pdfPageMutationWorker` already exists for page ops). Skip **native** bake, not only Survey marks | **~9 s UI jank gone**; wall clock still ~9 s on Package 2 until native bake is skipped/sped (0 Survey marks, 3055 native, file +1.2 MB) | medium | #2154 |
| 7 | Mount `LightweightAnnotationOverlay` only for eraser / zoom proxy | 2 canvases + 2009-object React work per mounted page while paint is off | low | #2121 |
| 8 | Stop leftover YDocProvider transport + 30 s collaborator poll + dead channels | **120 PostgREST SELECTs / hour / open doc** (192k/mo at 10 users, 960k at 50). Realtime-only ~96% fewer SELECTs. **$0** on Pro either way | medium | #2123 |
| 9 | Stop dual-write; drop leftover `document_annotations` after a snapshot | ~193 MB table + write amplification | medium | #2124 |
| 10 | One phone shell; Capacitor **or** Expo, not both; archive `mobile-expo-go` | One Android CI lane (20 “Mobile app builds” in 35 min on pass 1, mostly skips) | medium | #2125 #2126 |
| 11 | Break the Actions `workflow_run` cascade | GitHub Free minutes (pass 1: 100 runs / 35 min, 81 `workflow_run`) | low | #2126 |
| 12 | In-page SVG cull for dense paper ink | 500 real strokes: 52–61 fps (one 150 ms hitch). **2000 real strokes crash the Chromium tab** | medium | #2121 |
| 13 | Make speed tests fail a merge | Stops silent regressions (no byte/$ saving until a regression lands) | low | #2127 |
| 14 | One `.kvjob` packer for Survey / Walkthru / Plot | Three copies (646 / 121 / 262 lines) to keep in step | medium | #2129 Plot #748 Walkthru #778 |
| 15 | One pdf-lib package | Duplicate install in the viewer graph | low | #2130 |

Do first if the goal is cheaper hosting: rows 1, 4, 11. Do first if the goal is a faster PDF: rows 2, 6, 7. Do first if the goal is easier changes: rows 2, 8, 10.

## Do not do

- Product PRs, deploys, Vercel/Cloudflare/Supabase setting changes
- Paid usage / on-demand
- Live sign-in
