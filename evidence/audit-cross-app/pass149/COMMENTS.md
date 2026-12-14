# Pass 149 — on-canvas multi-select

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused.

## GitHub

- New [Survey #2625](https://github.com/IsaiahCalvo/Survey/issues/2625): Shift-click and Select-tool click do not pick marks; Cloud-armed Shift-click leaves only the new Cloud. Marquee, Ctrl+A, group copy, and group delete work.
- New [Walkthu #1087](https://github.com/IsaiahCalvo/Walkthu/issues/1087): Ctrl+A selects pins on other floors; Delete on that set drops some then a single-node confirm; undo does not restore.
- Comment [Survey #2556](https://github.com/IsaiahCalvo/Survey/issues/2556): group Ctrl+C/V after Ctrl+A copies the set (4→8).
- Comment [Walkthu #421](https://github.com/IsaiahCalvo/Walkthu/issues/421) (closed): Shift-click and marquee now pick two L1 pins.
- Comment [Plot #950](https://github.com/IsaiahCalvo/Plot/issues/950): Ctrl+A then Delete clears the sheet and undo restores. Shift-click not settled (Place floor plan overlay). Extra cameras on drag still this ticket.

Not filed: Survey #2614 (issue-list Shift-click). Plot Shift-click (overlay). Walk Shift-click / marquee (works; closed #421).

## Pass 148 Shift-click miss

Settled as a real bug, filed in #2625. Clean sheet, Cloud still armed (Cloud Bump 2), Shift-click on a rectangle leaves only the Cloud selected. Unique stays 4 (not a new draw). Select-tool click and Shift-click also leave nothing selected. Marquee and Ctrl+A are the working paths.

## What held

- Survey marquee picks two left rectangles. Ctrl+A wraps all 4 (Mixed chips). Group copy 4→8. Group delete 8→0 and undo restores.
- Walkthu Shift-click and marquee: **2 nodes selected**. Editor-owned pin is selectable. Ctrl-click replaces (Shift is add).
- Plot Ctrl+A selects every device. Delete immediately after that clears the sheet; Ctrl+Z restores.

## What did not

- Survey click / Shift-click / Cloud-armed Shift-click (#2625).
- Walkthu Ctrl+A includes L2; group Delete is not a group delete (#1087).
- Plot Shift-click stayed one pick with Place floor plan overlay still up. Not filed.
