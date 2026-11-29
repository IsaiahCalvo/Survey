# Survey #1788: [UI] Survey: the page-comment hint covers the document name in the bottom bar

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1788
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly and open a drawing at 1280 wide.
2. Open Comments and start a page comment (the + control that asks you to click the page).
3. Look at the hint and the document name in the bottom bar.

## What went wrong

When placing a page comment, the hint “Click the page where the comment goes.” sits on top of the document-name chip in the bottom bar. The name is covered — in the shot, only “Pass32 Qu…” shows from under the hint.

## What it should do

The hint stays off the document name so the name stays readable. SUITE-RULES, “Test reports on looks”: two things that overlap when they should not. No new UI.

## Files

- `07-page-comment-hint-overlaps-bottombar.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
