# Survey #1693: [Tester] Survey: A second text highlight removes the first one

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1693
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and first-floor.pdf, page 1 (a PDF page with a text layer).
3. Arm Highlight text and drag across the word "Building". The Annotations list count goes from 73 to 74.
4. Click empty canvas to clear the selection.
5. With Highlight text still armed, drag across the word "above".

## What went wrong

The "Building" highlight disappears, and the "above" highlight is not kept. The list count goes back to 73. Reproduced twice on Nightly build 0.1.48 (SHA c6deab7, deployed from main #1670 around 12:12 PM ET Nov 25).

Seen once in the same session: right after a highlight, an underline drag across another word landed under the previously highlighted word instead.

This blocks multi-mark text review. Related two-marks notes are on https://github.com/IsaiahCalvo/Survey/issues/1650.

## What it should do

Both highlights stay on the page. The list count goes to 75.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`
- `twomarks-highlight-v2.png`
- `twomarks-highlight-after-v2.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
