# Determinism (mocked model, temperature > 0, 10×)

Same line through the **product Talk path**: `tool_choice: auto`, `temperature: 0.2`, tools from `buildSurveyAgentTools`. The model is a softmax over those tool descriptions (no live key). First sampled tool is then run through `runSurveyAgentTurn`.

## “D-117 lock installed”

Greedy (T=0): `set_answers`. Grammar-v2: `set_answers` (handled true).

At product **T=0.2**, first tool differed in **0/10** runs.

| first tool @ T=0.2 | n |
| --- | --- |
| `set_answers` | 10 |

| writes | n |
| --- | --- |
| m117:D-117: Lock installed = Y | 10 |

At T=1.0, first tool differed in **5/10** (`set_answers`×5, `find_items`×2, `attach_media`×1, `walk_summary`×1, `show_item`×1).

## “D-117”

Greedy (T=0): `find_items`. Grammar-v2: `show_item` (handled true).

At product **T=0.2**, first tool differed in **0/10** runs.

| first tool @ T=0.2 | n |
| --- | --- |
| `find_items` | 10 |

| writes | n |
| --- | --- |
| (none) | 10 |

At T=1.0, first tool differed in **8/10** (`get_item`×2, `forget`×1, `survey_status`×1, `walk_summary`×1, `create_item`×1, `tidy_notes`×1, `find_items`×1, `move_item`×1, `read_scanned_pages`×1).

## “it's done”

Greedy (T=0): `set_entity`. Grammar-v2: `leave for model` (handled false).

At product **T=0.2**, first tool differed in **0/10** runs.

| first tool @ T=0.2 | n |
| --- | --- |
| `set_entity` | 10 |

| writes | n |
| --- | --- |
| m117:D-117: entity Complete | 10 |

At T=1.0, first tool differed in **7/10** (`set_entity`×3, `find_on_plan`×1, `survey_status`×1, `walk_summary`×1, `rename_item`×1, `set_answers`×1, `find_described`×1, `add_all_from_plan`×1).

## What would pin it
- Run grammar-v2 / planOfflineTurn first; only leftover lines go to the model (40/48 already).
- When grammar matches a record line, set tool_choice to {type:"function", function:{name:"set_answers"}} instead of auto.
- Mark set_answers parameters required: ["item_id","answers"] with additionalProperties false (OpenAI strict tools). Groq already 400s a call that does not fit; a required item_id stops item_name drift (#2150).
- Walkthru Summary already uses json_schema on OpenAI; Gemini is responseMimeType JSON only. Keep keys required; pin wording with the pass-3 rule summary.
- temperature 0 on Talk when the grammar did not match, or drop temperature (some Groq models refuse 0.2 and the server already retries without it).

Product today: Talk `tool_choice: auto` + `temperature: 0.2` and no json_schema. Groq retries one malformed tool call (`isRejectedToolCall`) — that pins **args shape**, not **which tool**. If the host **refuses 0.2**, the server deletes `temperature` and the provider default is **1** (`refusesTemperature` in `aiCredit.js`; test quote: “Only the default (1) value is supported.”). That is the live path that matches the T=1.0 rows above.

Walkthru Summary already has OpenAI `json_schema`; Gemini is JSON mime only. #2150 is item identity; this probe is first-tool identity.

“it's done” named no tag; the mock filled `m117` so the write column for that line is not a real item pick.
