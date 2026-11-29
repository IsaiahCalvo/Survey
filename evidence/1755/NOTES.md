# Survey #1755: [Tester] Survey: From Walkthru drops a blank page that the walk (and Plot) kept

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1755
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. In Walkthru Nightly, open (or make) a walk that has an uploaded one-page PDF plus a second page added with “Blank page below” (here: Pass53 Walk Edit, page counter 2, `walk-pass53-before-send.png`). Do not need to edit the walk.
3. In Survey, create a new project, click it so it is the open one, and press From Walkthru.
4. Pick that walk, add it, then open the imported PDF and look at the page counter.

## What went wrong

From Walkthru reported only “1 marker added” and did not mention a left-out page (`survey-import-done.png`). The project has one file, “Pass53 Walk Edit.pdf”, and the viewer page counter is 1 of 1 (`pass68-pdf-no-marker-normal-view.png`). The blank page is gone. This survived a reload.

This is not #391 (Walkthru cannot save Building/Wing/Floor on that blank page because its `pageIndex` is above 1,000,000). It is not #1596’s skip of HEIC/WebP floors (this blank page is not a non-PDF floor asset).

Survey `sendWalkToProject` in `src/suite/walkthruHandoffRun.js` only downloads each floor’s uploaded PDF asset. A page added with “Blank page below” lives in Walkthru’s page order (`blank: true`, `pageIndex` above `MAX_SOURCE_PAGE_INDEX`) and has no floor PDF of its own, so it is never sent. Walkthru’s `.kvjob` path is different: `buildWalkPackage` includes every page shown in the walk, in display order, which is why Plot kept the blank page.

Survey Nightly `ac17be6` / 0.1.48. Walkthru Nightly `e57044c`. Tested Nov 26 2026, about 12:07–12:09 AM ET (America/New_York).

## What it should do

The imported drawing has both pages: the uploaded floor and the blank page. Or the review dialog says the blank page was left out. (The same walk’s Plot package already carries both pages: Pass 56 imported the blank page as B03.)

## Files

- `walk-pass53-before-send.png`
- `survey-import-done.png`
- `survey-import-done-2.png`
- `pass68-pdf-no-marker-normal-view.png`
- `pass68-survey-mode-marker.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
