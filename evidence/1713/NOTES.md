# Survey #1713: [Tester] Survey: Review package says no changes after a status change and a note

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1713
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and open a Project (here: Pass14 South Amboy Chain).
2. Change a Survey Marker’s Status (Lobby Cam Quokka to Done) and add a note on it (“Zorvel roundtrip note”).
3. Export the review package ZIP and open it.

## What went wrong

Both manifest.json and audit-log.json say “No changes are recorded for this document.” The audit log’s events list is empty, even though historyAvailable is true (sv-review/). Export data for the same Project does include the Zorvel note on Lobby Cam Quokka (sv-data.xlsx), so the edits were saved; they just do not appear in the review package.

Survey Nightly `4f08def` (deployed 3:27 PM ET Nov 25).

## What it should do

The review package records the Status change and the note.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
