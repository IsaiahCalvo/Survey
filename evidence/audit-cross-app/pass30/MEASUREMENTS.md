# Pass 30 measurements — local e2e only

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Olive Owner, Eddie Editor, Vera Viewer on throwaway **P30ZIG307e proj**. Vault testers and E2E Sample Project left intact. P30 rows removed. Did not use production.

## Role write matrix (Survey REST, JWT)

PostgREST `Prefer: return=representation`. Empty `[]` means RLS matched zero rows (looks like success).

| Action | Olive owner | Eddie editor | Vera viewer |
| --- | --- | --- | --- |
| PATCH issue title | 200 row | 200 row | **200 []** (no change) |
| POST new issue | 201 | 201 | **403** RLS |
| PATCH project name | 200 row | **200 row** | **200 []** |
| POST project_invites | 201 | **403** RLS | **403** RLS |
| PATCH walkthru.walkthroughs name | 200 row | **200 []** | **200 []** |
| PATCH walkthru.nodes title | 200 row | **200 []** | **200 []** |
| DELETE walkthroughs | 200 row (p30 first run) | 200 [] | 200 [] |
| GET P20 (not a member) | 200 row | 200 [] | 200 [] |
| Storage upload `project-photos` | (not probed) | **403** RLS | **403** RLS |

## UI (Survey)

Vera: no **New issue**, title and description **disabled**, no **New / Import**, Manage team **Only the owner can invite**. PDF opens with **View-only access**. Status/assignee/due still look like dropdowns.

Eddie: **New issue** on, title editable (SQL saved, no toast), **New / Import** on, Manage team same **Only the owner can invite**. Issue More-for-ISS was not shown in this pass.

## UI (Walkthu)

Olive opens `/walkthroughs/<P30 walk>` (tools + Start). Eddie, Survey **editor** on that project, gets **Walkthrough not found**. Vera’s Walkthu project click timed out after the PDF tab; P13 walk was not retested this pass.

## Storage signed URLs

JWT `exp - iat` matches `expiresIn`. GET of the signed URL needs no extra auth.

| Who | Object | Mint | GET | Claim TTL |
| --- | --- | --- | --- | ---: |
| Olive | P13 PDF | 200 | 200 / 1854 B | 3600 s |
| Olive | P13 PDF | 200 | 200 | 600 s |
| Olive | P13 project photo | 200 | 200 / 1949 B | 3600 s |
| Olive | P20 project photo (Eddie/Vera not members) | 200 | 200 / 1949 B | 3600 s |
| Olive | Walk asset | 200 | 200 / 1949 B | 900 s |
| Eddie / Vera | P13 PDF + P13 photo | 200 | 200 | 3600 / 600 |
| Eddie / Vera | P20 photo | **400 not_found** | — | — |
| Eddie / Vera | Walk asset | **400 not_found** | — | — |
| No JWT | Olive-signed P13 PDF | — | **200 / 1854 B, 2 ms** | — |
| No JWT | Olive-signed P20 photo | — | **200 / 1949 B, 5 ms** | — |
| No JWT | `/object/public/documents/...` | — | 400 JSON | — |

Survey photos sign for 3600 s; PDF stream constant is 10 min; Walkthu `SIGNED_URL_TTL_SECONDS` is 15 min.

## Rename lag

| Change | Other app, no reload | After reload |
| --- | --- | --- |
| SQL rename project → Walkthu project list | **8,000 ms miss** | **3,910 ms**, name updated |
| SQL rename walk → Survey Files Walkthru card | **8,000 ms miss** | hit (`P30ZIG307e walk-renamed`) |
| SQL rename P13 PDF → Walkthu Survey documents | (opened after reload) | hit (`P30ZIG307e doc-renamed.pdf`), then restored |

## Cleanup

P30 count **0**. Sample **E2E Sample Project**. Vault users **5**. P13 name **P13 Audit 240566**. Untitled walkthrough.pdf restored. Vera still viewer on P13.
