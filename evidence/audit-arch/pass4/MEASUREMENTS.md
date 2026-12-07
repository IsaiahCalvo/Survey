# Architecture audit measurements — pass 4

Taken **2026-12-07**. Signed-out only. No live account. No paid calls. Docker not installed.

Harness: Vite `http://127.0.0.1:5178/?testPdf=clickable-link-test.pdf&surveyTemplateWorkflowE2E=1`, Playwright Chromium 156, 1440×900, trusted mouse. CDP `Runtime.getHeapUsage` + `Memory.getDOMCounters` + `Performance.getMetrics`. Full `HeapProfiler.takeHeapSnapshot` hung (~7.5 min) then crashed the tab — not used. Sampling profiler at 500 is in [climb.json](./climb.json). Counters without sampler: [try500.json](./try500.json), [try600.json](./try600.json). Crash climbs: [try750.json](./try750.json), [try1000.json](./try1000.json).

`?testPdf=` has **no Y.Doc** (`globalThis.__ydocRegistry__` empty). Undo on this path is the local annotation stack (cap **50** in `PDFViewer.jsx`), not `Y.UndoManager` (cap 100).

## Crash threshold (binary search 500–2000)

| Target | Result | Last SVG marks | Heap used (no sampler) | Notes |
| ---: | --- | ---: | ---: | --- |
| 0 | live | 8 | 83 MB | 5 canvases, 1132 DOM nodes, 1841 listeners |
| **500** | **survived** | 508 | **3068 MB** | 4 canvases, 3561 nodes, 2756 listeners |
| **600** | **survived** | 608 | **3902 MB** | 4 canvases, 4009 nodes, 1456 listeners (listeners dropped vs 500) |
| 624 | **crashed** | 608 at i=600 | — | `mouse.up: Target crashed` while climbing to 750. Last progress i=600 / 608 marks. |
| 750 | crashed at i=624 | 608 | — | 240 s |
| 1000 | crashed | (no 25-stroke progress in the first 1000-try; later 750-try has i) | — | 229 s |
| 1500 | unreachable | — | — | Tab dies first |
| 2000 | crashed (pass 3) | — | — | Video below |

**Threshold: survives 600, dies at stroke 624** (Chromium `Target crashed`). Heap at 600 is already **3902 MB** vs `performance.memory.jsHeapSizeLimit` **3760 MB**. Growth 0→500 is **~6.0 MB / stroke**; 500→600 is **~8.3 MB / stroke** (each commit clones / re-renders the whole page). Linear fit hits the V8 limit in the 600–630 band. That is why 1000 and 1500 cannot be snapshotted.

Pass 3 2000-stroke stills and video (same crash):

- [ink-2000-before-crash.png](./ink-2000-before-crash.png)
- [ink-2000-crash-frame.png](./ink-2000-crash-frame.png)
- [ink-2000-crash-tail.mp4](./ink-2000-crash-tail.mp4) (last 18 s)

## What grows (0 → 500 → 600)

| Counter | 0 | 500 | 600 | Grows? |
| --- | ---: | ---: | ---: | --- |
| JS heap used | 83 MB | 3068 MB | 3902 MB | **yes — this is the crash** |
| DOM nodes | 1132 | 3561 | 4009 | yes, ~4.9 / stroke (too small to OOM) |
| JS event listeners | 1841 | 2756 | 1456 | noisy; **not** the driver |
| SVG elements | 60 | 2560 | 3060 | yes, ~5 / stroke |
| SVG `<path>` | 21 | 1021 | 1221 | yes, ~2 / stroke |
| Overlay objects | 9 | 509 | 609 | yes, 1 / stroke (hidden canvas copy) |
| Canvases | 5 | 4 | 4 | **no** |
| Y.Doc / yjs undo | empty | empty | empty | **no** on `?testPdf=` |
| SVG layer listeners | 1 `pointerdown` | 1 | 1 | **no** (not per-mark) |
| Local undo cap | 50 | 50 | 50 | bounded; see sampling |
| LayoutCount / RecalcStyle | 0 / 0 | 2002 / 3976 | 2402 / 4871 | ~4 layouts / stroke |

Full `HeapProfiler.takeHeapSnapshot` at 500 hung, then the page crashed. Sampling heap at 500 (with sampler on, 3256 MB used — sampler adds a bit vs 3068):

| Sampled frame | self MB |
| --- | ---: |
| `exports.jsxDEV` | 981 |
| `deepClone` | 786 |
| `map` | 467 |
| `join` | 412 |
| `renderPath` | 257 |
| `jsxDEVImpl` | 247 |
| `SVGAnnotationLayer.jsx` | 46 |
| `historyNormalization.js` | 42 |
| `renderMarkWrapper` | 34 |
| `createInkPathAffine` | 22 |

So: **JS heap**, not canvases, not Yjs undo, not per-mark DOM listeners. DEV `jsxDEV` is ~1.2 GB of the 3.3 GB at 500 (this route is Vite DEV). The rest is `deepClone` of the full annotation arrays on every commit (`useSVGInteraction.js` `cloneAnnotations`) plus rebuilding every SVG path (`renderPath` / `join` in `svgPathAttrs.js`) on every React paint. Local undo is capped at 50 and only 42 MB in the sample. Production hashed build was **not** drawn to 600 (`?testPdf=` is DEV-only); subtract the `jsxDEV` bucket and 500 strokes would still be ~1.8 GB, so a production tab would still die, later (roughly 900–1100 if the remainder stays linear).

## 500-stroke eraser (from pass 3, still uncovered as its own issue)

Same 500-stroke page, trusted mouse:

- Eraser **arm** (click → `data-canvas-paint-enabled=true`): **426–471 ms**
- One erase **drag**: **797–880 ms** (508 → 495 SVG nodes)
- Overlay at 509 objects: `worker-pending` (`WORKER_OBJECT_THRESHOLD=500`), then `main` 590×764
- Overlay stays CSS hidden (`visible={suspendFullSvgForProxy}`). Eraser warms a hidden bitmap (`PDFViewer.jsx` ~41475)

Not a crash. A half-second arm plus ~850 ms drag on a page that still pans at 52–61 fps.
