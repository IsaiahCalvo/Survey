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

## Pass 1 report

Issues filed (links added as they land): see GitHub search `repo:IsaiahCalvo/Survey [Audit-Arch]`.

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
