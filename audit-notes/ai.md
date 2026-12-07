# Survey AI audit notes

Auditor pass, 7 Dec 2026. Notes only. No product code. No PR.

**Key:** no `OPENAI_API_KEY` or `GROQ_API_KEY` in this VM. Did not hunt in any account. Features were tested with unit tests, recorded voice fixtures, and mocked model replies.

## What is in Survey

Survey’s built-in AI is the **Survey agent** (KAL-527). There is no separate “summarize this PDF” or auto-fill LLM. Smart fill and auto-mark Complete are ordinary code.

| Action | Model (default) | Cost (list, 2026-12-01) | Timeout (client) |
| --- | --- | --- | --- |
| `turn` | Groq `openai/gpt-oss-120b`, or OpenAI `gpt-4.1-mini` if an OpenAI key is set and no other provider is named | Groq free-tier / OpenAI $0.40 in $1.60 out per million tokens | 45 s |
| `transcribe` | Groq `whisper-large-v3-turbo`, or OpenAI `gpt-4o-mini-transcribe` | billed by audio seconds | 30 s |
| `speak` | OpenAI `gpt-4o-mini-tts` (voice marin) if an OpenAI key is set, else Groq Orpheus | OpenAI ~$0.60 / 1M text tokens + speech out; Groq Orpheus often $0 | 20 s |
| `look` | Groq `meta-llama/llama-4-scout-17b-16e-instruct` | vision token prices | 45 s |
| `live` | OpenAI `gpt-realtime-2.1-mini` + `gpt-4o-mini-transcribe` | audio in $10 / out $20 per million; hold $1.50 per session | 20 s connect, 15 s settle |
| Offline | On-device Prompt API / Apple Intelligence / Gemini Nano, plus rule code | $0 | 20 s |
| Device TTS | Kyutai Pocket ONNX, else `speechSynthesis` | $0 | — |

Prompts live in `supabase/functions/_shared/surveyAgentSpec.js` (system rules + tools) and `surveyAgentLive.js` (live note). Chat temperature is **0.2**. Photo look is **0.1**. Whisper temperature is **0**. No JSON schema on chat or look. Tools use `tool_choice: auto`.

How a reply is applied: the edge function returns tool calls; `src/agent/surveyAgentClient.js` runs them on the open drawing with the same writes a tap makes. Bad tool JSON is sent back as an error string. A reply that claims a write or a show with no tool gets one check, then “I did not change anything.” Empty speech is “could not hear it.” Live talk does **not** do that claim check.

## Tests run (no cloud key)

- `tests/surveyAgentDeviceHearing.test.mjs`
- `tests/surveyAgentVoice.test.mjs` (recorded clips `d117.wav`, `cam12.wav`, site noise)
- `tests/surveyAgentClaims.test.mjs`
- `tests/agentLiveTalk.test.mjs`
- `tests/surveyAgentPhotos.test.mjs`
- `tests/surveyAgentOffline.test.mjs`

57 voice/hearing tests passed. Live talk, photos, claims, offline passed. `surveyAgentWaiting.test.mjs` could not load here (`ERR_MODULE_NOT_FOUND` — no `node_modules` in this VM).

## Pass 1 findings (issues)

1. Desktop hearing treats confidence 0 as “sure”, so Whisper + tag hints are skipped. Safari often reports 0. Tags and part numbers go wrong.
2. Live talk never checks that the voice only claims what a tool did.
3. Waiting copy says “Listening back...” while the clip is still being written down.
4. Chat temperature 0.2 and photo look have no schema, so the same words can mark a different item, and a blurry label can still get a guessed number.

## Recommendations (move off OpenAI later)

- **Voice commands / set answers:** replace the LLM with a grammar: item name (already `snapItemNames` + `find_items`) → line → allowed answer → entity. Keep a tiny local model only for leftover notes. Smallest that would do the job: no model, or on-device 1–3B with the existing JSON schema in `offlineHelper.js`.
- **Speech to text:** always use one engine. Local Whisper-class (`whisper-large-v3-turbo` or `faster-whisper` already in `scripts/voice-eval`) with the hint list. Do not mix browser SpeechRecognition and cloud Whisper on the same walk.
- **Photo look:** structured output `{ readable: bool, text: string|null, guess: false }`. Smallest: a local OCR pass (Tesseract is already in the app for scanned pages) plus a 2B vision model only when OCR is empty.
- **Live talk:** same tool loop and claim check as typed turns; or drop live and keep hold-to-talk. If a realtime model stays, lock tools with a schema and temperature 0.
- **TTS:** Pocket / device voice is enough. Cloud TTS is polish, not required for determinism.
- **Summaries:** `walk_summary` is already ordinary code. Keep it that way.

## What is next

- File the four [Audit-AI] issues with evidence on `qa-evidence`.
- If a key appears later, run live speech: accents, generator noise, long clips, tags like 310H-R1409, floors, “D one seventeen”.
- Spanish path (`lang=es`) not live-tested.
- Edge function fetch has no abort if the client gives up at 30 s (possible double bill on retry). Confirm on a keyed stack before filing.

## Issue links (filled after filing)

- (pending)
