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
node evals/db/machine.mjs --memory 110 --disk 250 --rate 100 --rest-pool 4   # local, 4 minutes
```

`free.mjs` is the referee: a real Free project, run by the "Free plan test"
workflow. It makes the project in a Free organization of its own, with made-up
data only, first tries every recorded call once (a refused call does less work,
so one refusal stops the run), plays each spell, and deletes the project.

| Real Free project, 4 data API connections | Median | Slowest 5% | Over 2 s | Disk calls a second |
| --- | --- | --- | --- | --- |
| Before KAL-985, 100 calls a minute | 70 to 74 ms | 0.5 to 0.7 s | | 249 to 280 |
| Before KAL-985, 790 a minute | 46 ms | 7.6 s | | 1,454 |
| KAL-985, 100 a minute, 25 minutes | 92 ms | 0.5 s | 0 of 2,808 | 155 |
| KAL-985, 790 a minute, 15 minutes | 65 ms | 0.2 s | 87 of 12,935 | 386 |
| The same with `shared_buffers` 64 MB, 100 a minute | 94 ms | 0.4 s | 2 of 2,837 | 129 |
| The same with `shared_buffers` 64 MB, 790 a minute | 66 ms | 0.2 s | 45 of 11,559, 3 with no answer | 284 |

(2026-12-23. The waits include the way from GitHub to the project and back. At
rest the machine does about 127 disk calls a second.) KAL-985 is live editing by
notes instead of a poll, on top of KAL-982's lighter Home. A smaller
`shared_buffers` gains too little to leave Supabase's own setting.

`machine.mjs` is for quick comparisons at home. It holds the local database,
data API and sign-in to a shared processor, memory and disk budget, gives
Postgres the live settings, and warms up for a minute before it counts. It
needs root, cgroup v1 and swap. 90 MB is harsher than the real machine, which
failed nothing; 110 MB comes closer. Scores below are without the warm-up.

| Local, 100 calls a minute, disk at 250 a second | Median | Slowest 5% | Failed |
| --- | --- | --- | --- |
| 90 MB, 10 data API connections | 3.7 s | 22.3 s | 80 |
| 90 MB, 4 connections | 2.2 s | 10.2 s | 11 |
| 90 MB, 4 connections, KAL-982's lighter calls | 1.8 s | 10.5 s | 14 |
| 110 MB, 4 connections | 248 ms | 2.1 s | 1 |
| 110 MB, 4 connections, lighter calls | 34 ms | 1.8 s | 1 |
| 130 MB, 4 connections | 10 ms | 0.8 s | 1 |

A pass on the Free project is: no failed call; the slowest 5% under 1 second,
both on a normal day (100 calls a minute) and in a rush (790); and fewer than
250 disk calls a second on the normal day. The disk keeps that speed up for
ever, and may go faster only while it has saved some up.
