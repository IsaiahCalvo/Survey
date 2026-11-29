# Survey #1845: [Tester] Survey: at 390, project file names cut off at the shared job prefix, so the sheets can't be told apart

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1845
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly.
2. Open a project whose files share a long job prefix and differ only in the sheet suffix (here: Pass258 Alpine from Plot job, imported from Pass254 Alpine Learning export QA.kvjob).
3. Set the viewport to 390×844.
4. Look at the Files list without opening a drawing.

## What went wrong

All seven rows truncate to the same visible text: “Pass254 Alpine Learning export QA …”. The unique suffixes (A01 Cover Page, A02 Legend, A03 Drawing List, B01 First Floor Plan, C01 Video System Diagram, G01 Schedules, O01 Camera Details) are past the ellipsis. The rows also share the same subtitle (“Pass258 Alpine from Plot job · Grok · Today”), so the list cannot be used to tell the sheets apart. There is no sideways scroll on the list itself. At desktop 1280×800 the full names, including the sheet codes, are visible.

This is not #1790 (the document chip on a phone drawing, cut off and floating over the page). This is the project Files list, before a drawing is opened.

This is not #1824 (the project app bar cutting the file count to “1…”). That issue is closed; in this pass the app bar still shows “7 files” in full. The problem is the file rows, not the count.

It is also not #1801 (narrow desktop window clipping project actions).

Pass 258, Survey Nightly (same host as effa31a). Found by: Grok. Screenshot described, not uploaded (survey-from-job-phone.webp).

## What it should do

Each row still shows the part that distinguishes the sheet, such as A01 Cover Page or B01 First Floor Plan, so you can pick the right file.

## Files

- `survey-from-job-phone.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
