# Pass 29 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P29ZIG307e** project / walk / issue removed.

Skip comments that would only say “not retested” (Plot #897, Survey #2474, Walkthu #1015–#1018).

---

## New issue — Survey (two users live: issues never, markup offline, Walkthu blind)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Collaborator never sees live issue edits; second PDF viewer is “Live sync is offline”; Walkthru has no issue list`

**Body:**

Pass 29, local e2e. Olive Owner + Eddie Editor, isolated browser contexts. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production. Vault testers only.

**Steps**
1. Seed a shared project. Olive and Eddie both open it on Survey **Issues**. Eddie also opens the same project in Walkthu.
2. Olive renames ISS-1 and presses Enter. Wait 10 s on Eddie’s Issues list without reload. Then reload Eddie.
3. Both open the same ISS-1 detail, type different titles, press Enter at the same time.
4. Both open **Untitled walkthrough.pdf** in Survey. Watch Eddie’s banner. Wait 12 s.

**What went wrong**
Olive’s save took **321 ms** (SQL already `P29ZIG307e olive live`). Eddie’s Issues list still showed the old title for **10,000 ms**. After reload + reopen (**5,520 ms**) he saw `olive live`. Walkthu project details listed the linked walk only — never the Survey issue.

Both saving ISS-1 at once: SQL and Eddie’s pane `P29ZIG307e EDDIE-WIN`. Olive’s pane stayed `P29ZIG307e OLIVE-WIN`. No conflict toast.

On the shared PDF, Olive had no banner. Eddie immediately got **Live sync is offline** — “Other people's changes won't appear here right now, and your edits won't reach them until the connection comes back.” `document_annotations` stayed 0. `doc_yjs_updates` / `doc_yjs_state` stayed 0. Twelve seconds and a reload did not connect.

`useProjectItems` still only refetches on `visibilitychange`. Markup uses Yjs / `postgres_changes`; the second viewer never joined the channel on this stack.

![Eddie Issues still old after 10 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/44-eddie-live-10s.png?raw=true)

![Eddie Issues after reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/45-eddie-after-reload.png?raw=true)

![Olive stale after last-write](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/47-olive-clash.png?raw=true)

![Eddie won the same issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/48-eddie-clash.png?raw=true)

![Eddie Walkthu never shows the issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/46-eddie-walk-after-issue.png?raw=true)

![Eddie PDF: Live sync is offline](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/86-eddie-open.png?raw=true)

**Expected**
Eddie sees Olive’s issue title without a full reload, or the Issues tab says it is not live. Both PDF viewers share markup, or both show the offline banner. Walkthu either lists the linked Survey issue or says issues live in Survey only.

**Recommended fix**
Subscribe `project_items` the same way markup subscribes, or refetch on a short poll while the tab is visible. Surface last-write on the loser. Fix the Yjs provider so a second collaborator on localhost actually connects. Do not leave one user “synced” and the other “Live sync is offline” on the same document.

**Severity**
high for two people in one project. The product looks live and is not.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass29 (shots `43`–`48`, `80`–`88`, `MEASUREMENTS.md`)

---

## New issue — Survey (delete/export still dead; Walkthu rows would remain)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Download my data and delete-account still time out; delete_account_owned_rows would leave Walkthru walks`

**Body:**

Pass 29, local e2e. Olive Owner. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production. Did **not** confirm Delete on a vault tester.

**Steps**
1. Settings → General → **Download my data**. Time it.
2. Open **Delete account**. Do not type DELETE.
3. Probe `export-account` and `delete-account` with an 8 s cap.
4. Inventory Olive-owned rows vs `delete_account_owned_rows`.
5. Walkthu Settings → scroll to Danger zone.

**What went wrong**
Download my data took **20,728 ms** and showed **We couldn't reach the server. Check your connection and try again.** `export-account` probe **8,003 ms** timeout. `delete-account` probe **8,001 ms** timeout. The Delete account dialog is still type-`DELETE`.

Walkthu Settings has **Delete this account** (type email) and **no** Download my data. `prepare_account_deletion` is missing on this database. `public.delete_account_owned_rows` exists and only deletes the person’s documents, templates, and `email_send_events`. It does not touch `walkthru.walkthroughs`, `walkthru.nodes`, `project_items`, or `project_walkthroughs`.

Olive still owns **3** projects, **4** documents, **7** project_items, **2** walkthroughs, **1** walk node, **9** storage objects (`documents`, `project-photos`, `walkthrough-assets`). A Survey delete that someday returned 200 would still leave the Walkthu walks and issue rows.

![Export fail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/31-export-result.png?raw=true)

![Survey delete dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/32-delete-dialog.png?raw=true)

![Walkthu delete, no export](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/73-walk-delete-dialog.png?raw=true)

**Expected**
Download my data returns a ZIP of the tables `export-account` already lists, including Walkthu walks the person owns. Delete removes those walks and storage objects too, or the dialog says Walkthu data stays. The edge functions must not sit until the browser gives up.

**Recommended fix**
Same as #2471 / #2469 for the 504/timeout. Extend `delete_account_owned_rows` (or call Walkthu `prepare_account_deletion` once it exists on e2e) so walks, nodes, and `project_items` go with the Auth user. Add Download my data on Walkthu or say Survey’s ZIP is the suite export.

**Severity**
high for account lifecycle. The buttons are in Settings. They do not finish, and the SQL would leave suite data even if they did.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass29 (`MEASUREMENTS.md`, shots `30`–`33`, `72`–`73`)

---

## Comment — Survey #2454 (issues still not live; Walkthu never sees them)

Pass 29, local e2e, Survey `2790cd579`. Olive renamed ISS-1 on a shared project. Eddie’s Issues list did not change for **10,000 ms**. Reload + reopen took **5,520 ms**, then the new title appeared. Eddie had the same project open in Walkthu the whole time; project details never listed the issue. Both saving the same title at once: last write `EDDIE-WIN`, Olive’s field stayed `OLIVE-WIN` with no warning.

![10 s, still old title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/44-eddie-live-10s.png?raw=true)

![After reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/45-eddie-after-reload.png?raw=true)

---

## Comment — Survey #2471 (export still 20 s then fail)

Pass 29, Survey `2790cd579`. Settings → **Download my data** **20,728 ms** → **We couldn't reach the server.** `export-account` probe **8,003 ms** timeout. Walkthu Settings still has no Download my data.

![Export](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/31-export-result.png?raw=true)

---

## Comment — Survey #2469 (delete dialog still there; RPC would miss Walkthu)

Pass 29. Did not type DELETE on Olive. Delete account dialog still asks for `DELETE`. `delete-account` probe **8,001 ms** timeout. `delete_account_owned_rows` is present and still skips `walkthru.walkthroughs` / `project_items`. Olive currently has **2** walks and **7** issue rows that would remain.

![Delete dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/32-delete-dialog.png?raw=true)

---

## Comment — Walkthu #1022 (`prepare_account_deletion` still missing; Delete UI exists)

Pass 29, Walkthu `d16d60b2`. Settings → Danger zone shows **Delete this account** (type the email). `prepare_account_deletion` is still absent on this database (`pg_proc` empty). Vault tester was not deleted.

![Walkthu delete](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/73-walk-delete-dialog.png?raw=true)

---

## Comment — Walkthu #1023 (still no export)

Pass 29. Walkthu Settings General has profile, sharing defaults, sessions, and Delete this account. No **Download my data**. Survey’s export button still fails (see #2471, **20,728 ms**).

![Walkthu settings, no export](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/33-walk-settings.png?raw=true)

---

## Comment — Survey #2478 (invite email still unconfirmed; Walkthu did see the share-link join)

Pass 29. Olive → Manage team → Invite → Editor email to Vera. Send **5,044 ms**. Banner: **We couldn't confirm the invite email to e2e-viewer@example.com was sent. They get access when they open the invite. Copy the invite link to share it yourself.** Local Mailpit was down. Vera opened the Viewer share-link token, got **viewer** on the throwaway project in **5,030 ms**, and the same project appeared in Walkthu. After the collaborator row was removed, Vera’s Survey reload **4,121 ms** dropped the project; Walkthu dropped it too. Plot has no account, so the invitee sees nothing there.

![Invite email unconfirmed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/62-invite-sent.png?raw=true)

![Vera accepted in Survey](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/64-vera-after-accept.png?raw=true)

![Vera Walkthu after accept](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/66-vera-walk.png?raw=true)

![Vera Survey after remove](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass29/shots/70-vera-after-remove.png?raw=true)
