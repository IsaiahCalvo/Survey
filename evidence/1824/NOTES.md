# Survey #1824: [UI] Survey: on a phone the project app bar cuts the file count to “1…”

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1824
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly.
2. Set the window to 390×844 (phone).
3. Open a project with at least one file (here: Pass223 Camden console QA).
4. Look at the file count in the top app bar, next to the project name.

## What went wrong

On the project screen (here: Pass223 Camden console QA), the file count beside the project name in the top app bar is cut to "1…" instead of "1 file". Tester also saw this as "1 fi…". The same count still reads in full as "1 file · Today" under the page heading, so only the app bar label is clipped.

This is not #1790. That issue is the document chip on a phone drawing ("Pass28 Walk QA-ed… 1 / 2") floating over the page. This is the project screen app bar. A separate retest comment is going on #1790 for the filename / sidebar ellipsis.

It is also not #1739 (stale "Projects · 0 files" after creating a project) and not #1801 (narrow desktop window clipping project actions).

## What it should do

The app bar should show the full count, such as "1 file", or otherwise keep it readable. No new UI.

## Files

- `title-390.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
