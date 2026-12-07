# Architecture audit notes

Auditor pass. Notes only. No product code. No PR.

Branch: `audit/arch`
Evidence: `qa-evidence` → [evidence/audit-arch/MEASUREMENTS.md](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-arch/MEASUREMENTS.md)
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

## Do not do

- Product PRs, deploys, Vercel/Cloudflare/Supabase setting changes
- Paid usage / on-demand
- Live sign-in
