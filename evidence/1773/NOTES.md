# Survey #1773: Survey Nightly: Supabase Auth 504 and Data API 503 (server side)

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1773
State when backfilled: open

## Recommended fix (from the original report)

The database became too slow to serve Auth, the Data API, and Realtime, then those services lost their connections and did not recover.

Evidence:

- Slow checkpoint (15.6s write) and PostgREST worker threads killed by the timeout manager at 4:20 AM, just before 5xx started.
- Statement timeouts and a Postgres authentication timeout, then PgBouncer could not open or finish connections.
- Realtime later said its database pool was down and requests waited 12s in queue and were dropped.
- Data API 503s are `PGRST002` (cannot reach the database), not app-level 4xx.
- Postgres logs after the start show no `too many connections`, no out-of-memory, and no disk-full messages. This does not look like a Supabase-wide outage, and the org is already on the Pro plan (not a paused free project).

A recent migration could not be checked because that list timed out. One heavy pattern in the logs is `document_versions` being called over and over (about every 20 seconds) plus slow Realtime `list_changes`. Those may have added load, but the immediate problem is that Auth and PostgREST are still down.

## What to do

Do not restart, pause, or resize the project, and do not change billing, without Isaiah's yes. A paid compute upgrade is only a maybe for later; it is not approved.

For Claude:

- This is a backend outage, not a UI bug. Sign-in and data will keep failing until Auth and the Data API can reach Postgres again.
- Look at why PostgREST and Auth did not recover after Postgres started answering some management SQL, and at whether `document_versions` polling and Realtime `list_changes` are overloading the database.
- Related: pass summary https://github.com/IsaiahCalvo/Survey/issues/1772 (backend went down mid-Pass 101). Walkthru symptom: https://github.com/IsaiahCalvo/Walkthu/issues/406.

No passwords, tokens, or bypass links in this issue.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
