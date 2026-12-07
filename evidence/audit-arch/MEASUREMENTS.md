# Architecture audit measurements

Taken **2026-12-07**, signed-out only. No live account was used.

How: `curl` against the public sites with `Accept-Encoding: gzip`. Gzip size is bytes on the wire. Uncompressed size is after gzip decode. Source line counts are `wc -l` on this repo at `ae1e379ef` (`main`). GitHub Actions counts are `gh run list` (100 most recent runs).

## Two production addresses serve different builds

| Address | Host | `release.json` commit | Built at (UTC) | Home HTML script |
|---|---|---|---|---|
| https://survey.kalvoe.com | Cloudflare | `ae1e379ef76f5acfb8cf746ef52c351c3ab67024` | 2026-12-07T02:09:31Z | `index-D8udY91h.js` |
| https://surveytool.app | Vercel | `c16d19248ea2af375e7ac1571ce3261a005ed2a3` | 2026-12-07T01:30:24Z | `index-DHzrZMTI.js` |

Kalvoe is one commit newer (`#2106` Unify Survey account and project transfers).

Asking Vercel for Kalvoe's script returns **404**:

| URL | Status | Notes |
|---|---|---|
| https://survey.kalvoe.com/assets/index-D8udY91h.js | 200 | 3,579 B gzip / 6,738 B raw |
| https://surveytool.app/assets/index-D8udY91h.js | **404** | Vercel 404 page, 11,957 B gzip |

See `hosts.json`, `release-*.json`, `home-*.html`, `assets.tsv`.

## HTML is never cached (CDN request cost)

Both addresses send:

```
cache-control: public, max-age=0, must-revalidate
```

| Page | Kalvoe | Vercel |
|---|---|---|
| `/` HTML | 5,801 B, CF `DYNAMIC`, TTFB 91 ms | 5,801 B, `x-vercel-cache: HIT`, TTFB 195 ms |
| `/welcome` | 92,144 B, CF `DYNAMIC` | 91,856 B, same no-cache header |
| `/release.json` | 91 B, `max-age=0` | 91 B, `max-age=0` |

Hashed `/assets/*` files correctly send `max-age=31536000, immutable`.

Deploy production (`.github/workflows/deploy-production.yml`) polls `https://surveytool.app/release.json?attempt=$n` up to **120 times**, 5 seconds apart, after every real ship. Monitor production hits `https://surveytool.app/` and `/release.json` every 15 minutes. Deploy production itself is asked every 15 minutes (`cron: '7,22,37,52 * * * *'`) plus on every finished Build-and-tests / Monitor / Live-journey / Backend-alerts run.

Vercel Hobby allows **1,000,000 CDN requests / month**. The owner reported hitting **90%** of that cap. Each uncached HTML hit counts. Dual hosting doubles public HTML traffic for the same product.

See `headers-*-home.txt`.

## Home screen first-load JavaScript

Kalvoe `main` chunk graph (the files `main-d6y67CoN.js` statically imports, plus the HTML entry files), **124 files**:

| | Gzip | Uncompressed |
|---|---|---|
| **Home first-load (measured)** | **960,595 B (938 KB)** | **3,167,925 B (3.02 MB)** |

Largest pieces:

| File | Gzip | Uncompressed |
|---|---|---|
| `main-d6y67CoN.js` | 340,659 | 1,165,153 |
| `main-ChMnSccy.css` | 62,910 | 400,274 |
| `crdtUndoManager-fXB-bWfi.js` | 82,535 | 253,943 |
| `Icons-Df0nWQH0.js` | 34,385 | 124,573 |
| `webmcp-f98WokeP.js` | 32,380 | 100,514 |
| `vendor-yjs-Dze4_1e_.js` | 28,902 | 95,166 |

`vendor-supabase-CaW-doXZ.js` is **not** in that static list (it loads from the auth chunk): extra **55,436 B gzip / 217,346 B raw**. Conservative home download **≥ 1.00 MB gzip / 3.24 MB raw** before any PDF opens.

