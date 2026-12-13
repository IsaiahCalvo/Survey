# Pass 34 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P34ZIG307e** none left.

Skip comments that would only say “not retested.” Skipped Survey #2492, #2493, #2494, #2495, #2496, #2500 and Walkthu #1034 for that reason (those paths did not move).

---

## Comment — Survey #2498 (project Activity still skips photos; issue photo is SQL-only)

Pass 34, local e2e. Olive Owner and Eddie Editor. Survey `ea0896ff0`. Did not use production.

Eddie added a project photo on **P34ZIG307e proj** in **2231 ms**. Toast **Photo added**. Olive’s Photos tab **1 of 1**. Olive’s project Activity, live **5 s** and after reload, still only seed lines: **Someone created the issue**, **added a teammate as viewer / editor**, **created the project**. `project_events` has `project_created` / `member_added` / `issue_created`. No photo action. The Activity copy helper has no `photo_*` case, and `project_photos` inserts do not write that table.

Eddie then linked a photo on **P34ZIG307e issue** (**2678 ms**). `project_item_events` got `photo_added`. Both people see **Photos (1)** on the issue. Project Activity still has no photo line. Mailpit **0**. `email_send_events` **0**. No bell in the hub.

Same feed gap as this ticket, now with photos: an editor’s picture shows on Photos / the issue, not in the project Activity tab, and not as mail.

![Eddie Photo added, 1 of 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/22-eddie-photos-after-add.png?raw=true)

![Olive Activity after the photo, no photo line](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/24-olive-activity-reload.png?raw=true)

![Olive Photos 1 of 1](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/25-olive-photos-after-eddie.png?raw=true)

![Issue Photos (1), project Activity still silent](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/80-eddie-issue-photo.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass34 (`MEASUREMENTS.md` §1)

---

## Comment — Walkthu #1022 (still no inbox; a photo does not mail anyone)

Pass 34, local e2e. Olive and Eddie. Walkthu `e3d5943`. Did not use production. Did not re-run sign-out or Delete.

Survey hub, Walkthu Home, and Plot have no bell / inbox / Notifications row. After Eddie’s Survey photo and issue photo, and after Olive’s Walkthu node photo: Mailpit **0**, `email_send_events` **0**, `organization_activity` **0**. Walkthu Home stayed **e2e-owner Synced · Free** with the document list. Nothing in Walkthu said Eddie had added a Survey picture.

Plot is still a local `.plt` start card with no Kal Voe session.

Same as this ticket’s notify gap. The new fact is that a photo in the other app also does not land here.

![Walkthu Home, no bell](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/60-walk-home.png?raw=true)

![Plot, no account](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/12-plot-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass34 (`MEASUREMENTS.md` §1)

---

## Comment — Survey #2497 (Walkthu Home is now a Documents list; All / Draft / Ready are gone)

Pass 34, local e2e. Olive. Walkthu `e3d5943` (Home copied Survey Documents). Did not use production.

Walkthu Home is a **Documents** ledger: File, Project, Last edited, Size, a preview pane, **Search documents**, **New / Import**. All / Draft / Ready tabs: **0**. Word **Pin**: **0**. Chip still **Synced · Free** (Survey still **Synced · Pro**). That plan split is unchanged from Pass 33.

Search for **P34ZIG307e walk** kept **1 of 2 documents**. This is the Home chrome change, not a new Pin/Node slip.

![Walkthu Documents Home](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/60-walk-home.png?raw=true)

![Search documents, 1 of 2](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/61-walk-search-p34-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass34 (`MEASUREMENTS.md` §3)

---

## Comment — Survey #2499 (search still misses photo names)

Pass 34, local e2e. Olive. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production.

Walkthu Home now has **Search documents**. A walk name hits: **P34ZIG307e walk** → **1 of 2 documents** in **25 ms**. The photo file name **P34ZIG307e-survey** → **No documents match** / **0 of 2**. Survey Documents with the same name → **No documents match your search** / **0 files**.

Search still finds documents and walks by title. It does not find a Survey project photo or a Walkthu node photo by file name.

![Walkthu, no documents match photo name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/62-walk-search-photo-name.png?raw=true)

![Survey Documents, no match](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/83-survey-docs-search-photo.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass34 (`MEASUREMENTS.md` §2)

---

## New issue — Survey (Photos and Walkthu site photos stay in two stores)

**Repo:** IsaiahCalvo/Survey

**Title:** Survey Photos and Walkthu node photos do not show in the other app

**Body:**

Local e2e, Pass 34. Olive Owner and Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`. Vault testers. No production.

A picture added in one app does not appear as a picture in the other.

Survey P13 **Photos** shows **6 of 6** tiles (`project_photos`). Walkthu’s P13 project shows the walk and Survey PDFs (**Open in Survey** / **Import PDF into Walkthru**). It has no Photos tab and none of those 6 tiles.

Walkthu’s walk **Media** panel says **No photos or videos for the whole walkthrough yet**, even though SQL has a node photo. Survey **Files** on the same project shows a Walkthru card with **Site photos 1** (count only). After Olive added a second node photo (**7214 ms**, SQL 1→2), Files went to **Site photos 2**. Survey **Photos** stayed **6 of 6**. The extra Walkthu picture was removed after the shot.

Eddie adding a Survey project photo (**2231 ms**, **Photo added**) shows for Olive on Survey Photos. Walkthu never lists that file. Plot has no shared photo list.

Two stores: `public.project_photos` vs `walkthru.media_assets`. The only cross-app surface is a Walkthu **Site photos** count on Survey Files.

![Walkthu P13, Survey PDFs, no Photos tab](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/63-walk-p13-project.png?raw=true)

![Walkthu Media empty while a node photo exists](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/65-existing-walk-media.png?raw=true)

![Survey Photos 6 of 6](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/66-survey-p13-photos.png?raw=true)

![Survey Files, Site photos 2, Photos tab still 6](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass34/shots/87-survey-files-after-walk-photo.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass34 (`MEASUREMENTS.md` §2)
