# Architecture audit notes

Auditor pass. Notes only. No product code. No PR.

Branch: `audit/arch`
Evidence: `qa-evidence` → [pass 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/MEASUREMENTS.md), [pass 2](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass2/MEASUREMENTS.md), [pass 3](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/pass3/MEASUREMENTS.md), [pass 4](https://github.com/IsaiahCalvo/Survey/blob/ff7106625b5288de7c2a2b9f1ef52166da1d557a/evidence/audit-arch/pass4/MEASUREMENTS.md), [pass 5](https://github.com/IsaiahCalvo/Survey/blob/f47fff865e84033696a5a5a1a0833a4de4c8b8d2/evidence/audit-arch/pass5/MEASUREMENTS.md)
Date: 2026-12-07

## Top 15 savings (for Claude)

Effort: low = hours in one file; medium = a few files + a test; high = split a giant module or a migration. **Order** is the sequence to pick tickets, not severity.

| Order | Issue | Saving | Effort |
| ---: | --- | --- | --- |
| 1 | [#2176](https://github.com/IsaiahCalvo/Survey/issues/2176) dense-ink tab crash | Clone still `PDFViewer.jsx` **13095** (page-snapshot `undoHistory`, cap 50). DEV dies at **624**. Production skinny climb survives **5,000**. Guest `/?open=tools` File has no `device-` id → local owner-filter is `'no-viewer'`; page snapshots still clone. DEV `?testPdf=` uses mock id `dev-test-user`. | medium |
| 2 | [#2121](https://github.com/IsaiahCalvo/Survey/issues/2121) in-page SVG cull + overlay mount | Page-window cull exists (`pdfjsMountedPages` or **±1** page). No in-page mark cull: a visible page still iterates every object. Layer comment still says ±2. | medium |
| 3 | [#2177](https://github.com/IsaiahCalvo/Survey/issues/2177) eraser arm/drag | Eraser still warms a **hidden** overlay (`visible` only for proxy; `paintEnabled` true on ±1). Letter @ DPR2 ≈ **7.4 MB** RGBA per page; zoom clamps at **16 MB**. Overlay still mounts 2 canvases when the page has marks. Worker still starts at **500** objects even when `paintEnabled` is false. | medium |
| 4 | [#2119](https://github.com/IsaiahCalvo/Survey/issues/2119) [#2120](https://github.com/IsaiahCalvo/Survey/issues/2120) split PDFViewer, lazy Fabric | Live Kalvoe lazy-loads `PDFViewer-CPR_E0Ni.js` **2,221,987 B**. `vendor-pdfjs` **488,605 B**, `pdf.worker.min-Dkey6ZUl.mjs` **1,321,667 B**, `vendor-fabric` **297,262 B**. Opening also pulls both rails (`loadPDFViewerModule` `Promise.all`). Home idle-prefetches that set after **1.2 s**. Home **does not** put the worker in the 195 mapDeps: live `pdfWorkerConfig-BHmt0B94.js` is **607 B**. `PdfPageThumb.jsx:205–210` returns IndexedDB JPEG and **skips** `loadPdfjs`; a cache miss (`:216` → `:146`) still pulls the **1.32 MB** worker without opening a PDF (`DocumentsLedger` thumbs + `useThumbnailBackfill`). Dashboard header still says worker is configured at App.jsx module load (stale). | high |
| 5 | [#2154](https://github.com/IsaiahCalvo/Survey/issues/2154) flattened export off main thread | Flatten bake still **main thread**: `pdfAnnotationsPdfLib.js` **8,912** lines / **392 KB**, static `from 'pdf-lib'`, `savePDFWithFlattenedRegularAnnotationsForPrint` `:8005` (`PDFDocument.load` `:8015`). No `Worker` in that file. Callers dynamically import it (`PDFViewer.jsx` flattened export `:25877` + print `:38870`; `BrowserPrintDocument.jsx`). Existing worker is **page-tree** only (`pdfPageMutationWorker.js` **15** lines: delete/insert/rotate/move). Flatten is **not** in the 195-entry home `mapDeps`. | medium |
| 6 | [#2116](https://github.com/IsaiahCalvo/Survey/issues/2116) [#2118](https://github.com/IsaiahCalvo/Survey/issues/2118) one cached origin | HTML still `max-age=0`. Git SHAs still frozen (`origin/main` **`ea0896ff0`**, nightly `78abac1e9`). All four live indexes unchanged vs 15:00. surveytool HTML HIT age **64,810 s** (LM 00:00:29Z). Vercel nightly HIT age **54,015 s** (`index-BVidKkL7.js`). Vercel production still CLI `HEAD` **`1ef4a4c4e`** (`dpl_7JYBP7…`). Kalvoe nightly still `index-SsmCpM5Y.js`. | medium |
| 7 | [#2117](https://github.com/IsaiahCalvo/Survey/issues/2117) [#2128](https://github.com/IsaiahCalvo/Survey/issues/2128) [#2130](https://github.com/IsaiahCalvo/Survey/issues/2130) cut home JS | Phone viewer chrome is **static** on Home. `AppShell.jsx:91–94` imports `MobilePdfViewerChrome` (**4,016** lines / **203,196 B**); that file’s `:67` pulls `mobilePdfViewer.css` **4,924** / **190,115 B** into live `main-DrnNz-Yt.css` **395,459 B** (`mobile-pdf` ×508; mobile-ish rules **62,790 B** minified). Mount is `{isMobileViewer && …}` (`:4358/:6392/:6957`) so desktop Home still **parses** it. `CompactColorPicker` `lazy()` at AppShell `:383` is defeated: MobilePdfViewerChrome `:13` + TemplatesEditor static-import it (live `CompactColorPicker-CwjgrNI4.js` **25,795 B**, in the 195 mapDeps). PDFSidebar panel CSS is **not** hoisted (unlike Survey rail). | medium |
| 8 | [#2122](https://github.com/IsaiahCalvo/Survey/issues/2122) default Groq STT; no second live-talk transcribe | STT 50 → 12 µ$/s (~76% of clip $). Live talk drops the extra transcribe (~$1.50 / 15 min hold is the realtime model). | low |
| 9 | [#2153](https://github.com/IsaiahCalvo/Survey/issues/2153) STT binary + one retry + ~8 s timeout | Client still **94 s** (`30s×3` + 1 s + 3 s). Clip is **base64 in JSON** (`blobToBase64`); 4 MB audio → **5.33 MB** on the wire. Edge `JSON.parse`s the whole body then `atob`s. `transcription_failed` is retried (can hit the STT vendor **3×**). | low |
| 10 | [#2123](https://github.com/IsaiahCalvo/Survey/issues/2123) stop leftover YDocProvider + 30 s poll | Poll still `setInterval(refreshSharedState, 30_000)` (**120** SELECTs/hour). One signed-in open doc still opens **~7 Realtime channels**. Yjs transport and Excel reconcile **share** topic `yjs:${documentId}`. Leftover `document-annotations:` still subscribed. `snapshotStore.js` still has **no src importer** (tests + `agent-cli` only); live open is `annotation_snapshots` + `annotation_updates`. Proposed w36 “18 MB unused `doc_yjs_state`” still holds. `HocuspocusYjsProvider.js` leftover; `@hocuspocus/provider` not in `package.json`. | medium |
| 11 | [#2124](https://github.com/IsaiahCalvo/Survey/issues/2124) drop leftover `document_annotations` | **12** `src` `.from('document_annotations')` sites: **4** live Survey Marker (`documentAnnotationService.js` `:150/:207/:281/:303`, called from PDFViewer + Dashboard checklist count); **8** leftover/dev (CloudSync hydrate/watermark/upsert `:121/:181/:241`, delete-outcome `:66/:79`, CRDT backfill `:342/:564`, DEV `Dashboard.jsx:2951` kal49 probe). `dualWriteFabricCommit` has **no src importer**; leftover writes are YDocProvider `drainQueue` retry of `upsertFabricAnnotation`. | medium |
| 12 | [#2125](https://github.com/IsaiahCalvo/Survey/issues/2125) [#2126](https://github.com/IsaiahCalvo/Survey/issues/2126) one phone shell; break Actions cascade | **9** `workflow_run` consumers. A web-only `src/**` PR skips ios-native paths (no `src/**`) but still runs CI + E2E. A main merge still fires Deploy production → nightly → Android APK, plus Capacitor iOS/Android on every green main CI (only the ~2 h iOS walk is once/day). Three shells: Capacitor, `mobile-expo` ~58, `mobile-expo-go` ~57. | medium |
| 13 | [#2129](https://github.com/IsaiahCalvo/Survey/issues/2129) Plot [#748](https://github.com/IsaiahCalvo/Plot/issues/748) Walkthru [#778](https://github.com/IsaiahCalvo/Walkthu/issues/778) one `.kvjob` packer | Three copies. Survey `jobReturn.js` is **680** lines / **30,735 B** on `origin/main` (table had 646). | medium |
| 14 | [#2127](https://github.com/IsaiahCalvo/Survey/issues/2127) speed tests that can fail a merge | Node ms budgets (**6** files in `test:perf`) still `continue-on-error: true` (`ci.yml` isolated step). First PR attempt **skips** `isolated`. `ci-gate` ignores a red perf outcome. Playwright `test:e2e:speed` (Home 3s / first page 4s) can fail Signed-in E2E (no `continue-on-error`) but that workflow is **informational** (`pull_request` + dispatch only; deploy keys off “Build and tests”). Bundle **size** budget still blocks CI. | low |
| 15 | [#2165](https://github.com/IsaiahCalvo/Survey/issues/2165) delete leftover `hubControls.js` + `hooks.js` | Still unused, **not** in live 195 mapDeps. `src/home/hubControls.js` **43** lines / **1,645 B** — only `closeButtonStyle`; comment still names `dialogPrompts.jsx` as caller, but that file uses `hub-btn` and `tests/dialogConsistency.test.mjs` **forbids** `closeButtonStyle`. `src/utils/hooks.js` **38** lines / **1,216 B** — only `useKeyPress`; header still lists deleted `useDebounce` / `useLocalStorage`; zero src importers. Do not delete `src/tools/*`. Related leftover: `HocuspocusYjsProvider.js` **156** lines, tests-only, no `@hocuspocus/provider` in `package.json`. | low |

Do first if the goal is a drawing that does not die: rows 1–3. Do first if the goal is a faster PDF open: rows 4–7. Do first if the goal is cheaper hosting: rows 6, 8, 12.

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

## Pass 4 report (2026-12-07)

Evidence: https://github.com/IsaiahCalvo/Survey/blob/ff7106625b5288de7c2a2b9f1ef52166da1d557a/evidence/audit-arch/pass4/MEASUREMENTS.md

Dense real pen, Vite `127.0.0.1:5178`, Playwright Chromium 156, 1440×900, `?testPdf=` (no Y.Doc).

- **500** survives, heap **3068 MB**, 508 SVG marks, 4 canvases (was 5 at 0).
- **600** survives, heap **3902 MB**, 608 marks.
- Stroke **624**: Chromium `Target crashed`. 750 / 1000 / 2000 all die. **1000 and 1500 heap snapshots unreachable.**
- Full `HeapProfiler.takeHeapSnapshot` hung then crashed. Sampling at 500: `jsxDEV` 981, `deepClone` 786, `map` 467, `join` 412, `renderPath` 257, `historyNormalization` 42.
- What grows: **JS heap** (~6 then ~8 MB/stroke). DOM nodes ~4.9/stroke (too small). Listeners noisy (1841→2756→1456). Canvases **do not grow**. Yjs undo empty. Local undo cap 50.

New issues:

- https://github.com/IsaiahCalvo/Survey/issues/2176 tab crash (high)
- https://github.com/IsaiahCalvo/Survey/issues/2177 eraser 450/850 ms (high)

Comment on #2121: crash is #2176, not this cull ticket.

## Pass 5 report (2026-12-07)

Evidence: https://github.com/IsaiahCalvo/Survey/blob/f47fff865e84033696a5a5a1a0833a4de4c8b8d2/evidence/audit-arch/pass5/MEASUREMENTS.md

Hashed `vite preview` `:4178` (`index-BmRASeOv.js`). `?testPdf=` is DEV-only; production opened a seeded guest PDF via tools IndexedDB + `/?open=tools`.

- **No crash through 5,000** real pen strokes (5008 SVG marks). DEV crash at 624 is `jsxDEV`.
- Heap after GC: 23 → 684 (2000) → 1009 (3000) → 1333 (4000) → **1658 MB (5000)**. Slope after undo cap 50: **0.325 MB/stroke**.
- Filling undo 0→50 (no GC): **1.16 MB/stroke** (26 → 608 MB at 500).
- `performance.memory` 2790 / 3760 at 5000. Extrapolated OOM **~8–11k**, not 624 / 2000.
- Root-cause line: `PDFViewer.jsx` **13067** `deepClone(pageState)` in `getAnnotationPageHistorySnapshot`, kept in `undoHistory` ~13386 (cap 50). Caller: `addHistoryCheckpoint` fast path ~13349 from `handleSaveAnnotations` `path:created` ~30499. Live commit in `commitShapeCreation` ~3025 is a **shallow** append. `useSVGInteraction.cloneAnnotations` is **not** on this path. Local-history `cloneJson` of the new stroke (cap 100) is cheap.

Watch timer `audit-arch-watch-3h` still running (`sub_fec769fb-7d02-49e2-9c14-d188b73eb851`). 2026-12-13 18:00 tick: git and live hashes **frozen** vs 15:00. Crash files **unchanged**; did **not** re-run 624. Probe: Home thumbs skip `loadPdfjs` on IndexedDB hit (`PdfPageThumb.jsx:205`); cache miss still pulls the **1.32 MB** worker. Live wrapper `pdfWorkerConfig-BHmt0B94.js` **607 B**. No product PR.

## Prioritized savings list

Moved to the **top** of this file (`## Top 15 savings`). Pass 4 re-ranked: crash #2176 first, then cull #2121, then eraser #2177. Pass 5: production does not crash at 2000; the clone holder is still row 1.

## Do not do

- Product PRs, deploys, Vercel/Cloudflare/Supabase setting changes
- Paid usage / on-demand
- Live sign-in
