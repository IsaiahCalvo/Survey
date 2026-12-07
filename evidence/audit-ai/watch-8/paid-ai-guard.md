# paid-ai-guard vs a retry storm

Product limits: 2 active jobs/user, 8 jobs/hour/user, 3 hours/day of **successful** cloud transcription (`billing_usage_events`). Failed jobs are not in the reusable list or the unique index.

| case | jobs created | daily seconds counted | OpenAI credit settled | daily cap tripped? | what stopped it |
| --- | --- | --- | --- | --- | --- |
| fail-retry-same-recording | 8 | 0 | 36000 µ$ | false | blocked at click 9 |
| fail-retry-many-recordings | 8 | 0 | 36000 µ$ | false | blocked at click 9 |
| concurrent-active | 2 | 0 | 0 µ$ | false | blocked at click 3 |
| daily-cap-on-success | 1 | 10800 | 0 µ$ | true | blocked at click 2 |
| survey-talk-retries | 0 | 0 | 0 µ$ | false | withRetries retries network / busy_try_again / model_unavailable (2 extra) |

## What is wrong

1. **A failed Transcribe does not count toward the 3-hour daily cap.** Only `billing_usage_events` after a successful publish. Empty OpenAI JSON still settles the OpenAI hold (#837), then the job fails, then the person can press Transcribe again.
2. **Failed is not a reusable status.** Lookup skips it. The unique index is only queued/running/retrying/succeeded. A new job with the same recording hash is inserted. Looping Transcribe after fail creates a new paid job each time until **8/hour**.
3. **8/hour is the only brake on that loop.** 8 × 15-minute walks × empty-JSON OpenAI bill ≈ 8 minutes billed on the OpenAI ledger with 0 seconds on the Walkthru daily cap. Deepgram/AssemblyAI are also called on each fail-through.
4. **In-flight monthly reserve is a process Map** (`inFlightByAccountMonth`). Two serverless workers do not see each other. Concurrent successful Transcribes can overshoot the plan seconds until the DB RPC is the source of truth.

Survey Talk: `monthly_cap_reached` is not in the client retry set. `busy_try_again` is retried twice; each attempt calls `reserve_survey_agent_request` (atomic). Cost cap can still overshoot by turns already in flight — the server says so.
