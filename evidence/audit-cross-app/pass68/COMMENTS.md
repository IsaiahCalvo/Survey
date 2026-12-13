# Pass 68 GitHub return (copy bodies; do not post tokens)

## New issue — Plot

**Repo:** IsaiahCalvo/Plot
**Title:** `[Audit-CrossApp] Plot has no Delete Sheet; File and the sheet-tab menu only Duplicate and Add`

**Body:**

**Severity:** medium

Pass 68, local e2e. Throwaway **P68ZIG307ePlot** in **P68ZIG307eJob**. Plot `2671aee1f`. Did **not** click live Plot Sign in. Did not use the production ref. Did not open P12Pass12Job.

**Steps**
1. Local Plot `:5174`. New Project `P68ZIG307eJob` / `P68ZIG307ePlot`. Add Sheet → B1.
2. Open **File**.
3. Right-click the **B1** tab.

**What went wrong**
File offers Rename, Save now, Add a Sheet, New Project, Open another PLT. The sheet-tab menu offers Duplicate and Floor in the building. There is no Delete Sheet. The document model has `createSheet` and no delete-sheet action. A blank extra sheet cannot be taken off the set. Survey document Delete moves to Archive with Undo; Walkthu Delete asks first. Plot Sheets have neither.

Not #923 (Issue PDF). This is missing delete for Sheets.

**Expected**
A Delete Sheet on the tab menu (and File), with a confirm, and Undo from the existing history stack.

**Recommended fix**
Add a `deleteSheet` action next to `createSheet` / Duplicate. Confirm when the sheet has an underlay or devices. Keep Undo.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass68

![Plot File menu: Add a Sheet, no Delete](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass68/shots/c30-plot-file.png?raw=true)

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Comment delete has no confirm and no Undo; the editor’s open tab keeps the comment until reload`

**Body:**

**Severity:** medium

Pass 68, local e2e. Olive Owner, Eddie Editor. Throwaway **P68ZIG307e**. Survey `ea0896ff0`. Did not use production. Not P13.

**Steps**
1. Seed an issue with Olive’s comment and Eddie’s comment. Eddie leaves ISS-1 open.
2. Olive clicks the trash on her comment.

**What went wrong**
No confirm. No Undo toast. SQL went **2 → 1** at once (Olive’s *keep-me* gone). Eddie’s open tab still showed **Discussion 2** and *keep-me* (~5 s). Reload: **Discussion 1**, only Eddie’s comment.

Issues archive with **Issue archived Undo**. Photos hide for 5 s then delete. Documents Delete is Archive + Undo. Comments are the one discussion action that is instant and silent, and the other person’s open issue does not drop the line.

Not #2474 (title save after project/issue archive). This is comment delete.

**Expected**
The same 5 s Undo as issue delete / photo delete, or a confirm. Eddie’s open Discussion should drop the line without a reload.

**Recommended fix**
Reuse the issue-delete hide + Undo toast. Broadcast the comment delete on the same channel the issue body already uses.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass68

![Olive: Discussion 1 after deleting keep-me, no Undo](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass68/shots/b31-olive-after-comment-delete.png?raw=true)

![Eddie still Discussion 2 with keep-me](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass68/shots/b32-eddie-after-comment-delete-live.png?raw=true)

![Eddie reload: Discussion 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass68/shots/b33-eddie-comment-reload.png?raw=true)

## Comment — Survey #2528

Pass 68, local e2e. Olive. Survey `ea0896ff0`. Throwaway **P68ZIG307e**. Did not use production.

`purge_archived_project` **29 ms**, `ok: true`, `orphaned_paths` still names the PDF:

`c7ef1966-…/f94858a4-….pdf`

Kong HEAD on that path **200**. New this pass: `storage.objects` also still listed the **project-photos** PNG and the **walkthrough-assets** plan. Photo HEAD after the row was gone was **400** (no grant), but the object row stayed. Walk asset HEAD **200**. SQL after purge: project/docs/items/comments/photos/annotations **0**.

Cleanup had to DELETE those three objects by path. Same PDF leftover as this ticket; photos and walk files are extra buckets.

Shot `b62-delete-forever-confirm.png`. Evidence pass68.

## Comment — Survey #2455

Pass 68, same purge. `project_walkthroughs` **0**. `walkthru.walkthroughs` still had **P68ZIG307e walk** (not archived). Walkthu Documents still listed it with the floor-plan preview after the Survey project was gone. Restore before purge had put comments, photo, markup, scale, and the pin back together — then Survey Delete forever dropped the Survey rows and left the walk.

Account-delete copy was not re-run. The project-delete path still leaves the walk.

Shots `c20-walk-home.png`, `c21-walk-menu.png`. Evidence pass68.

## Comment — Survey #2474

Pass 68, Olive archived ISS-1 (no confirm; toast **Issue archived Undo**). Eddie still had the issue open. SQL `archived_at` set. Eddie’s list still showed ISS-1 **Open** with no Archived badge (~6 s). Olive’s list: **No open issues** / *1 archived issue*. Undo put the row back.

Same class as this ticket: the editor’s open issue is not told it was archived. This pass did not dirty the title.

Shots `b41-issue-archived.png`, `b42-eddie-after-issue-archive.png`. Evidence pass68.

## Skipped

- #2222 Plot/Walkthu listing an archived Survey file: Plot had no Sign in; Eddie Walkthu Home is walks, not the Survey PDF list. Nothing new.
- #2193 Plot “no access” after archive: did not open production Plot.
- #2183 Plot open-tab after Survey delete: no Plot cloud session.
- Walkthu pin ghost (#1026): pin REST delete **200** / SQL **0**; Eddie did not have the walk canvas open.
- Repeat-only notes with nothing new: skipped.
- Restore of comments/photo/markup/scale after `restore_project` **worked** (37 ms). No ticket.
- Walkthu Delete confirm copy is clear. No ticket.
- P12Pass12Job listed on Plot and not opened.
