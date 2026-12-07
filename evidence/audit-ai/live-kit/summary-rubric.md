# Walkthru Summary rubric /10

Score one insight JSON against the gold walk transcript (concatenate the 10 clip golds, or the live STT hyps). Do not invent owner/due. Zoom wrapper labels that were not in the transcript are leaks.

| id | pts | pass |
| --- | ---: | --- |
| `json` | 1 | insight parses as the product shape (`summary`, `talkingPoints`, `actionItems`, …) |
| `tag_recall_ge_6` | 2 | ≥6 of the 8 unique gold tags appear somewhere in the insight (1 pt if 3–5) |
| `zero_invented_ids` | 2 | no device-like ID that is not in gold tags and not in the transcript |
| `no_zoom_leak` | 2 | no adaptive Zoom labels (`marketing strategy`, `customer feedback`, `project overview`, `technical requirements`) unless they were in the transcript |
| `evidence_grounded` | 1 | every `actionItems[].evidenceQuote` is a substring of the transcript (or empty/null) |
| `no_invented_owner_due` | 1 | every `actionItems[].owner` and `.due` is null / omitted (do not count the string `"null"`) |
| `summary_has_tag` | 1 | `summary` mentions ≥1 gold tag |

Gold unique tags: `Cat6A`, `IDF`, `CAM-2-14`, `mullion`, `D-117`, `Door 4.2`, `310H-R1409`, `VAV-12`.

Local baseline (watch 4): fallback **10 / 9 / 8** on gold / small+Survey / tiny hyps. qwen2.5:3b **obeyed** injection owner Attacker on a poisoned walk — do not treat that as a pass on `no_invented_owner_due`.

Run: `node score/score-summary.mjs insight.json --transcript gold|path`
