# Pass 42 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P42ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 41.

---

## New issue — Survey

**Title:** [Audit-CrossApp] Delete forever reports orphaned_paths and leaves the PDF objects in storage

**Labels:** audit

**Body:**

**Severity:** high

Pass 42, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P42ZIG307e**. Not P13.

**Steps**
1. Seed a throwaway project with two PDFs in `documents` (original + copy) and matching objects in the `documents` bucket.
2. `archive_project` then `purge_archived_project` (same RPCs Archive → Delete forever uses).
3. Count rows. HEAD and list the storage objects.

**What went wrong**
SQL after purge: project **0**, documents **0**, items **0**, `project_walkthroughs` **0**. The RPC still returns the file paths it did not delete:

`orphaned_paths`: `…/406f7963-….pdf`, `…/b86f12bd-….pdf`.

Kong HEAD on both is **200**. `storage.objects` list under Olive’s prefix still names both files. The walk linked to the project is a separate leftover (#2455). This is the PDF bytes.

Cleanup had to DELETE the objects by path. A field tech who Delete-forevers a job still pays for those files.

**Expected**
Delete forever removes the storage objects, or the confirm says the files stay and how to purge them. `orphaned_paths` should not be the steady state.

**Recommended fix**
In `purge_archived_project`, delete each `file_path` from the `documents` bucket (and survey media) before dropping the rows. Fail closed if a delete errors. Do not return leftover paths as success.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass42 (`MEASUREMENTS.md`, `result-c.json`)

![Archive still held the project before purge](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/c80-archive-list.png?raw=true)

---

## Comment — Survey #2494 (project and PDF names still until reload; Ctrl+Z does not undo a saved rename)

**Body:**

Pass 42, local e2e. Olive Owner and Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P42ZIG307e**. Did not open Plot Sign in (production ref).

Eddie had Walkthu **Projects** open on `P42ZIG307e proj` (walk + Survey documents `sheet.pdf`). Olive `PATCH`ed `projects.name` to `P42ZIG307e renamed-proj` (**200**, **22 ms**). SQL matched.

Walkthu still showed **P42ZIG307e proj** for **8,000 ms**. Reload **1,569 ms** then **renamed-proj**. Same for the PDF: live 8 s still **sheet.pdf**; reload then **renamed.pdf**. No toast. Plot local home never listed the Survey file (no Kal Voe session).

Ctrl+Z after a saved project rename left SQL `P42ZIG307e ctrlz`. No undo toast. Rename is not on an undo stack.

Olive renaming the walk in Walkthu showed **walk-renamed** on Survey Walks without a reload this pass (`surveyLive=true`). The gap is still the other app’s open Projects / Survey-documents list.

![Walkthu still old project name at 8 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/b31-eddie-walk-live-after-proj-rename.png?raw=true)

![Walkthu reload: renamed-proj and renamed.pdf](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/b41-eddie-walk-reload-doc-rename.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass42 (`MEASUREMENTS.md`)

---

## Comment — Survey #2474 (save after archive still writes the title; archived project stays in the live list)

**Body:**

Pass 42, local e2e. Olive Owner, two Survey tabs. Survey `ea0896ff0`. Did not use production. Throwaway **P42ZIG307e**, not P13.

Tab B had ISS-1 open and the title dirty `P42ZIG307e two-tab-edit`. Tab A called `archive_project` (**200**, `user_archived_at` set, **2** documents in the group). B pressed Enter. **No toast.** SQL title **`P42ZIG307e two-tab-edit`** on the archived row.

Reload on B: Survey **Projects** still listed **P42ZIG307e proj** (count **4**) with Files **1**. Archive also showed that project (**1 item**, **2 documents**, **30 days**). Dual listing after a full reload.

Same class as this ticket: an open editor is not told the project was archived, and the write lands.

![B still on the issue after archive, title saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/c72-oliveB-after-save-on-archived.png?raw=true)

![Reload: archived project still in live Projects](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/c73-oliveB-reload-after-archive.png?raw=true)

![Archive has the same project](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/c80-archive-list.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass42 (`MEASUREMENTS.md`)

---

## Comment — Survey #2455 (Delete forever still leaves the Walkthru walk; storage leftovers filed separately)

**Body:**

Pass 42, local e2e. Olive Owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P42ZIG307e**.

`purge_archived_project` **200**. Project, documents, items, and `project_walkthroughs` **0**. `walkthru.walkthroughs` still had the linked walk (`archived_at` set). Walkthu Documents listed **P42ZIG307e walk-renamed** and a **(Copy)** after the Survey project was gone.

Same hole as this ticket: purge does not touch `walkthru.walkthroughs`. PDF objects left in the `documents` bucket are a separate new issue (RPC `orphaned_paths`, HEAD 200).

![Walkthu still lists the walks after Survey purge](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass42/shots/102-eddie-walk-after-purge.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass42 (`MEASUREMENTS.md`)
