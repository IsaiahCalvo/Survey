# Survey #1717: [Tester] Survey: Transform panel keeps the moved X/Y after undo

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1717
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a Project and a drawing (here: Pass19 South Amboy, B02) and select a Survey Marker (here: Camera 1).
3. Move the marker on the canvas, then undo the move. Leave the marker selected and look at the Transform panel X/Y.

## What went wrong

The marker on the canvas is back in place (toward the top of Office 102), but Transform still shows the moved values: X 594.67, Y 218.28 (`s1-move-undo.png`). After redo, the marker is at the moved spot and those numbers then match (`s1-move-redo.png`). Undo/redo of the place, move, and delete themselves worked.

Survey Nightly `4f08def`. About 5:52 PM ET (America/New_York), Nov 25 2026.

## What it should do

After undo, the Transform X/Y values match the marker’s place on the canvas (the position before the move).

## Files

- `s1-move-undo.png`
- `s1-move-redo.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
