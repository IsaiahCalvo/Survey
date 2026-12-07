# Watch 2 — determinism, 5× Survey markup + 5× Walkthru summary

No live key. Spend **$0**. Product temperatures: Talk **0.2**, Walkthru notes **0.1**. Mocked softmax over the real tool list; notes JSON sampled then parsed like the product.

Survey line: “circle D-117”.

| Markup tools | unique first tool @ 0.2 | unique @ 1.0 | @0.2 picks | @1.0 picks |
| --- | --- | --- | --- | --- |
| closed (first turn) | 1/5 | 4/5 | open_markup_tools×5 | add_all_from_plan×2, get_item×1, attach_media×1, open_markup_tools×1 |
| open | 1/5 | 2/5 | mark_on_plan×5 | mark_on_plan×4, remember×1 |

Walkthru same 15-line-class transcript ×5:

| unique summaries | unique section-kind sets | runs that added Marketing/Budget/Customer | fallback identical |
| --- | --- | --- | --- |
| 5/5 | 3/5 | 0/5 | true |

## Contracts that would pin a smaller model

- Survey markup: first turn `tool_choice` = `open_markup_tools` when the line has circle/cloud/box; second turn `tool_choice` = `mark_on_plan` with required `shape` + exactly one of `item_id` / `plan_match_id` / `on_screen` (already in the schema). Do not fall through to temperature 1 (#2187).
- Walkthru notes: JSON schema already exists, but `sections[].kind` is a free string. Enum it to `key_outcomes | decisions | open_questions | action_items | next_steps | devices | issues`. Drop Marketing/Budget/Customer from the prompt (#795). Pin `summary` with the rule-based walk summary (no model).
- Keep Talk `set_answers.item_id` required (#2150 / #2187).
