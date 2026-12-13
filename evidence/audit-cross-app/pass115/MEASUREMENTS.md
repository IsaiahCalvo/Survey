# Pass 115 — local backend restarts mid-session

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600` before, after every service, and after full restart. Mailpit `:18025` 200. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin is not in this local DB (0 rows; wipe SQL excludes that id). Throwaway `P115ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting.

Users stayed signed in and editing. Restarted one local service at a time, then all of them. Compared SQL names before, mid (after healthy), and after a second save. No duplicate rows.

## Session and JWT

| Restart | Survey Welcome back | Survey profile | Walk Welcome back | JWT | Survey wsLive after |
| --- | --- | --- | --- | --- | --- |
| Realtime | no | yes | no | 3600 | 2 |
| Edge | no | yes | no | 3600 | 2 |
| Storage | no | yes | no | 3600 | 2 |
| Auth / GoTrue | no | yes | no | 3600 | 2 |
| Kong | no | yes | no | 3600 | 2 |
| Postgres | no | yes | no | 3600 | 2 |
| Full stack | no | yes | no | 3600 | 1 |

Nobody was sent to sign-in. Realtime websocket count came back without a reload on the one-service restarts.

## Edits vs SQL (one document, one walk)

| Restart | Survey during name in SQL | Survey after name in SQL | Walk during in SQL | Walk after in SQL | Duplicates |
| --- | --- | --- | --- | --- | --- |
| Realtime | yes | yes | yes | yes | 0 |
| Edge | yes | yes | yes | yes | 0 |
| Storage | yes | yes | yes | yes | 0 |
| Auth | yes | yes | yes | yes | 0 |
| Kong | yes | yes | yes | yes | 0 |
| Postgres | yes (`…postgres during`) | **no** (still `…during`) | yes | **no** (still `…during`) | 0 |
| Full stack | (rename UI failed; leftover import dialog) | still `…postgres during` | Walkthrough not found | still `…postgres during` | 0 |

Kong/Auth/Realtime docker restart is short. The during-save often finished after the process was already back. Postgres is the slow one: the first save landed; the **second save after healthy** closed the dialog with no toast and did **not** change SQL (Survey and Walk).

## Full stack

Parallel `docker restart` of db, auth, realtime, storage, rest, kong, edge. Kong health 200. Auth JWT still 3600. Survey stayed signed in.

Realtime then **exited** (`connection refused` to `db:5432`, then `Application realtime exited: shutdown`). It stayed down until started by hand after this pass. Walk rename after that shows **Walkthrough not found** in the dialog; the walk row is still in SQL.

## Uploads

New / Import opened **Review the sheet before upload**. While Storage was down the title-block read spun. After Storage was back the dialog had 8 pages and **Upload** enabled. The harness never clicked Upload, so object count staying at 2 is not a product miss. Not filed.

## Plot

Local `.plt` only. Job stayed open. P12Pass12Job listed on the empty desk earlier and never opened.

## What was fine

- No duplicate documents or walks.
- Session survived every restart, including Auth and Kong.
- JWT stayed 3600.
- Fast service restarts kept names and websockets.

## What went wrong (this pass)

- After Postgres is healthy, Survey and Walk **Save** on rename looks done and does not toast; SQL keeps the previous name.
- Full local stack restart leaves Realtime dead; Walk says Walkthrough not found for a row that still exists.
