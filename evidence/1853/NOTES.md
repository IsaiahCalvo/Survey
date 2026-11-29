# Survey #1853: [Tester] Survey: at 740×360, the left rail is cut off so C/D/I/All filters can't be reached

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1853
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Set DevTools device mode to 740×360.
3. Open a project with a floor-plan PDF and cameras (this pass: Pass274 Alpine Learning, page B01).
4. Open Survey mode, then close the Survey mode panel so the plan is showing again.
5. Look at the left tool rail for the C/D/I/All category-filter dots, and try to use them.

## What went wrong

At 740×360 the left tool rail is cut off. The C/D/I/All filter dots can't be seen and can't be reached, so those filters can't be used (survey-740x360-plan-overlays.webp).

This was seen on Survey Nightly `3ace92a` (Pass 277, about 1:36–1:42 PM ET, America/New_York, Nov 28 2026). It was not rechecked on later `f0d553a` evidence: Pass 280 only captured the project list at 740×360, which was fine, not the plan or the tool rail. PR #1849 (send-back redlines, 390 file names, Create project overflow) would not be expected to change this layout.

This is not #1790 (document chip and tool dock floating over the drawing). Those overlays also appear at this size and sit over the middle of the plan; that part is visual-only and belongs to Lens / #1790. The Survey mode panel itself also fills the short landscape screen (only about two category rows, plan hidden while the panel is open); that is cramped but the list still scrolls and Place still works, so it is not this issue.

## What it should do

The C/D/I/All filters stay visible and tappable after the mode panel is closed, the same way they are at 360×740 and 430×932.

## Files

- `survey-740x360-plan-overlays.webp`
- `survey-740x360-panel-covers.webp`
- `survey-740x360-panel-scrolled.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
