# Pass 92 — Large accounts at scale

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway owner **P92 Owner** plus 49 throwaway members, 200 projects, hub with 50 people / 1000 issues / 1000 comments / 100 walks, Plot job **P92ZIG307eJob** with 50 sheets. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin (empty name), or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. No local orgs (`organizations` count **0**). Harness was `/tmp/p92.mjs` then `/tmp/p92-recap.mjs` (not product). Throwaways wiped. Leftover users/projects/walks/items **0**. P12Pass12Job still the only Plot job folder. Pass 38 big single files skipped; this pass is many records.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md`, `MEASUREMENTS.md`, and `COMMENTS.md`.

## What held

- Survey Projects head **200 projects**. Hub badge **50**. Issues **Started 800 / Done 200**. Search **0427 needle** returns one row. Assignee filter **52** options (Any / Unassigned / 50 people), long name present. Manage team **50 members**, long name present, list scrolls.
- Walkthru Documents pages **50** then **Load more** to **100** unique walks, no dupes. Search **042 needle** is **1 of 100**.
- Walkthru Projects offset pages of 50 with Previous/Next. Last page lists **p199 needle** when that page is showing.
- Plot 50-sheet job opens in **1792 ms**, tabs **B1–B50** unique, strip scrolls to **B50**, status **Sheet 1 of 50**. Local `.plt` **111 KB**. Live Sign in not shown, not clicked. P12 listed on landing and never opened.
- JWT **3600**. Eddie still **editor**. Sample still **E2E Sample Project**. P19 name still empty.

## What broke

- **Walkthru Projects search and the 50+ count only cover the current page.** Search **p199 needle** on page 1: **No projects match your search.** Same search on the last page finds it. Head says **50+ projects**, never **200**. Survey’s Projects head is **200** and the full list scrolls to **p199 needle**.
- **Survey Issues (and the 200-project list) still mount every row.** 1000 issues, one `project_items` GET **460 KB / 1000 rows / 790 ms**, **36 003** DOM nodes, ~**194 MB** heap. Same class as #2537 (500 issues). Hub Files also pulled **200** projects (**71 KB**) and **249** collaborator rows (**85 KB**).
- **Survey Files Walkthru cards call `get_project_walkthrough` once per linked walk.** 100 walks → **100× 400**. Same RPC as #2475, now N of the linked set.

## Filed / comments

- Walkthu [#1070](https://github.com/IsaiahCalvo/Walkthu/issues/1070) — Projects search and 50+ count are page-local
- Survey [#2537](https://github.com/IsaiahCalvo/Survey/issues/2537#issuecomment-7677172348), [#2475](https://github.com/IsaiahCalvo/Survey/issues/2475#issuecomment-7677172365) — comments only
