# Survey #1768: [Tester] Survey: dragging the phone Layers sheet handle down sometimes fails to close it

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1768
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and hard-reload so the build is a53f968 / 0.1.48.
2. Set the browser to iPhone 16 width (393×852).
3. Open a drawing (here: Pass33 Quokka Survey, sheet B02).
4. Tap the Layers pill at the bottom so the bottom sheet opens on the Layers tab.
5. Drag the grab handle at the top of the sheet straight down, far enough that the sheet should close.
6. If the sheet stays open, drag the handle down again.
7. Reopen Layers and repeat the same downward handle drag for a few more cycles.

## What went wrong

The first downward drag is intermittent. In 4 counted cycles, it failed to close the sheet in 2 of 4 (cycles 1 and 2). A second drag then closed it both times. Cycles 3 and 4 closed on the first drag. There was no clear trigger. Tapping the canvas still closed the sheet when a drag did not.

This is not #1723 (F5 at phone width lands on the Projects list). Tapping the Layers icon inside the sheet while Layers is already the active tab also closes the sheet; that looks like an intended toggle and is not this bug.

## What it should do

Each downward drag on the handle closes the bottom sheet.

## Files

- `c1-drag1-stayed-open.webp`
- `c2-drag1-stayed-open.webp`
- `c1-drag2-closed.webp`
- `c2-drag2-closed.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
