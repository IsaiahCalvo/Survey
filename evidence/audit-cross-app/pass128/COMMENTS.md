# Pass 128 GitHub

## New

- Survey [#2607](https://github.com/IsaiahCalvo/Survey/issues/2607) Documents Size uses SI (1000) while Archive preview uses 1024 and never shows GB.
- Plot [#944](https://github.com/IsaiahCalvo/Plot/issues/944) Plot prints inches at three different precisions on the same desk.

## Comments

- Survey [#2589](https://github.com/IsaiahCalvo/Survey/issues/2589#issuecomment-7686633183) Usage is 1024 / whole KB (150000 → 146 KB). Documents Size for the same bytes would be 150.0 KB. Formatting split only.

## Skipped

- Zoom min/max (#2110, Plot #743): readout is a whole percent (Survey 96% / 138%, Plot 25% / 31%); no new formatting noise.
- Plot scale calibrate #926 / #927: not a display-string rounding bug this pass.
- Walkthu #1071 archived PDFs in the project Survey-documents count: still 8 vs 6; nothing new.
- Walk markup totals vs rows: empty walk, not reached.
- Export list CSV has no size column.
- Measure-tool UX / locale: earlier passes. Helpers round 0.1+0.2 to `0.30` / `12′-6″`.
- Walkthu project Survey documents have no Size column (`fmtSize` unused there).
