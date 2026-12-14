# Pass 128 GitHub

## New

- Survey (file after filing) Documents Size is SI (1000); Archive preview is 1024 and never shows GB.
- Plot (file after filing) Inches use 3 decimals for stroke, 2 for paper, whole percent for zoom.

## Comments

- Survey #2589 Usage meter already uses 1024 / whole KB (Pass 108: 150000 bytes → 146 KB). Pass 128: Documents Size for the same bytes would be 150.0 KB. Formatting split, not a re-hash of which buckets are counted.

## Skipped

- Zoom min/max (#2110, Plot #743): readout is a whole percent; no new formatting noise.
- Plot scale calibrate #926 / #927: not a display-string rounding bug this pass.
- Walkthu #1071 archived PDFs in the project Survey-documents count: still 8 vs 6; nothing new.
- Walk markup totals vs rows: empty walk, not reached.
- Export list CSV has no size column.
- Measure-tool UX / locale: earlier passes. Helpers round 0.1+0.2 to `0.30` / `12′-6″`.
- Walkthu project Survey documents have no Size column (`fmtSize` unused there).
