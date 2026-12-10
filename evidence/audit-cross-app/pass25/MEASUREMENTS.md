# Pass 25 measurements

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only.

## Timings over 3 s
- survey-project-open: 5686 ms (50 issues + 20 docs + 5 linked walks)

## All timings
- scale-seed-sql: 270 ms
- survey-project-open: 5686 ms
- walk-projects-page: 1058 ms
- walk-project-detail: 2534 ms

## Request counts (Playwright `request` events while waiting)
- Survey project open (Issues, wait for `P25 issue 50`): total 6, rest 0, auth 0, functions 0, api 0, storage 6. Capture started after sign-in; the 6 were storage `object/info` + `object` pairs for document rows (3 of 20 docs before the wait returned).
- Walkthru `/?section=projects` until `P25 Large 307e` visible: total 7, rest 0, auth 0, functions 0, api 7, storage 0.
- Walkthru project detail click: total 0 extra (the 5 walks and 20 Survey documents were already on the page from the Projects list).
