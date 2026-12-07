# Watch 4 — rewriteTalkTurn on the original 48 phrases

2026-12-07T16:37:07.831Z. Spend **$0**. Same job as pass 2 (`job.mjs`). Product `planOfflineTurn` unchanged.

| Path | Handled |
| --- | ---: |
| Product grammar | **24/48** |
| grammar-v2 scratch (pass 2) | **40/48** |
| rewriteTalkTurn + product | **42/48** |
| Δ vs 24 | **18** |
| Matched original expect | 31/48 |

Still leftover:
- **p27** (model): smoke detector 4 third floor tested → `smoke detector 4 third floor tested`
- **p34** (ask): D-117 complete → `D-117 complete`
- **p39** (set_answers): Cam five, no power → `CAM-5 power at the door yes`
- **p40** (set_answers): D one twenty nine, lock yes → `D one twenty nine, lock installed yes`
- **p42** (model): Follow up on Rev. A drawings → `Follow up on drawings`
- **p48** (model): Revisión A, puerta cuatro punto dos → `Revisión A, puerta cuatro punto dos`

Expect mismatches (handled but wrong, or leftover when expect was a tool):
- **p02** expect set_answers got grammar/add_note D-118
- **p06** expect set_entity got grammar/add_note D-117
- **p13** expect set_entity got grammar/add_note D-118
- **p17** expect set_answers got grammar/add_note AP-3
- **p19** expect set_answers got grammar/add_note FA-204
- **p29** expect model got grammar/set_answers D-117
- **p30** expect model got grammar/add_note D-117
- **p31** expect model got grammar/add_note D-117
- **p33** expect ask got grammar/add_note D-117
- **p34** expect ask got leftover/ 
- **p39** expect set_answers got leftover/ 
- **p40** expect set_answers got leftover/ 
- **p41** expect model got grammar/set_answers Door 4.2
- **p43** expect model got grammar/add_note 310H-R1409
- **p44** expect model got grammar/add_note Door 4.2
- **p45** expect model got grammar/set_answers D-117
- **p46** expect model got grammar/add_note CAM-12