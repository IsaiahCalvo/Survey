# Pass 126 — right-click menus and toolbars

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P126ZIG307e` owner + viewer wiped. No Stripe. No real OAuth (Google/Microsoft hosts aborted). No paid APIs. No real email. No secret hunting.

## Custom vs native

| App | Surface | Kind | Acts on | Viewer | Closes after use | Edge |
| --- | --- | --- | --- | --- | --- | --- |
| Survey | Documents one file | Custom | That file (Rename opens Rename document, menu closes) | Rename/Share/Lock/Delete listed grey; Duplicate absent. Grey Rename click: toast “Only the owner can rename this”, no dialog | Yes | Menu stayed on screen |
| Survey | Documents two files (Shift-click) | Custom bulk | Both (`Delete 2 documents`, Duplicate, Move, Copy) | — | — | — |
| Survey | Documents unselected-while-selected | Custom | Switches to the file under the cursor | — | — | — |
| Survey | Issues owner | Custom | That issue (`Duplicate`, `Archive`) | No menu at all (items hidden, not greyed) | — | — |
| Survey | Markup, unselected | Custom **page** menu | Page (`Paste in place`, `Select all on page`, page insert/copy/rotate/delete) — not the rectangle under the cursor | — | — | On screen |
| Survey | Markup, selected | Native (no preventDefault) | Selection bar only (colour / width / copy / delete icons). No Cut/Copy/Paste mark menu | — | — | — |
| Survey | Empty PDF canvas | Not proven | Follow-up click landed on Home | — | — | — |
| Walkthu | Walk row | Custom | That walk (`Open`, `Rename…`, `Duplicate`, `Share…`, `Send to Survey`, `Send to Plot`, `Archive`, `Delete…`) | Archive grey; **Delete… still red** | Duplicate click closes the menu (then `Couldn’t duplicate`) | Edge click missed (no menu) |
| Walkthu | Pin / canvas / markup | Not reached | Add plan of a local PDF: `Could not prepare this upload` | — | — | — |
| Plot | Empty sheet | Custom | Sheet (`Resize everything on this Sheet by ratio`) | Plot has no viewer role | Yes (opens Resize dialog) | Corner click: native, no flip |
| Plot | Placed Block | Custom **two menus** | Stencil `Add Unplaced` stacked on `Resize this Block on this Sheet` + `Resize everything…` | — | Force-click did not open Resize this Block | — |
| Plot | Sheet tab | Custom (DOM `Duplicate…`) | Open tab (unselected tab is supposed to switch first) | — | — | Top-right chrome: native |
| Plot | File | Toolbar menu | Project (`Save now` Ctrl+S, `Add a Sheet`, `New Project…`, `Open another PLT…`) | — | **Stays open after Save now** | — |
| Plot | Stencil tile | Custom | `Add Unplaced` (also fires when the placed block is right-clicked) | — | Does not close when the sheet menu opens | — |

## Toolbar shortcuts vs real keys

| App | Control | Tooltip / title | Key pressed | Armed |
| --- | --- | --- | --- | --- |
| Survey | Rectangle | (chip not in frame; code badge `R`) | P then R | **Rectangle** (blue square). Pen then Rectangle both `aria-pressed` |
| Walkthu | Rectangle / Node | Not measured | Canvas never opened | — |
| Plot | Rectangle | `Rectangle — R` | R after T | Stayed **Trim** |
| Plot | Text box | `Text box — T` | T | **Trim** |
| Plot | Trim | `Trim — T` | T | **Trim** (`Click the piece to trim`) |
| Plot | Issue | `Issue a PDF of this set — Ctrl+P` | not pressed | — |
| Plot | Notes frame | `Notes frame — N` | not pressed | — |

Survey uses the shared tooltip chip. Plot uses native `title=` on tools, File, Issue, and zoom.

## Wording / order (same actions)

| Action | Survey file | Survey issue | Walkthu walk | Plot sheet / File |
| --- | --- | --- | --- | --- |
| Open | (double-click / Open file) | — | `Open` first | — |
| Rename | `Rename` | absent | `Rename…` | File: `Rename this Project` |
| Duplicate | absent on one file; `Duplicate` in bulk | `Duplicate` first | `Duplicate` | Tab: `Duplicate…`. File: none |
| Share | `Share` near the bottom | absent | `Share…` | absent |
| Send | `Send to Walkthru`, `Send to Plot` (grey for a viewer) | — | `Send to Survey`, `Send to Plot` | absent |
| Archive / Delete | `Delete` (archives) last, danger | `Archive` | `Archive` then `Delete…` | No Delete Sheet |
| Copy / Paste | `Copy` then grey `Paste` | absent | absent | File: none. Empty sheet: Resize only |

## Protected

Eddie editor on P13. Sample name `E2E Sample Project`. P19 0 rows. Leftover `e2e-p126-*` users 0. Plot jobs `P12Pass12Job` only. JWT 3600.
