# Pass 27 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner. Vault testers and E2E Sample Project left intact. Throwaway **P27ZIG307e** rows removed.

Skip comments that would only say “not retested” (#2454, #2474, Walkthu #1015–#1018, Plot #897).

---

## New issue — Survey (offline Issues are lost, not queued)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Offline issue create/edit toasts Failed to fetch and is never queued; reconnect does not retry`

**Body:**

Pass 27, local e2e. Olive Owner. Throwaway **P27ZIG307e proj**. Survey `2790cd579`. Did not use production.

**Steps**
1. Open the project → Issues. Hub foot says **Synced · Pro**.
2. Take the browser offline. Wait until the foot says **Offline · Pro**.
3. Change ISS-1's summary and press Enter.
4. **New issue** → Title `P27-OFF-ISSUE` → **Create issue**.
5. Come back online. Watch the foot and the SQL row.

**What went wrong**
The foot switched to **Offline · Pro** in **809 ms**. Both saves toasted **Survey could not save that change / could not add the issue. TypeError: Failed to fetch**. SQL title stayed `P27ZIG307e issue`. `P27-OFF-ISSUE` count **0**. After reconnect the foot said **Synced** in **37–405 ms**, the New issue dialog was still open with the title filled, and SQL still had **0** of that title. Nothing duplicated. Walkthu never saw an issue (it has no issue list).

`useProjectItems` create/update only return `{ error: 'offline' }` when the client is missing. With a client they POST/PATCH, fail, and roll back. Library has an outbox; Issues do not. Suite rules say every app works offline and syncs later.

A flaky first `PATCH` (aborted once) is the same toast and the same rollback. No duplicate row.

![Offline, title save failed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/43-survey-offline-title-edit.png?raw=true)

![Create issue still open after reconnect](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/45-survey-after-reconnect.png?raw=true)

![Flaky PATCH, rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/48-flaky-abort.png?raw=true)

**Expected**
Offline edits sit on this device (outbox or IndexedDB) and go up when the foot says Synced. Or the dialog says they were not kept. Reconnect should retry, not leave a filled Create issue with a dead toast.

**Recommended fix**
Queue `project_items` inserts/patches the way Library does. Retry on `online`. Don't map a failed fetch to a keep-typing dialog.

**Severity**
high. Field work on Issues is dropped the moment the network is gone.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass27 (`notes.txt`, `result.json` `offline`, shots `14`, `43`–`45`, `48`)

---

## New issue — Walkthu (offline rename stuck on Saving)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Offline walk rename stays on Saving… and never queues; SQL name unchanged after reconnect`

**Body:**

Pass 27, local e2e. Olive Owner. Throwaway walk **P27ZIG307e walk**. Walkthu `d16d60b2`. Did not use production.

**Steps**
1. Home → right-click the walk → **Rename…**.
2. Take the browser offline. Change the name to `P27-OFF-WALK`. Save.
3. Come back online. Wait. Check `walkthru.walkthroughs.name`. Open the linked Survey project Files.

**What went wrong**
The hub foot says **Offline · Free**. The dialog stays on **Saving...**. SQL name stays `P27ZIG307e walk`. After **2006 ms** online the dialog is still **Saving...** and SQL is still the old name. Survey Files still listed **P27ZIG307e walk** (the rename never landed). `sync-status.ts` says “You are offline; new changes are saved on this device and sync when you are back.” Rename is not in that outbox.

![Saving while offline](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/46-walk-saving-offline.png?raw=true)

![Still Saving after reconnect](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/47-walk-after-reconnect.png?raw=true)

**Expected**
Rename either writes locally and goes up on reconnect, or the dialog errors and leaves the old name. It should not spin Saving after the network is back.

**Recommended fix**
Treat rename like other Walkthu outbox writes, or fail the dialog when `navigator.onLine` is false. Abort the in-flight save on `offline` so reconnect can send again.

**Severity**
high for a rename that looks in progress and never finishes.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass27 (shots `18`, `19`, `46`, `47`, `20`)

---

## New issue — Survey (issue title has no undo history; Walkthu rename Ctrl+Z is a no-op)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Issue title Ctrl+Z is the browser input undo; Walkthu rename has no undo, so Survey Files cannot go stale from one`

**Body:**

Pass 27, local e2e. Olive Owner. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production.

**Steps**
1. Open ISS-1. Change the summary to `P27ZIG307e after`, Enter (SQL becomes `after`).
2. Focus the field, Ctrl+Z, Enter.
3. In Walkthu, rename the linked walk to `P27ZIG307e after`. Ctrl+Z. Open Survey Files without reload, then reload.

**What went wrong**
Issue titles save as you go. There is no undo stack and no Activity row for the title. Ctrl+Z after a save is the browser undoing the last input; a following Enter wrote `P27ZIG307e before` back to SQL. That is not a shared history event, and Walkthu has nowhere to show it.

Walkthu rename **does** save (`walkthru.walkthroughs.name` = `P27ZIG307e after`). Ctrl+Z does not revert it. Survey Files, opened after that rename, already showed **P27ZIG307e after** live and after reload. The other app was not stale, because undo never ran.

Archive still has a 5 s Undo toast on Survey; that path was not the ask.

![After Ctrl+Z+Enter the old title is saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/49-survey-ctrlz-after-save.png?raw=true)

![Walkthu rename kept; Ctrl+Z did nothing](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/52-walk-renamed-online.png?raw=true)

![Survey Files already has the new walk name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/53-survey-files-live-rename.png?raw=true)

**Expected**
Either a real undo for issue titles (and a matching Activity row), or copy that Ctrl+Z only undoes typing. Walkthu rename should undo or say it can't. If undo exists, the linked Survey Files name should follow without a full reload.

**Recommended fix**
Keep CommitText Escape-to-revert-before-blur. Don't imply Ctrl+Z is product undo. Add rename undo on Walkthu, or skip. Files already refetches on open; keep that.

**Severity**
medium. People will hit Ctrl+Z after a rename and think it reversed.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass27 (shots `49`, `52`–`54`, `result.json` `undo`)

---

## Comment on Survey #2472

Pass 27, same SHAs. Unique token **P27ZIG307e** on a throwaway project, issue, and linked walk.

Survey Documents search: `P27ZIG307e` **777 ms**, `P27ZIG307e issue` **817 ms**, `P27ZIG307e walk` **810 ms** — all **No documents match your search**. Projects search finds `P13` in **744 ms** and misses `ISS-1` in **735 ms** (**No projects match your search**). Still file-name/tags only on Documents; project name only on Projects.

![Documents miss the token](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/30-survey-docs-token.png?raw=true)

![Documents miss the issue name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/31-survey-docs-issue.png?raw=true)

![Projects miss ISS-1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/57-survey-proj-iss.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass27 (`MEASUREMENTS.md`, shots `30`–`32`, `56`, `57`)

---

## Comment on Survey #2244

Pass 27. Walkthu `d16d60b2` now has **Search projects** (Pass 5 said the Projects page had none).

Walkthu Documents: `P13` **713 ms** **No documents match**; `Untitled` **716 ms** hits Untitled walkthrough; `ISS-1` **723 ms** **No documents match**.

Walkthu Projects: `P13` **720 ms** hits **P13 Audit 240566** and lists the Survey PDFs. `ISS-1` **710 ms** **No projects match your search** (the P13 detail pane can stay on screen).

Plot landing still has **0** search fields; RECENT is only the local `.plt`.

You still cannot find a Survey issue from Walkthu or Plot. You can find a Survey project name from Walkthu Projects.

![Walkthu Documents miss P13](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/59-walk-docs-p13.png?raw=true)

![Walkthu Projects hit P13](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/62-walk-proj-p13.png?raw=true)

![Walkthu Projects miss ISS-1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/63-walk-proj-iss.png?raw=true)

![Plot, no search](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass27/shots/64-plot-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass27 (`MEASUREMENTS.md`, shots `59`–`64`)
