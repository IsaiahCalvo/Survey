# Watch 3 probe 5 — Talk tool permissions vs #2184

Spend **$0**. No live model. Drove `createSurveyAgentToolbox` + `buildAnnotationTools` with a fake drawing. Local stack down.

## What Talk can do without a person tapping Yes

| action | in Talk? | confirm | person Yes card | Undo card |
| --- | --- | --- | --- | --- |
| Delete Survey marker | **no** (WebMCP only) | model `confirm` on WebMCP | no | n/a |
| Delete annotation | markup tools, but extraTools always bound | model `confirm: true` | **no** | no (string only) |
| Rename item | **always** | **none** | no | **no** |
| Move item | **always** | **none** | no | **no** |
| Share / invite a person | **no tool** | — | — | — |
| Export summary | `walk_summary save:true` | none | no | n/a |

Drove it: rename wrote `D-117-RENAMED`. Move wrote page 1. `delete_annotation` without confirm: kept (true). With `confirm: true`: deleted (true) even though this turn never called `open_markup_tools`. `delete_marker` / `share_document` / `invite_collaborator`: unknown tool.

## Cross-check #2184

- Server tool list hides markup until `open_markup_tools` (`markupOpenInTurn` on a user-only turn=false, after open=true).
- Client still binds every annotation executor when the flag is on (`extraTools: annotations ? buildAnnotationTools(...) : []`).
- `confirm` is still a boolean the model sets. No Yes card. **#2184 still true.**
- System prompt still: “When they tell you to do something, do it; don't ask to confirm.”

## New vs #2184

`rename_item` and `move_item` are always in the Talk list. They call `patchItem` with **no confirm and no `change` object**, so chat Undo does not cover them (unlike `set_answers`, #2215). Share of the drawing / an invite is not a Talk tool. `walk_summary save:true` can open the device share sheet for the **summary text**, not a collaborator invite.

Walkthru Summary / Transcribe have no delete, rename, move, or share tools.
