# Architecture audit measurements — pass 2

Taken **2026-12-07**, signed-out only. No live account. No paid OpenAI/Groq call.

How: Vite 8 on `http://127.0.0.1:5178` (`npx vite --port 5178 --host 127.0.0.1 --strictPort`). Playwright Chromium 156, window **1440×900**, headless. Dev-only `?testPdf=` loads fixtures from `debug/fixtures/` with mock auth (`tier: 'developer'`). Outbound hosts other than localhost were aborted, so no live Realtime sockets and no live sign-in.

Docker is **not installed** on this VM, so `scripts/e2e-local-supabase.mjs` was not started. Sync numbers come from the code paths that still subscribe, not from live channel counts.

Raw JSON: [timings.json](./timings.json), [heavy.json](./heavy.json), [export-package2.json](./export-package2.json).

## Time to open a PDF (first page canvas)

These include Vite compiling `PDFViewer.jsx` (~46k lines) on the first hit of that graph. Later opens in the same process are still 2.5–4.7 s.

| Fixture | Pages | First-page canvas | Settled |
| --- | ---: | ---: | ---: |
| `clickable-link-test.pdf` (first in session) | 1 | 4323 ms | 5124 ms |
| same, later | 1 | 2531–2637 ms | 3331–5138 ms |
| `spike-120-pages.pdf` | 120 | 2794 ms | 3595 ms |
| `Package 2 - Rev 4 -- IC.pdf` (~6.1 MB) | 36 | 4742 ms / 4304 ms (export run) | 5542 ms |
| `/mobile?testPdf=clickable-link-test.pdf` | 1 | 2501 ms | 3302 ms |

Mounted pages on the 120-page spike and Package 2: **3** (page-window culling works). SVG layers match mounted pages.

Not measured: hashed production chunks on Cloudflare/Vercel (no `?testPdf=` there without a signed-in document). Pass 1 already measured home JS: ~3 MB.

## Time to first mark

Pen stroke on `clickable-link-test.pdf` (`surveyTemplateWorkflowE2E=1`):

- Clean page: **253 ms** pointer-down → SVG node.
- Same page with 2000 overlay-only benchmark objects: **311 ms**.
- 40 real strokes after injecting 2000 SVG nodes: first **197 ms**, last **172 ms**, median **172 ms**.

Not slow enough on this desktop Chromium to file as a first-mark bug. Phone GPU and a 7.2 MB ink job were not in this harness.

## Undo latency

- One stroke, clean page: **129 ms**.
- One stroke, 2000 overlay objects: **151 ms**.
- One step after 40 strokes: **133 ms**. SVG nodes 48 → 47.

Not slow enough on this machine to file as an undo bug.

## Pan / zoom frame rate

`requestAnimationFrame` samples during a synthetic wheel pan, overlay paint **off** (`data-canvas-paint-enabled=false`, `visibility: hidden`).

| Scene | Idle fps | Pan fps | Pan p95 | Pan max |
| --- | ---: | ---: | ---: | ---: |
| 2000 overlay objects, 8 SVG nodes | 60 | 60 | 16.7 ms | 16.8 ms |
| 120 pages × 200 overlay objects (3 pages mounted, 600 objects) | 60 | 60 | 16.8 ms | 16.8 ms |
| Eraser on (paint true, 9 objects) | 60 | 60 | 16.7 ms | 16.8 ms |
| **2000 SVG nodes injected** (1333 path + 667 rect) | 59 | 61 | 16.7 ms | idle max **50 ms** (one frame) |

Hit-test 200 samples on the injected SVG: **3.8 ms**, 0 hits (thin / off-screen paths).

What this does **not** prove: a field “sticky pan” on dense paper ink. The production benchmark (`?annotationBenchmarkPerPage=`) paints `LightweightAnnotationOverlay` only. `SVGAnnotationLayer` still had **8 fixture nodes** until this harness injected extra SVG by hand. Overlay objects stay at 2009 with paint off.

## Export time

12-page `print-fidelity.pdf` (tiny):

| Mode | Time | Bytes |
| --- | ---: | ---: |
| Plain | 77 ms | 7397 |
| Flattened | 165 ms | 15591 |
| Annotated | 55 ms | 7723 |

36-page `Package 2 - Rev 4 -- IC.pdf` (6.1 MB source):

| Mode | Time | Bytes |
| --- | ---: | ---: |
| Plain | **1528 ms** | 6,292,489 |
| Flattened | **9063 ms** | 7,530,939 |
| Annotated | **4524 ms** | 6,300,880 |

Flattened is `savePDFWithFlattenedRegularAnnotationsForPrint` in `src/utils/pdfAnnotationsPdfLib.js` (~8900 lines): load the whole PDF, embed fonts, walk native + Survey marks, draw into content streams on the main thread. Filed as a slow path.

## Speech-to-text round-trip (code path, no paid call)

Hops:

