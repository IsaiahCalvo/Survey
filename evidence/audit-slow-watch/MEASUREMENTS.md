# Editor open slowness — 2026-12-07 12:05 UTC

Local Nightly Vite `http://127.0.0.1:5173/?testPdf=clickable-link-test.pdf` (23 KB fixture). Local e2e `5199` for the signed-in open. No production deploy.

## Wall clock to Draw

| Run | HTML TTFB | JS lastEnd | FCP | `pdf_loaded` | First canvas | Draw ready |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| testPdf cold | 19 | 659 | 1388 | 3309 | 3664 | **3715** |
| testPdf warm | 7 | 429 | 1092 | 3220 | 3532 | **3681** |
| Signed-in Open file | 65 | 1603 | 2284 | (home leftover 6844) | 3558 | **3627** |

Warm cache does not change Draw ready. The PDF is 23 KB; bytes on the wire are not the wait.

## Where the 3.7 s goes (cold)

1. **Network HTML** — 19 ms TTFB, DOM interactive 62 ms. Fine.
2. **Vite module graph** — 247 JS requests, **13.8 MB decoded / 13.9 MB transfer**, last script at 659 ms. Largest: `react-dom_client.js` 3.1 MB, `@supabase_supabase-js.js` 1.3 MB, `AppShell.jsx` 1.0 MB, `MobilePdfViewerChrome.jsx` 0.57 MB, `Dashboard.jsx` 0.52 MB. This is the unbundled Nightly graph, not the production 2.8 MB gzip in #2120.
3. **React first paint** — first-paint 112 ms, FCP/LCP **1388 ms**.
4. **PDF.js + viewer mount after JS has arrived** — `pdf_loaded` 3309 ms (**~2.65 s after the last script**). First canvas 3664 ms. Draw 3715 ms. `pal_mount` never fires (SVG path, not Fabric).
5. **Long tasks** — 8 tasks, **729 ms** total (1186–3362 ms). Heap after open: 146 MB used.

## Signed-in

Olive Owner on local e2e, Open file on **E2E Survey Agent Drawing.pdf**: Draw ready **3627 ms** from the click. Same 14 MB JS graph.

## Compared with #2120

#2120 is production chunk **bytes** (PDFViewer + Fabric gzip). This watch is **wall clock** on the local Nightly the UI/UX probes use. They are related (big PDFViewer parse) and not the same ticket.
