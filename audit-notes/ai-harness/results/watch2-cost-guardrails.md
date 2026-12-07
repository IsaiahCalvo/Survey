# Watch 2 probe 11 — Cost guardrails (client vs server, bypass)

Spend **$0**. No live calls. Caps read from product files.

## Survey (`survey-agent` edge function)

| Cap | Default | Where | Bypass with same JWT? |
| --- | --- | --- | --- |
| Per-user monthly $ | `$200` if OpenAI else `$5` (`SURVEY_AGENT_MONTHLY_CAP_USD`) | **Server** `capMicros()` + `survey_agent_usage.cost_micros` | **No.** Direct `functions.invoke` still hits `overCap` then `reserve_survey_agent_request`. Client `usageWarning` is display only. |
| Per-user monthly requests | 3000 (`SURVEY_AGENT_MONTHLY_REQUEST_CAP`) | **Server** same reserve RPC | **No.** |
| Per-minute burst | inside `reserve_survey_agent_request` | **Server** | **No.** Client retries `busy_try_again` twice; reserve is atomic. |
| Shared OpenAI pocket | `holdCredit` / `settle_ai_credit` | **Server** | **No for OpenAI.** `creditFor(url)` is `null` on the Groq host, so **Groq Talk/Look/STT spend nothing on the shared hold.** A JWT user on Groq cannot burn the $200 pocket; they can still burn Groq’s free-tier quota (counted in `survey_agent_daily_usage`, not a hard stop). |
| Live session | $1.50 hold / 15 min | **Server** `live` + `live_end` | **No** for minting. Ending past cap is allowed so the hold settles (#1912). |
| Org-wide $ | **none** | — | N users × $200. Not a client bypass; the product has no org row. |
| Feature flag / tester list | `survey-agent` emails or paid tier if `SURVEY_AGENT_OPEN` | **Server** | **No** without a listed account. |

Client (`surveyAgentClient.js`): `isOffline()` and `usageWarning`. `monthly_cap_reached` is **not** in `TRANSIENT`; it is not retried. A user who calls the edge function with curl + Bearer still cannot skip reserve.

In-flight gap (not a client bypass): comments in `index.ts` say parallel requests that already reserved can still push `cost_micros` past the cap.

## Walkthru (`assertPaidAiUsageAllowed` + plan minutes)

| Cap | Default | Where | Bypass with same session? |
| --- | --- | --- | --- |
| Active jobs / user | 2 | **Server** `ai_jobs` queued/running/retrying | **No** via the transcribe action. |
| Jobs / hour / user | 8 | **Server** `ai_jobs.created_at` last hour, **includes failed** | **No.** This is the brake after a fail loop (#839). |
| Cloud STT seconds / day | 3 h | **Server** `billing_usage_events` **successes only** + process-local `inFlightByAccountMonth` | **Partial.** Failed jobs skip daily seconds (#839). `inFlightByAccountMonth` is a **process `Map`**: two Node instances can both reserve until successes land. Not a browser bypass. |
| Meeting notes chars | 120k / request, 300k / day | **Server** | **No** via notes action. |
| TTS chars | 5k / request, 50k / day | **Server** | TTS has no speaker UI. |
| Plan cloud minutes | `account-plan.ts` `cloudTranscriptionMinutes` per billing plan | **Server** (plan metadata) | **No** via the action. Per owner, not per org. |
| Product-wide $50 | **none** | — | 3 users × 3 h/day = $72.90 (#843). Not a JWT bypass. |
| Cloud kill switch | `WALKTHROUGH_CLOUD_AI_ENABLED` | **Server** | **No.** |

There is no public Deepgram/OpenAI route the browser can hit with the user’s JWT to skip `transcribe-authorized-recording`. Keys stay on the server. Calling the Next.js server action with a stolen session is the same path as the UI.

## Verdict

- **Same-user, same-JWT, one instance:** Survey OpenAI and Walkthru cloud actions cannot skip the server caps.
- **Real holes:** Survey Groq spends no shared hold; Survey has no org cap; Walkthru daily seconds ignore failed jobs and in-flight is per-process; Walkthru has no product-wide $ pocket.
- None of those holes are “the React client forgot to check.”
