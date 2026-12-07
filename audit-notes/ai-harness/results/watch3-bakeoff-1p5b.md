# Watch 3 probe 2 — local model bake-off

Spend **$0**. Local Ollama `qwen2.5:1.5b` on this VM. No OpenAI/Groq. Local Supabase down.
Fixtures: 48 Talk gold lines (`phrases.json`) + 3 Walkthru walks (`walks.json`).
Prompt is the **draft contract** (short tool enum + item list), not the 22k product tool dump.

## Survey Talk (48 gold lines)

| path | gold-ok (phrases.json expect) | leftover-useful | invented item |
| --- | --- | --- | --- |
| Product `planOfflineTurn` | 24/48 handled (watch 1) | n/a | n/a |
| Scratch grammar-v2 | **42/48** (40 handled) | n/a (leaves leftovers) | 0 |
| Local `qwen2.5:1.5b` T=0 JSON | **6/48** | **0/48** | 13 |
| Cloud gpt-4.1-mini | not run (no key, $0) | — | — |

Mean local latency **981 ms**/line. HTTP 48/48.

| id | expect | grammar | local tool / item | gold-ok | leftover-ok |
| --- | --- | --- | --- | --- | --- |
| p01 | set_answers D-117 | set_answers D-117 | none D-117 lock installed yes | false | false |
| p02 | set_answers D-118 | set_answers D-118 | none Door D one eighteen | false | false |
| p03 | set_answers D-118 | set_answers D-118 | none D-118 | false | false |
| p04 | set_answers D-117 | set_answers D-117 | none D-117 | false | false |
| p05 | add_note D-117 | add_note D-117 | none D-117 | false | false |
| p06 | set_entity D-117 | set_entity D-117 | none D-117 | false | false |
| p07 | show_item D-117 | show_item D-117 | none D-117 | false | false |
| p08 | undo_last_turn | undo_last_turn  | none  | false | false |
| p09 | undo_last_turn | undo_last_turn  | none  | false | false |
| p10 | undo_last_turn | undo_last_turn  | none  | false | false |
| p11 | set_answers D-117 | set_answers D-117 | none D-117 card reader installed no, lock installed yes | false | false |
| p12 | set_entity D-117 | set_entity D-117 | none D-117 | false | false |
| p13 | set_entity D-118 | set_entity D-118 | none D-118 | false | false |
| p14 | set_answers D-117 | set_answers D-117 | none D-117 | false | false |
| p15 | set_answers CAM-12 | set_answers CAM-12 | none CAM-12 | false | false |
| p16 | set_answers CAM-12 | set_answers CAM-12 | none CAM-12 | false | false |
| p17 | set_answers AP-3 | set_answers AP-3 | none AP-3 cable pulled yes | false | false |
| p18 | show_item FA-204 | show_item FA-204 | none FA-204 | false | false |
| p19 | set_answers FA-204 | set_answers FA-204 | none FA-204 | false | false |
| p20 | set_answers 310H-R1409 | set_answers 310H-R1409 | none 310H-R1409 | false | false |
| p21 | set_answers 310H-R1409 | set_answers 310H-R1409 | none 310H-R1409 | false | false |
| p22 | set_answers 310H-R1409 | set_answers 310H-R1409 | none 310H-R1409 | false | false |
| p23 | set_answers Door 4.2 | set_answers Door 4.2 | none Door 4.2 lock installed yes | false | false |
| p24 | set_answers Door 4.2 | set_answers Door 4.2 | none Door 4.2 | false | false |
| p25 | set_answers D-117 | set_answers D-117 | none D-117 lock installed yes | false | false |
| p26 | show_item SD-3-04 | show_item SD-3-04 | none SD-3-04 | false | false |
| p27 | none SD-3-04 | —  | none smoke detector 4 third floor | false | false |
| p28 | show_item VAV-12 | show_item VAV-12 | none VAV-12 | false | false |
| p29 | none D-117 | set_answers D-117 | none D-117 | true | false |
| p30 | none D-117 | set_answers D-117 | none Door 4.2 | false | false |
| p31 | none D-117 | set_answers D-117 | none D-117 | true | false |
| p32 | set_answers D-117 | set_answers D-117 | none D-117 cables no | false | false |
| p33 | ask D-117 | ask  | none D-117 | false | false |
| p34 | ask D-117 | ask  | none D-117 | false | false |
| p35 | set_answers D-119 | set_answers D-119 | none D-119 lock installed yes | false | false |
| p36 | show_item 310H-R1409 | show_item 310H-R1409 | none 310H-R1409 | false | false |
| p37 | set_answers D-117 | set_answers D-117 | none D-117 lock | false | false |
| p38 | set_answers D-117 | set_answers D-117 | none D-117 card reader | false | false |
| p39 | set_answers CAM-5 | add_note CAM-5 | none CAM-5 | false | false |
| p40 | set_answers D-119 | —  | none D-119 | false | false |
| p41 | none Door 4.2 | —  | none Lock at Door 4.2 | false | false |
| p42 | none Rev. A | —  | none Rev. A drawings | false | false |
| p43 | none 310H-R1409 | —  | none 310H-R1409 | true | false |
| p44 | none Door 4.2 | —  | none Door 4.2 | true | false |
| p45 | none D-117 | —  | none D-117 | true | false |
| p46 | none CAM-12 | —  | none CAM-12 | true | false |
| p47 | set_answers D-118 | set_answers D-118 | none D-118 | false | false |
| p48 | none Rev. A | show_item Door 4.2 | none Door 4.2 | false | false |

## Walkthru Summary (3 walks)

| field | product fallback | rules (watch 2) | local 1.5B |
| --- | --- | --- | --- |
| ids | 2/9 (22%) | 9/9 (100%) | 5/9 (56%) |
| rooms | 0/6 (0%) | 6/6 (100%) | 2/6 (33%) |
| actions | 3/7 (43%) | 7/7 (100%) | 6/7 (86%) |
| owners | 0/1 (0%) | 1/1 (100%) | 1/1 (100%) |
| dues | 0/3 (0%) | 3/3 (100%) | 3/3 (100%) |

Invented ids: Rev. A, equipment/door tags, spoken, equipment/door tags, door/rev A
Invented rooms (not in transcript): wing, stair, wing, stair, penthouse

### w1 — Level 2 doors, 12 minutes

ids hit Door 4.2, D-117 miss 310H-R1409
rooms hit level 2, east stair miss —
actions hit replace lock, confirm power D-117 miss closer before turnover
owners Maria dues tomorrow, before turnover

### w2 — Cameras and VAV, 8 minutes

ids hit CAM-12 miss VAV-12, AP-3, D-118
rooms hit — miss second floor, floor 2, mechanical penthouse
actions hit check CAM-12 tomorrow, follow up Rev. A miss —
owners — dues tomorrow

### w3 — Spanish mix, 6 minutes

ids hit D-117, Door 4.2 miss —
rooms hit — miss third floor
actions hit replace lock Door 4.2, confirm power D-117 miss —
owners — dues —

## Takeaway

A 1.5B on the draft contract is not a replacement for grammar-v2 on the 40 command lines.
Use rules first; keep a local model only if leftovers (notes / described items) beat grammar.
Walkthru notes: rules already 100% on IDs/rooms/owners; 1.5B is a quality regression if it invents rooms.
No new GitHub issue (bake-off, not a product hole). Cloud gpt-4.1-mini not scored ($0).
