# Watch 3 probe 2 — local model bake-off

Spend **$0**. Ollama on this VM: `qwen2.5:1.5b` (~1 s/line) and `qwen2.5:3b` (~3.3 s/line). No OpenAI/Groq keys. Local Supabase `127.0.0.1:54321` down.

Fixtures: 48 Talk gold lines (`phrases.json`) + 3 Walkthru walks (`walks.json`). Prompt is the **draft contract** (short tool enum + item list), not the 22k product tool dump. Cloud gpt-4.1-mini not scored.

## Survey Talk

Gold-ok includes leftover lines whose expected tool is `none`. **Designed** = 37 lines with an expected write/ask.

| path | gold-ok | designed tool-correct | leftover wrote a tool | invented item |
| --- | --- | --- | --- | --- |
| Product `planOfflineTurn` | 24/48 handled | 24/37 | leaves leftovers | 0 |
| Scratch grammar-v2 | **42/48** | **40 handled** | leaves leftovers | 0 |
| Local `qwen2.5:1.5b` T=0 JSON | 6/48 | **0/37** | 0/11 | 13 (stuffed the utterance into `item`, `tool=none` every time) |
| Local `qwen2.5:3b` T=0 JSON | 15/48 | **7/37** (3× undo, 2× set_entity, 2× set_answers) | 1/11 (`find_described` on p48) | 4 (`D-129` on p40; job has D-119) |
| Cloud gpt-4.1-mini | not run | — | — | — |

1.5B never picked a tool. 3B still misses `show_item`, most `set_answers`, both `ask`s, and Spanish. p40 hallucinated **D-129**.

## Walkthru Summary (3 walks)

| field | product fallback | rules (watch 2) | 1.5B | 3B |
| --- | --- | --- | --- | --- |
| ids | 2/9 (22%) | **9/9 (100%)** | 5/9 (56%) | 7/9 (78%) |
| rooms | 0/6 (0%) | **6/6 (100%)** | 2/6 (33%) | 5/6 (83%) |
| actions | 3/7 (43%) | **7/7 (100%)** | 6/7 (86%) | 3/7 (43%) |
| owners | 0/1 (0%) | **1/1 (100%)** | 1/1 (100%) | 0/1 (0%) |
| dues | 0/3 (0%) | **3/3 (100%)** | 3/3 (100%) | 2/3 (67%) |

Both models leaked the schema prompt into `ids`/`rooms` (`equipment/door tags`, `wing`, `stair`, `penthouse`, `floor/wing/floor`). Rules invent nothing.

## Takeaway

A 1–3B on the draft contract is **not** a replacement for grammar-v2 on Talk, and **not** a replacement for the Walkthru rule extractor. Use rules first. Keep a local model only after grammar ships, and only for leftover notes — this 3B did not write those leftovers.

No new GitHub issue (bake-off, not a product hole). Same as #2157 / Walkthu #795 / #797.

Raw: `watch3-bakeoff-1p5b.json` (1.5B) and `watch3-bakeoff.json` (3B).
