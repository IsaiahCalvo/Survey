# Pass 14 measurements

All times wall-clock on the cloud VM. Local e2e only (`supabase_db_survey-e2e`, Caddy `sb.kalvoe.com` → `127.0.0.1:54421`).

| Probe | ms | Result |
|---|---:|---|
| Olive password grant | 122 | 200 |
| `create_project_walkthrough` REST | 18 | 200, walk `83cea0b9-fa6b-416d-a3f4-46f803fe8a81` |
| Select `walkthru.walkthroughs` | 4 | 200 |
| Insert floor | 6 | 201 |
| Insert typed note | 9 | 201, `5161abe6-…` |
| `add_annotation_comment` | 8 | 200, `968be5bb-…` |
| Select comments | 7 | 200 |
| Insert Survey issue | 4 | 201 |
| Walkthru Olive sign-in | 4602 | home |
| Open API walk in editor | 5233 | not “Walkthrough not found” |
| `#2217` `?project=` | 3171 | P13 opens |
| `#890` New document UI | 8039 | `/walkthroughs/a4f9269c-…` |
| Survey Olive sign-in | 2305 | Olive Owner |
| `#2268` Copy link | 20 | `survey.kalvoe.com/invite/…` |
| `#2268` Vera invite + project | 5922 | viewer on P13 |
| Add plan PDF | ~8000 then ~10000 | “Could not prepare this upload” |

SHAs: Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`.
