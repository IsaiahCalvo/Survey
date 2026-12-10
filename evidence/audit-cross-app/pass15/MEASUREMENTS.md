# Pass 15 measurements

All times wall-clock on the cloud VM. Local e2e only (`supabase_db_survey-e2e`, Caddy `sb.kalvoe.com` → `127.0.0.1:54421`, not production).

| Probe | ms | Result |
|---|---:|---|
| Apply rewritten KAL-360 `create_existing_floor_*` | 321 | OK on local Postgres |
| `create_existing_floor_upload_scaffold` service-role RPC | 40 | `true` (probe floor then deleted) |
| Olive Add plan PNG on empty walk `a4f9269c-…` | 18320 | plan page rendered; `floor_assets` 1 |
| Walkthru Comments “Comment on page 1” + Post | 6614 | `P15 Walkthru comment for #2199` in rail + `walkthru.annotation_comments` |
| Walkthru Media “Add photos or video” | ~4000 | `media_assets` kind=photo count 1 |
| Survey Issues tab DOM click | 251 | panel visible; ISS-1 and ISS-2 in list text |
| Survey Files Walkthru embed Site photos | n/a | count **1** on the plan walk |
| Survey `project_item_comments` | n/a | still 0 |
| Plot home | 2876 | local `.plt` picker only; no suite comments/issues/photos |

SHAs: Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`.
Writes: `supabase_db_survey-e2e` only. Temporary Vite `allowedHosts` patches were reverted and not committed.
