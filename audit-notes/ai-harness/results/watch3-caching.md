# Watch 3 probe 3 — identical prompts / audio cache

Spend **$0**. No live provider. Local stack down. Measured serialized request bodies and product cache keys.

Talk static prefix (system 6834 + tools 15246) = **22080 chars (~5520 tokens)**, **97%** of a first-turn body. Groq already treats a repeated prefix as free against the daily cap (`surveyAgentCappedTokens`). OpenAI would auto-cache prompts >1024 tokens at ~50% input. No `cache_control` / `prompt_cache_key` is set.

| pair | prefix overlap | would hit a content-hash cache? |
| --- | ---: | --- |
| Survey Talk turn 2, same context | 99% (22692/22817 chars) | no |
| Survey Talk after selected item changes | 99% (22533/22817 chars) | no |
| Survey Talk markup tools open (tools JSON changes) | 44% (15323/34452 chars) | no |
| Survey Talk photos:true vs false | 65% (15323/23727 chars) | no |
| Survey Talk after compactHistory (40 turns) | 83% (22335/26764 chars) | no |
| Survey STT identical clip + same hints | 100% (155/155 chars) | yes |
| Survey STT identical clip, recent-item hints changed | 94% (147/156 chars) | no |
| Survey Look identical JPEG + question | 100% (99/99 chars) | yes |
| Survey Speak identical text | 100% (65/65 chars) | yes |

## What the product actually caches

| site | cache today | identical retry |
| --- | --- | --- |
| Survey Talk | Groq/OpenAI **automatic prefix** only (counted in billing). History compact / markup tools / selected-item context **break** the prefix. | Same user line still calls the model. |
| Survey STT / Look / Speak | **none** (no SHA, no idempotency). `withRetries` around every `survey-agent` call (1s + 3s). | Identical audio/JPEG/TTS text is POSTed again and billed again. |
| Walkthru STT | `ai_jobs` reuse on `storage_path:duration_ms:ended_at:updated_at` + prior-failed `cachedTranscription` (#626). | Same recording version: **hit**. New recording of the same words: **miss** (hash is not audio bytes). |
| Walkthru Summary | `sha256(transcript text)` + transcript id | Same transcript row: **hit**. Twin text on another recording: **miss**. |

## $ if replaced (busy OpenAI user / month)

| OpenAI Talk prefix uncached | ~$0.883 |
| if prefix cache hits 50% | ~$0.442 (save ~$0.442) |
| Groq Talk | **$0** already |
| Survey STT 5% timeout-retry with no hash | ~$0.004 |

Walkthru 1000-job $68 (#843) already assumes unique recording versions; retries of the same version are reused.

## Takeaway

Missing on Survey: a request hash / idempotency key on `transcribe` / `look` / `speak`, so `withRetries` after a 30s client timeout (#2151) cannot double-bill Whisper/vision/TTS. Filed [#2231](https://github.com/IsaiahCalvo/Survey/issues/2231). Talk prefix cache is already the Groq design; pinning tools JSON (do not flip `annotations`/`photos` mid-walk) keeps the hit. Walkthru STT hash is a **version** key, not a byte hash — that is fine for retries, not for two uploads of the same file.
