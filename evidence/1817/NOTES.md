# Survey #1817: [Tester] Survey: on the phone project page, From Walkthru shows no dialog

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1817
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly.
2. Open a project at 390×844 (here: Pass222 Camden job file QA).
3. Tap **From Walkthru** on the phone project hand-off row. Wait at least 2.5 seconds. Do not confirm an import.

## What went wrong

The tap registered (a focus ring on the From Walkthru chip) but nothing visible appeared after 2.5 s. No picker, dialog, or error. Screenshot: `a-1721-fromwalkthru-noop.webp` in Pass 232. The tester did not retry, so no import was started.

On `5b86f39`, that chip calls `onAddFromWalkthru(mobileDrillProject)` (`src/home/ProjectsFolderTree.jsx`), which is wired in Dashboard as `setWalkthruTargetProject`. That should mount `WalkthruHandoffDialog` immediately with title “Add a Walkthru walk” and a “Finding your walks…” status while `listWalks` runs (`GET /walkthroughs`). The dialog uses `DialogCard` without `atRoot`, so the overlay is `position: fixed` in place rather than portaled to `document.body`. `DialogCard` documents `atRoot` for phone cases where a card otherwise sits under a sheet or dock.

This does not look like a slow list. In the Pass 232 window, `GET /rest/v1/walkthroughs` returned 200 at 2:48:12 PM ET, which matches `listWalks` running after the tap. The dialog likely mounted but was not visible on the phone project page. A longer wait would not have been the first thing to try.

Survey Nightly `5b86f39`. About 2:48 PM ET (America/New_York), Nov 27 2026.

## What it should do

The “Add a Walkthru walk” dialog appears right away (then it can show “Finding your walks…” while the walk list loads).

## Files

- `a-1721-fromwalkthru-noop.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
