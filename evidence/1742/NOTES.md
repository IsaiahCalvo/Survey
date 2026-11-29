# Survey #1742: [Tester] Survey: View drawer toggle “On the page” is cut off as “On the pa…”

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1742
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly and hard-reload so the build is ac17be6 / 0.1.48.
2. Open a drawing (here: Pass33 Quokka Survey, B02) at desktop 1280×800.
3. Open the View drawer from the right rail.
4. Read the named switches along the bottom of the drawer (Paper, Thin lines, Page grid, Snapping, Dark pages, Hide marks, and the last one).

## What went wrong

The last switch is cut off as “On the pa…” The other names in that grid (Paper, Thin lines, Page grid, Snapping, Dark pages, Hide marks) are fully visible. The truncation is there with Pages set to Single and again after Pages Grid / 4 columns (view-drawer-before.png, view-drawer-open.png, view-drawer-grid.png).

This is not #1660 (the old View card opening behind the Properties panel). It is a leftover on the #1734 drawer at this width.

Survey Nightly `ac17be6` / 0.1.48. About 9:24–9:30 PM ET (America/New_York), Nov 25 2026.

## What it should do

Each switch name is fully readable. PR #1734 names the last switch “On the page” and widened the drawer to 336px so the switch names would fit.

## Files

- `view-drawer-before.png`
- `view-drawer-open.png`
- `view-drawer-grid.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
