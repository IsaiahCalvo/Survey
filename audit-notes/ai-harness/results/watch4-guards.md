# Watch 4 (c) — timeout / retry cap / per-user rate limit

2026-12-07T17:25:02.505Z. Spend **$0**. Product files on Survey `main` + Walkthu `master`. No new issue: every hole already has a ticket.

| App | Site | Client timeout | Server fetch abort | Retry cap | Per-user rate | Missing | Already filed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Survey | turn | 45000 | **no** | client withRetries delays [1000,3000] → 3 attempts; edge model chain + one 429 wait | reserve_survey_agent_request: 3000/mo, $ cap, 20/min | server AbortSignal on OpenAI fetch | #2151 (filed on transcribe; same hole), #2231 retries |
| Survey | transcribe | 30000 | **no** | client 3 attempts | same reserve 20/min + monthly | server AbortSignal | #2151 |
| Survey | look | 45000 | **no** | client 3 attempts | same reserve | server AbortSignal | #2151 same hole, #2231 |
| Survey | speak | 20000 | **no** | client 3 attempts | same reserve | server AbortSignal | #2151 same hole, #2231 |
| Survey | live client_secrets | 20000 | **no** | client live not in TRANSIENT retry set for mint? withRetries wraps all panel calls | same reserve + $1.50 hold | server AbortSignal | #2151 same hole, #2195 hold |
| Survey | live nested transcribe | — | **no** | session maxSeconds; no separate retry | tied to Live hold | independent abort; drops with Live | #2122 dual bill, #2195 |
| Walkthru | STT gpt-transcribe | 300000 | yes | ai_jobs max_attempts 3 | 2 active, 8 jobs/hour, 3 h/day successful seconds | 3 h/day counts successes only | #839, #843 |
| Walkthru | STT diarize (off) | 150000 | yes | same job 3 | same | — | #766 dual-pass cost |
| Walkthru | Summary OpenAI | 60000 | yes | notes job max_attempts 3 | 120k chars/request, 300k/day | — | — |
| Walkthru | Summary Ollama (not OpenAI) | — | **no** | job 3 | n/a (local) | AbortSignal on Ollama fetch | #797 |
| Walkthru | TTS enqueue | — | **no** | job status retrying; no product POST to api.openai.com | 5k chars/request, 50k/day (if a worker existed) | — | — |

Burst SQL 20/min: **true**. Client `withRetries` 1s+3s: **true**. Walkthru `fetchBillableProvider` deadline: **true**.

Survey’s five OpenAI `fetch()` calls still have no `AbortSignal`. The browser stops at 20–45 s; the edge call can finish and bill, then `withRetries` sends the same bytes (#2151 + #2231). Walkthru OpenAI STT/notes already abort. Ollama notes still hang (#797). Failed Walkthru jobs skip the 3 h/day cap (#839).