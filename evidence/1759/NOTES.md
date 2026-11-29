# Survey #1759: [Tester] Survey: the last two Insert tools have no accessible name

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1759
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a project and a drawing (here: Pass33 Quokka Survey, B02) at desktop 1280×800.
3. In the top bar, open the Insert group (PR #1737: Note, Page comment, Camera, Image, Hyperlink, Audio note, Equation, Snapshot, Signature, Stamp).
4. Inspect the last two icons in that row for an accessible name (aria-label, button name, or equivalent).

## What went wrong

The last two icons in the Insert row have no accessible label (`top-bar-insert-row.png`). From the #1737 order those should be Signature and Stamp. The other Insert tools in the same row were labeled.

This is not #1663 (finding Insert image) and not #1649 or #1647 (placing a signature).

Survey Nightly `a53f968` / 0.1.48. About 12:26–12:28 AM ET (America/New_York), Nov 26 2026.

## What it should do

Every Insert tool has an accessible name, the same way the earlier icons in the row do, so a screen reader or similar can tell Signature and Stamp apart.

## Files

- `top-bar-insert-row.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
