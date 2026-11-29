# Survey #1650: [Tester] Survey: a multi-line text highlight's selection box covers the page and steals box-selects

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1650
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and first-floor.pdf, page 1.
3. With Highlight text, make one highlight drag across several words on separate lines (here it covered STAIR A, ELEVATOR, FIRST LOBBY, COMMONS and more).
4. Select that highlight and read its box (here: X 55.91, Y 99.04, W 2429.13, H 1573.96).
5. Box-select two other marks, for example the APPROVED and REVISED stamps.

## What went wrong

The highlight has a page-sized selection box. Every box-select anywhere on the page, including over the APPROVED and REVISED stamps, returns only "1 annotation selected, Text annotation" for that highlight. Two marks cannot be selected by box, so recolouring two markups or moving two stamps together cannot be tested.

In the Nightly code this matches a union of the highlight's line quads, not a separate scale bug. `createTextMarkupAnnotation` sets the mark's `left` / `top` / `width` / `height` from `quadBounds` (the bounding box of every quad). Box-select (`getAnnotationBBox` and the marquee) uses that one rectangle. Click hit-testing already walks the individual quads (`getTextMarkupStackAtPoint`), so a click can still hit a stamp, but a box that crosses the union rectangle always picks the highlight.

Related but not the same: https://github.com/IsaiahCalvo/Survey/issues/1624 is Shift-click and Ctrl-click in the Annotations list, not a canvas box-select.

Tested Nov 25 2026, about 4:02 AM ET.

## What it should do

The highlight's selection box follows the highlighted word runs, not the whole page. A box-select over two other marks selects those marks, so they can be recoloured or moved together.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
