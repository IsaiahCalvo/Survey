# Pass 20 — offline reconnect, invite/revoke, Walkthru 2-doc cap

Local only. Official e2e (`supabase_db_survey-e2e`). `current_database=postgres`, `inet_server_addr IS NULL`. No production writes. Olive Owner, Eddie Editor, Vera Viewer. Throwaway P13 `0a6526ab…`, throwaway P20 `250aa4cd…` (P20 Audit Revoke 307e). Seed untouched. Testers not deleted.

SHAs: Survey `c27c2d7c6` · Plot `2671aee1f` · Walkthu `29e3048e6`.

Walkthu `SHARED_ISSUER` harness used only for the cap import probes, then `git checkout --` (never committed).

## 1. Offline then reconnect (Olive online, Eddie offline)

Same P13 issue **ISS-8** `P20 conflict seed` (`12173551…`). Eddie `context.setOffline(true)`.

| Step | Time | Result |
| --- | ---: | --- |
| Olive create issue | **489 ms** | ISS-8 |
| Title while Eddie offline | **2912 ms** | Olive saves **P20 OLIVE-ONLINE**. Eddie fill reverts. Toast **Survey could not save that change. TypeError: Failed to fetch**. SQL = Olive. Eddie input still `P20 conflict seed`. Status **Offline · Free** |
| Eddie reconnect, no reload | 3 s | Eddie still `P20 conflict seed`. SQL still Olive. No retry |
| Eddie reload | — | Eddie shows **P20 OLIVE-ONLINE**. **1** P20 issue row (no duplicate) |

Photos: SQL 4 → Olive add while Eddie offline → **5**. Eddie add while offline: toast **Survey could not add a photo. Failed to fetch**, UI **4 of 4**. Reconnect: Eddie tiles 4, Olive 5. Eddie reload: **5 tiles**, SQL **5**. Eddie’s photo **lost**, not queued. No extra row.

`useProjectItems` / `useProjectPhotos` write immediately, revert on error, reload only on `visibilitychange`. No offline queue.

## 2. Invite + revoke mid-session

Olive created **P20 Audit Revoke 307e**. Linked walk `a4f9269c…`. Invite Vera by email as Editor **4239 ms**. Dialog: **We couldn't confirm the invite email… Copy the invite link**. Invite row created (`intended_role=editor`, not accepted yet).

Vera opened `http://127.0.0.1:5173/invite/<token>` (product links are `https://survey.kalvoe.com/invite/…`; rewritten for local). **5119 ms**: **You have Viewer access for now** (free). **Open project**. Collaborator `e2e-viewer@example.com|viewer|active`. Accepted role **viewer**.

Vera hub: P20 visible. Project Files tab lists linked **Untitled walkthrough** with **Open walk**. Direct Walkthru URL: **Walkthrough not found**.

Olive **Remove from team** **3405 ms**. SQL collaborators = owner only.

Vera **without reload** (~6 s): still on P20, **3 projects**, Team still shows Vera Viewer, Walkthru card still there.

Vera **reload 2589 ms**: **2 projects**, P20 gone, lands on P13 (still a viewer there). Walkthru URL still **not found**.

Walk read RLS is owner / org / walk share / guest — **not** Survey `project_collaborators`.

## 3. Walkthru free 2-document cap vs failed import

Count = `deleted_at IS NULL AND archived_at IS NULL`. Olive start **1** active. Two deleted leftovers from Pass 19/20 rollbacks do not count.

| Import | Time | UI | Active after |
| --- | ---: | --- | ---: |
| No issuer harness | **8748 ms** | **Kal Voe transfers need a shared account.** | **1** (no new walk) |
| Unarchive extra → 2, harness on | **14285 ms** | **Free accounts are limited to 2 active documents.** | **2** (no third walk) |
| Re-archive extra → 1, harness on | **18247 ms** | **Could not verify the PDF preview.** Walk `1b835626…` created then `deleted_at` | **1** |

Failed-before-create and rolled-back imports **do not** consume the cap. Harness reverted.

## Local vs production

Every write is on `supabase_db_survey-e2e`. Seed not changed. Olive/Eddie/Vera not deleted. P20 left as throwaway.
