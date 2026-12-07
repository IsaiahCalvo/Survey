# Grammar-v2: the 8 unhandled lines (and 5 false hits)

Unhandled **8/48**. False hits (handled but not the expected tool) **5/48**.

## Unhandled (the 8/48)

| id | bucket | said | fix |
| --- | --- | --- | --- |
| p27 | described-item | smoke detector 4 third floor tested | Rule: kind-word + number + floor → find_described / planDescribedTurn. No model. |
| p40 | near-miss-tag | D one twenty nine, lock yes | Rule: if exactly one job tag shares the letter prefix and is ±10 on the number, snap to it and ask “D-119?”. Tiny model not required. |
| p41 | walkthru-sentence | Need to replace the lock at Door 4.2 | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |
| p42 | walkthru-sentence | Follow up on Rev. A drawings | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |
| p43 | walkthru-sentence | The reader is kind of loose at 310H-R1409 | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |
| p44 | walkthru-sentence | Like we said, Door 4.2 needs a closer | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |
| p45 | walkthru-sentence | Confirm power at door D-117 | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |
| p46 | walkthru-sentence | We should check CAM-12 tomorrow | Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines. |

**7/8 are leave-for-model by design** (p27 described item, p41–p46 Walkthru sentences). **1/8 is a real snap miss** (p40 D-129 vs D-119).

A 7B is not required for these 8. p40 = nearest-tag rule. p27 = described-item rule already in the live toolbox. p41–p46 = add_note on the tagged item.

## False hits

| id | expect | got | why | fix |
| --- | --- | --- | --- | --- |
| p29 | model | set_answers D-117 | like/kind of leftover words; leftoverPlan still set_answers D-117 | Strip like/kind of then set_answers only if a checklist line remains; else add_note. |
| p30 | model | set_answers D-117 | Spanish sí/jalados mapped by v2 lexicon into English yes → set_answers (original expect was model) | Leave Spanish / narrative lines as add_note, not set_answers. |
| p31 | model | set_answers D-117 | Spanish sí/jalados mapped by v2 lexicon into English yes → set_answers (original expect was model) | Leave Spanish / narrative lines as add_note, not set_answers. |
| p39 | set_answers | add_note CAM-5 | “Cam five, no power” became add_note not set_answers Power at the door | Map “no power” to checklist Power at the door = N (rule). |
| p48 | model | show_item Door 4.2 | Spanish mix snapped Door 4.2 show_item; expect model | Leave Spanish / narrative lines as add_note, not set_answers. |
