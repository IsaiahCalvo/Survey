# Pass 23 measurements

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only. Olive Owner plus throwaway `p23-free@example.com` (created and deleted). No real Stripe. No production writes.

## Timings over 3 s

- export-account-probe: 8003 ms (TimeoutError)
- create-checkout-session-probe: 8000 ms (TimeoutError)
- olive-survey-in: 3568 ms
- free-third-walk-upload: 4040 ms (cap toast; SQL walks stayed 2)
- survey-download-my-data: 18008 ms (banner, no zip)

## All timings

- export-account-probe: 8003 ms
- create-checkout-session-probe: 8000 ms
- olive-survey-in: 3568 ms
- free-new-project-click: 2820 ms
- free-third-walk-upload: 4040 ms
- survey-download-my-data: 18008 ms
- survey-doc-search: 1242 ms
- survey-doc-iss: 816 ms
- survey-project-search: 888 ms
- walk-search-p13: 832 ms
- walk-search-iss: 715 ms
- survey-issue-search: 729 ms

## Search cost (extra rest / auth / functions / rpc / api while typing)

| Surface | Query | Visible result | Extra requests |
| --- | --- | --- | --- |
| Survey Documents | `P13` | No documents match | 0 |
| Survey Documents | `ISS-11` | No documents match | 0 |
| Survey Documents | `Untitled walkthrough` | 1 file | 0 |
| Survey Projects | `P13` | 1 project (P13 Audit) | 8 RPCs after the list narrowed (`get_project_walkthrough`, `plot_list_jobs`, `suite_list_project_transfers`, …) — detail load of the remaining project, not a search index |
| Survey Projects | `ISS-11` | No projects match | 0 |
| Survey Issues | `ISS-11` | ISS-11 P22 OLIVE-WIN | 0 |
| Survey Issues | `Untitled walkthrough` | No issues match | 0 |
| Walkthru Documents | `P13` | No documents match | 0 |
| Walkthru Documents | `ISS-11` | No documents match | 0 |
| Walkthru Documents | `Untitled` | 1 of 1 document | 0 |
| Plot landing | none | RECENT jobs only; no search field | n/a |
