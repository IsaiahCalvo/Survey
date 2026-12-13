# Pass 92 measurements

Local e2e. JWT `expires_in` **3600**. Seed: 50 users, 200 projects, 50 hub collaborators, 100 walks, 1000 issues, 1000 comments, Plot 50 sheets / 111 189 byte `.plt`.

## List load

| Surface | Time | Rows on screen | Unique | Dupes | Heap | DOM nodes |
| --- | --- | --- | --- | --- | --- | --- |
| Survey Projects | 1141 ms | 400 `[data-project-id]` | 200 | 200 (desktop + duplicate attr) | 210 MB | 24 636 |
| Survey Issues | 790 ms | 1000 | 1000 | 0 | 193 MB | 36 003 |
| Walkthru Documents page 1 | 1373 ms | 50 | 50 | 0 | 73 MB | 1 646 |
| Walkthru Documents after Load more | — | 100 | 100 | 0 | — | — |
| Walkthru Projects page 1 | 274 ms | 50 (`50+ projects`) | — | — | 100 MB | 5 695 |
| Plot 50 sheets | 1792 ms | 50 tabs | 50 | 0 | 15 MB | 1 349 |

After scroll, Survey Issues still 1000 unique. Plot last tab **B50**. Survey Projects last visible **p200** / **p199 needle**.

## Unbounded / large fetches

| Request | Status | Rows | Bytes |
| --- | --- | --- | --- |
| `GET projects` (owned library) | 200 | 200 | 71 604 |
| `GET project_collaborators?select=project_id` | 200 | 200 | 11 398 |
| `GET project_collaborators?select=*&project_id=in.(…200 ids)` | 200 | 249 | 84 630 |
| `rpc/project_people_names` | 200 | 249 | 40 094 |
| `rpc/list_project_walkthroughs` | 200 | 100 | 29 305 |
| `rpc/get_project_walkthrough` | **400** | — | 88 × **100** |
| `GET project_items` `.limit(5000)` | 200 | 1000 | **460 405** |
| Walkthru `GET /api/walkthroughs/home` Load more | 200 | 50 | 20 719 |
| Walkthru `GET /api/suite/projects?offset=0` | 200 | 50 | 4 372 |
| Walkthru `GET /api/suite/projects?project=hub` | 200 | 100 walks | 7 737 |
| Plot `GET /api/jobs` | 200 | folders | 47 |

Survey console: 100× `get_project_walkthrough` 400 plus local realtime websocket retries on Kong. Walkthru and Plot console: empty. Page errors: none.

## Search / filter / counts

- Survey Issues search `0427 needle`: **1** row (ISS-1427).
- Survey assignee filter options: **52** (Any, Unassigned, 50 people). Long display name present.
- Survey assignee picker options: **51** (Unassigned + 50). Long name present.
- Survey Issues chips: Unstarted **0**, Started **800**, Done **200**.
- Walkthru Documents search `042 needle`: **1 of 100**.
- Walkthru Projects search `p199 needle` on page 1: **No projects match your search.** On the last page: **P92ZIG307e p199 needle**.
- Walkthru Projects count: page 1 **50+ projects**, last page **50 projects**. Survey Projects count: **200 projects**.
- Manage team footer: **50 members**.
