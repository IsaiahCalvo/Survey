# Survey #1800: [Tester] Survey: Review package leaves actor.name null on a status-change event

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1800
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and open a Project with Survey Markers (here: Pass217 South Amboy QA).
2. On one marker, set Status to Done, then add a short note (here: Node 2, note “Pass222 fresh change”).
3. Export the review package ZIP and open audit-log.json.

## What went wrong

The package correctly recorded both edits (#1713). The “added note” event has `actor.name`: “Grok Tester”. The earlier “set status to done” event has `actor.name`: null, even though its `summary` is `Grok Tester set status to done on Survey Marker "Node 2"` and both events share the same `actor.id`.

This is not a Known non-issue. It is not #1713 (that was the missing events; they now appear for post-#1757 edits).

On live Nightly `378e9e6`, `buildSurveyMarkerUpdateHistoryRow` writes summaries such as “<name> set status to done …”, “updated note”, “cleared note”, “updated assignee”, and “cleared due date”. The audit export fills `actor.name` from `historyActorName`, which only recognizes this verb list: created, drew, deleted, moved, resized, rotated, edited, locked, unlocked, restored, undid, redid, made, synced, changed, erased, added, brought. “Added note” matches “added”; “set status to done” does not match “set”, so the name is treated as “Someone” and then written as null. The same gap applies to the other new verbs above that are not in that list.

Tested Nov 27 2026, about 8:17–8:18 AM ET (America/New_York). Files described, not uploaded: `review-fresh/audit-log.json`.

## What it should do

Each event’s `actor.name` matches the name already written in that event’s `summary` (here, “Grok Tester”).

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
