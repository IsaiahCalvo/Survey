# Database evals

What each screen of Walkthru and Survey costs the shared database, so a change
can be scored before it reaches people (KAL-980). Local stack only; never the
live database.

```sh
npm run e2e:stack:up                       # Survey's local Supabase, in Docker
node evals/db/walkthru-schema.mjs          # Walkthru's tables beside it
(cd ../Walkthu/apps/web && npx vite build) # the Walkthru build to drive
node evals/db/run.mjs --label before       # about 2 minutes
```

Make a change, then run again with another label. `--only walkthru` or
`--only survey` halves the time. `--cpu 0.1` holds the database to a tenth of
a processor: a stand-in for a free machine whose burst is used up, not a figure
Supabase gives. Results land in `.e2e/db-evals/<label>.json`.

It signs in a made-up account with a lot in it (150 projects, 250 documents
and a full Walkthru Home, see `seed.sql`), opens the real apps in a browser,
and for each action writes down the API calls, the database's time, the
processor time of the database, API and sign-in containers, the bytes sent and
how long Home took to show its data.

`score.mjs` turns that into one busy day. Its mix of actions is set to the
97,000 calls of 2026-12-21. Watch `processorSeconds`, and the ready times under
`--cpu 0.1`. In a `--cpu` run, database seconds are waiting time, not work.
The change poll of live editing is counted apart: it runs about twice a second
while anyone is connected, whatever they do.

| 2026-12-22 | Before | After KAL-980 |
| --- | --- | --- |
| Walkthru Home, new browser | 257 calls, 1,430 ms | 69 calls, 250 ms |
| Walkthru Home, again | 22 calls, 1,069 ms | 22 calls, 87 ms |
| Home ready at a tenth of a processor, new browser | 8.8 s | 2.8 s |
| Home ready at a tenth of a processor, again | 8.6 s, with the list cut off | 1.7 s |

## Can a small machine carry it?

The Free plan's machine has 0.5 GB of memory. Until 2026-12-22 the live
database ran on that size, swapped to disk all day and stalled. Two tests ask
whether a machine of a given size holds up. Both play back the calls that
`run.mjs --record` kept, mixed as on a busy day.

```sh
node evals/db/run.mjs --label recorded --record
node evals/db/machine.mjs --memory 90 --disk 250 --rate 100 --rest-pool 4   # local, 4 minutes
```

`machine.mjs` holds the local database, data API and sign-in to a shared
processor, memory and disk budget, and gives Postgres the live settings. 90 MB
stands for what Supabase's own programs leave free on the 0.5 GB machine: at
that size disk use matches what the live one showed (421 disk calls a second,
503 live). It needs root, cgroup v1 and swap.

`free.mjs` does the same on a real Free project, run by the "Free plan test"
workflow. It makes the project in a Free organization of its own, with made-up
data only, and deletes the project at the end.

| 2026-12-22, 100 calls a minute, disk at 250 a second | Median | Slowest 5% | Failed |
| --- | --- | --- | --- |
| 90 MB, 10 data API connections (as live ran) | 3.7 s | 22.3 s | 80 |
| 90 MB, 4 connections | 2.2 s | 10.2 s | 11 |
| 90 MB, 4 connections, `shared_buffers` 64 MB | 1.7 s | 11.5 s | 39 |
| 90 MB, 4 connections, KAL-982's lighter calls | 1.8 s | 10.5 s | 14 |
| 110 MB, 4 connections | 248 ms | 2.1 s | 1 |
| 110 MB, 4 connections, lighter calls | 34 ms | 1.8 s | 1 |
| 130 MB, 4 connections | 10 ms | 0.8 s | 1 |

Memory decides it, and the edge is sharp. With the disk free to burst, 4
connections also beat 10 in a rush of 790 calls a minute (7 ms against 19 ms).

A pass is: the slowest 5% of calls under 1 second at 100 calls a minute with
the disk at its steady speed (`--disk 250`), or a day's disk use that stays
under that speed on average, so the burst allowance never runs out.
