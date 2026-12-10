# Pass 22 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, throwaways P22 Pass and P22 Delete. Vault testers and E2E Sample Project left intact.

---

## New issue — Survey (activity / notifications)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Activity is not live, omits comments, and nothing fans out to Walkthru or Plot`

**Body:**

Pass 22, local e2e. Olive Owner and Eddie Editor, two browsers, P13. Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Did not use production.

**Steps**
1. Both open P13. Olive opens the Activity tab. Eddie does too.
2. Olive creates an issue with a unique title (`P22 live ISS …`). Wait on Eddie’s Activity / Issues with no reload, then reload.
3. Olive comments on that issue. Eddie stays on Activity, then opens the issue Discussion.
4. Olive comments on a Walkthru pin on the linked walk. Both look at Survey Activity.
5. Check Walkthru home and settings for an inbox / notifications list. Open Plot.

**What went wrong**
Eddie did not see the unique issue until reload (ISS-11 missing live, present after reload). Activity rows in SQL are `issue_created`, `member_*`, `project_access`. There is no comment action. Olive’s issue comment does not show on Activity. It does show in that issue’s Discussion after opening it. Walkthru pin comments (`walkthru.annotation_comments`) never appear in Survey Activity. `email_send_events` was empty. Walkthru home has no inbox (settings copy still treats Notifications as unfinished). Plot has no sign-in and no feed; it listed local `.plt` files.

Eddie Activity live (ISS-9 leftover, not the unique ISS-11):

![Eddie activity](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/03-eddie-activity-live.png?raw=true)

Eddie Issues before reload (no ISS-11):

![Eddie create live](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/48-eddie-create-live.png?raw=true)

Eddie Issues after reload (ISS-11):

![Eddie create reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/49-eddie-create-reload.png?raw=true)

Walkthru home, no inbox:

![Walkthru home](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/12-walkthru-home.png?raw=true)

**Expected**
The other person sees a new issue or a comment without a full reload, or the UI says the list is not live. A comment on an issue belongs in Activity (or a real notifications list). A Walkthru comment on a linked walk should show in Survey Activity or a suite inbox, or the product should say the apps do not share a feed. Walkthru should have an inbox or say it does not yet.

