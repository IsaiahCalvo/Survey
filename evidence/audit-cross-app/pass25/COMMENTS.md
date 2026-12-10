# Pass 25 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway P25 / P25b rows removed. Pin `P19 Camera pin` unchanged.

Skip comments that would only say “not retested” (#2454, #2455 live-list / project-purge UI, #2474, Walkthu #1026 / #1027, Plot #897).

---

## New issue — Survey (`get_project_walkthrough` broken; Site photos never load)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] walkthru.get_project_walkthrough 400s on edit.style so Files Site photos never load`

**Body:**

Pass 25, local e2e. Olive Owner, Eddie Editor, Vera Viewer on P13. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Open P13 → Files → From your Kal Voe account Walkthru → expand **Site photos**.
2. As each of Olive, Eddie, and Vera, `POST /rest/v1/rpc/get_project_walkthrough` on schema `walkthru` with `p_project_id` = P13 and `p_walkthrough_id` = the linked Untitled walk.

**What went wrong**
The card counts **Site photos 1**, then the folder says **The walk could not load. Try again when you are online.** Same copy for owner, editor, and viewer. The RPC is `400` `42703` **column edit.style does not exist** for all three JWTs. `list_project_walkthroughs` still returns the walk (200). `ProjectWalkthruPanel` maps that RPC failure to the “online” string.

`get_project_walkthrough` (migrations `20261117161000_kal_595_project_walkthroughs.sql` and `20261129180000_kal_walkthru_handoff_audio_and_pages.sql`) selects `edit.style` from `walkthru.imported_pdf_annotation_edits`. Local Walkthu schema on that table has `rotation_deg` and no `style`.

P13 Files also lists **Untitled walkthrough** twice (two `project_walkthroughs` rows, two walk ids, both named Untitled; the second card is 0 nodes / 0 photos).

![Owner Site photos](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/11-olive-p13-site-photos.png?raw=true)

![Editor Site photos](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/19-eddie-p13-files.png?raw=true)

![Viewer Site photos](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/23-vera-p13-files.png?raw=true)

**Expected**
A Project member can read the walk bundle. Site photos shows the pin photo, or a real schema error, not “when you are online.”

**Recommended fix**
Align `get_project_walkthrough` with `imported_pdf_annotation_edits` (drop `edit.style` or add the column). Do not map a 400 onto an offline message. Deduplicate the Files walk list.

**Severity**
high. Every role on a linked walk sees a dead Site photos folder. The security-definer read path for Project members is broken.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass25 (shots `11`, `19`, `23`, `notes-b.txt`, `result-b.json`)

---

## New issue — Survey (Walkthru pin photo never on the issue; leftover storage after walk delete)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Walkthru pin photo does not appear on the Survey issue; signed URL 1h vs 15min; walk delete leaves storage.objects`

**Body:**

Pass 25, local e2e. Olive. P13 issue `P25 pin photo issue` and a throwaway walk with an uploaded pin PNG. Survey `c27c2d7c6`, Walkthu `29e3048`. Did not use production.

**Steps**
1. Link the existing Untitled walk (pin `P19 Camera pin`, `media_assets` photo row, `storage.objects` size 1949) to a new P13 issue via `project_photo_links`.
2. Open the issue and the project Photos tab.
3. Sign the walk photo as Olive with `expiresIn` 3600 (Survey default) and 900 (Walkthu read-model). Sign the same path as Eddie and Vera.
4. Upload a 1×1 PNG onto a throwaway walk through the Storage API, insert `media_assets`, sign, then `DELETE` the walk row.

**What went wrong**
`INSERT` into `project_photo_links` failed: **photo and item are not in the same project**. That table FKs `project_photos`, not `walkthru.media_assets`. Issue detail stayed **Photos (0)**. Project Photos showed the project's own tiles, not the pin photo. Files Site photos could not load the walk (#new `edit.style` issue).

Olive `createSignedUrl` 200, JWT `exp` TTL **3600 s** (Survey `getWalkthruMediaSignedUrl` default). Walkthu `SIGNED_URL_TTL_SECONDS` is **15 * 60**. Eddie and Vera sign: **400 NoSuchKey** (Walkthru storage RLS, not the Survey role). GET of the signed URL returned 404 on this local disk (object metadata without bytes); the TTL claim is still in the token.

After `DELETE FROM walkthru.walkthroughs` for the throwaway: `media_assets` 0, `project_walkthroughs` 0 (`ON DELETE CASCADE` on the link). `storage.objects` still **1**. Olive re-sign: **400 NoSuchKey**. Storage API `DELETE`: **403 Access denied**. Direct SQL delete of `storage.objects` is blocked (“Use the Storage API instead”).

![Issue Photos 0](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/13-issue-detail-photos.png?raw=true)

![Project Photos, not the pin](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/12-olive-p13-photos-tab.png?raw=true)

**Expected**
A pin photo on a linked walk is visible from the Survey issue, or the UI says photos live in Walkthru. Signed URL lifetime is one number. Deleting a walk removes its storage objects, or the confirm says files remain.

**Recommended fix**
Either copy walk media into `project_photos` when linking a pin to an issue, or render Site photos from `get_project_walkthrough` (after the `edit.style` fix) and skip the `project_photo_links` FK. On walk delete, call the Storage API for `walkthrough-assets/<owner>/walkthroughs/<id>/**`. Use one TTL (15 min or 1 h) in both apps.

**Severity**
high for “the photo I took on the pin is on the issue.” Medium for leftover storage.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass25 (shots `11`, `12`, `13`, `14`, `result-b.json` `mediaUploadDelete`, `notes-b.txt`)

---

## New issue — Survey (large shared project open)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Shared project with 50 issues, 20 docs, 5 linked walks: Survey open 5686 ms`

**Body:**

Pass 25, local e2e. Olive. Throwaway **P25 Large 307e**. Survey `c27c2d7c6`, Walkthu `29e3048`. Did not use production.

**Steps**
1. Seed one project: 50 issues, 20 documents, 5 linked Walkthru walks. Eddie as editor.
2. Sign in as Olive. Open the project. Wait until Issues shows `P25 issue 50`. Count Playwright `request` events.
3. In Walkthru, open `/?section=projects`, wait for the project name, then open the project.

**What went wrong**
Survey project open to ISS-50: **5686 ms**. Requests captured in that window: **6 storage** (`object/info` + `object` for document rows; 3 of 20 docs before the wait returned). Files then listed all **20** names. Issues listed ISS-50…ISS-1.

Walkthru Projects list: **1058 ms**, **7 `/api/`** requests. Project detail already showed **Documents 5** (P25 Large Walk 1–5) and **Survey documents 20** with Open in Survey / Import PDF. The extra click was **2534 ms** with **0** new requests (the list page had already rendered the detail).

![Survey Issues 50](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/15-large-survey-issues.png?raw=true)

![Survey Files 20](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/16-large-survey-files.png?raw=true)

![Walkthru 5 walks + 20 docs](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/18-large-walk-detail.png?raw=true)

**Expected**
Opening a job of this size stays under 3 s, or the Files tab does not wait on storage `info`/`object` for every document before Issues is usable.

**Recommended fix**
Do not block Issues on document storage probes. Sign or HEAD lazily. Walkthru Projects already batches through `/api/`; keep that.

**Severity**
medium. 5.7 s to see issue 50 on a modest shared job.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass25 (`MEASUREMENTS.md`, shots `15`, `16`, `17`, `18`)

---

## Comment on Survey #2458

Pass 25, local e2e. Same SHAs. Olive / Eddie / Vera on P13 and throwaway **P25b Perms 307e**.

Survey **Editor** matches Survey **Viewer** for the linked walk. Both can `list_project_walkthroughs` (200, the Untitled walk). Both get empty `200 []` from `GET walkthru.nodes` and `GET walkthru.media_assets`. `PATCH` of the pin title and `DELETE` of the walk also return **200 []**; SQL still has `P19 Camera pin` / `P25b Pin` and the walk. Walkthru RLS is owner / org / walk share, not `project_collaborators`, so the Survey role is not the Walkthru role.

UI: Files shows **Open walk** for Eddie and Vera. Direct `/walkthroughs/:id` is **Walkthrough not found**. `/survey-projects/:pid/walks/:wid` is **This page isn't here.** **Open walk** uses `walkthruAppUrl()` in `suiteApps.js` (hosted Walkthru origin), so local Vite blocked the host.

After removing Eddie from the throwaway project, `list_project_walkthroughs` is **200 []** (not 403). `get_project_walkthrough` is **200 []**. Hub no longer lists that project (shot `10`, 2 projects). Kick-until-reload was not re-timed on a live tab this pass.

`get_project_walkthrough` itself 400s for the owner too (`edit.style`); filed separately.

![Editor Files + Open walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/19-eddie-p13-files.png?raw=true)

![Editor direct walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/21-eddie-p13-direct.png?raw=true)

![Viewer Files](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/23-vera-p13-files.png?raw=true)

![Viewer direct walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/25-vera-p13-direct.png?raw=true)

![Removed editor hub](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass25/shots/10-eddie-removed-hub.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass25 (`result-b.json`, `notes-b.txt`, shots `10`, `19`–`26`)

---

## Comment on Survey #2455

Pass 25 did not re-purge a Survey project. Inverse on a throwaway walk: `DELETE` of `walkthru.walkthroughs` dropped `project_walkthroughs` (`ON DELETE CASCADE`) and `media_assets` (0 rows). `storage.objects` for that pin PNG stayed **1**. Owner re-sign after delete: **400 NoSuchKey**. Storage API delete: **403**. Direct SQL delete of `storage.objects` is forbidden. Filed with the media issue. #2455 stays: delete forever of the Survey project still leaves the Walkthru walk; this pass is the other direction (walk gone, storage row left).

Evidence: `result-b.json` `mediaUploadDelete` (`objLeft: "1"`, `mediaLeft: "0"`, `linkLeft: "0"`).
