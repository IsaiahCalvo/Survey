# Pass 135 — saved markup styles, stamps, tool presets and symbol/mark libraries

Local e2e only. Throwaway owner / editor / viewer. Vault testers untouched. JWT 3600. leftover 0 after wipe. Plot jobs left: P12Pass12Job only. Eddie still editor on P13. E2E Sample Project name unchanged. P19 project row count 0. Never opened P12Pass12Job. No Stripe, no production writes, no OAuth. production ref never opened.

SHAs: Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

Flags (localStorage overrides): `mark-library`, `review-stamps`, `stamp-tool`, `pen-types`, `line-endings`, `suite`.

Templates were Pass earlier; this pass did not open the template editor.

## Scope (what the UI says)

| Library | Where | Scope words | Who |
| --- | --- | --- | --- |
| Hub Library | Home → Library | **My library** / **Company library** tabs | Per-person vs per-company. Company tab only after joining a company. |
| Drawing mark library | Viewer left rail → Library | **Personal** / **Project** / **Stamps** | Personal = only you. Project = everyone on the project can place; author or project owner can change. Stamps = built-in. |
| Plot Stencil | Job left rail | **Search Blocks** + category heads | Per-job built-in blocks in the `.plt` file. Not cloud. |
| Walkthru pins | Walk chrome Node/Pin | No separate library | Node types live on the walk/template. Empty walk has no legend. |

Pen types / line endings are last-used style pickers, not named saved presets.

## Survey hub Library (Categories)

Owner My library: **Categories 104** (P135 Camera + 1 type P135 PTZ + 100 bulk). **No search field.** First screen is Camera then bulk 001–016. 120-character names and rename targets sit below the fold.

Company library (owner): Categories 1 — P135 Co Camera / P135 Co Dome.

Editor: My library empty (“Your library is empty”). Company library shows P135 Co Camera. Per-person vs per-company holds.

Viewer (company member, project viewer): Company library still shows P135 Co Camera.

## Survey drawing mark library

110 Personal items (105 bulk + named). Search your library finds P135-Keep-red, P135-Long (truncated with ellipsis), P135-Dup-me.

CRUD: Rename (search for old name then says Nothing matches; P135-Renamed present after reload). Duplicate toasted Made “P135-Dup-me copy”. Delete toasted Deleted “P135-Delete-me” Undo. No drag reorder; sorts are Recently used / Name / Newest.

Project tab: P135-Editor-item and P135-Project-shared. Search placeholder “Search P135ZIG307e job library”.

Stamps tab: twelve built-in review stamps. Copy to personal toasted Copied “Approved” to your library.

Place: P135-Keep-red lands as a selected red rectangle in the middle of the page. After SQL-editing that item’s stroke to blue and reload: **tile is blue, placed mark stays red**.

Export library: `2026-12-14 Marks.surveymarks` 37161 bytes. Import to library toasted **Imported 110 items**. Persist after reload and in a second browser.

Editor Personal: empty (owner items hidden). Editor Project: shared tiles. More on owner item: Rename/Labels/Delete grey; Place, Duplicate, Copy to personal, Export on.

Viewer: View-only access banner. Project tiles still listed. More still offers **Place in the middle of the page** (Rename/Delete grey).

## Walkthru

P135-W1: “This walkthrough is empty. Add a floor plan to get started.” Node tool in chrome. No pin/symbol library on an empty walk. No Survey drawing shown here (import still the #1054 surface; not a new library upload).

## Plot

P135ZIG307e Stencil: Search Blocks, CAMERAS / DOORS / MOTIONS / BUTTONS, 13 built-in blocks. Right-click Camera C → **Add Unplaced** only. No save-custom-block. Job-local, not per-user/company.

## Cross-app same symbol

Could not show the same Survey library mark inside Walkthru or Plot this pass: Walkthu had no plan, Survey→Walk import is still #1054, Plot underlay is a local PDF not a Survey library tile. Stencil Camera C is a Plot-native figure, not a Survey mark-library payload.

## Attest

leftover e2e-p135 0. leftover mark_library_items P135% 0. leftover library_entries P135% 0. Eddie editor. Sample name E2E Sample Project. JWT 3600. Plot jobs: P12Pass12Job only.
