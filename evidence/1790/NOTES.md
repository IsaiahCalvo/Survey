# Survey #1790: [UI] Survey: on a phone the document chip is cut off and floats over the drawing

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1790
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly.
2. Set the window to 390px wide (phone).
3. Open a drawing.
4. Look at the document chip and the + / … pill above the Pages bar.

## What went wrong

On a phone-width drawing, the document chip in the lower part of the viewer is cut off (“Pass28 Walk QA-ed… 1 / 2”) and floats over the page, with the + / … pill just below it, also over the drawing. Both sit above the Pages bar and cover the bottom of the visible page.

At desktop 1280 the same document name lives in the bottom bar and is not stacked over the page this way.

## What it should do

The document name should be readable (not cut off), and the chip and pill should not cover the drawing. SUITE-RULES, “Test reports on looks”: a cut-off, and two things that overlap when they should not. No new UI.

## Files

- `15-phone-drawing-bottombar.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