1. Browser `blobToBase64` of the clip (`src/components/SurveyAgentPanel.jsx`).
2. `supabase.functions.invoke('survey-agent', { body, timeout: 30_000 })` (`src/agent/surveyAgentClient.js`).
3. Edge `transcriber()` — OpenAI `gpt-4o-mini-transcribe` (50 µ$/s) or Groq `whisper-large-v3-turbo` (12 µ$/s). Cap **4 MB** audio (`MAX_AUDIO_BYTES` in `supabase/functions/survey-agent/index.ts`).
4. Retries on `network` / `server_error` / `transcription_failed`: delays **1 s then 3 s** (`withRetries`).

Local mock of hop 2 (85 KB JSON, no model): p50 **83 ms**, p95 **97 ms**.

Worst-case client wait if the function hangs every attempt: 30 + 1 + 30 + 3 + 30 = **94 s**. Audio rides JSON base64 (~33% larger) through `functions.invoke`, not a binary upload.

Live talk (separate path): WebRTC `gpt-realtime-2.1-mini` plus a second transcribe. Cost is already #2122.

## Overlay / SVG on a heavy page

`?testPdf=clickable-link-test.pdf&annotationBenchmarkPerPage=2000`:

- Overlay: **2009** objects, `paint=false`, `visibility=hidden`, **2 canvases** (`main` 590×764 plus a hidden 300×150). Worker not used (`WORKER_OBJECT_THRESHOLD = 500` but paint is off).
- SVG: still **8** fixture nodes. Benchmark marks never reach `SVGAnnotationLayer`.
- Click Eraser: `paintEnabled` in **763 ms**, first paint **771 ms**, objects drop to **9** because eraser uses `pageAnnotations`, not the benchmark merge (`PDFViewer.jsx` overlay `annotations={isEraserTool ? pageAnnotations : benchmarkPageAnnotations}`).

120-page × 200 marks: `benchmarkTotal=24000`, only 3 pages mounted, **6 overlay canvases**, 600 objects, all paint-off.

## Sync (code inventory; no live sockets)

Docker missing → no local Supabase. Channels the signed-in viewer still **constructs**:

| Channel | Where | Still live? |
| --- | --- | --- |
| `anno-{id}-{client}` | `annotationDocSync.js` (Yjs WAL) | yes — source of truth |
| `anno-live:{id}` | `annotationLiveBus.js` | yes — preview |
| `yjs:{id}` | `PDFViewer.jsx` | yes — `excel_sync_applied` |
| `ydoc-shared-state:{id}` | `YDocProvider.jsx` | yes — plus **30 s** `document_collaborators` poll (~240 reads/hour/open doc, skipped while hidden) |
| `document-presence:{id}` | `documentAnnotationService.js` | yes |
| `document-lock:{id}:…` | `documentLockService.js` | yes |
| `mark-comments:{id}` | `useMarkComments.js` | yes |
| `document-annotations:{id}` | `documentAnnotationService.js` | subscribe effect in PDFViewer starts with `return;` — dead |
| `all-annotations:{id}` | `annotationCloudSync.js` | leftover helper |

`AppShell.jsx` still wraps every tab in `<YDocProvider>`. That provider imports `createSupabaseYjsProvider` (realtime `yjs:`-style transport + `doc_yjs_state` comments). `src/lib/collab/snapshotStore.js` is imported only by tests and `agent-cli/survey-roundtrip.mjs` — **not** by the running viewer. `HocuspocusYjsProvider.js` is a leftover factory.

`annotationDocSync` still keeps several Y.Docs (active, accepted, persisted, checkpointMirror) beside YDocProvider’s ydoc.

## Mobile

- **Capacitor** (`capacitor.config.ts`): `webDir: 'dist'`. Store build ships hashed assets. No HTML re-download of survey.kalvoe.com on each cold start.
- **Expo WebView** (`mobile-expo/App.tsx`): always `https://survey.kalvoe.com/mobile?mobileNav=tabs&nativeShell=expo` plus `shellLaunch=` cache-bust. HTML is uncached (`max-age=0`, pass 1). Timeout **15 s**; auto-retry 4s / 8s / 15s / 30s. Phone `/mobile` first-page canvas in this harness: **2501 ms** (Vite, not the live host).
- **`mobile-expo-go/`**: separate React Native UI, still in the tree.

#2145 (`[Audit-Arch] Survey has three phone code paths…`) was closed **not_planned** as a duplicate of #2125. Three shells are still in the repo. New Expo numbers go on #2125, not a reopen of #2145.

## Closed audit issues rechecked

| Issue | State | Recheck |
| --- | --- | --- |
| #2116–#2130 | **open** | still the problems filed in pass 1 |
| #2145 | closed `not_planned` | true duplicate of #2125; do not reopen |
| #1685 | closed | commercial-use decision done; dual-origin remains #2116 |

Walkthru #777/#778 and Plot #748 still open. Plot also has `src/suite/kalvoe-shared-auth-storage.ts` (Walkthru has a copy; Survey uses `KALVOE_AUTH_KEY` in `src/supabaseClient.js`).
