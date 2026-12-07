# Watch 4 (e) — Talk grammar coverage, 100 utterances

2026-12-07T16:11:46.417Z. Spend **$0**. Product `planOfflineTurn` on a fake drawing (D-117 / Door 4.2 / CAM-2-14 / 310H-R1409 / VAV-12). Filler-strip = Walkthru-style um/uh/like/kind of plus please/okay/so/yeah.

| | n |
| --- | ---: |
| Corpus | 100 |
| Grammar after strip | **52/100** |
| Ask after strip | 1/100 |
| Handled (grammar+ask) | **53/100 (53%)** |
| Leftover | 47/100 |
| Newly grammar after filler-strip | 8 |

| Bucket | Grammar | Ask | Leftover |
| --- | ---: | ---: | ---: |
| clean | 10 | 0 | 0 |
| filler | 10 | 0 | 0 |
| spoken | 7 | 0 | 3 |
| longtag | 6 | 0 | 4 |
| correction | 3 | 0 | 7 |
| implied | 3 | 1 | 6 |
| note | 3 | 0 | 7 |
| nav | 8 | 0 | 2 |
| stt | 2 | 0 | 8 |
| extra | 0 | 0 | 10 |

### Top leftover patterns → grammar additions

| Reason | n | Regex / rule |
| --- | ---: | --- |
| unaccounted-words | 13 | `maybe / I think / and add a photo` — Hedge words (maybe, I think) as FILLER. Trailing "and add a photo" is a second command — split on and then, or leftover. |
| trade-note | 13 | `leftover words after a named item → add_note (do not guess checklist)` — If an item is named and remaining words are not a line/answer, add_note with those words. Needs an explicit leftover-note rule, not a model. |
| correction | 6 | `/^(?:no,?\s+)?(?:make that|wait|i mean|scratch that|cancel that)\b/i` — If the turn starts with a correction, treat the tail as the command; optional undo of the previous write. Map scratch/cancel that → undo_last_turn. |
| implied-yes | 4 | `/\bis (mounted|aimed|installed|locked)\b/i → answer Y on that line` — grammar-v2 implied-yes: a named line with no answer word means Y. Product planOfflineTurn still requires yes/no/N/A. |
| long-tag-variant | 3 | `/\b(\d{3})\s*H?\s*-?\s*R\s*-?\s*(\d{3,5})\b/i snap to drawing tags with unique digit tail` — Spoken/STT 310H-R1409 variants (spaces, extra dash, 310H-R1400, 300NH) snap by unique digit tail already discussed on #2205 / #2157. |
| confirm-extra | 3 | `/\bconfirm\b/i → FILLER` — Add confirm to FILLER (with please/okay). Then "Confirm power at door D-117 yes" is the existing line+answer path. |
| stt-shape | 3 | `CDM-2-40 refuse (d=2 on 6-char); mulion → mullion via trade regex; lock install → lock installed` — Extractor from probe (a) plus a short line-alias list (install → installed). Caribbean CAM→CDM stays refused. |
| nav-verb | 2 | `/^(?:show|go to|open)\s+/i strip, then bare name → show_item` — Leading show/go to are FILLER for a bare item name. |

Leftover lines:
- **23** (unaccounted-words): door four point two lock installed yes
- **24** (unaccounted-words): camera CAM two fourteen mounted yes
- **26** (unaccounted-words): three ten H R fourteen oh nine no damage yes
- **35** (long-tag-variant): 300NH-R1409 lock installed yes
- **36** (long-tag-variant): 310H-R1400 lock installed yes
- **37** (long-tag-variant): three ten H dash R fourteen zero nine lock installed yes
- **40** (unaccounted-words): reader 310H-R1409 lock installed no
- **44** (correction): no, make that no
- **45** (correction): D-117 lock installed yes, no make that no
- **46** (correction): no wait D-118 lock installed yes
- **47** (unaccounted-words): I mean Door 4.2 lock installed yes
- **48** (correction): scratch that
- **49** (correction): D-117 lock installed yes no I meant N/A
- **50** (correction): cancel that
- **51** (implied-yes): CAM-2-14 is mounted
- **52** (implied-yes): CAM-2-14 is aimed
- **53** (unaccounted-words): D-117 lock installed
- **54** (confirm-extra): Confirm power at door D-117
- **55** (confirm-extra): Confirm D-117 lock installed yes
- **60** (implied-yes): Door 4.2 is locked yes
- **62** (trade-note): The mullion at Door 4.2 is cracked
- **63** (trade-note): Need to replace the lock at Door 4.2
- **64** (trade-note): Pull Cat6A to the IDF on level 2
- **65** (trade-note): 310H-R1409 reader is kind of loose
- **66** (trade-note): CAM-2-14 on the west mullion is aimed
- **67** (trade-note): The Cat6A run in the IDF is labeled CAM-2-14
- **68** (trade-note): VAV-12 on floor 2 is noisy
- **79** (nav-verb): show D-117
- **80** (nav-verb): go to VAV-12
- **81** (unaccounted-words): Dee one seventeen lock installed yes
- **82** (implied-yes): CAM-2-14 is mounted on the mulion
- **83** (stt-shape): CDM-2-40 mounted yes
- **85** (trade-note): VAV 12 on floor two is noisy
- **86** (unaccounted-words): Cat 6 A to the I D F
- **87** (stt-shape): D-117 lock install yes
- **88** (stt-shape): Door 4.2 lock in stalled yes
- **90** (unaccounted-words): camera two fourteen aimed yes
- **91** (trade-note): Camera CAM-2-14 is mounted on the mullion
- **92** (confirm-extra): Confirm power at door D-117.
- **93** (trade-note): Need to replace the lock at Door 4.2.
- **94** (trade-note): D-117 lock installed yes and add a photo
- **95** (trade-note): maybe D-117 lock installed yes
- **96** (trade-note): I think Door 4.2 lock installed yes
- **97** (unaccounted-words): set D-117 lock installed to yes please thanks
- **98** (unaccounted-words): D-117 lock yes
- **99** (unaccounted-words): D-117 reader no
- **100** (unaccounted-words): D-117 cables yes reader no