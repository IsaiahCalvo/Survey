# Proposal: deterministic replacements for 6 OpenAI call sites

Audit sketch. **Not a product PR.** Tests: `node --test audit-notes/ai-harness/spec/*.test.mjs`.

The six sites flagged `deterministic now` in watch 4 call-site map. Frontier Live is out of scope. Local Whisper (Survey STT / Walkthru Transcribe) is a small model, not this doc.

| # | App | Today | Replacement | Sketch | Tests |
| --- | --- | --- | --- | --- | --- |
| 1 | Survey Talk `gpt-4.1-mini` | every turn POSTs chat/completions | `rewriteTalkTurn` then product `planOfflineTurn`. Leftover notes wait or a 1–3B JSON later | `talkGrammar.mjs` | 97/100 corpus; this file’s Talk case |
| 2 | Survey Look vision | JPEG → chat/completions T=0.1 | OCR / PDF text → `lookTagsFromOcr`. Tiny vision only if OCR empty or scene words with no tag | `lookTags.mjs` | squeeze `D- 104`; empty OCR → vision |
| 3 | Survey Speak `gpt-4o-mini-tts` | POST /audio/speech | Pocket ONNX, else `speechSynthesis`. Reuse `spokenReply` | `speakDevice.mjs` | engine never `openai` |
| 4 | Walkthru diarize | optional 2nd POST ~$0.02/min | keep off; `evenCues` (product `buildEvenTranscriptCues`) | `evenCues.mjs` | `Door 4.2` / `Rev. A` stay one line |
| 5 | Walkthru Summary `gpt-6-luna` | POST /v1/responses json_schema | `buildFallbackMeetingIntelligence` | `fallbackSummary.mjs` | no invented owner/due |
| 6 | Walkthru TTS enqueue | job row, no worker POST today | never add `api.openai.com`; device voice | `deviceTts.mjs` | key present → still `openai: false` |

## What each replacement does

**Talk.** Spoken expansions, filler/hedge strip, unique digit-tail snap, leftover-note, implied-yes. Then the product grammar. CDM-2-40 must not become CAM-2-14.

**Look.** Watch 2: vector tag-sheet 54/54 from PDF text; raster OCR 0/54. Hardware plate regex. Look still earns a small vision model for “mounted / damaged” with no printed tag.

**Speak.** `spokenReply` already caps 2 sentences / 220 chars. Emails still split on `.` (#2228) — fix that in `spokenReply`, do not buy a cloud voice to hide it.

**Diarize.** Product already spreads words when `WALKTHROUGH_OPENAI_TIMING_MODEL` is off. Leave it off. Bench walk: even spread 16–17/21 nodes vs diarize 19–21/21 at 4× cost.

**Summary.** Copy first sentences; action titles only when the line starts with a trigger. Do not invent owner/due. Injection: rules 0/5 obey; 1–3B still 1/5 (#795).

**TTS.** `tts-actions.ts` only enqueues. Do not add an OpenAI worker.

## Out of scope (not these six)

- Survey Live + nested transcribe — frontier if duplex stays.
- Survey STT / Walkthru Transcribe — local Whisper, already measured.

## Cost if these six ship

Typical OpenAI user: Survey **$6.80 → ~$0.05** leftover notes (Live dropped separately). Walkthru **$1.09 → $0**. See `results/watch4-users.md`.
