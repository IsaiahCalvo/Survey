# Watch 4 probe 5 — timeout / 429 / bad key (local)

2026-12-07T14:47Z. Spend **$0**. Drove product `withRetries` (`tests/surveyAgentVoice.test.mjs` 45/45). Copied Survey edge `settle(0)` on `!ok` and Walkthru `settle(spent)` in `finally`.

## Survey Talk STT

Client timeout 30 s. `withRetries` delays 1 s then 3 s on `network` / `busy_try_again` / `transcription_failed` (3 POSTs total). `WAIT_CODES` = offline, network, busy_try_again.

| Case | Edge mapping | User sees | Clip | POSTs | Survey credit | OpenAI bill risk |
| --- | --- | --- | --- | --- | --- | --- |
| hang > 30 s | invoke error, no JSON → `network` | “No signal. N messages are waiting and will send when you are back online.” | **kept** | **3** | client 0; **server fetch has no abort** so the first in-flight call can still `settle(heardCost)` ([#2151](https://github.com/IsaiahCalvo/Survey/issues/2151)) | **yes, up to 3** ([#2231](https://github.com/IsaiahCalvo/Survey/issues/2231)) |
| provider 429 | `settle(0)` then `busy_try_again` | “Busy for a moment. N messages are waiting and will send shortly.” | **kept** | **3** | 0 | typically no |
| provider 401 bad key | `settle(0)` then 502 `transcription_failed` | “The Survey agent could not answer. Check your connection and try again.” (`transcription_failed` has no dedicated copy) | **dropped** after retries; entry “Voice message (could not hear it)” | **3** | 0 | no |

Work lost: timeout and 429 keep the wav and retry later. Bad key **throws away the utterance**. Chat never says the key is wrong.

## Walkthru Transcribe

One `fetchBillableProvider` (5 min default). `spent` stays 0 on `!ok` / throw; `finally settle(spent + timingSpent)`. Timing pass off by default.

Worker `failJob` uses `errorCode: "unknown"` and does **not** call `normalizeProviderFailure` (which would map 429 → `provider_rate_limited` auto-retry, 401 → `provider_not_configured`, 408/504 → `provider_timeout`).

| Case | User sees (SAFE unknown) | Recording | Transcript | Auto-retry | Walkthru $ | Provider bill |
| --- | --- | --- | --- | --- | --- | --- |
| timeout | “The job failed. Retry or contact support if it continues.” | kept | no | no (`unknown` not in automatic set) | 0 | **maybe** (aborted request) |
| 429 | same generic line | kept | no | no | 0 | typically no |
| 401 | same generic line | kept | no | no | 0 | no |

Still [Walkthu #836](https://github.com/IsaiahCalvo/Walkthu/issues/836). Manual retry is allowed. A timeout retry is a **new** POST unless a prior attempt already cached words (#626).
