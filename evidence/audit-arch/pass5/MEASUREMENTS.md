# Architecture audit measurements — pass 5 (production crash re-run)

Taken **2026-12-07**. Signed-out only. No live account. No paid calls. No product-code change.

`?testPdf=` is Vite DEV only (`src/main.jsx` + `AppShell.jsx` `import.meta.env.DEV`). Production preview used a local seeded doc: IndexedDB `survey-tools-handoff` + `/?open=tools` + `sessionStorage survey.visitorNoAccount.v1`. Guest, no Y.Doc.

Harness: hashed `vite build` + `vite preview` `http://127.0.0.1:4178` (`index-BmRASeOv.js`, `PDFViewer-CFRP7PSF.js`, no `jsxDEV`). Playwright Chromium 156, 1440×900, trusted mouse. CDP `Runtime.getHeapUsage` + `Memory.getDOMCounters`. Guest PDF via tools handoff, not `?testPdf=`.

JSON: [climb-no-gc.json](./climb-no-gc.json) (0/500/1000/1500/2000, no forced GC), [climb-gc.json](./climb-gc.json) (0/2000/3000/4000/5000, `HeapProfiler.collectGarbage` before each sample). Stills: [prod-ink-2000.png](./prod-ink-2000.png), [prod-ink-3000.png](./prod-ink-3000.png), [prod-ink-4000.png](./prod-ink-4000.png), [prod-ink-5000.png](./prod-ink-5000.png).

## Crash threshold (production)

**No crash through 5,000 real pen strokes.** DEV died at stroke 624 (`jsxDEV`). Production tab still alive at 5,008 SVG marks.

| n | Result | SVG marks | Heap used (no GC) | Heap used (GC) | `performance.memory` used | path `d` bytes | undo | canvases |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | live | 8 | 26.56 MB | 23.02 MB | 11.2 MB | 35,831 | 0 | 4 |
| 500 | live | 508 | **607.88 MB** | — | 11.2 MB (stale) | 1,631,647 | 50 | 4 |
| 1000 | live | 1008 | 1433.93 MB | — | 11.2 MB (stale) | 3,227,863 | 50 | 4 |
| 1500 | live | 1508 | 1138.87 MB (GC dip) | — | 11.2 MB | 4,819,571 | 50 | 4 |
| 2000 | live | 2008 | 1435.70 MB | **683.99 MB** | 11.2 MB | 6,415,767 | 50 | 4 |
| 3000 | live | 3008 | — | 1008.68 MB | 2060 MB | 9,607,543 | 50 | 4 |
| 4000 | live | 4008 | — | 1333.16 MB | 1620 MB | 12,795,565 | 50 | 4 |
| **5000** | **live** | **5008** | — | **1657.80 MB** | **2790 / 3760 limit** | 15,987,489 | 50 | 4 |

V8 `jsHeapSizeLimit` reported **3760 MB**. At 5000, GC'd JS heap is 1658 MB; `performance.memory` is 2790 MB. Linear GC'd slope after the undo cap is **0.325 MB / stroke**. If that holds, the tab dies around **8–11k** strokes (when `performance.memory` or CDP used hits 3760), not at 624 / 2000.

## Per-stroke heap

Undo fills 0→50 by n=500, then stays at 50.

- **0→500, no GC (undo filling):** (607.88 − 26.56) / 500 = **1.16 MB / stroke**
- **500→1000, no GC (peak before a later GC):** (1433.93 − 607.88) / 500 = **1.65 MB / stroke** (includes unreclaimed junk)
- **2000→5000, GC'd retained:** (1657.80 − 683.99) / 3000 = **0.325 MB / stroke** (linear: +324.7, +324.5, +324.6 MB per thousand)

Live SVG path data at 5000 is **16 MB**. 50 full-page clones of ~32 MB of Fabric JSON ≈ **1.6 GB**, which matches the GC'd heap. DOM nodes ~5 / stroke; canvases stay at 4; Y.Doc empty; SVG layer still 1 `pointerdown`.

## Who calls `deepClone` per stroke and keeps the result

Pen commit is **not** `useSVGInteraction.js` `cloneAnnotations`. That hook clones on drag/edit. Create is a shallow append.

1. `SVGAnnotationLayer.commitShapeCreation` (`src/components/SVGAnnotationLayer.jsx` ~3025) saves `{ ...current, objects: [...old, json] }` with `{ source: 'path:created' }`. Live page: one new array, old objects by reference.
2. `handleSaveAnnotations` (`src/PDFViewer.jsx` ~30499) sets `checkpointMode: 'annotation-create-fast'` when `source === 'path:created'` and `objectDelta === 1`.
3. **Root-cause line:** `getAnnotationPageHistorySnapshot` (`src/PDFViewer.jsx` **13067**) does `[pageKey]: deepClone(pageState)` of the **entire current page**. `deepClone` is `structuredClone` (`src/utils/deepClone.js` → `supabase/functions/_shared/utils/deepClone.js`).
4. `addHistoryCheckpoint` fast path (`src/PDFViewer.jsx` ~13349) **keeps** that clone: `setUndoHistory(prev => [...prev, currentState])` (~13386), cap **50**. `undoHistoryRef` holds the same array. Fast path does **not** use `snapshotAnnotationPages` sharing (`src/utils/historySnapshotShare.js`) — that helper is only `getHistorySnapshot` (full-doc path). Comment there already says Package 2 snapshots were ~75 MB and 50 of them killed iOS.
5. Cheap second clone (not the GB): `buildAnnotationHistoryAction` (`src/utils/annotationLocalHistory.js` ~479) `cloneJson(created[0].after)` — one new stroke — kept in `localAnnotationUndoRef` (~29827), cap **100**.

So each stroke retains **one full-page `structuredClone`** in `undoHistory` (sliding window of 50, each snapshot the page as it was then, so clone size grows with n) plus one object-sized local-history action. React then re-renders every SVG path (`renderPath`). Canvases / Yjs undo do not grow on this guest path.
