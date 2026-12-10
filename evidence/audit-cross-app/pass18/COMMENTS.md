# Pass 18 comments and new issues for Grok to post

Post these as-is. One issue per finding. No passwords. Evidence: `qa-evidence` `evidence/audit-cross-app/pass18/`.

---

## Walkthu #1012 — comment

Pass 18, reverse send, same local stack and SHA (`29e3048e6`). Olive on Walkthru localhost viewer.

Share → **Send to Survey** and **Send to Plot** both load the project picker (`GET /api/suite/projects` 200 in **68 ms** / **55 ms**, P13 listed). Then **Send and open …** links the walk (`POST /api/suite/projects` 204) and dies with **Kal Voe transfers need a shared account.** No `suite-transfer` HTTP. Popup stays `about:blank`.

This is the same `SHARED_ISSUER` check as import, on the **upload** side now. Fallback **Download job file (.kvjob)** works: **403 ms**, 1513 bytes.

So Walkthru cannot send to Survey or Plot on the local issuer. Nightly on the production ref would skip this gate; this stack cannot round-trip either direction until the hostname allow-list includes `sb.kalvoe.com` (or the session’s issuer).

Evidence: `evidence/audit-cross-app/pass18/shots/04-survey-after-send.png` `04-plot-after-send.png` `MEASUREMENTS.md`.

---

## Plot #890 — comment

Pass 18 did not reach Plot. Walkthru **Send to Plot** fails in the Walkthru client (`Kal Voe transfers need a shared account`, Walkthu #1012) before any `?transfer=` URL is built. Plot SHA `2671aee1f` still has nothing to consume. Download `.kvjob` is the only reverse path that completes (1513 bytes).

---

## Survey #2239 — comment

Pass 18 Walkthru → Survey send does not deliver a job. Olive’s Walkthru send hits Walkthu #1012 after linking the walk, so Survey never receives a new transfer to import. Issues/photos still live only in Survey (ISS-7 `P18 EDDIE-WIN`, Photos **4 of 4** on P13). Same SHA `c27c2d7c6`.

---

## Walkthu #743 — comment

Pass 18 could not import a Survey/Plot job into Walkthru (Walkthu #1012). Walkthru **can** emit a `.kvjob` from the viewer Share menu: download **403 ms**, **1513 bytes** (`Untitled walkthrough.kvjob`). That is much smaller than Survey’s Pass 17 send (24168 bytes). This pass did not unzip it; #743’s thin pin-only reader is still the ingest side once #1012 is fixed.

---

## New issue — Survey: concurrent editor edits are not live (file on IsaiahCalvo/Survey)

**Title:** `[Audit-CrossApp] Editor and owner on the same project do not see each other’s issue or photo edits until reload`

**Body:**

```
Pass 18, local e2e. Olive Owner and Eddie Editor, two browsers, P13. Survey c27c2d7c6. Did not use production.

## Steps
1. Open P13 Issues as Olive and as Eddie at the same time.
2. Olive creates an issue (`P18 concurrent seed`) and later retitles it (`P18 olive retitle`).
3. Wait several seconds on Eddie’s tab (no reload). Then reload Eddie.
4. Both commit a different title at once (`P18 OLIVE-WIN` vs `P18 EDDIE-WIN`).
5. On Photos, Eddie adds a photo. Olive stays on Photos without reload, then reloads.

## What went wrong
Eddie did not see the new issue or the retitle until reload. Olive’s Photos tab stayed **3 of 3** while Eddie already had **4 of 4** (SQL 4). Simultaneous title saves: last write won (`P18 EDDIE-WIN` in SQL and both UIs after reload). No conflict dialog, no “someone else edited this.”

`useProjectItems` and `useProjectPhotos` keep local state and reload on `visibilitychange` only. There is no `postgres_changes` subscription.

## Expected
The other person’s issue title and new photo show without a full reload, or the UI says the list is not live. Two overlapping title saves should not silently drop one person’s text.

## Recommended fix
Subscribe to `project_items` / `project_photos` for the open project, or poll while the tab is visible. For overlapping field saves, last-write-wins is fine if the losing client is told the value changed.

## Severity
high for two people in one project.

## Evidence
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass18
shots: `09-eddie-before-reload-issue.png` (no ISS-7) `10-eddie-after-reload-issue.png` (ISS-7) `13-olive-after-clash.png` `29-eddie-photos-after.png` (4 of 4) `30-olive-photos-live.png` (3 of 3).
```

---

## New issue — Survey: Delete forever drops walk links and transfers, not the Walkthru walk (file on IsaiahCalvo/Survey)

**Title:** `[Audit-CrossApp] Deleting a Survey project leaves the linked Walkthru walk; account-delete copy never names walks`

**Body:**

```
Pass 18, local e2e. Olive. Throwaway project P18 Audit Delete 307e (not the seed, not P13). Survey c27c2d7c6. Did not call delete-account on a tester.

## Steps
1. Create a Survey project. Link a throwaway Walkthru walk. Insert a dummy suite_transfers row (ready).
2. Hub Select → Delete (archive). Check the walk, the link, and the transfer.
3. Archive → Delete forever. Check again.
4. Open Settings → Delete account and read the prompt. Cancel. Do not type DELETE.

## What went wrong
Hub Delete only archives (`user_archived_at`, toast Project moved to Archive). The walk, `project_walkthroughs` row, and transfer all stay.

Delete forever removes the project, the link, and the transfer (`ON DELETE CASCADE` on `project_id`). The Walkthru walk row is still there (orphaned). `purge_archived_project` does not touch `walkthru.walkthroughs`.

Delete account copy: “This permanently removes your account, your documents, projects, survey photos and audio.” It does not mention Walkthru walks. `delete_account_owned_rows` also skips `walkthru`. `walkthru.walkthroughs.owner_id` references `auth.users ON DELETE CASCADE`, so removing the auth user would still delete owned walks.

## Expected
Delete forever either deletes or archives the linked walks, or says the walks stay in Walkthru. Account-delete copy should name walks if the auth cascade will remove them.

## Recommended fix
On `purge_archived_project`, either `deleted_at` the linked walks the person owns, or leave them and tell the person in the confirm. Align delete-account copy with the auth-user cascade.

## Severity
medium. Walks can outlive the Survey project with no link; account delete would still wipe them without saying so.

## Evidence
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass18
shots: `18-p18-created.png` `43-after-archive.png` `47-after-purge.png` `49-delete-account-prompt.png` `MEASUREMENTS.md`.
```
