# Per-feature AI cost model (from the code, 7 Dec 2026)

No live key. Prices are the numbers in the repos, as USD. A micro is one millionth of a dollar (`*_micros` in the credit hold).

Compare against a rough monthly pocket of **$150 Survey** / **$50 Walkthru**. Those are the audit targets, not a billed Stripe plan. The shared OpenAI credit hold is separate (`reserve_ai_credit`). Groq is free in code (`creditProviderFor('…groq.com')` returns null).

## Survey (code)

| Path | Model | Code price | Timeout |
| --- | --- | --- | --- |
| `transcribe` Groq | `whisper-large-v3-turbo` | **12 µ$/s = $0.00072 / min** | client 30 s, server fetch has no abort |
| `transcribe` OpenAI | `gpt-4o-mini-transcribe` | **50 µ$/s = $0.003 / min** | same |
| `turn` Groq | `openai/gpt-oss-120b` | $0 (free tier) | client 45 s |
| `turn` OpenAI | `gpt-4.1-mini` | $0.40 in / $1.60 out per 1M tokens | 45 s |
| `look` Groq | Llama 4 Scout | $0 | 45 s |
| `speak` OpenAI | `gpt-4o-mini-tts` marin | `chars/4 * 0.6 + (chars/14)*250` µ$ | 20 s, 600 chars |
| `speak` Groq | Orpheus | `SURVEY_AGENT_TTS_PRICE` default **0** | 20 s, 200 chars |
| `live` | `gpt-realtime-2.1-mini` | audio in $10 / out $20 per 1M tokens; **hold $1.50 / session** (15 min cap) | connect 20 s |
| Offline grammar | none | **$0** | instant |
| Device STT / Pocket TTS | none | **$0** | — |

One OpenAI turn, using the hold math (`chatHoldMicros`, ~4k prompt tokens + 2k max out): about **$0.004** held, typically **~$0.002** used if the reply is short.

One OpenAI spoken reply of 80 characters: about **$0.0015**.

Live: the code itself says a full 15-minute session is covered by a **$1.50** hold. That is **~$0.10 / min** as a ceiling, not a measurement.

## Walkthru (code)

| Path | Model | Code price | Timeout |
| --- | --- | --- | --- |
| Cloud STT | `gpt-transcribe` | **$0.0045 / min** | 5 min |
| Cloud STT fallback | Deepgram nova-3 / AssemblyAI | not in repo (provider bill) | 2 min / 10 min |
| Optional timing pass | `gpt-4o-transcribe-diarize` | **$0.02 / min**, only if `WALKTHROUGH_OPENAI_TIMING_MODEL=on` and ≤ 5 min | 150 s |
| Local STT | whisper.cpp | **$0** | 30 min |
| Polished transcript | regex | **$0** | sync |
| Summary Gemini | `gemini-2.5-flash` | Gemini bill (not in repo) | 60 s |
| Summary OpenAI | `gpt-6-luna` | **$0.10 in / $0.50 out per 1M** | 60 s |
| Summary Ollama | `qwen3:8b` | **$0** | **none** |
| Heuristic fallback | first two sentences | **$0** | sync |
| TTS | job row only | not wired | — |

One OpenAI summary of ~2k in / 800 out tokens: **~$0.0006**.

## Per minute

Assumes the person is talking the whole minute.

| Minute of | Survey Groq STT | Survey OpenAI STT | Survey live (hold ceiling) | Walkthru `gpt-transcribe` | Walkthru + timing pass |
| --- | --- | --- | --- | --- | --- |
| USD | $0.00072 | $0.003 | ~$0.10 | $0.0045 | $0.0245 |

Talk-button clips are seconds, not a full minute. Forty 3-second clips = 2 minutes of audio, not 40 minutes of live.

## Per walk (one drawing / one take)

**Survey walk, 40 spoken commands, no live talk**

- Audio: 40 × 3 s = 2.0 min
- Groq STT + Groq turn: **~$0.0014** STT + $0 turns = **~$0.001**
- OpenAI STT + OpenAI turns (30 of 40 hit the model because the grammar misses some): 2 min × $0.003 + 30 × $0.002 = **$0.066**
- Same walk, grammar handles ~half (see prototype): 15 model turns → **~$0.036**

**Survey walk, 10 minutes of live talk**

- Hold ceiling 15 min = **$1.50** even if they hang up early until `live_end` settles
- If settle matches wall time at the $0.10/min ceiling: **~$1.00**
- This is the only Survey path that can see the $150 pocket

**Walkthru walk, 15 minutes of audio + Summary**

- STT: 15 × $0.0045 = **$0.0675**
- Timing pass off: $0
- Timing pass on (and ≤ 5 min only — a 15 min take **skips** it): $0
- Notes `gpt-6-luna`: **~$0.0006**
- **Total ~$0.068** with the default OpenAI STT and no timing pass

**Walkthru walk, 4 minutes, timing pass on**

- STT $0.018 + timing $0.08 + notes $0.0006 = **~$0.10**

## Per month vs $150 / $50

Assumes 20 walks.

| Mix | Survey / month | vs $150 | Walkthru / month | vs $50 |
| --- | --- | --- | --- | --- |
| Groq STT + grammar, no live | ~$0.03 | 0.02% | — | — |
| OpenAI STT + 30 model turns / walk, no live | ~$1.30 | 0.9% | — | — |
| One 10-min live session / walk | **~$20–30** | **13–20%** | — | — |
| Live on every walk, 15-min hold never settled down | **$30** | 20% | — | — |
| 20 × 15 min `gpt-transcribe` + notes | — | — | **~$1.36** | 2.7% |
| Same, timing pass forced on 5-min takes only (20 × 5 min extra $0.02) | — | — | **~$3.36** | 6.7% |
| Walkthru STT minutes until $50 | — | — | **~11,100 min (~185 h)** | 100% |

What actually spends the Survey pocket: **live talk**, then OpenAI turns if Groq is off. Whisper and the grammar are noise on a $150 scale.

What actually spends the Walkthru pocket: **cloud STT minutes**. Summary is cents. The timing pass is ~4× STT if someone turns it on. Local whisper.cpp is the $0 path.

## What to cut first if the pocket is the constraint

1. Survey live (`gpt-realtime-2.1-mini`) — one session ≈ a thousand Groq commands.
2. Walkthru `gpt-transcribe` — replace with local Whisper; keep Deepgram for long files.
3. Survey OpenAI turns — the grammar already in `offlineHelper.js` is $0 and handled a measured share of this set (see `results/prototype.md`).
4. Optional Walkthru timing pass — already off.
5. TTS — Pocket / device voice is $0; cloud TTS is polish.

## Code pointers

- Survey STT µ$/s: `supabase/functions/survey-agent/index.ts` `transcriber()`
- Survey chat prices: `OPENAI_PRICES` in the same file
- Survey live hold: `SURVEY_AGENT_LIVE_HOLD_MICROS` in `surveyAgentLive.js`
- Survey TTS: `speaker().costMicros` in `survey-agent/index.ts`
- Walkthru STT: `PRICE_PER_MINUTE` in `apps/web/src/lib/openai-transcription-provider.ts`
- Walkthru notes: `OPENAI_TEXT_PRICES` in `meeting-intelligence-server.ts`
- Shared hold: `reserve_ai_credit` / `settle_ai_credit`
