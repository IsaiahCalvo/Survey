# Pass 14 — Walkthru migrations on local e2e + round-trip

2026-12-10 ~03:18–03:35 UTC. Auditor only. No product PRs. No production accounts. Vault testers only on the local e2e stack. Protected seed listed, not edited. Throwaway **P13 Audit 240566** (`0a6526ab-2f3f-4f88-b1fd-12537a127743`).

Running HEADs: Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`. Same as Pass 13.

## Pass 13 writes were local only

Every Pass 13 write (P13 project `0a6526ab-2f3f-4f88-b1fd-12537a127743`, the `walkthru.walkthroughs` stub, RPC `create_project_walkthrough`, walk row `4da49e64-3b70-472d-8cd5-75cbacc4f63b`) lived only in Docker `supabase_db_survey-e2e`. Caddy `sb.kalvoe.com:443` reverse-proxies `127.0.0.1:54421` (local Kong). Vite used `VITE_SUPABASE_URL=https://sb.kalvoe.com`. Nothing was written to production `cvamwtpsuvxvjdnotbeg.supabase.co`. Pass 14 dropped the stub walk row on that same local DB while applying real Walkthru migrations.

## What Pass 14 did to the local stack

Applied Walkthu `supabase/migrations/` (132 files) onto the Survey e2e Postgres, rewriting Walkthru-owned `public.*` tables into schema `walkthru` so they do not collide with Survey `organizations` / `templates` / `client_errors`. Skipped replacing Survey org RLS. Adapter columns: nullable `organizations.slug`, `organization_members.status`/`joined_at`. Restored `project_walkthroughs` insert/update policies that `DROP TABLE … CASCADE` had removed. Exposed `walkthru` on local PostgREST (`PGRST_DB_SCHEMAS=public,graphql_public,walkthru`). Restarted Walkthru Vite with `NEXT_PUBLIC_SUPABASE_DB_SCHEMA=walkthru`. Created walkthru-schema wrappers for public RPCs the Walkthru client calls (`get_walkthrough_storage_usage_bytes`, `create_walkthrough_upload_scaffold`, `add_annotation_comment`, …). Temporary Vite `allowedHosts` for `*.kalvoe.com` were reverted and not committed.

## Round-trip (Olive, throwaway P13)

| Step | Result | ms |
|---|---|---|
| Local REST `create_project_walkthrough` | walk `83cea0b9-fa6b-416d-a3f4-46f803fe8a81` | 18 |
| Insert floor / typed note / `add_annotation_comment` | all 2xx | 6 / 9 / 8 |
| Insert Survey `project_items` issue `P14 ISS round-trip #2239` | 201, two ISS rows in DB | 4 |
| Walkthru Olive sign-in | home | 4602 |
| Open API walk `/walkthroughs/83cea0b9-…` | editor, not “Walkthrough not found” | 5233 |
| `#2217` `?project=<P13>` | **opens P13**, Survey PDF + walks listed | 3171 |
| `#890` New / Import → New document | `/walkthroughs/a4f9269c-…` empty walk “Add plan” | 8039 |
| `#2199` Comments rail | not shown until a plan page exists; comment row exists in `walkthru.annotation_comments` | 8 (RPC) |
| `#2239` Survey Files/Walkthru list | **Notes 1** on the API walk; Plot has no cloud client | — |
| `#2239` Survey Issues tab | ISS rows in DB; clicking Issues in Playwright stayed on Files | — |
| Add plan PDF on empty walk | **Could not prepare this upload** (upload scaffold RPC / storage) | ~8000 |
| `#2268` Manage team → Invite → Copy link | invite URL on `survey.kalvoe.com` | 20 |
| `#2268` Vera opens invite | collaborator `viewer` active; Vera home lists P13 PDF; Vera project shows her as Viewer | 5922 |

Plot on this SHA still has no Supabase client. Round-trip into Plot is not available locally.

## Ticket verdicts

- **Walkthu #890**: **fixed on this local stack** after applying Walkthru’s own migrations. New document opens the editor. Keep closed if Nightly already had the RPC; the remaining local gap is Add plan / upload scaffold, not create.
- **Survey #2217**: **still fixed.** 3171 ms.
- **Survey #2268**: **confirmed.** Copy link 20 ms. Vera is an active viewer on P13 and sees the project PDF and Walkthru walks.
- **Survey #2239**: **partial.** Survey lists Walkthru note count (1). Issues exist in DB but the Issues tab did not switch in this pass. Plot has no suite surface. Add plan PDF failed so Walkthru site photos stayed 0.
- **Survey #2199**: **partial.** Comment RPC persisted. Survey `project_item_comments` is a different table and stayed empty. Walkthru Comments rail needs a saved plan page. Plot has no suite surface.
