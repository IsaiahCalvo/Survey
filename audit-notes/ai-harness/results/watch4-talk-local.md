# Watch 4 — local Talk 20-turn (parked probe 3 stand-in)

2026-12-07T15:42:23.480Z. Spend **$0**. Fake drawing with D-117 / Door 4.2 / CAM-2-14 / 310H-R1409 / VAV-12. Product `runOfflineTurn`. No OpenAI key — leftover turns are measured POST bodies, two sampled on qwen2.5:1.5b.

| | Watch 3 estimate (every turn billed) | This run |
| --- | ---: | ---: |
| Grammar / ask (no POST) | 0 | **12/20** |
| Model leftover | 20 | **8/20** |
| Tokens billed | 133755 | **52478** (0.392×) |
| OpenAI $ if leftover posted | $0.0552 | **$0.022** |
| compactHistory | turn 16 | did not fire |

Leftover POST prefix overlap (consecutive): 98%, 98%, 99%, 99%, 97%, 99%, 97%. Static system+tools ≈ 5520 tok.

| # | Path | Text | Tools / leftover | Tok |
| --- | --- | --- | --- | ---: |
| 1 | grammar | D-117 lock installed yes | set_answers | 0 |
| 2 | model-leftover | Confirm power at door D-117. | {"tool":"set_answers","item":"D-117","line":null,"value":"Y","note":null} | 6122 |
| 3 | model-leftover | Camera CAM-2-14 is mounted on the mullion. | {"tool":"set_answers","item":"D-117","line":"checklist line or null","value":"N" | 6229 |
| 4 | grammar | D-118 lock installed yes, card reader installed no | set_answers | 0 |
| 5 | model-leftover | The mullion at Door 4.2 is cracked. | would POST gpt-4.1-mini | 6384 |
| 6 | model-leftover | 310H-R1409 reader is kind of loose. | would POST gpt-4.1-mini | 6477 |
| 7 | model-leftover | Need to replace the lock at Door 4.2. | would POST gpt-4.1-mini | 6571 |
| 8 | grammar-ask | VAV-12 on floor 2 is noisy. | Which is "noisy" for VAV-12: Installed or Commissioned? Nothing changed. | 0 |
| 9 | grammar | D-119 all yes | set_answers | 0 |
| 10 | grammar | D-120 lock installed no | set_answers | 0 |
| 11 | model-leftover | Pull Cat6A to the IDF on level 2. | would POST gpt-4.1-mini | 6756 |
| 12 | model-leftover | CAM-2-14 on the west mullion is aimed. | would POST gpt-4.1-mini | 6851 |
| 13 | grammar | D-121 | show_item | 0 |
| 14 | grammar | undo | undo_last_turn | 0 |
| 15 | grammar | D-122 lock installed yes | set_answers | 0 |
| 16 | grammar-ask | mark D-117 complete | Which is "complete" for D-117: Installed or Commissioned? Nothing changed. | 0 |
| 17 | grammar | D-123 cables pulled yes | set_answers | 0 |
| 18 | model-leftover | The Cat6A run in the IDF is labeled CAM-2-14. | would POST gpt-4.1-mini | 7088 |
| 19 | grammar | Door 4.2 lock installed yes | set_answers | 0 |
| 20 | grammar | D-124 all N/A | set_answers | 0 |

### Leftover reasons (why grammar refused)

| # | Text | Why leftover / ask |
| --- | --- | --- |
| 2 | Confirm power at door D-117. | Extra word `confirm`; line is `Power at the door` |
| 3 | Camera CAM-2-14 is mounted on the mullion. | Extra `mullion`; `mounted` is a line |
| 5 | The mullion at Door 4.2 is cracked. | Trade note, no checklist line |
| 6 | 310H-R1409 reader is kind of loose. | `kind of loose` is not an answer |
| 7 | Need to replace the lock at Door 4.2. | `need to replace` is not Y/N |
| 8 | VAV-12 on floor 2 is noisy. | **ask** — `noisy` treated as an entity candidate |
| 11 | Pull Cat6A to the IDF on level 2. | Trade note, no item |
| 12 | CAM-2-14 on the west mullion is aimed. | Extra `west mullion`; `aimed` is a line |
| 16 | mark D-117 complete | **ask** — `complete` is not this template's entity |
| 18 | The Cat6A run in the IDF is labeled CAM-2-14. | Trade note |

qwen2.5:1.5b on leftovers 2 and 3: wrong. Turn 2 set D-117 all-item Y (line null). Turn 3 set **D-117** N with a placeholder line, not CAM-2-14 Mounted. Do not swap leftover Talk to 1.5B.

### compactHistory

Mixed walk: **58 messages**, under `maxMessages: 60`, **did not fire**. Leftover-only (4 msgs/turn + ctx) would fire at **turn 15**. Watch-3 “compact at turn 16” is the all-model case only. Grammar skip is the Talk bill, not prefix cache.

Cloud 20-turn still parked (no OpenAI key). Comment on #2243.