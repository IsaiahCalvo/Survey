# Pass 128 — number formatting and rounding

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P128ZIG307e` wiped to leftover **0**. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Measurement-tool UX and locale were earlier passes; this pass is formatting and rounding of numbers already on screen.

## File size (same byte counts)

Survey Documents `formatSize` is **1000-based** (KB 1 decimal, MB/GB 2). Walkthu `fmtSize` is the same function by comment. Survey Archive preview `fileSizeLabel` and PDF-info `formatBytes` are **1024-based**. Archive never switches to GB. Usage `formatBytes` is 1024 with whole KB.

| Bytes | Documents / Walk `fmtSize` | Archive preview | PDF info | Usage |
| --- | --- | --- | --- | --- |
| 1 | 1 B | 1 B | 1 B | 1 B |
| 812 | 812 B | 812 B | 812 B | 812 B |
| 1536 | 1.5 KB | 1.5 KB | 2 KB | 2 KB |
| 23183 (uploaded fixture) | **23.2 KB** (on screen) | 22.6 KB | 23 KB | 23 KB |
| 1000000 | **1.00 MB** (on screen) | 976.6 KB | 977 KB | 977 KB |
| 1048576 | **1.05 MB** (on screen) | 1.00 MB | 1.0 MB | 1.0 MB |
| 1500000000 | **1.50 GB** (on screen) | **1430.51 MB** (on screen) | 1430.5 MB | 1.4 GB |

`documents.file_size` CHECK forbids 0. Archive treats `n <= 0` as an em dash (`—`); the ledger would print `0 B`.

Walkthu project detail lists Survey PDFs **without** a Size column, so the matching `fmtSize` helper is not shown there. Walk Documents Size for the walk itself was blank (no `size_bytes`).

Export list (CSV) does not include a size column.

## Zoom %

| App | Shown | Notes |
| --- | --- | --- |
| Survey testPdf | **96%**, then **138%** after two Zoom in | `Math.round`; aria-label `Zoom 96%`. No float noise on screen |
| Plot | **25%**, then **31%** | Readout `Math.round`. CSS `--desk-zoom` was `0.24768518518518517` while the chip said 25% |
| Walkthu empty walk | none | Add-plan empty state |

Did not re-file zoom min/max (#2110 / Plot #743). The displayed string is a whole percent.

## Lengths / inches (Plot)

Same desk, three precisions:

- Stroke weight **0.015 in** (`toFixed(3)`)
- Paper camera **x 17.86" y 5.61"** (`toFixed(2)`)
- Zoom **31%** (0 decimals)

Survey measure helpers (no UI draw this pass): `groupedNumber(0.1+0.2, 2)` → `0.30`; `formatDisplayLength` 12.5 ft → `12′-6″` vs decimal `12.50 ft`. No `0.30000000000000004` in those formatters.

## Totals / counts / export

- Walk markup totals (`toLocaleString`) not reached (empty walk).
- Survey Export list CSV has no size field, so no CSV-vs-screen size split.
- Walk project **Survey documents 8** includes 2 user-archived PDFs vs Survey Documents **6 files**. Same as Walkthu #1071 — not re-filed.

## Wipe / attest

| Check | Value |
| --- | --- |
| leftover `e2e-p128-*` after wipe | **0** |
| Eddie on P13 | editor |
| E2E Sample Project | unchanged |
| P19 rows | 0 |
| Plot jobs | `P12Pass12Job` only |
| JWT | 3600 before and after |
