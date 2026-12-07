# Reports — 2026-12-07 13:30 UTC

Local e2e Olive Owner, **E2E Survey Agent Drawing.pdf**, template E2E Doors. Flag `survey-report`.

## What Survey produces

| Format | In Report menu | This run |
| --- | --- | --- |
| PowerPoint (.pptx) | yes | listed |
| PDF (.pdf) | yes | listed |
| Excel with chart (.xlsx) | yes | listed |
| CSV table (.csv) | yes | **E2E Doors report.csv** 166 B in 105 ms |

CSV columns: Category, Item, Status, Lines answered, Lines, Issues, Follow-up, Note. One row: Door D-1-17 Done, Cables Pulled N, Door Installed & Prepped N.

Export data sits next to Report. Menu open **165 ms**.

## Gaps vs Fieldwire / SafetyCulture

| Job | Fieldwire / SafetyCulture | Survey |
| --- | --- | --- |
| Walk table CSV / Excel / PPT | — | Report menu, OK |
| Punch list PDF with photos + due | Fieldwire punch report | Not in Report |
| Photo report (captioned site photos) | Fieldwire / SafetyCulture | Not in Report |
| Scored inspection PDF, scheduled check | SafetyCulture | Walk Y/N, no score |

Punch-list Excel kit exists in code (`exportFormats/kits/punchList.js`) as an Export data kit, not a photo report.