Yjs, the CRDT undo manager, WebMCP, and debug `networkLogger` all download on the signed-out home screen.

See `first-load-summary.json`, `main-static-sizes.tsv`, `key-chunks.tsv`.

## Opening a PDF (extra download)

| File | Gzip | Uncompressed | When |
|---|---|---|---|
| `PDFViewer-6VlPnqOE.js` | 643,702 | 2,154,779 | Open a drawing |
| `vendor-pdfjs-4FnjzacC.js` | 146,907 | 488,605 | Open a drawing |
| `vendor-fabric-D5ehR-A9.js` | 91,205 | 297,262 | Open a drawing (static from PDFViewer) |
| `PDFViewer-BcUS7TWx.css` | 7,940 | 41,896 | Open a drawing |
| **Viewer extra (those four)** | **889,754 (869 KB)** | **2,982,542 (2.84 MB)** | |
| `vendor-pdflib-Rbvp50NM.js` | 175,941 | 423,894 | PDF write / export (second PDF library; `@cantoo/pdf-lib` is a third) |

Default drawing path is SVG (`requiresLegacyAnnotationLayer` is false). Fabric is only needed for the eraser overlay, but it still ships with every PDF open because `src/PDFViewer.jsx` **statically** imports `PageAnnotationLayer` (9,705 lines).

See `viewer-chunks.tsv`.

## Module sizes (source)

| File | Lines |
|---|---|
| `src/PDFViewer.jsx` | 46,011 |
| `src/components/SVGAnnotationLayer.jsx` | 11,185 |
| `src/PageAnnotationLayer.jsx` | 9,705 |
| `src/utils/pdfAnnotationsPdfLib.js` | 8,904 |
| `src/services/annotationDocSync.js` | 8,459 |
| `src/hooks/useSVGInteraction.js` | 7,578 |
| `src/components/PdfjsViewerContainer.jsx` | 7,519 |
| `src/AppShell.jsx` | 6,956 |
| `src/utils/pdfAnnotationImporter.js` | 6,608 |
| `src/home/hub.css` | 6,291 |
| `src/Dashboard.jsx` | 3,843 |
| `src/components/collab/YDocProvider.jsx` | 1,932 |
| `src/components/LightweightAnnotationOverlay.jsx` | 649 |

Whole `src/` JS/JSX: **1,444 files, 424,610 lines**. Tests: **1,638** `*.test.mjs` files. Workflows: **24**. `public/`: **5.65 MB**, of which `public/ocr`: **2.82 MB**.

`docs/ARCHITECTURE.md` still describes the viewer as if it were the 2026-07 snapshot (React 18, PDFViewer not at 46k). `CLAUDE.md` still says PDFViewer is ~34k / ~1.5 MB.

See `hot-file-lines.txt`, `source-stats.json`.

## Canvas / markup

- Off-screen **pages** skip drawing (`isPageInRenderWindow`, ±2 pages). A **page that is on screen still draws every mark** — no in-page viewport culling (`SVGAnnotationLayer.jsx` filteredAnnotations).
- `LightweightAnnotationOverlay` (canvas copy of marks) is always in the page tree (`PDFViewer.jsx` around the overlay at the annotation surface).
- `YDocProvider` is still mounted around each open tab in `AppShell.jsx` even though the viewer source of truth is the Yjs WAL + snapshots (`annotation_updates` / `annotation_snapshots`).

## Database leftover (repo-documented, 2026-09-25)

`supabase/proposed/20260925_w36_legacy_annotation_tables_cleanup.sql` (not applied):

- `document_annotations` **193 MB** (102 MB table + 15 MB toast + 86 MB indexes, 61 MB of that one GIN index used 11 times). ~20 MB is live row data. 11,506 leftover fabric rows last written 2026-08-21; 523 Survey Marker rows still dual-written ~2 s after a marker change.
- `doc_yjs_state` **18 MB**, no live reader.
- Together **~208 MB** back on a database that was **318 / 500 MB** on Free at the time. Owner decision required; this audit did not run SQL on production.

