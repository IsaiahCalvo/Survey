# Scratch grammar v2 vs the same 48 commands

Baseline product grammar: **24/48**. This scratch path: **40/48**.
Matched the original expected tool/ask/leave-for-model: **42/48**.

| id | expect | handled | ok | via | tool | item |
| --- | --- | --- | --- | --- | --- | --- |
| p01 | set_answers | true | true | planOfflineTurn | set_answers | D-117 |
| p02 | set_answers | true | true | planOfflineTurn | set_answers | D-118 |
| p03 | set_answers | true | true | planOfflineTurn | set_answers | D-118 |
| p04 | set_answers | true | true | planOfflineTurn | set_answers | D-117 |
| p05 | add_note | true | true | planOfflineTurn | add_note | D-117 |
| p06 | set_entity | true | true | planOfflineTurn | set_entity | D-117 |
| p07 | show_item | true | true | planOfflineTurn | show_item | D-117 |
| p08 | undo_last_turn | true | true | planOfflineTurn | undo_last_turn |  |
| p09 | undo_last_turn | true | true | planOfflineTurn | undo_last_turn |  |
| p10 | undo_last_turn | true | true | planOfflineTurn | undo_last_turn |  |
| p11 | set_answers | true | true | planOfflineTurn | set_answers | D-117 |
| p12 | set_entity | true | true | planOfflineTurn | set_entity | D-117 |
| p13 | set_entity | true | true | planOfflineTurn | set_entity | D-118 |
| p14 | set_answers | true | true | planOfflineTurn | set_answers | D-117 |
| p15 | set_answers | true | true | planOfflineTurn | set_answers | CAM-12 |
| p16 | set_answers | true | true | implied_yes | set_answers | CAM-12 |
| p17 | set_answers | true | true | planOfflineTurn | set_answers | AP-3 |
| p18 | show_item | true | true | planOfflineTurn | show_item | FA-204 |
| p19 | set_answers | true | true | planOfflineTurn | set_answers | FA-204 |
| p20 | set_answers | true | true | planOfflineTurn | set_answers | 310H-R1409 |
| p21 | set_answers | true | true | planOfflineTurn | set_answers | 310H-R1409 |
| p22 | set_answers | true | true | planOfflineTurn | set_answers | 310H-R1409 |
| p23 | set_answers | true | true | planOfflineTurn | set_answers | Door 4.2 |
| p24 | set_answers | true | true | planOfflineTurn | set_answers | Door 4.2 |
| p25 | set_answers | true | true | planOfflineTurn | set_answers | D-117 |
| p26 | show_item | true | true | planOfflineTurn | show_item | SD-3-04 |
| p27 | model | false | true |  |  |  |
| p28 | show_item | true | true | planOfflineTurn | show_item | VAV-12 |
| p29 | model | true | false | leftover | set_answers | D-117 |
| p30 | model | true | false | leftover | set_answers | D-117 |
| p31 | model | true | false | planOfflineTurn | set_answers | D-117 |
| p32 | set_answers | true | true | leftover | set_answers | D-117 |
| p33 | ask | true | true | planOfflineTurn | ask |  |
| p34 | ask | true | true | leftover | ask |  |
| p35 | set_answers | true | true | planOfflineTurn | set_answers | D-119 |
| p36 | show_item | true | true | planOfflineTurn | show_item | 310H-R1409 |
| p37 | set_answers | true | true | leftover | set_answers | D-117 |
| p38 | set_answers | true | true | leftover | set_answers | D-117 |
| p39 | set_answers | true | false | leftover | add_note | CAM-5 |
| p40 | set_answers | false | false |  |  |  |
| p41 | model | false | true |  |  |  |
| p42 | model | false | true |  |  |  |
| p43 | model | false | true |  |  |  |
| p44 | model | false | true |  |  |  |
| p45 | model | false | true |  |  |  |
| p46 | model | false | true |  |  |  |
| p47 | set_answers | true | true | implied_yes | set_answers | D-118 |
| p48 | model | true | false | planOfflineTurn | show_item | Door 4.2 |

Still unhandled:

- p27 (model): smoke detector 4 third floor tested
- p40 (set_answers): D one twenty nine, lock yes
- p41 (model): Need to replace the lock at Door 4.2
- p42 (model): Follow up on Rev. A drawings
- p43 (model): The reader is kind of loose at 310H-R1409
- p44 (model): Like we said, Door 4.2 needs a closer
- p45 (model): Confirm power at door D-117
- p46 (model): We should check CAM-12 tomorrow
