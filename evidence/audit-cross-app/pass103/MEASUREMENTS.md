# Pass 103 — device schedule accuracy

Local e2e only. Survey `ea0896ff0` :5173, Walkthu `e3d5943` :3000, Plot `2671aee1f` :5174. JWT `expires_in=3600`. Did not use production. Did not open Plot Sign in or the production ref. No Stripe. Vault testers untouched. P12Pass12Job never opened. Throwaway `P103ZIG307e` wiped (leftover users/projects/jobs 0). Eddie editor on P13. E2E Sample Project named. P19 empty name.

Throwaway Plot job: 3 sheets (B1/B2/B3), 26 devices. Duplicate of model C, edge drops, Duplicate Sheet bring-devices (copy), gap delete C-1-02, resequence delete D-1-01, Unplaced C-3-02, description rename Lobby renamed, motion/furniture off Camera/Door/Patching.

## Plot schedules vs placed

| Surface | Camera | Door | Patching |
| --- | --- | --- | --- |
| Placed / model | 6 (C-1-01, C-1-03 gap, C-2-01, C-2-02, C-3-01, C-3-02 Unplaced) | 7 (CR/D/DC floors 1–2 + D-3-01; D-1-02 resequenced to D-1-01) | 15 IP rows; no D/CR/DC/MD/FN |
| Dock DOM | match | match | match (location vs sheet) |
| Rail counts | 6 / 7 / 15 | | |
| UI Export .xlsx | Tag/Type/Sheet/Description; 6 camera rows match | 7 door rows | 15 patching tags |
| Issue PDF (3 pages, before opening Patching) | Viewport labels match the sheet (C-1-01 and C-1-03 on B1; no C-1-02; Unplaced omitted) | D-1-01 on B1 | IP labels on sheets |
| Opening Patching Schedule | Adds D/PS1 (Issue becomes 4 Arch D Sheets) | | |

Duplicate Sheet copies C-1-01+C-1-03 to C-2-01+C-2-02 (gap filled) and copies “Lobby renamed”.

Camera/Door dock at 1440×900 shows only the first row. Table wrap does not scroll. C-1-03 gap and Unplaced C-3-02 exist in the DOM and xlsx, not on screen.

Delete C-1-03 Leave a gap: rail 6→5 and Patching 15→14, no orphan tag. Ctrl+Z restores C-1-03 on the sheet and closes the schedule dock.

Paste two C-1-01 rows: “Tag C-1-01 appears twice in Excel”.

## Survey / Walkthu

Linked `plot.jobs` (3 sheets, 26 devices): Survey Files shows job name only, no Camera/Door tags, no device count. After `devices` 26→21, UI unchanged. Walkthu Plot drawings 1: job name + “Saved locally in Plot — open in Plot to sync”. Walk viewer did not show stop titles C-1-01 / C-1-02 / D-1-01 on the fixture plan.

## Attest

JWT 3600. leftover users 0, leftover projects 0, leftover plot.jobs 0. Eddie editor. Sample named. P19 empty. Plot-jobs after wipe: P12Pass12Job only.
