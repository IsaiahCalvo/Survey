# Watch 4 (e) rescore — rewriteTalkTurn sketch then planOfflineTurn

2026-12-07T16:37:07.768Z. Spend **$0**. Sketch in `audit-notes/ai-harness/spec/talkGrammar.mjs`. Product grammar unchanged. CDM-2-40 still refused.

| | n |
| --- | ---: |
| Corpus | 100 |
| Product baseline (filler-strip only) | **53/100** |
| Sketch + product grammar | **97/100** |
| Sketch + product ask | 0/100 |
| Handled (grammar+ask) | **97/100 (97%)** |
| Δ vs 53% | **44** |
| Leftover | 3/100 |
| Lifted from leftover | 52 |

| Bucket | Grammar | Ask | Leftover |
| --- | ---: | ---: | ---: |
| clean | 10 | 0 | 0 |
| filler | 10 | 0 | 0 |
| spoken | 10 | 0 | 0 |
| longtag | 10 | 0 | 0 |
| correction | 10 | 0 | 0 |
| implied | 10 | 0 | 0 |
| note | 9 | 0 | 1 |
| nav | 10 | 0 | 0 |
| stt | 8 | 0 | 2 |
| extra | 10 | 0 | 0 |

Still leftover:
- **64** Pull Cat6A to the IDF on level 2 → `Pull Cat6A to the IDF on level 2` [passthrough]
- **83** CDM-2-40 mounted yes → `CDM-2-40 mounted yes` [stt-refuse]
- **86** Cat 6 A to the I D F → `Cat 6 A to the I D F` [passthrough]