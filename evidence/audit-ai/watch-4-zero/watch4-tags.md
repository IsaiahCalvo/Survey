# Watch 4 probe (a) — deterministic tag extractor

2026-12-07T15:21:13.928Z. Spend **$0**. 16 gold tag slots on the 10 made-up clips. Survey dictionary = drawing names (CAM-2-14, D-117, Door 4.2, 310H-R1409, VAV-12). Trade regex = Cat6A, IDF, mullion. Product `snapItemNames` is letter+digit only.

| Engine/hint | Raw substring | Extractor | Newly recovered | False positives | Still missing |
| --- | ---: | ---: | ---: | ---: | ---: |
| base/none | 4/16 | 6/16 | 2 | 0 | 10 |
| base/survey | 10/16 | 14/16 | 4 | 1 | 2 |
| base/walkthu | 10/16 | 16/16 | 6 | 2 | 0 |
| large-v3-turbo/none | 11/16 | 13/16 | 2 | 0 | 3 |
| large-v3-turbo/survey | 12/16 | 13/16 | 1 | 0 | 3 |
| medium/none | 8/16 | 10/16 | 2 | 0 | 6 |
| medium/survey | 12/16 | 16/16 | 4 | 0 | 0 |
| small/none | 8/16 | 8/16 | 0 | 0 | 8 |
| small/survey | 11/16 | 15/16 | 4 | 0 | 1 |
| small/walkthu | 11/16 | 15/16 | 4 | 1 | 1 |
| tiny/none | 3/16 | 3/16 | 0 | 0 | 13 |
| tiny/survey | 9/16 | 11/16 | 2 | 1 | 5 |
| tiny/walkthu | 10/16 | 12/16 | 2 | 1 | 4 |

Product snapItemNames alone on small/survey: **11/16** (same as raw). Extractor on small/survey: **15/16** (+4 vs raw).

### small/survey per clip

| Clip | Gold | Raw | Extracted | Newly | Missing |
| --- | --- | --- | --- | --- | --- |
| c01 | Cat6A, IDF | Cat6A, IDF | IDF, Cat6A | — | — |
| c02 | CAM-2-14, mullion | CAM-2-14 | CAM-2-14, mullion | mullion | — |
| c03 | D-117 | D-117 | D-117 | — | — |
| c04 | D-117 | D-117 | D-117 | — | — |
| c05 | CAM-2-14, mullion | — | mullion | mullion | CAM-2-14 |
| c06 | Cat6A, IDF, CAM-2-14 | Cat6A, IDF, CAM-2-14 | CAM-2-14, Cat6A, IDF | — | — |
| c07 | mullion, Door 4.2 | Door 4.2 | Door 4.2, mullion | mullion | — |
| c08 | 310H-R1409 | — | 310H-R1409 | 310H-R1409 | — |
| c09 | Door 4.2 | Door 4.2 | Door 4.2 | — | — |
| c10 | VAV-12 | VAV-12 | VAV-12 | — | — |

Caribbean `CDM-2-40` stays unmapped (distance 2 on a 6-char tag). Product has no tag-set extractor today — only a rewrite. Comment on #2205.