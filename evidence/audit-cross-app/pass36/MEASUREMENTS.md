# Pass 36 — two people editing the same thing at once

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (`main`). Plot live branch is at `57fab2eec`; this pass never opened that Sign in path (production ref).

Throwaways **P36ZIG307e** and **P36bZIG307e**. None left. P13 Eddie still editor. E2E Sample Project intact. P13 pin still `P19 Camera pin`.

No product patches. No production writes.

## Who wins / loser told / silent loss / wait

| Surface | Who wins | Loser told? | Silent loss | Other person waits |
|---|---|---|---|---|
| Survey issue title + description, both press Enter | Last write (Eddie) | No toast | Olive’s title and description stay on her tab, gone after reload | Live **8 s miss**. Reload **4265 ms** then shows the saved row |
| Survey PDF markup, both type text | Both marks kept (different boxes) | Eddie: **Live sync is offline**. Olive: no banner | `document_annotations` / `doc_yjs_*` stayed **0** at save time | Eddie did not see Olive’s text for **8 s**. Reload **3604 ms** then both marks. Olive’s open tab later showed Eddie’s mark without a reload |
| Walkthu pin title on a walk shared to the Survey project | Olive’s saved title (`v=1`). Eddie’s popup still showed the old name | No conflict UI. `sync_conflicts` **0**. Toast was **Loading annotations…** | Eddie’s typed title did not bump version | Olive did not see Eddie’s title for **6 s**. Reload still Olive |
| Survey document rename while Walkthu project + Survey PDF tab + Plot home open | SQL name is the new name | No toast | Open Survey tab kept **sheet.pdf**. Walkthu list kept **sheet.pdf** until reload | Walkthu live **8 s miss**. Reload **4633 ms** then **renamed.pdf**. Plot local home never listed it |

## Issue (P36b)

Olive save **25 ms**, SQL `P36bZIG307e olive live`. Eddie’s open Issues drawer and list still `P36bZIG307e issue` at **8000 ms**. Reload **4265 ms**: list and drawer `olive live`.

Then both typed title + description and pressed Enter together. SQL `P36bZIG307e EDDIE-WIN|EDDIE DESC`. Olive’s drawer still `OLIVE-WIN` / `OLIVE DESC`. Eddie’s drawer `EDDIE-WIN` / `EDDIE DESC`. Clash toasts empty. Eddie reload: list `EDDIE-WIN`. Olive’s description is gone.

## Markup (P36)

Copied P13 `clickable-link-test.pdf` into the throwaway. Both opened it.

Eddie banner: **Live sync is offline** — other people’s changes won’t appear, edits stay on this device. Olive had no banner. Olive typed `P36ZIG307e mark`. Eddie typed `P36ZIG307e eddie-mark`. Counts: annotations **0→0**, `doc_yjs_updates` **0→0**, `doc_yjs_state` **0**.

Eddie 8 s: only his own text. Olive’s still-open tab later showed both boxes. Eddie reload **3604 ms**: both boxes, banner still up.

## Walk pin (P36b)

Claimed `walkthrough_shares` editor row for Eddie. Floor + Camera type + pin on a copied plan. Both saw the pin.

Olive popup → `P36bZIG307e OLIVE PIN` (SQL `v=1`). Eddie popup stayed `P36bZIG307e pin`. SQL after Eddie still Olive `v=1`. `sync_conflicts` **0→0**. Olive 6 s: no `EDDIE PIN`. Reload SQL still Olive.

## Document rename (P36)

Olive REST `PATCH documents.name` **200** in **47 ms** (same write as a saved Files rename). SQL `P36ZIG307e renamed.pdf`.

Eddie Walkthu project **Survey documents** still `sheet.pdf` at **8000 ms**. Reload **4633 ms**: `renamed.pdf`. Olive’s open PDF tab stayed `sheet.pdf`. Survey Files after Home then reload: `renamed.pdf`.

Plot `main` local home: **New Project / Open… / P12Pass12Job**. No Kal Voe session. Did not open Sign in (production ref). Rename never appears there.

## Protected state

- Eddie on P13: `editor`
- Eddie on E2E Sample Project: `editor`
- P13 pin title: `P19 Camera pin`
- Throwaway projects / walks / documents / storage objects: **0**
