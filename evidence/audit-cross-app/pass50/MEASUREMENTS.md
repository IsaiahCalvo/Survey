# Pass 50 — undo, redo, and getting things back

Local e2e only. Olive Owner + Eddie Editor (Vault testers). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on `:5174`. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Throwaway **P50ZIG307e**. Harness patches were not applied. Kong `:54421`. Protected projects were not left archived. E2E Sample Project, P13 (Eddie editor), P19 pin intact. Throwaway rows 0 at the end.

## Timings

| Event | ms |
| --- | --- |
| Sign-in (Survey×2, Walkthu×2, Plot load) | 14460 |
| Issue Ctrl+Z (keyboard) | 10 |
| Olive Ctrl+Z after Eddie overwrite | 20 |
| Archive toast Undo | 79 |
| Delete 5 s toast Undo | 71 |
| 22 PDF text placements | 15766 |
| 12× Ctrl+Z on PDF | 1147 |
| 5× toolbar Redo | 8617 |
| PDF reload | 1694 |
| Send to Walkthru click | 2530 |
| archive_project RPC | 25 |
| restore_project RPC | 13 |
| 22 Walk draw strokes | 4857 |
| Walk reload | 2053 |
| Photo HEAD (restore) | 7 |
| PDF HEAD (restore) | 4 |

## Issue title Ctrl+Z

Olive saved `P50ZIG307e after-save` (SQL). Ctrl+Z in the field restored `P50ZIG307e issue` in the box; SQL stayed `after-save` until Enter. Enter wrote **`P50ZIG307e issue`** back. No toast. Same as #2482.

Eddie then saved **`P50ZIG307e eddie-overwrite`**. Olive Ctrl+Z + Enter wrote **`P50ZIG307e issue`** over Eddie’s title. SQL **`issue`**. Olive UI **`issue`**. Eddie UI still **`eddie-overwrite`**. No toast. Collaborator work is gone.

## Archive / delete toasts

Archive ISS-2: SQL `archived_at` set in ~900 ms. Toast **Issue archived · Undo**. Undo **79 ms** cleared `archived_at`. Row stayed. Sample project not archived.

Delete is only on archived rows. Archive → list menu **Show archived issues (1)** → Delete. Toast **Issue deleted · Undo**. Undo **71 ms**. SQL count **1** after 5 s (row kept). Second issue: same Delete, no Undo, **5500 ms** later count **0**.

## PDF markup 22 steps

Text tool, 22 placements (**15766 ms**). Toolbar Undo **enabled**. `doc_yjs_updates` **0**, `document_annotations` **0**. 12× Ctrl+Z (**1147 ms**) emptied the stack (Undo disabled, Redo enabled). Toolbar Undo already empty. 5× Redo (**8617 ms**) re-enabled Undo. Reload **1694 ms**: Undo **disabled**, Yjs still **0**. Ctrl+Z after reload no-op. Marks never left the tab.

## Send then undo

**Send to Walkthru** → **Preparing the project for Walkthru…** then **The project transfer could not be completed.** Walk count 5 = 5. Links 1 = 1. Ctrl+Z: Undo **disabled**. Send did not land and did not reverse.

## Archive Restore vs SQL / storage

Before: items 4, comments 1 (`P50 keep this comment`), photos 1, links `[{document_id}]`, docs 1, walk link 1. Photo HEAD **200**, PDF HEAD **200**.

`archive_project` **25 ms**: `user_archived_at` set, document_count 1. Children still there. Storage still **200**. Archive list: **P50ZIG307e proj**, 1 document, 30 days.

`restore_project` **13 ms**: archive columns cleared. Same comments, photos, links, docs, walk link. Storage still **200**. UI: Photos tile **1 of 1**, issue title + Discussion comment + linked `sheet.pdf`. Restore is a flag flip, not a partial copy. Markup had nothing in Yjs to bring back.

## Walkthu

Draw tools open. 22 strokes (**4857 ms**) on the plan. Undo stayed **disabled**. Reload **2053 ms**: still disabled. Pin popup-title never mounted (`hasTitle` 0). SQL pin title unchanged. Same empty stack as #846, and this pass never got a step onto the stack.

## Plot

Local home. Sign in **false**. Recent lists **P12Pass12Job · P12Pass12Plot.plt**. Did not click it. Did not click New Project on the follow-up. No Undo on the landing card.

## Cleanup

Throwaway projects 0, walks 0, items 0. Sample `arch=false`. P13 Eddie `editor`. P19 `P19 Camera pin`.
