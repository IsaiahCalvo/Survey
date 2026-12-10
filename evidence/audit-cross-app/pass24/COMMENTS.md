# Pass 24 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only. Olive Owner and Eddie Editor. Vault testers and E2E Sample Project left intact. Throwaway P24 rows removed. Pin restored.

---

## New issue — Survey (archive while the other person is still editing)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Owner archive while editor still has the issue open saves the new title onto the archived row with no conflict`

**Body:**

Pass 24, local e2e. Olive Owner and Eddie Editor, two browsers, P13. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Olive creates issue `P24 concurrent seed` (ISS-12). Eddie’s Issues tab does not show it until reload (#2454).
2. Both open ISS-12. Eddie changes the title to `P24 EDDIE STILL EDITING` and does not save yet.
3. Olive Archives ISS-12 (More → Archive). Toast **Issue archived** / Undo. Olive’s list drops ISS-12.
4. Eddie presses Enter to save. Wait. Then Eddie reloads.

**What went wrong**
Eddie got no conflict toast and no “this issue was archived.” The detail stayed open. SQL after his save: title `P24 EDDIE STILL EDITING`, `archived_at` set, row not deleted. Eddie’s live list still showed ISS-12 with the new title. After reload ISS-12 was gone from Issues. The title change is on the archived row; the open editor was not told.

![Olive archived](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/02-olive-archived.png?raw=true)

![Eddie still editing](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/04-eddie-save-after-archive.png?raw=true)

![Eddie after reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/05-eddie-reload-after-archive.png?raw=true)

**Expected**
The editor is told the issue was archived (or restored into view). A save on an archived issue should not look like a normal title save. Last-write onto the archived row is fine if the other person sees it.

**Recommended fix**
Same live-list gap as #2454. On save, reject or warn if `archived_at` is set. On archive, close or banner the other session’s detail.

**Severity**
high for two people in one project. The editor thinks the issue is still live.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass24 (shots `01`, `02`, `03`, `04`, `05`, `MEASUREMENTS.md`)

---

## New issue — Walkthu (pin drag, title, and note: last write or local-only, no conflict)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Two sessions on one pin: drag does not persist, title last-write wins, notes stay local — no conflict UI`

**Body:**

Pass 24, local e2e. Two Olive sessions on the linked Untitled walkthrough, pin `P19 Camera pin`. Walkthu `29e3048`. Did not use production.

**Steps**
1. Open the same walk in two browsers. Drag the pin ~220 px in session A, then in session B.
2. Change the popup title in A to `P24 OLIVE PIN TITLE`, then in B to `P24 EDDIE PIN TITLE`.
3. Type `P24 OLIVE NOTE` in A and `P24 EDDIE NOTE` in B.
4. Write two SQL updates of x,y (A then B). Reload both. Check `walkthru.sync_conflicts`.

**What went wrong**
UI drags moved the pin on that session’s screen. SQL stayed `0.4200, 0.3700` v=1. Titles: last write won (`P24 EDDIE PIN TITLE`). Session A still showed Olive’s title. Toasts were only **Loading annotations…**. Notes: each popup showed its own text; SQL note stayed `P19 walk note on camera` v=1. SQL last-write of position landed at `0.2800, 0.6100` v=3. `sync_conflicts` stayed **0**. Reload showed the SQL position. No “someone else moved this” / “notes changed in another session” dialog on title or drag. Notes have `expectedVersion` in code; this path did not fire.

![A title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/08c-walk-a-title.png?raw=true)

![B title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/09c-walk-b-title.png?raw=true)

![Reload after SQL move](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/10b-walk-a-after-sql.png?raw=true)

![Local notes A](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/08d-note-a.png?raw=true)

![Local notes B](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/09d-note-b.png?raw=true)

**Expected**
A pin drag that looks moved is saved, or the pin snaps back. Two title or note saves either merge or show the existing note-conflict copy. Last-write-wins is fine if the losing session is told.

**Recommended fix**
Persist drag through `updateNodeAction` (it already skips route revalidate). Pass `expectedVersion` on title the way notes already do, or toast last-write. Do not leave two popups showing different notes that never hit the server.

**Severity**
high for two people on one walk. A drag can look successful and vanish on reload.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass24 (shots `06`–`11`, `08b`–`11b`, `08c`, `09c`, `08d`, `09d`, `MEASUREMENTS.md`)

---

## New issue — Walkthu (Last edited after 7 days is UTC; Survey uses the browser zone)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Last edited after 7 days is UTC Dec 1 in Tokyo; Survey shows Dec 2 8:30 AM for the same instant`

**Body:**

Pass 24, local e2e. Olive. Walkthu `29e3048`, Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Stamp the linked walk and `Untitled walkthrough.pdf` to `2026-12-01T23:30:00Z` (10 days back). Do not open the walk.
2. Open Walkthru Home and Survey Documents as America/New_York, Europe/London, and Asia/Tokyo.

**What went wrong**
Walkthru `fmtUpdated` after 7 days uses `toLocaleDateString("en-US", { timeZone: "UTC" })`. All three zones showed Last edited **Dec 1**. Tokyo local time for that instant is **8:30 AM on 2 Dec**. Survey `relativeTime` / Last edited uses the browser zone: New York **6:30 PM Dec 1, 2026**, Tokyo **8:30 AM Dec 2, 2026**.

Due dates on issues still agree: SQL `2026-12-15`, chip **Dec 15** in all three zones (calendar `date`, not a timestamp). Activity clocks follow the browser zone (NY **Today, 12:45 AM** and **Yesterday, 11:45 PM**; London **Today, 5:45 AM**; Tokyo **Today, 2:45 PM**). Relative “Just now” / “N mins ago” agree.

![Walkthru NY Dec 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/23f-tz-ny-stale.png?raw=true)

![Walkthru Tokyo Dec 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/23f-tz-tyo-stale.png?raw=true)

![Survey NY Dec 1 6:30 PM](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/25e-survey-ny.png?raw=true)

![Survey Tokyo Dec 2 8:30 AM](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass24/shots/25e-survey-tyo.png?raw=true)

**Expected**
The same instant should sort and label as the same local calendar day the person is in, or both apps should say they use UTC. Tokyo should not see **Dec 1** on Walkthru and **Dec 2** on Survey for one edit.

**Recommended fix**
Drop `timeZone: "UTC"` in `fmtUpdated` and use the browser zone (Survey’s `relativeTime`). Keep due dates as calendar dates.

**Severity**
medium. Last edited is how people order Home. A day-boundary mismatch across the suite looks like a missing update.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass24 (shots `20`–`22`, `21-tz-*`, `23f-*`, `25e-*`, `MEASUREMENTS.md`)

---

## Comment — Survey #2454

Pass 24 retest on Survey `c27c2d7c6`. Still open.

Eddie did not see Olive’s ISS-12 until reload (`01-eddie-create-live.png`). Same `useProjectItems` / no `postgres_changes` gap.

New overlap: Olive archived ISS-12 while Eddie still had the title field dirty. Eddie’s save wrote the new title onto the archived row with no banner. New sibling issue covers archive-while-edit.

Walkthru Projects has the same “stale until reload” class for suite names: SQL rename of the Survey project left **P24 Break Links 307e** on screen (`14b`); reload showed **P24 Renamed 307e** (`15c`). SQL rename of `P24 Doc.pdf` stayed **P24 Doc.pdf** until reload, then **P24 Doc RENAMED.pdf** (`17g`, `17h`). Survey Files **Open walk** kept **Untitled walkthrough** until reload, then **P24 Walk RENAMED** (`18i`, `18j`).

---

## Comment — Survey #2455

Pass 24 retest. Still open.

Throwaway **P24 Break Links 307e** linked the existing Untitled walk plus a throwaway walk. SQL delete of the project: `project_walkthroughs` for that id went to 0, project row 0, throwaway walk still `deleted_at=false`. Walkthru Documents still listed that walk. Direct `/survey-projects/<deleted-id>` showed **Project not found** / **It may have been deleted, or you may not have access.** (`19d-dead-survey-project.png`). The Untitled walk itself still opened. Plot has no cloud job to orphan (#897).

---

## Comment — Survey #2458

Pass 24 did not retest Vera’s kick. Owner **Open walk** on P13 still listed after a walk rename (stale until reload, then the new name, `18j`). A deleted Survey project URL in Walkthru is a clear **Project not found** (`19d`), not a 404 walk. The “Open walk 404 for a viewer who is only a project collaborator” half was not re-run.

---

## Comment — Survey #2471

Pass 24 did not re-click Download my data. No new evidence. Stays as filed in Pass 23.

---

## Comment — Survey #2472

Pass 24 did not retest Documents search. No new evidence.

---

## Comment — Survey #2469

Pass 24 did not re-click Delete account. No new evidence.

---

## Comment — Walkthu #1023

Pass 24 did not open Settings export. Concurrent pin and Last edited UTC are new sibling issues, not portability.

---

## Comment — Walkthu #1022

Pass 24 did not re-run delete or inbox. No new evidence.

---

## Comment — Walkthu #1012

Pass 24 did not send a transfer. Local Survey and Walkthru still keep separate localhost sessions. Not retested.

---

## Comment — Walkthu #840

Pass 24 did not type Home search. No new evidence.

---

## Comment — Plot #897

Pass 24: Plot landing is still **New Project / Open… / RECENT** with `P12Pass12Job · P12Pass12Plot.plt` (`16-plot-after-rename.png`). Walkthru Projects on a Survey project shows **Plot drawings 0 · None linked yet.** A Survey rename or delete cannot change a Plot job because there is no cloud job row.

---

## Timings over 3 s

- survey-signin-both: 3881 ms
- tz-ny-create: 8766 ms (first TZ context + issue create)
- tz-lon-create: 3648 ms
- tz-tyo-create: 3633 ms
- stale-three-tz: 22853 ms (NY + London + Tokyo Home/Documents, not one UI wait)
