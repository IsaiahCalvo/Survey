# Pass 48 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner (Vault tester). Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P48ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 47. Skipped #2264 (guest airplane), #2208 (project rename), #1029 (walk rename), Plot #895 (no cold start), Walk #863 (Walk *did* show Offline · saved locally).

---

## New issue — Survey

**Title:** [Audit-CrossApp] Send to Walkthru and Export fail offline with a raw dynamic-import URL, before any save

**Labels:** audit

**Body:**

**Severity:** medium

Pass 48, local e2e. Olive Owner on throwaway **P48ZIG307e proj**. Survey `ea0896ff0`. Full CDP offline mid-project, then Send to Walkthru and Export. Did not use production.

**Steps**
1. Sign in. Open a project that already has a PDF and a linked walk.
2. Go fully offline (airplane / CDP `setOffline`).
3. Files tab → **Send to Walkthru**.
4. **Export**.

**What went wrong**
The click never reaches Kong. Toast: **Failed to fetch dynamically imported module: http://127.0.0.1:5173/src/suite/surveyJobExport.js**. Footer **Offline · Pro**. Preparing the project for Walkthru… flashes first, then the Vite URL. Nothing is queued. Reconnect does not retry the send.

This is not #2481 / #2457 (those are REST `Failed to fetch` on issue/photo rows). Send/Export die in `import('./suite/surveyJobExport.js')` in `Dashboard.jsx` because the chunk was never loaded while online. A field phone that only used Issues first cannot send the job when the radio drops.

After a PDF was already open, a later Send toasted **Setting up fake worker failed** / `pdf.worker.min.mjs` instead — same class of bug, different chunk.

**Expected**
Send and Export either work from a chunk loaded at idle, or they say **You're offline — this needs a connection** in product words, and they queue or disable the buttons. Never a module URL.

**Recommended fix**
Eager-import `surveyJobExport.js` (and the pdf.js worker) after project open. Offline: disable Send/Export with a human sentence. Do not toast `import()`.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)

![Send to Walkthru: Preparing… then surveyJobExport.js Failed to fetch](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/send-offline.png?raw=true)

![Export: same module URL](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/export-offline.png?raw=true)

---

## Comment — Survey #2481 (10 s / 60 s / 5 min are the same: toast, rollback, no queue, no retry; 30% drop writes 0 rows, 0 dups)

**Body:**

Pass 48, local e2e. Olive Owner, throwaway **P48ZIG307e**. Survey `ea0896ff0`. Did not use production. Not P13.

CDP offline **mid-title**. At **600 ms**: UI had `P48ZIG307e off-now`, then rolled back. Toast **Survey could not save that change. TypeError: Failed to fetch**. SQL stayed `P48ZIG307e issue`. Footer **Offline · Pro**.

Held the same sheet **10 s (11313 ms)**, **60 s (62349 ms)**, **5 min (303282 ms)**. Toast gone after ~10 s. Title still seed. SQL still seed. Reconnect **8006 ms** → **Synced · Pro**. Nothing retried. One row.

30% Kong POST abort + 2 s delay: **New issue** ×4 with the same title `P48ZIG307e same-title`. All four POSTs aborted. Toast **Survey could not add the issue. TypeError: Failed to fetch**. Dialog stayed. SQL count **0**. Retries did not insert double rows.

A PATCH that got through the 30% drop (plus CDP 2 s latency) wrote `P48ZIG307e flaky-title` in **5043 ms**, one row, no toast.

Duration does not matter. There is still no outbox.

![600 ms: Failed to fetch, title rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/title-off-600ms.png?raw=true)

![5 min still Offline · Pro, still seed title](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/off-5min-survey.png?raw=true)

![Flaky PATCH that landed: one title, Synced](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/flaky-patch-title.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)

---

## Comment — Survey #2457 (photo still drops at 5 min; flaky retry wrote 1 row not 2)

**Body:**

Pass 48, local e2e. Olive Owner, **P48ZIG307e**. Survey `ea0896ff0`. Did not use production.

Photos tab, full offline: **Survey could not add a photo. Failed to fetch**. SQL **0**. Reconnect after the 5 min hold: still **No photos yet**, tiles **0**. Not queued.

30% drop + 2 s latency, two uploads: first SQL **0**, second SQL **1**, UI **1 of 1**. Final count **1**, not 2. Sister of #2481.

![Photo Failed to fetch, empty Photos tab](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/photo-offline.png?raw=true)

![Flaky second upload: 1 of 1, not a double](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/flaky-photo-2.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)

---

## Comment — Survey #2490 (offline markup still Keep working; Yjs 0 after 10 s and after reconnect)

**Body:**

Pass 48, local e2e. Olive Owner. Survey `ea0896ff0`. PDF already open, then CDP offline. Did not use production.

Typed **P48ZIG307e mark**. Chip: **You are offline. Keep working: your changes are saved on this device and sync when you are back online.** `doc_yjs_updates` **0**. `document_annotations` **0** at 10 s and after reconnect (5 s). The box stayed on the canvas (local). SQL never got a row.

Same keep-working oversell as Pass 37. Issues on this pass had no Live-sync chip — only the PDF viewer does.

![Keep working + local text, Yjs 0](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/markup-off.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1002 (Olive owner: 10 s / 60 s / 5 min queue, then reconnect flushes one row without Retry)

**Body:**

Pass 48, local e2e. Olive Owner on throwaway **P48ZIG307e walk**. Walkthu `e3d5943`. Did not use production. Not the P19 pin.

CDP offline mid-pin. Footer **Offline · 1 saved locally**. Popup **P48ZIG307e off-pin** (10 s / 60 s) then **off-5min-pin**. SQL stayed `P48ZIG307e pin` the whole 303 s. Banner **Some walkthrough content didn’t load** + Retry.

Reconnect **8 s**: footer **Up to date**. SQL **`P48ZIG307e off-5min-pin`**. One node row. No duplicate. Retry was not clicked.

Pass 37 Eddie editor lost the queue on reconnect (`Cannot coerce…`). Olive owner on this SHA flushed by itself after 5 min. The incomplete banner stayed after the title was in SQL.

Pin photo under 30% drop: `media_assets` still **0**.

![5 min: off-5min-pin, saved locally, SQL still seed](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/off-5min-walk.png?raw=true)

![Reconnect: SQL flushed, Up to date, incomplete banner remains](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/pin-reconnect.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)

---

## Comment — Plot #892 (5 min offline on Create Project: still silent, no Sign in; only local validation)

**Body:**

Pass 48, local e2e. Plot `2671aee1f` on `:5174`. Did not open live Plot Sign in or the production ref. Did not open a job (no mid-stroke this pass).

CDP offline **10 s / 60 s / 5 min** with **Create Project** open and **P48 offline job** typed. No Offline chip. Sign in button **false**. Recent still listed **P12Pass12Job**. Create → **Job folder is required** (local). Name stayed in the field. Nothing queued, nothing lost, nothing duplicated — there is no cloud row for a local `.plt`.

Same silence as the phone-job ticket, now on the landing dialog for 5 min.

![5 min offline Create Project, no network chip](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/off-5min-plot.png?raw=true)

![Create: Job folder is required](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass48/shots/plot-create-offline.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass48 (`MEASUREMENTS.md`)
