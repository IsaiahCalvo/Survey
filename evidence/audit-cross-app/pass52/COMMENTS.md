# Pass 52 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers / E2E Sample / P13 / P19 left intact. Throwaway **P52ZIG307e proj** removed. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Mailpit stayed empty. Did not post tokens or invite links.

Skip comments that would only say “not retested.” Skipped #2498 (title path not re-run). Skipped #2199 (no Walkthu comments this pass). Skipped #2256 (same “no suite inbox” as #2468). Skipped Plot #897.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Issue Discussion @mentions are plain text and never notify`

**Body:**

Pass 52, local e2e. Olive Owner, Eddie Editor. Survey `ea0896ff0`. Did not use production.

**Steps**
1. Open ISS-1 on throwaway **P52ZIG307e proj**. Discussion tab. Post `@Eddie Editor P52 mention in discussion` (and a second `P52b mention`).
2. Watch Eddie’s tab (Issues list, then project Activity). Count Mailpit and `notify-comment-mentions` calls.
3. Open the item’s own Activity tab.

**What went wrong**
The comment saves as ordinary text. There is no mention column on `project_item_comments`. `addItemComment` never parses `@` and never calls `notify-comment-mentions` (0 function responses). Mailpit **0 of 0**. Eddie gets no toast, no bell, no unread. Project Activity does not gain a comment row. Item Activity still only shows **Olive Owner assigned it to Eddie Editor** and **Teammate created the issue** after Discussion shows **1**.

This is not mark-comment mail (#2478). Mark comments *do* invoke the function. Issue Discussion is the place people @ a teammate on ISS-n, and it never starts a notify path.

**Expected**
@ a project member in Discussion should notify that person once (not the author), with a link that opens ISS-n for their role. Activity should at least record that a comment was posted.

**Recommended fix**
Parse mentions on `addItemComment` (same recipient rules as mark comments: each person once, never the author). Write a comment event. Then share the existing mailer, and add an in-app notice so a 504 is not total silence.

**Severity**
high for “I @ you on the issue” doing nothing.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass52 (`MEASUREMENTS.md`)

![Olive Discussion @mention saved as plain text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/40-olive-issue-mention.png?raw=true)

![Item Activity still has no comment row after Discussion 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/36-olive-item-activity-after-comment.png?raw=true)

![Eddie still on project Activity, no mention row, no toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/41-eddie-after-mention-live.png?raw=true)

---

## Comment — Survey #2478

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2478

**Body:**

Pass 52, local e2e. Olive assigned ISS-1 to Eddie. Flag `item-assign-email` is **on** in SQL and in the browser cache (`assign: true`, localStorage override `1`). Survey `ea0896ff0`. Did not call a live mail API. Did not open the production ref.

New: the assign mailer did not even reach the edge function this time. After **18631 ms** there was still no `notify-comment-mentions` response (Pass 26 was **504**). `project_item_assign_emails` **0**. `email_send_events` **0**. Olive never got **Eddie Editor will get an email about ISS-1**. Mailpit stayed **No messages in your mailbox** / **0 of 0**. Discussion @mention also never called the function (separate new issue).

`itemLink` from `http://127.0.0.1:5173` still rewrites to a production ref (`?project=&item=&kind=issue` on the hosted Survey origin). The **local** query opened ISS-1 for Eddie in **2114 ms** (Assignee **Eddie Editor (you)**, Pending, Dec 20, the Discussion comment). So the local item link works; an email that used the helper would not.

Invite User was opened only. Copy link was not pressed. No token posted. No send.

![Assigned to Eddie, no email toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/20b-olive-assigned-wait.png?raw=true)

![Mailpit empty after assign, due, status, mention, archive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/90-mailpit.png?raw=true)

![Eddie local item link opens ISS-1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/50-eddie-deep-link.png?raw=true)

![Invite User dialog, empty, Copy link not pressed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/47-olive-invite.png?raw=true)

---

## Comment — Survey #2468

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2468

**Body:**

Pass 52, local e2e. Olive + Eddie on ISS-1. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not open live Plot Sign in.

New: assign / due / status **do** show on project Activity (unlike comments). Eddie’s live Activity already had **Olive Owner assigned ISS-1 … to You**, due **Dec 20**, status **Open → Pending**. That is a log, not a notice: **0** bells, **0** unread on Survey hub, Walkthu home, or Plot landing. Eddie’s Issues list stayed **Unassigned** until reload, then showed **Eddie Editor** with no toast.

Walkthu Settings is only **General / Nodes / Capture & Audio / Connected services / Subscription**. The old empty Notifications page is gone; nothing replaced it. Plot landing has **New Project** / **Open…** and recent job names, no Sign in, no feed. P12Pass12Job was listed and **not opened**.

Archive: Olive got **Issue archived Undo**. Eddie’s local item link still opened ISS-1 with an **Archived** badge in **2027 ms**. No mail, no bell for the archive.

![Olive project Activity has assign, due, status — no comments](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/32-olive-activity.png?raw=true)

![Eddie Activity live, assigned to You, no bell](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/33-eddie-activity-live.png?raw=true)

![Eddie Issues after reload: name only, still no toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/22-eddie-after-assign-reload.png?raw=true)

![Walkthu Settings, no Notifications](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/71-walk-settings.png?raw=true)

![Plot landing, no inbox; recent job listed not opened](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/72-plot-landing.png?raw=true)

![Archived item still opens for Eddie, no notice](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/52-eddie-archived-link.png?raw=true)

---

## Comment — Survey #2458

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2458

**Body:**

Pass 52, local e2e. Vera Viewer was an active collaborator on **P52ZIG307e proj**, then SQL-removed. New Vera session. Survey `ea0896ff0`. Did not use production.

New: this was not “until reload.” A **fresh** Vera sign-in did not list P52 (Projects **2**: P13 and E2E Sample only). Olive’s assignee picker could still choose Vera; save failed with **Survey could not save that change. assignee is not on this project** (assignee stayed Eddie). Mailpit 0.

Vera then opened the same local item link Eddie had used. It did **not** show ISS-1 and did **not** error. It opened **P13 Audit 240566** (detail count 0). A removed member is off the project, but the item URL silently lands on another project they still have.

![Assign Vera after remove is blocked](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/60-assign-removed-vera.png?raw=true)

![Vera item link after remove opens P13, not ISS-1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass52/shots/62-vera-link-after-remove.png?raw=true)
