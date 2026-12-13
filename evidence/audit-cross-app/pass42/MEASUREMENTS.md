# Pass 42 — data integrity across apps

Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live `57fab2eec` not opened (no Sign in, no production ref). Kong `:54421`. Throwaway **P42ZIG307e**. Production not written. No product patches. Harness only in `/tmp/p42*.mjs`.

P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. Plot leftover **P12Pass12Job** not deleted.

## Rename (Walkthu Projects open)

| Change | SQL | Walkthu live 8 s | Walkthu reload |
| --- | --- | --- | --- |
| Project `P42ZIG307e proj` → `renamed-proj` (PATCH **22 ms**) | `renamed-proj` | still **P42ZIG307e proj** (`walkLiveMs` null) | **renamed-proj** (**1 569 ms**) |
| PDF `sheet.pdf` → `renamed.pdf` (PATCH **18 ms**) | `renamed.pdf` | still **sheet.pdf** | **renamed.pdf** (shot `b41`) |

Survey Walks after Olive renamed the walk in Walkthu: live **walk-renamed** this pass (`surveyLive=true`). Ctrl+Z after a saved project rename does **not** restore the old name (`P42ZIG307e ctrlz` stayed). No undo toast.

Plot local home never listed the Survey name (expected: no Kal Voe session).

## Duplicate / archive / restore (SQL + storage)

Document duplicate (storage POST + row): **2** documents, both HEAD **200**. `archive_document` **26 ms** `{ok:true}`; live docs **1**; storage still **200**. `restore_document` **8 ms**; archived flag cleared.

`archive_project` **14–33 ms** `{ok:true, document_count: 2}`. Archive screen: **1 item**, **2 documents**, **30 days**. `restore_project` **11 ms**; project and docs unarchived.

Walkthu Duplicate as Olive: toast **Free accounts are limited to 2 active documents** (Walkthu footer **Synced · Free** while Survey is **Pro**). Eddie Duplicate on pass A toasted failure but a **(Copy)** row still appeared.

Eddie Archive on a walk is **disabled** (owner only). Olive `archived_at` PATCH **200**.

## Two tabs (Olive A archives, Olive B edits)

Olive B had ISS-1 open, title dirty `P42ZIG307e two-tab-edit`. Olive A `archive_project` **200**. B pressed Enter. **No toast.** SQL title **`P42ZIG307e two-tab-edit`** on the archived project (`user_archived_at` set). After reload, Survey Projects still listed **P42ZIG307e proj** (4 projects) and Files **1**; Archive also had the same project.

## Purge (Delete forever)

`purge_archived_project` **36 ms**:

```json
{"ok": true, "already": false, "document_count": 2, "orphaned_paths": [
  "c7ef1966-0176-4c09-bb8d-6ee05cd581ed/406f7963-182f-4ee6-99eb-9d8d938d1ce5.pdf",
  "c7ef1966-0176-4c09-bb8d-6ee05cd581ed/b86f12bd-b739-40f8-86b5-7698621e4040.pdf"
]}
```

| Check | After purge |
| --- | --- |
| `projects` row | **0** |
| `documents` rows | **0** |
| `project_items` | **0** |
| `project_walkthroughs` | **0** |
| `walkthru.walkthroughs` | **still there** (archived) |
| Storage HEAD orig + copy | **200** both |
| Storage list | both PDF names still listed |

Walkthu Documents after pass A purge still showed **walk-renamed** and **(Copy)** (2 documents).

## Plot local (no Sign in)

Create `P42ZIG307eJob`, duplicate `.plt`, rename folder to `P42ZIG307eJobRenamed`. Survey and Walkthu bodies had **no** Plot job name. Delete throwaway folder. `/api/jobs` left **`["P12Pass12Job"]`** only.

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P42ZIG307e` projects / docs / walks **0**. Storage leftover PDFs deleted in cleanup (HEAD **400**). Plot **P12Pass12Job** kept.
