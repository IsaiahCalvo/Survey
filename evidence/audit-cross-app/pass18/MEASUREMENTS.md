# Pass 18 — Walkthru send reverse, concurrent Olive/Eddie, Survey delete vs walks

Local only. Official e2e stack (`supabase_db_survey-e2e`). `current_database=postgres`, `inet_server_addr IS NULL`. No production writes. Vault testers Olive / Eddie. Throwaway P13 `0a6526ab-2f3f-4f88-b1fd-12537a127743`. Throwaway P18 `P18 Audit Delete 307e` created and purged. Seed (`E2E Sample Project`, `E2E Sample Walk`) untouched. Testers were not deleted.

SHAs: Survey `c27c2d7c6` · Plot `2671aee1f` · Walkthu `29e3048e6`.

## 1. Walkthru → Survey and Walkthru → Plot

Olive on Walkthru localhost viewer `a4f9269c…`. Share menu **Send to Survey** / **Send to Plot** / **Download job file (.kvjob)**.

| Step | Time | Result |
| --- | ---: | --- |
| Walkthru sign-in | **2462 ms** | Olive form |
| `GET /api/suite/projects` (Survey picker) | **68 ms** | 200. Options: P13, E2E Sample Project, New project… |
| `GET /api/suite/projects` (Plot picker) | **55 ms** | 200. Same list |
| Send and open Survey (wall, includes 2.5 s settle) | **2593 ms** | **Kal Voe transfers need a shared account.** Popup stayed `about:blank`. `POST /api/suite/projects` **204** (link) then client throw. No `suite-transfer` HTTP |
| Send and open Plot | **2592 ms** | Same error |
| Download job file (.kvjob) | **403 ms** | `Untitled walkthrough.kvjob` **1513 bytes** |

Same `SHARED_ISSUER` gate as Walkthu #1012 (`suite-transfer.ts` `transferRequest` requires hostname `cvamwtpsuvxvjdnotbeg.supabase.co`; local issuer is `sb.kalvoe.com`). On the send path it fires **before** upload, so Plot never sees `?transfer=` (Plot #890 still blocked). Fallback download works.

## 2. Concurrent Olive + Eddie on P13

Two Playwright contexts, same project.

Issue title:

- Olive created **ISS-7** `P18 concurrent seed` in **404 ms**. Eddie did **not** see it live (4 s). After reload (**1927 ms**) Eddie had ISS-7.
- Olive retitled to `P18 olive retitle`. Eddie list still old until reload; then the input showed `P18 olive retitle`.
- Both committed at once (**188 ms**): Olive `P18 OLIVE-WIN`, Eddie `P18 EDDIE-WIN`. After reload both lists and SQL showed **`P18 EDDIE-WIN`**. Last write wins. No conflict dialog.

Photos:

- Eddie `data-photo-input` upload **111 ms**. Eddie **4 of 4**, toast Photo added. HTTP `200 POST` storage + `201 POST` `project_photos`.
- Olive, still on Photos, stayed **3 of 3** (no live). SQL after = 4.
- `useProjectItems` / `useProjectPhotos` reload on `visibilitychange` only. No `postgres_changes`.

## 3. Survey project / account deletion vs Walkthru

Throwaway project **P18 Audit Delete 307e** (`5ef58bb1…`). Linked throwaway walk **P18 Throwaway Walk**. Inserted dummy `suite_transfers` row `ready`.

| After | Walk row | `project_walkthroughs` | `suite_transfers` | Project |
| --- | ---: | ---: | ---: | ---: |
| Hub **Delete** (archive) **2057 ms** | 1 | 1 | 1 | 1, `user_archived_at` set. Toast **Project moved to Archive** |
| Archive **Delete forever** **3246 ms** | **1 still** | **0** | **0** | **0**. Toast **Deleted 1 item.** |

`project_walkthroughs.project_id` and `suite_transfers.project_id` are `ON DELETE CASCADE`. `walkthru.walkthroughs` is not a child of `projects`. Purge drops the **link** and **transfers**, not the walk. Walk was cleaned after the probe.

Account deletion: Settings → **Delete account** (not confirmed). Prompt: *This permanently removes your account, your documents, projects, survey photos and audio. Documents other people own stay with them.* It does not name Walkthru walks. `delete_account_owned_rows` does not mention `walkthru`. `walkthroughs.owner_id` → `auth.users` **ON DELETE CASCADE**, so deleting the auth user would still remove owned walks.

## Local vs production

Every write (ISS-7, photo 4, P18 project/walk/transfer, archive, purge) is on `supabase_db_survey-e2e`. Seed project/walk not changed. Olive/Eddie/Vera not deleted.
