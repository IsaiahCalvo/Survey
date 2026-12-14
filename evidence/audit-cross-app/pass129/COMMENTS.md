# Pass 129 GitHub

## New

- Survey [#2608](https://github.com/IsaiahCalvo/Survey/issues/2608) `document_annotations.annotation_type` still defaults to `highlight` after CHECK dropped it.
- Survey [#2609](https://github.com/IsaiahCalvo/Survey/issues/2609) a 1-byte document with no storage object still lists, can show a fake preview, and Open file does nothing.

## Comments

- Plot [#771](https://github.com/IsaiahCalvo/Plot/issues/771#issuecomment-7686805102) Pass 129: missing optional fields still load; extras still stripped; version 0 / missing kind fail closed on the picker.

## Skipped

- Plot #809 parsePlot perf: not this pass.
- Survey #1976 closed old marker checklistResponses: no new surface.
- Walkthu `kind='rect'` / `status='complete'` rejected: those CHECKs were never wider in the live migrations.
- Walk empty canvas: old walk has no floor asset, not a rewrite bug.
- `dashboardViewMode=list` ignored: old value, not a crash.
- Extra PLT fields: already #771.
