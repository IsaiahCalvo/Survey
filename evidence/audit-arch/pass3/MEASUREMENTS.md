# Architecture audit measurements — pass 3

Taken **2026-12-07**. Signed-out only. No live account. No paid OpenAI/Groq call. Docker is **not installed**, so no local Supabase.

How:

- Fallow: `npm run audit:dead` (exit 1 = findings).
- Hashed production: `npx vite build` then `npx vite preview --host 127.0.0.1 --port 4178`. Playwright Chromium 156, 1440×900. No `?testPdf=` (that route is Vite-dev only).
- Dense ink: Vite `http://127.0.0.1:5178/?testPdf=clickable-link-test.pdf&surveyTemplateWorkflowE2E=1`. Trusted Playwright mouse (synthetic `PointerEvent` is not `isTrusted` and commits ~10% of strokes).
- Flatten worker estimate: Node `pdf-lib` load/save of Package 2 vs pass-2 browser export times.
- Poll cost: code in `YDocProvider.jsx`, not live sockets.

Raw: [fallow-summary.json](./fallow-summary.json), [preview.json](./preview.json), [ink-n500.json](./ink-n500.json), [flatten.json](./flatten.json), [poll-cost.json](./poll-cost.json), [unused-files.md](./unused-files.md).

## 1. Fallow + hashed production open vs Vite DEV

Fallow: **1253** findings in 737 ms. 42 unused files, 1059 unused exports, 8 unused deps, 13 unlisted, 1 circular (`DialogCard` ↔ `HubShell` ↔ `HelpSupportDialog`). See [unused-files.md](./unused-files.md). Real leftover product files: `src/home/hubControls.js`, `src/utils/hooks.js`. `src/tools/*` are free-tool MPA entries, not dead.

`vite build` 3.50 s. Hashed chunks:

| Chunk | Raw | gzip (build log) |
| --- | ---: | ---: |
| `PDFViewer-CFRP7PSF.js` | 2,154,779 | 651 kB |
| `main-CUu63OzO.js` | 1,165,153 | 344 kB |
| `vendor-fabric-D5ehR-A9.js` | 297,262 | 92 kB |
| `vendor-pdfjs-4FnjzacC.js` | 488,605 | 149 kB |
| `vendor-pdflib-Rbvp50NM.js` | 423,894 | 177 kB |

Home / guest shell (no PDF, no `?testPdf=`):

| Surface | DCL | Load | JS encoded | JS decoded | Heap | PDFViewer parse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vite DEV `/` | 53 ms | 53 ms | 13.1 MB | 13.1 MB | 61 MB | n/a (not imported) |
| Vite DEV `/mobile` | 40 ms | 40 ms | 13.8 MB | 13.8 MB | 61 MB | n/a |
| Preview `/` | 42 ms | 113 ms | **1.12 MB** | 3.40 MB | 10 MB | **145 ms** (`import('/assets/PDFViewer-CFRP7PSF.js')`) |
| Preview `/mobile` | 46 ms | 106 ms | 1.12 MB | 3.40 MB | 10 MB | 161 ms |

Vs pass 2 DEV **open PDF** (includes compiling `PDFViewer.jsx` ~46k lines + pdf.js first page): 2501–4323 ms. Production preview cannot open a PDF without a signed-in document. The hashed viewer parse is **145–161 ms**; the extra 2–4 s on DEV is compile + first-page render, not the gzip size.

`react-scan` is not in `dist/`.

## 2. Dense real pen ink, paint on, pan/zoom, eraser

Trusted mouse, 1440×900, headless Chromium 156. Synthetic `PointerEvent` inject is **not** `isTrusted` and only commits ~10% of strokes — ignored.

| n | Result |
| ---: | --- |
| **500** | 500 strokes committed (508 SVG nodes with fixture). Draw 133.8–153.6 s (~268–307 ms/stroke). First pan: **52 fps**, one **150 ms** frame (1.8% >33 ms). Repeat with video: **61 fps**, max 16.8 ms, no stutter. Eraser click→paint **426–471 ms**. One erase drag **797–880 ms**, 508→495 nodes. Overlay `paint=true` but `visible=false` / CSS `hidden`. At 509 objects the overlay canvas is `worker-pending` (threshold 500), then `main` 590×764 after the stroke. Hidden-overlay pan after eraser: 60 fps. |
| **2000** | Tab **crashed**. Run 1 (video): `mouse.up: Target crashed` at 283.9 s (~4:40 of ink). Run 2: the 2000-stroke loop finished, then `page.evaluate: Target crashed` in `snap()` at 241.3 s. No pan/FPS after 2000 because the renderer is gone. |

Overlay paint-on is **not** on-screen paint. `visible={suspendFullSvgForProxy}` only during the zoom/scroll proxy window; eraser warms a hidden bitmap (`PDFViewer.jsx` ~41475). Typed zoom % control was missing in this chrome (`no-zoom-btn`). Ctrl-wheel left `data-canvas-visible=false`.

Video: [ink-2000-crash-tail.mp4](./ink-2000-crash-tail.mp4) (last 18 s), [ink-2000-crash.mp4](./ink-2000-crash.mp4) (4:40), [ink-2000-before-crash.png](./ink-2000-before-crash.png).

## 3. 30 s collaborator poll vs realtime-only

`YDocProvider` already subscribes to `postgres_changes` on `document_collaborators` **and** polls every 30 s. Steady-state poll skips the role RPC when the collaborator list is unchanged, so it is **1 SELECT / 30 s / open visible doc** (the file comment still says ~240/hour; that counted the extra role call).

| Users | Poll reads / month | Realtime-only (drop interval) | $ on Pro |
| ---: | ---: | ---: | --- |
| 10 | **192,000** | ~8,000 | **$0** |
| 50 | **960,000** | ~40,000 | **$0** |

Assumptions: 8 h/day, 20 days, one open doc, tab visible. Realtime-only keeps the existing channel plus `visibilitychange` / `online` / first open. Poll is PostgREST, not Realtime messages. Peak connections stay 1 extra channel per open doc either way (Pro includes 500). Dropping the interval cuts SELECTs ~96% and the 30 s stale share-banner; it does not cut the bill.

## 4. Worker savings for flattened export (#2154)

Package 2 (6.1 MB, 36 pages), Node `pdf-lib`:

| Step | ms | Bytes |
| --- | ---: | ---: |
| import pdf-lib | 141 | — |
| load | 569 | — |
| save unchanged | 525 | 6,300,878 |
| strip (plain analogue) | 922 | 6,292,489 |
| flatten with **0** Survey marks | 847 | 6,292,894 |
| Browser Flattened (pass 2) | **9063** | 7,530,939 |
| Browser Plain | 1528 | 6,292,489 |

Moving `savePDFWithFlattenedRegularAnnotationsForPrint` onto `pdfPageMutationWorker.js` (already used for page ops) saves **~9 s of main-thread jank**. Wall clock stays ~9 s unless the algorithm changes. This fixture has **0** Survey marks and still 9 s because 3055 native annotations are walked/baked (file grew 1.2 MB). “Skip bake when there are no Survey marks” does not hit this job; skip or speed the **native** bake, or accept ~9 s off-thread.

## 5. Closed arch issues

Search `label:audit is:closed` and `[Audit-Arch] is:closed` on IsaiahCalvo/Survey:

- **#2145** closed `not_planned` as a duplicate of #2125. Three phone shells still exist. Do not reopen.
- **#1685** closed completed (Hobby commercial-use decision). Dual host remains #2116. Do not reopen.

#2116–#2130, #2153, #2154 still open.
