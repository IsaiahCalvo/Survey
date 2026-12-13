# Pass 110 measurements

Local e2e. Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943`. JWT `GOTRUE_JWT_EXP=3600` (grant `expires_in` 3600 for A, B, and C). Clock UTC 13 Dec 2026 ~21:58Z. Mailpit `18025` empty. Plot Sign in not shown. P12Pass12Job present and never opened. Eddie stays editor on P13. Sample name `E2E Sample Project`. P19 name empty.

Throwaways A owner, B editor, C viewer (plus D only for add/remove). Token `P110ZIG307e`. Wiped after the run.

## Surfaces

| App | Surface | What it logs |
| --- | --- | --- |
| Survey | Project Activity (`project_events`) | project rename, file add/rename/move/archive/revision, issue/task create/status/assignee/due/archive, member add/role/remove |
| Survey | Issue Activity (`project_item_events`) | created, status, assignee, due, archived, **title** |
| Survey | Files "Last edited by" | document **owner**, not last actor |
| Survey | Documents "Last edited" | date/time, no actor |
| Walkthru | Documents "Last edited" | date/time, no actor, no suite feed |
| Plot | bottom undo | local `.plt` undo, no cloud feed |

## Scripted actions (REST as A then B, then C joined)

A (JWT): rename project, rename Sheet 001, create ISS-4, close/assign/due ISS-1, comment, photo, archive+restore TSK-1, bulk-archive ISS-2 and ISS-3, move Sheet 002 out and back, archive+restore Sheet 002, set revision B. All 200/201.

B (JWT): ISS-1 title `Leak at door renamed` **200** (item event `title`, actor B). Comment **201**. Document rename **200 with `[]`** (no row). Version-history insert **201**.

C joined after those rows. C GET hub `project_events` **20**. C GET private project events **0**. C GET comments **2**.

## Accuracy

- Actors on JWT writes are A or B, never null. UI: A sees **You**, B and C see **P110 Owner**. No **Someone**.
- After ISS-1 title rename, project Activity still says **ISS-1 Leak at door** on status/assignee/due. No project_events title row. Item events have `title` with B.
- Bulk archive of two issues → two `issue_archived` rows, same timestamp.
- Comments 2, photos 1, walk rename: **0** `project_events`.
- Member add/remove/role `subject_name` is the teammate **email** (masked in shots).
- C reads **15** hub events from before C joined. C does not see the private project (UI or REST).
- C PATCH/DELETE `project_events` **403**. C PATCH/DELETE `project_item_events` **200** with **0 rows changed** (SELECT-only RLS). C/B DELETE `document_history_events` **200** empty; owner A DELETE removes the row (policy: owner).
- Walk B: empty Documents. Plot: local sheet undo only.

## Attest after wipe

leftover users 0, leftover projects 0, Plot-jobs only `P12Pass12Job`, Eddie `editor`, sample `E2E Sample Project`, P19 `''`, JWT 3600.
