# Pass 16 measurements

All times wall-clock on the cloud VM. Local e2e only (`supabase_db_survey-e2e`, Caddy `sb.kalvoe.com` → `127.0.0.1:54421`, not production).

| Probe | ms | Result |
|---|---:|---|
| survey.kalvoe.com Issues click then sit 6s | 9484 (T1 window) | snap-back to Files; seq `Issues×4 → Files`; main-frame nav ~1s |
| survey.kalvoe.com Photos click then sit 6s | ~6000 | Photos then Files / empty tabs (reload) |
| http://127.0.0.1:5173/ Issues sit 2.5s | 7746 from sign-in | **stays Issues**, panel true |
| Create `P16 ISS reverse #2239` | 240 | ISS-4; `project_items` `b8d37e0b-…` |
| Photos Add photo (red PNG) | 6026 | `project_photos` `72fe3043-…` 640×480 1949 bytes |
| Issue Discussion comment | 1054 | `project_item_comments` `1e1bfebf-…` |
| Send to Plot click | ~12000 | toast “Preparing the project for Plot…”; `suite-transfer` **503** |
| Send to Walkthru click | ~12000 | same 503 (or ignored while Plot send in flight) |
| Walkthru reverse UI (Olive) | ~3000 | P15 comment present; P16 issue/note/photo **absent** |
| Vera Survey viewer chrome | 38444 whole Vera block | Send/New issue/Add photo hidden; title disabled |
| Vera Walkthru walk | ~2500 | “Walkthrough not found” |
| Vera Plot | ~2500 | local `.plt` picker only |

SHAs: Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`.
Writes: `supabase_db_survey-e2e` only. Temporary Vite `allowedHosts` patches were reverted and not committed.
