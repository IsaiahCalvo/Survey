# Pass 49 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner and Eddie Editor (Vault testers). Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P49ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 48. Skipped Plot concurrent (no shared cloud job without Sign in). Archive-project-while-photo did not set `user_archived_at` (dialog miss); not filed.

---

## New issue — Survey

**Title:** [Audit-CrossApp] Simultaneous issue title, status, and assignee saves tear one row; neither person is told

**Labels:** audit

**Body:**

**Severity:** high

Pass 49, local e2e. Olive Owner and Eddie Editor, two browsers, throwaway **P49ZIG307e proj**. Survey `ea0896ff0`. Did not use production.

**Steps**
1. Both open ISS-1.
2. Within one beat: Olive sets title `OLIVE-WIN`, status Closed, assignee Eddie. Eddie sets title `EDDIE-WIN`, status Approved, assignee Olive. Enter / pick together.

**What went wrong**
SQL after ~1 s was **`OLIVE-WIN | approved | Olive Owner`**. Olive won the title. Eddie won status and assignee. One issue, two authors, mixed fields. No toast.

At **8 s** Olive still showed Closed / Eddie; Eddie still showed EDDIE-WIN / Approved / Olive. Lists matched the local drawer, not SQL. Eddie reload **6492 ms**: **OLIVE-WIN / Approved / Olive Owner**. His title is gone. He was not told.

This is not only #2454 (stale until reload). The stored row itself is torn. Pass 36 last-write was one person taking title+description. Here the row is a mix.

**Expected**
One write wins as a whole, or the second save is rejected with a conflict. Both screens match SQL without a reload. The loser is told.

**Recommended fix**
Patch with a version / `updated_at` predicate. On 0 rows, toast **Someone else just changed this issue** and reload the row. Do not apply title, status, and assignee as three independent last writes.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)

![Olive still Closed / Eddie; SQL was already Approved / Olive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/10-olive-clash.png?raw=true)

![Eddie still EDDIE-WIN; SQL title was Olive’s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/11-eddie-clash.png?raw=true)

![Eddie reload: mixed SQL, his title gone, no toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/12-eddie-clash-reload.png?raw=true)

---

## Comment — Survey #2454 (8 s still stale; reload 6.5 s)

**Body:**

Pass 49, local e2e. Olive Owner + Eddie Editor. Survey `ea0896ff0`. Did not use production. Throwaway **P49ZIG307e**.

After the clash above, Eddie’s open Issues tab did not show `OLIVE-WIN` in **8000 ms**. Reload **6492 ms** then matched SQL. No toast. Same “until reload” as this ticket, now with status and assignee too. Torn SQL is the sister new issue.

![Eddie after reload matches SQL](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/12-eddie-clash-reload.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)

---

## Comment — Survey #2474 (editor save after owner archive still writes the title; editor is not told)

**Body:**

Pass 49, local e2e. Olive Owner archived ISS-2. Eddie Editor still had the sheet open. Survey `ea0896ff0`. Did not use production.

Olive: **Issue archived · Undo**. SQL `archived_at` set. Eddie’s list still said `doomed`. Eddie Enter on `eddie-still-editing`: SQL title **`P49ZIG307e eddie-still-editing`** on the archived row. Eddie toast empty.

Pass 42 was the same person, two tabs. This pass is owner vs editor. Same hole.

![Eddie still editing after Olive archived](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/21-eddie-still-open.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)

---

## Comment — Survey #2494 (dual rename: Olive wins; Eddie is told)

**Body:**

Pass 49, local e2e. Both Rename on the same project at once. Survey `ea0896ff0`. Did not use production.

SQL **`P49ZIG307e olive-name`**. Eddie toast: **This project was renamed to “P49ZIG307e olive-name” somewhere else, so your rename wasn’t saved. Rename it again if you still want to.** His `eddie-name` did not land.

Issue title clash on this pass had **no** such toast. Project rename is the one surface that tells the loser.

![Eddie conflict toast on project rename](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/51-eddie-rename.png?raw=true)

![Olive won the name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/50-olive-rename.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)

---

## Comment — Survey #2490 (both drag the same PDF: Live sync still one-sided; Yjs 0)

**Body:**

Pass 49, local e2e. Olive and Eddie on the same throwaway sheet. Survey `ea0896ff0`. Did not use production.

Olive typed `P49ZIG307e mark` and dragged. Eddie dragged. `doc_yjs_updates` **0**. `document_annotations` **0**. Eddie: **Live sync is offline**. Olive had no banner. Eddie did not see Olive’s text in **8 s**.

Same one-sided channel as Pass 36. Drag did not persist a SQL row.

![Eddie: Live sync is offline, no Olive text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/31-eddie-markup-drag.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1026 (Olive title flushes; Eddie stays old; delete leaves a ghost pin)

**Body:**

Pass 49, local e2e. Olive Owner + Eddie Editor on throwaway **P49ZIG307e walk**. Walkthu `e3d5943`. Did not use production. Not the P19 pin.

Both had the pin open. Olive `OLIVE-PIN` → SQL `v=1`. Eddie popup stayed `P49ZIG307e pin`. `sync_conflicts` **0**. No conflict toast.

Then Olive REST-deleted the node (**200**, SQL count **0**). Eddie still showed the pin and the old title. No toast that it was gone.

Last write is whoever flushed. Delete is silent on the other screen.

![Eddie ghost pin after SQL 0](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/42-eddie-pin-after-delete.png?raw=true)

![Olive after her title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass49/shots/40-olive-pin.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass49 (`MEASUREMENTS.md`)
