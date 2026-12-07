# Watch 4 probe (d) — caching and batching vs $200/mo

2026-12-07T15:21:31.823Z. Spend **$0**. Split is **$150 Survey / $50 Walkthru** (the $200 OpenAI default cap). Mix = busy tech from probe 6.

| Step | Survey $/user | Users on $150 | Walkthru $/user | Users on $50 |
| --- | ---: | ---: | ---: | ---: |
| Today (OpenAI, autocache only on Talk prefix) | 6.80 | 22 | 1.089 | 45 |
| SHA / idempotency on Survey STT, Look, Speak (#2231) | 6.80 | 22 | 1.089 | 45 |
| Pin Talk tools JSON for the session | 6.75 | 22 | 1.089 | 45 |
| Batch consecutive tool-less Talk turns (compact later) | 6.72 | 22 | 1.089 | 45 |
| Drop Live (or keep it Nightly-only) | 0.72 | 208 | 1.089 | 45 |
| Local whisper for Survey STT + Walkthru Transcribe | 0.64 | 234 | 0.009 | 5617 |
| Rules Summary + local Look/Speak leftover | 0.05 | 3018 | 0.000 | unlimited |

## Per-site plan

| Site | Today | Plan | $/mo typical |
| --- | --- | --- | --- |
| Survey Talk | One POST /chat/completions per turn. Prefix 97% static. No prompt_cache_key. | Set prompt_cache_key = sha256(system+tools). Keep tools JSON pinned. compactHistory maxMessages 40. Collapse yes/no bursts to one call. | $0.10 cached / $0.78 uncached typical. After pin+batch ~$0.07. |
| Survey STT / Look / Speak | No SHA. withRetries = 3 identical POSTs (#2231). | Cache key = sha256(bytes|jpeg|text + model + hints). TTL 24 h per user. Do not batch clips (each is a different utterance). | STT $0.08, Look $0.32, Speak $0.30 typical. SHA saves retries only. |
| Survey Live | $1.50 hold / session, billed on audio tokens. | Do not cache. Do not batch. Drop or Nightly-only. | $6.00 typical (4 sessions). $150 = 100 sessions = 1 heavy user. |
| Walkthru STT | ai_jobs reuse on recording version, not bytes. Optional 2nd diarize POST. | Keep timing model off. Byte-hash reuse across re-uploads. Local whisper for new audio. | $1.08 typical. $50 pocket = 45 users. Diarize on would be +$0.02/min = +$4.80. |
| Walkthru Summary | sha256(transcript) hit. One OpenAI responses call per walk. | Already one call per walk — nothing to batch. Static Zoom wrapper is 11% of a 15 min prompt. Drop wrapper; run rules. | $0.009 typical. Irrelevant vs STT. |

Live is the Survey pocket. Walkthru STT is the $50 pocket. Talk prefix cache and notes batching do not move the needle. File nothing new: #2231 (SHA), #2243 (compactHistory), #2195 (Live).