**Recommended fix**
Subscribe to `project_events` / `project_item_comments` while the tab is visible (same live channel as #2454). Write a `comment_created` event when an item comment lands. Do not invent a Plot feed until Plot has accounts. For Walkthru, either finish the Notifications settings surface or hide the promise.

**Severity**
medium. Collaborators already miss live issue rows (#2454). Comments and cross-app work are also silent.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass22 (shots `03`, `06`, `10`, `12`, `13`, `48`, `49`, `MEASUREMENTS.md`)

---

## New issue — Survey (account delete)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Delete account cannot reach the function; Auth delete then hits usage_metrics 23503`

**Body:**

Pass 22, local e2e. Throwaway P22 Delete. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Create a local throwaway with one Survey project, one Walkthru walk, and a Plot `.plt` in the jobs folder.
2. Settings → Delete account → type DELETE → Continue → confirm Delete account.
3. If the UI cannot delete, call GoTrue admin `deleteUser` for that id.
4. Check `auth.users`, `public.projects`, `walkthru.walkthroughs`, and the Plot file.

**What went wrong**
The UI stayed signed in. Banner: **We couldn't reach the server, so nothing was deleted. Check your connection and try again.** `POST …/functions/v1/delete-account` returned **504** after ~150 s. Project, walk, and auth row stayed.

GoTrue `admin.deleteUser` then returned **500 / 23503**: insert into `usage_metrics` (`usage_metrics_user_id_fkey`) because that user is no longer in `users`. Wiping existing `usage_metrics` rows first did not help; the insert happens during the delete. After owned project / walk / subscription rows were removed by hand, a later `deleteUser` returned 200. `projects.user_id` and `walkthru.walkthroughs.owner_id` are ON DELETE CASCADE, so a successful Auth delete would take those. Plot files are only on disk; they stayed until the folder was removed by hand. E2E Sample Project and vault testers were untouched.

![Delete unreachable](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/128-survey-delete-error.png?raw=true)

![Plot leftover](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/112-plot-after-account-delete.png?raw=true)

**Expected**
Delete account removes the auth user and owned Survey / Walkthru rows, or a clear error that names the missing function. A failed Auth delete should not leave a half-deleted user. Plot should say jobs are local files and are not part of the Kal Voe account.

**Recommended fix**
Serve `delete-account` on the local functions stack (`scripts/e2e-serve-functions.ts`). Call `delete_account_owned_rows` before Auth delete, and stop `record_usage_metric` (or any delete hook) from inserting `usage_metrics` for a user that is going away. Plot leftover is #897: no account, so no cascade.

**Severity**
high for account deletion. The button is in Settings. On this stack it cannot finish, and the Auth admin path 500s.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass22 (shots `118`, `119`, `128`, `112`, `leftover.json`, `MEASUREMENTS.md`)

---

## New issue — Walkthu (no inbox, delete RPC missing)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] No notification inbox; account delete RPC is missing on the e2e DB`

**Body:**

Pass 22, local e2e. Olive and throwaway P22 Delete. Walkthu `29e3048`. Did not use production.

**Steps**
1. Sign in. Look at home and Settings for a notifications / activity list after a Survey issue and a walk comment.
2. Settings → Danger zone → Delete this account (type the email).
3. Check `public.prepare_account_deletion` on the local DB.

**What went wrong**
Home is the document list only. Settings still treats Notifications as unfinished. A Survey issue and a walk comment did not surface anywhere as a notification. `prepare_account_deletion` count on this e2e DB was **0** (migration exists in the Walkthu repo). Survey Delete account also left this Walkthru session signed in. Email field is read-only: **You can't change it here yet.**

![Walkthru home](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/12-walkthru-home.png?raw=true)

![Email locked](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass22/shots/117-walk-email-locked.png?raw=true)

**Expected**
Either an inbox that shows suite activity, or copy that Walkthru does not notify yet. Account delete should run the same orchestration the migration defines, or the button should say the stack cannot delete yet.

**Recommended fix**
Apply `prepare_account_deletion` to the e2e database. Keep Notifications hidden until it has a feed. Email lock matches Survey; leave it.

**Severity**
medium. Delete is a real Settings action that cannot run here. Missing inbox is the same class as the Survey Activity gap.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass22 (shots `12`, `111`, `117`, `notes.txt`)

---

## Comment — Survey #2454

Pass 22 retest on Survey `c27c2d7c6`. Still open. Same P13, Olive and Eddie, two browsers.

Create: Eddie Issues had no ISS-11 until reload (`48-eddie-create-live.png` vs `49-eddie-create-reload.png`). Retitle: live hits 0; after reload **P22 olive retitle unique** (`50` vs `51`). Clash: SQL `P22 OLIVE-WIN`, last write wins, no conflict dialog. Photos: Olive live **5 of 5** while Eddie **6 of 6** and SQL 6 (`85`, `86`).

No `postgres_changes` on items or photos. Reload still the only sync.

---

## Comment — Survey #2457

Pass 22 retest on the same SHA. Still open. Eddie Photos, tab offline.

Toast **Survey could not add a photo. Failed to fetch**. Counter stayed **6 of 6**. SQL 6 through reconnect and reload. The add is not queued. Status chip showed Offline.

Title-while-offline was not fully re-shot this pass (Eddie Issues row locator missed after a project switch). The photo path is enough: same write-and-revert, no outbox.

Evidence: `88-eddie-photo-offline.png`, `89-eddie-photo-reconnect.png`, `90-eddie-photo-reload.png`.

---

## Comment — Survey #2458

Pass 22 did not re-run the revoke path. Nothing here changes #2458. Linked-walk Open walk 404 and kick-on-reload stay as filed in Pass 20 / 21.

---

## Comment — Walkthu #1012

Pass 22 did not send a transfer. Local issuer still is not the shared production host, so Survey `127.0.0.1:5173` and Walkthru `127.0.0.1:3000` keep separate sessions.

Sign-out is per app: Survey out (206 ms), Walkthru stayed in (`94-walk-after-survey-out.png`). Walkthru out (336 ms), Survey stayed in (`97-survey-after-walk-out.png`). `survey.kalvoe.com` is still 403 from Vite `allowedHosts`. Password change in Survey did not drop the Walkthru tab (`101-walk-after-pw.png`).

Same root as this issue: `usesSharedAuth` / issuer hostname. Not a new SSO bug.

---

## Comment — Walkthu #743

Pass 22 did not import a kvjob. No schema change to report.

---

## Comment — Walkthu #1015 / #1016 / #1017 / #1018

Pass 22 did not re-share a walk or re-check company rows. No new evidence. Those stay as filed in Pass 21.

---

## Comment — Plot #890

Pass 22 did not Send to Plot. Landing still has no account and no transfer handling (`13-plot-home.png`).

---

## Comment — Plot #897

Pass 22 leftover check: a throwaway’s `P22Delete.plt` stayed in Plot RECENT after Survey/Walkthru delete UIs failed (`112-plot-after-account-delete.png`). Plot has no user id, so account delete cannot cascade to jobs. That matches this issue: jobs are the machine folder, not a share.

---

## Timings over 3 s

- survey-signin-both: 4155 ms
- password-save: 6029 ms (client rejected a password that contained the first name; later save with a clean password)
- password-save-3: 7014 ms (successful Survey password update)
- upload-del-walk: 8006 ms
- survey-delete-ui: 6002 ms (typed-DELETE dialog still open; fill missed)
- survey-delete-invoke: 8001 ms (confirm clicked; unreachable-server banner)
- delete-account function probe: ~150 s then 504
