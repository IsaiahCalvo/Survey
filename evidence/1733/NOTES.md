# Survey #1733: [Tester] Survey: measurement text is small next to a 16 pt default line

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1733
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and first-floor.pdf, page 2.
3. Choose Measure > Length and leave the stroke at the default 16 pt.
4. Drag one new length measure with the mouse.
5. Look at the length text in the gap of the line, at about 85% zoom, and in an Annotated PDF export of that page (comments CSV off).

## What went wrong

The new measure read 57'-4" once, in the gap mid-line, with no stacking. The subject stayed "Measurement". The line used the default 16 pt stroke. The length text is about 7 px tall at 85% zoom, and it stays small in the Annotated export next to the thick line.

## What it should do

The length text is large enough to read comfortably next to the default 16 pt dimension line, both on the page and in the export.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`
- `1634-onpage-single-measure.png`
- `1634-onpage-label-crop.png`
- `1634-export-crop-wide.png`
- `1634-export-crop-label.png`
- `1634-export-p2.pdf`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