See `docs/ANNOTATION-FIELD-SYNC.md` around the legacy-tables note.

## Speech-to-text / OpenAI

From `supabase/functions/survey-agent/index.ts` and `_shared/surveyAgentLive.js` (no live call was made):

- Clip STT: OpenAI `gpt-4o-mini-transcribe` billed at **50 microdollars/second** ($0.003/min). Groq `whisper-large-v3-turbo` billed at **12 microdollars/second** ($0.00072/min), **~4× cheaper**. Groq is used only when `GROQ_API_KEY` is set and `SURVEY_AGENT_STT` is not `openai`.
- Live talk always uses OpenAI `gpt-realtime-2.1-mini` **plus** `gpt-4o-mini-transcribe` for the on-screen transcript. Hold: **$1.50 per 15-minute session** (`SURVEY_AGENT_LIVE_HOLD_MICROS = 1_500_000`). Audio in/out: **$10 / $20 per million tokens**. Transcript tokens extra: **$1.25 / $5 per million**.
- Hands-free already has on-device speech (`src/mobile/nativeSpeech.js`, browser `SpeechRecognition`). Live talk does not try the device first.
- Shared monthly OpenAI credit budget is $200 (`reserve_ai_credit`). Walkthru copies the same rules in `apps/web/src/lib/ai-credit.ts` (95 lines) vs Survey `supabase/functions/_shared/aiCredit.js` (66 lines). Comments in both files say “change both together.”

## GitHub Actions cascade

100 most recent runs (window **01:50:18Z–02:25:26Z**, 35 minutes):

| Workflow | Runs in that window |
|---|---|
| Mobile app builds | 20 |
| Monitor production | 16 |
| Deploy nightly | 15 |
| Deploy production | 14 |
| Others | 35 |

**81 / 100** were started by `workflow_run` (one workflow finishing starts others). Deploy production is triggered by Build-and-tests, Monitor, Live journey, and Backend alerts. Nightly, Monitor, and Mobile app builds all fire when Deploy production completes — even when `pick` skipped the actual ship.

Sept 2026 fixture `tests/fixtures/ciActionsUsage30d.json`: **1,458 billed minutes** in 30 days against GitHub Free **2,000**. “Deploy production” alone was 124 runs / 255 minutes that month. Speed tests run with `continue-on-error: true` and `CI_PERF_LANE=1` (2× slack), so a drawing slowdown cannot fail a merge.

See `gh-runs-recent.json`.

## Duplicated suite code

Walkthru `apps/web/src/vendor/` (Survey copies): **36 files, 9,206 lines**. **14 files byte-identical** with Survey (`lineGeometry.js`, `CompactColorPicker.jsx`, `QuickStyleControls.jsx`, …). 10 differ. 12 are Walkthru-only typings / extras.

`.kvjob` packing:

| Copy | Lines |
|---|---|
| Survey `supabase/functions/_shared/suite/jobReturn.js` | 646 |
| Walkthru `apps/web/src/lib/suite/import-kvjob.ts` | 121 |
| Plot `src/document/kvjob.ts` | 262 |

## Three phone shells

| Path | What it is | Files (no node_modules) |
|---|---|---|
| `android/` + `capacitor.config.ts` | Capacitor wrap of the Vite web app | 65 |
| `mobile-expo/` | Expo WebView of `https://survey.kalvoe.com/mobile` | 23 |
| `mobile-expo-go/` | Separate React Native UI (own `App.tsx`, ~1,800+ lines) | 41 |

`.github/workflows/mobile-app-builds.yml` rebuilds the Capacitor Android app after every production/nightly workflow_run.

## Method notes

- Gzip vs raw: `curl -H 'Accept-Encoding: gzip'` then `gzip -dc` for uncompressed.
- First-load file list: HTML entry + every `from "./…"` in `main-d6y67CoN.js`. Nested imports of those chunks (for example `vendor-supabase`) are extra.
- No `npm run build` numbers here; live Kalvoe `ae1e379ef` is the same commit as local `main`.
- Headers had Cloudflare NEL report URLs; those were stripped before commit.
