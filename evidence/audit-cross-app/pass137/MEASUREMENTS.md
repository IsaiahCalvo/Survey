# Pass 137 — device counts and schedules staying correct

Local e2e only. Throwaway Plot job P137ZIG307e plus throwaway Survey/Walkthu hub. Vault testers untouched. JWT 3600. leftover 0 after wipe. Plot jobs left: P12Pass12Job only. Eddie still editor on P13. E2E Sample Project name unchanged. P19 project row count 0. Never opened P12Pass12Job. Never opened P19 Camera pin. No Stripe, no production writes, no OAuth. production ref never opened.

SHAs: Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

Browser timezone: America/New_York. VM `date` UTC.

## Known sequence

Seeded `.plt` with 3 sheets (A1 Level 1, A2 Level 2, A3 Level 1 East) and 8 unique devices: C-1-01 A1, C-1-02 A1, D-1-01 A1, CR-1-01 A1, C-2-01 A2, C-2-02 A2, C-1-03 A3, C-1-04 unplaced. `plot.jobs` catalog `sheets=3 devices=8`. Typed Description **P137 lobby** on C-1-01. Exported Camera Schedule `.xlsx`. Put Patching on sheet (PS1). Extra stencil drop. Delete / Undo / Redo. Duplicate Sheet click. Issue PDF. Survey Files. Walkthu Plot drawings. Wipe.

UI Delete/Undo/Redo did not change device count (no device selected; Undo/Redo hit a schedule cell). Duplicate Sheet opened the File menu, not the dialog. Extra drop did not increment (Place floor plan overlay).

## Plot rail vs disk vs canvas

| Source | Count |
| --- | --- |
| `.plt` devices | 8 unique tags |
| Unplaced | C-1-04 |
| Schedules rail | Camera 6 rows · Door 2 rows · Patching 6 rows |
| A1 canvas | C-1-01, C-1-02, D-1-01, CR-1-01 |
| A3 canvas | C-1-03 |
| Layers | names only, no per-layer counts |
| Title block | Sheet 3 of 3, Issued 3 Arch D Sheets, no camera/door totals |

Rail matches disk: 6 cameras (including unplaced) / 2 door+reader / 6 patchable cameras.

## Camera / Door / Patching docks

Camera Schedule dock: only **C-1-01** fully visible. Stencil Motions/Buttons bleed through. DOM still has C-1-01 … C-2-02 (6 unique). After Description **P137 lobby**, dock did not reload and still hid later rows.

Door Schedule dock: only **CR-1-01** fully visible. Canvas still shows D-1-01 and CR-1-01. Rail 2 rows.

Patching Put on sheet created **PS1** (Sheet 4 of 4). Sheet table shows C-1-01 (P137 lobby, A1) and the top of C-1-02. Dock tag cell cut to **C**. Rail still 6 rows.

## Exports

Camera Schedule **Export .xlsx** `P137ZIG307e Camera Schedule.xlsx` **1780 bytes**, 7 sheet rows:

| Tag | Type | Sheet | Description |
| --- | --- | --- | --- |
| C-1-01 | C | A1 | P137 lobby |
| C-1-02 | C | A1 | |
| C-1-03 | C | A3 | |
| C-1-04 | C | Unplaced | |
| C-2-01 | C | A2 | |
| C-2-02 | C | A2 | |

Matches disk tags and Unplaced. Headers Tag / Type / Sheet / Description.

Issue PDF `P137ZIG307e.pdf` **18381 bytes**, **3** Arch D pages. Dialog: **This Issue is 3 Arch D Sheets**. Placed tags only: A1 C-1-01 C-1-02 D-1-01 CR-1-01; A2 C-2-01 C-2-02; A3 C-1-03. Unplaced **C-1-04** absent. Camera/Door/Patching docks (6/2/6) are not printed pages. PS1 tab was gone at Issue time (A1 A2 A3 only).

Footer after a Type edit: **C-1-01 has unknown Type CX** (red). Type cell still shows C. Tag stayed unique.

## Survey / Walkthu

Survey Files: Plot **P137ZIG307e** + Open Plot / Open in Plot to export. No 3 sheets / 8 devices / 6 cameras. Walkthru P137-W1 **0 drawings 0 nodes**. Files 0.

Walkthu Plot drawings 1: name P137ZIG307e, **Saved locally in Plot — open in Plot to sync**. No tags or counts. P137-W1 **This walkthrough is empty**. No Plot camera pins. P19 not opened.

## Attest

leftover e2e-p137 0. leftover plot.jobs P137 0. Eddie editor. Sample name E2E Sample Project. JWT 3600. Plot jobs: P12Pass12Job only. Mailpit 0.
