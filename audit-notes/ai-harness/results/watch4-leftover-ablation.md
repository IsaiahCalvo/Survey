# Watch 4 — leftover ablation (strip extra words)

2026-12-07T15:43:25.643Z. Spend **$0**. Product `planOfflineTurn` on the 10 leftover/ask lines, then again after stripping extra words / mapping notes.

| Recovered to grammar | **10/10** |

| # | Original → leftover? | Stripped → | Recovered |
| --- | --- | --- | --- |
| 2 | Confirm power at door D-117. → leftover | D-117 power at the door yes → grammar (set_answers) | yes |
| 3 | Camera CAM-2-14 is mounted on the mullion. → leftover | CAM-2-14 mounted yes → grammar (set_answers) | yes |
| 5 | The mullion at Door 4.2 is cracked. → leftover | Door 4.2 note mullion cracked → grammar (add_note) | yes |
| 6 | 310H-R1409 reader is kind of loose. → leftover | 310H-R1409 note reader loose → grammar (add_note) | yes |
| 7 | Need to replace the lock at Door 4.2. → leftover | Door 4.2 lock installed no → grammar (set_answers) | yes |
| 8 | VAV-12 on floor 2 is noisy. → leftover | VAV-12 no unusual noise no → grammar (set_answers) | yes |
| 11 | Pull Cat6A to the IDF on level 2. → leftover | D-117 note pull Cat6A to the IDF → grammar (add_note) | yes |
| 12 | CAM-2-14 on the west mullion is aimed. → leftover | CAM-2-14 aimed yes → grammar (set_answers) | yes |
| 16 | mark D-117 complete → ask | mark D-117 Installed → grammar (set_entity) | yes |
| 18 | The Cat6A run in the IDF is labeled CAM-2-14. → leftover | CAM-2-14 note Cat6A run in the IDF → grammar (add_note) | yes |

Notes (`note X`) are grammar when the word `note` is said. Extra fillers (`confirm`, `mullion`, `kind of`, `west`) are what keep leftover Talk billed.