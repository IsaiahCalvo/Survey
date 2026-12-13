# Pass 50 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner and Eddie Editor (Vault testers). Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P50ZIG307e** none left. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job.

Skip comments that would only say “not retested.” Same SHAs as Pass 49. Skipped Plot #791 (landing only; no job opened). Archive toast Undo and project Restore (flag flip, photos/comments/links/PDF storage all stayed) worked; not filed.

---

## New issue — Survey

**Title:** [Audit-CrossApp] Ctrl+Z after someone else saved the issue title writes your old local text over theirs

**Labels:** audit

**Body:**

**Severity:** high

Pass 50, local e2e. Olive Owner and Eddie Editor, two browsers, throwaway **P50ZIG307e proj**. Survey `ea0896ff0`. Did not use production.

**Steps**
1. Olive opens ISS-1, saves `olive-mine` (Enter). SQL is `olive-mine`.
2. Eddie, same issue, saves `eddie-overwrite`. SQL is `eddie-overwrite`. No toast on Olive.
3. Olive focuses the title, presses Ctrl+Z, then Enter.

**What went wrong**
SQL became **`P50ZIG307e issue`** (Olive’s earlier local buffer, not even `olive-mine`). Olive’s box matched that. Eddie still showed **`eddie-overwrite`**. No toast. Eddie’s save is gone.

#2482 is the same person undoing their own save. Here Ctrl+Z is still browser input undo, and Enter publishes that stale buffer on top of the other person’s write.

**Expected**
Ctrl+Z in a saved title either does nothing to SQL, or a real undo stack that refuses to overwrite a newer collaborator save and tells the person.

**Recommended fix**
Do not treat the title box as a browser undo target after a successful save. On Enter, PATCH only if `updated_at` still matches. On 0 rows, reload and toast **Someone else just changed this issue**.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass50 (`MEASUREMENTS.md`)

![Eddie still eddie-overwrite after his save](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/11-eddie-overwrite.png?raw=true)

![Olive Ctrl+Z+Enter wrote issue over Eddie; no toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/12-olive-ctrlz-after-eddie.png?raw=true)

---

## New issue — Survey

**Title:** [Audit-CrossApp] Twenty-two PDF marks undo in the tab only; Yjs stays 0 and a reload empties Undo

**Labels:** audit

**Body:**

**Severity:** high

Pass 50, local e2e. Olive Owner. Throwaway **P50ZIG307e sheet.pdf**. Survey `ea0896ff0`. Did not use production.

**Steps**
1. Open the PDF. Text tool. Place 22 marks (~16 s).
2. Ctrl+Z twelve times, then toolbar Redo five times, then toolbar Undo.
3. Reload. Ctrl+Z again.

**What went wrong**
After 22 placements, toolbar Undo was **enabled**. `doc_yjs_updates` **0**. `document_annotations` **0**.

12× Ctrl+Z in **1147 ms** emptied the stack (Undo disabled, Redo enabled). Five toolbar Redos in **8617 ms** brought Undo back. Reload **1694 ms**: Undo **disabled**, Redo **disabled**, Yjs still **0**. Ctrl+Z after reload did nothing.

The 22 steps were never stored. Undo/Redo only moved a session stack. Reload is a hard loss. Same empty-channel as #2490, now on a single person’s 20+ undo path.

**Expected**
Each committed mark is in SQL/Yjs before Undo claims it. Reload restores the marks and a real undo stack, or the chrome says Undo is only for this visit.

**Recommended fix**
Flush Yjs (or `document_annotations`) on each mark. Rebuild Undo from persisted history on load. If the channel is down, disable Undo and say the marks are not saved.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass50 (`MEASUREMENTS.md`)

![22 text placements, Undo enabled, nothing in SQL](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/30-markup-22.png?raw=true)

![After 12 Ctrl+Z the session stack is empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/31-markup-ctrlz-12.png?raw=true)

![Reload: Undo disabled, marks not in Yjs](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/34-markup-after-reload.png?raw=true)

---

## Comment — Survey #2482 (same-person Ctrl+Z+Enter still re-saves the old title)

**Body:**

Pass 50, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P50ZIG307e**.

Saved `P50ZIG307e after-save`. Ctrl+Z in **10 ms** showed `P50ZIG307e issue` in the box; SQL stayed `after-save` until Enter. Enter wrote **`issue`** back. No toast. Same as this ticket.

The sister new issue is Olive doing that after Eddie had already saved `eddie-overwrite`.

![After Ctrl+Z+Enter the old title is saved again](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/10-issue-ctrlz.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass50 (`MEASUREMENTS.md`)

---

## Comment — Survey #2533 (Send still dies; Ctrl+Z does not reverse a send)

**Body:**

Pass 50, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production.

**Send to Walkthru** showed **Preparing the project for Walkthru…** (**2530 ms**), then **The project transfer could not be completed.** Walk count stayed **5**. `project_walkthroughs` stayed **1**. Ctrl+Z: toolbar Undo **disabled**. Nothing to reverse because the send never landed.

![Preparing the project for Walkthru](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/40-send-dialog.png?raw=true)

![After the failed send, transfer could not be completed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/51-restored-photos.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass50 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #846 (22 draw strokes never enable Undo; reload still empty)

**Body:**

Pass 50, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production. Throwaway **P50ZIG307e walk**. Not the P19 pin.

Draw tools on. 22 strokes in **4857 ms**. Toolbar Undo stayed **disabled**. Reload **2053 ms**: still disabled. Ctrl+Z no-op. Pin title popup did not mount (`popup-title` count 0), so pin-move undo was not reached. The stack is empty before a reload, not only after.

![Draw tools on, 22 strokes, Undo still off](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass50/shots/60-walk-22-strokes.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass50 (`MEASUREMENTS.md`)
