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
