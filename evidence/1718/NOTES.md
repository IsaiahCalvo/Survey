# Survey #1718: [Tester] Survey: maximum zoom (2846%) shows a blank white view

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1718
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a drawing (here: Pass19 South Amboy, B02). At 23% the page is visible (`s5-zoom-23.png`).
3. Zoom in with the + control as far as it will go (here: 2846%) and look at the view.

## What went wrong

The highest zoom the control allows is 2846%. At that level the view is blank white with a grey band along the lower part of the canvas (`s5-zoom-2846.png`). The page footer and zoom readout are still there. I did not find an open issue about this, and there is no obvious sensible cap: the UI lets you go this far, and the drawing disappears.

This is not #1687 (a page-2 thumbnail that stays blank). This is the main view at maximum zoom.

Survey Nightly `4f08def`. About 5:57 PM ET (America/New_York), Nov 25 2026.

## What it should do

Zoom stops at a useful maximum, or the page (or a close crop of it) is still visible at the highest zoom.

## Files

- `s5-zoom-23.png`
- `s5-zoom-2846.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
