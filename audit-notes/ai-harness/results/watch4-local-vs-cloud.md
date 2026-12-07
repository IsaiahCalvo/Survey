# Local vs cloud — Tester live-ui-tester

2026-12-07T17:34Z. Spend **$0** this pass (Tester billed ~$0.05 on Nightly). Kit `evidence/audit-ai/live-kit/`. Results `evidence/audit-ai/live-ui-tester/`.

Talk / Live **not scored**: Survey Stable gates `survey-agent` and `survey-agent-live` off (`beta` && channel !== `nightly`). No Nightly bypass.

## Accuracy

| Probe | Local $0 | Cloud (Tester) | After `normalizeSpokenIds` on cloud hyps |
| --- | --- | --- | --- |
| STT 10 clips (55 s concat, no Nodes) | medium+Survey **WER 0.135 / 12/16** (per clip). Concat+hint still writes **CAM-2-14 / D-117 / VAV-12** | gpt-transcribe Original **WER 0.754 / 7/16**. IDs as words (#889) | **WER 0.230 / 15/16** |
| Same 3 clips in 18 s | (same local IDs) | **WER 0.111 / 5/5** (`CAM-2-14`, `310 HR1409`) | n/a (already IDs) |
| Summary on 10-clip STT | fallback **10/10** gold, **9/10** small+Survey hyps | **7/10** (Zoom heading leak #795; summary line names no tag) | — |
| Summary on 18 s | — | **9/10** (tag recall capped: only 4 tags spoken) | — |
| Talk 20 | 12 grammar / 2 ask / 8 leftover | not on Stable | — |
| Live E2E | tiny 820 ms / medium 6798 ms | not on Stable | — |

Cloud STT leftover after the normalizer is acoustic, not ID spelling: c01 `Bulkhead 6 8` (still misses Cat6A), c04 `fire door`, c05 `waste` / `named`.

## Latency

| Step | Local (this VM) | Cloud Tester |
| --- | --- | --- |
| STT 55 s / 10 clips | whisper.cpp medium concat **18–19 s** | transcript job **32.2 s** (click-to-all 47 s with Summary) |
| STT 18 s / 3 clips | (per-clip medium ~6–8 s each) | transcript **12.9 s** |
| Summary | fallback **0 ms**; qwen 1.5b **20–42 s** | GPT-6-LUNA **7.9 s** (10-clip), **3.1 s** (3-clip) |
| Live after speech-end | tiny **820 ms** | unmeasured (not on Stable) |

## Cost per use (OpenAI list)

| Call | Local | Cloud |
| --- | ---: | ---: |
| Walkthru STT / min | $0 | **$0.0045** (`gpt-transcribe`; Tester quoted $0.006 on the row) |
| 55 s recording | $0 | ~$0.005 |
| Summary | $0 fallback | ~$0.01–$0.02 |
| Survey Live session | $0 | **$1.50** hold (not run) |
| Typical user / month | $0 STT | Walkthru STT **$1.08** of $1.09 |

Tester this pass: ~**$0.05** (2 transcribe + 2 Summary).

## #889 — why the long recording spells IDs

Not client chunking. Walkthru POSTs the whole file once (`gpt-transcribe`, `response_format=json`). The diarize pass (`chunking_strategy=auto`) is **off**. `cleanTranscriptText` only strips filler (`kind of`) and capitalizes — Original already has “two dash fourteen”.

Hints were **not sent**: `loadWalkWordHints` is Node titles + categories only. The walk had no Nodes, printed PDF labels are ignored (`hintPrompt([])` → null). Related #857.

The length effect is **gpt-transcribe’s decoder**. Same c02/c08 audio:

- 18 s file starts on c02 → `CAM-2-14`, `310 HR1409`
- 55 s file starts on c01 (`Bulkhead six eight`) → later IDs stay in number-word mode (`CAM two dash fourteen`, `one hundred seventeen`, `Three hundred ten HR one thousand four hundred nine`)

Whisper-family models also internally window ~30 s; the prompt (when present) conditions the first window. Here there was no prompt, and window 1 already includes the spelled c01.

**Local whisper.cpp medium on the same 10 clips + 1.5 s gaps (55 s):**

| Prompt | IDs |
| --- | --- |
| none | `CAM 2-14`, `D117`, `AV-12` — compact, not words |
| Walkthru hint | `CAM-2-14`, `D-117`, `VAV-12`, `310H-R1409` |

So this is gpt-transcribe + long unhinted context, not “Walkthru forgot to chunk.”

## Can local whisper + normalizer replace cloud STT?

**Yes for Walkthru Transcribe on this kit**, with two leftovers:

1. Ship `normalizeSpokenIds` on every transcript (cloud or local). On Tester’s 55 s hyps it is **0.754/7/16 → 0.230/15/16** with no new model call. CDM-2-40 must not snap to CAM-2-14 (tested).
2. Prefer **whisper.cpp medium + the 700-char walk hint** (product already builds the hint; send printed labels, not only Nodes). Concat+hint kept ID orthography that cloud lost.

Do not keep gpt-transcribe as the ID-spelling engine. Short clips luck into compact IDs; a floor walk is the long case. $1.08/user/month STT goes to $0. Product local path already exists (`local-transcription.ts`). Hints + the normalizer are the quality delta; the cloud model is the regression.
