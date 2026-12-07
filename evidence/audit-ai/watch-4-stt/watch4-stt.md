# Watch 4 probe 1 — STT accuracy for real

2026-12-07T14:32Z. Notes only. No product code. SHAs: Survey `main` `ae1e379ef`, Walkthu `master` `e2712a0f`. Local stack down. **OpenAI spend $0.00** of the $15 watch cap.

## What ran

10 made-up construction clips (38.65 s total), espeak-ng:

| id | voice | gold | mix | tags |
| --- | --- | --- | --- | --- |
| c01 | en-us | Pull Cat6A to the IDF on level 2. | generator 5 dB | Cat6A, IDF |
| c02 | en-gb | Camera CAM-2-14 is mounted on the mullion. | clean | CAM-2-14, mullion |
| c03 | en-us | D-117 lock installed yes. | generator 10 dB | D-117 |
| c04 | en-gb-scotland | Confirm power at door D-117. | clean | D-117 |
| c05 | en-029 (Caribbean) | CAM-2-14 on the west mullion is aimed. | clean | CAM-2-14, mullion |
| c06 | en-us | The Cat6A run in the IDF is labeled CAM-2-14. | clean | Cat6A, IDF, CAM-2-14 |
| c07 | en-gb | The mullion at Door 4.2 is cracked. | clean | mullion, Door 4.2 |
| c08 | en-us | 310H-R1409 reader is kind of loose. | hammer 10 dB | 310H-R1409 |
| c09 | de phonemes, English text | Need to replace the lock at Door 4.2. | clean | Door 4.2 |
| c10 | en-us | VAV-12 on floor 2 is noisy. | clean | VAV-12 |

Product STT path (not called; no keys):

- Survey `survey-agent` `transcribe`: Groq `whisper-large-v3-turbo` if Groq keyed, else OpenAI `gpt-4o-mini-transcribe` ($0.003/min, 50 micros/sec). FormData file + model + temperature 0 + `Construction site survey. Words and item names: ${hints}` (40 char × 60).
- Walkthru `openai-transcription-provider`: `gpt-transcribe` ($0.0045/min) then Deepgram nova-3 then AssemblyAI. Hint: `A site walk. Names that may come up: …` (700 chars). Local whisper.cpp if `mode: auto`.

This tick ran **local whisper.cpp** tiny/base/small with: no hint, Survey hint string, Walkthru hint string. Same 10 wavs.

Composio OpenAI toolkit has **no active connection**. Cloud models deferred until [Connect openai](https://connect.composio.dev/link/lk_9h2Dj4f38VsG) completes. Expected cloud cost for 39 s is **~$0.002** (mini-transcribe) / **~$0.003** (gpt-transcribe) — well under the $15 cap.

## Results (mean over 10 clips)

| Engine | Hint | Mean WER | Tags | Mean ms |
| --- | --- | --- | --- | --- |
| tiny | none | 0.885 | 3/16 | 407 |
| tiny | Survey | 0.662 | 9/16 | 436 |
| tiny | Walkthru | 0.535 | 10/16 | 427 |
| base | none | 0.703 | 4/16 | 672 |
| base | Survey | 0.457 | 10/16 | 659 |
| base | Walkthru | 0.507 | 10/16 | 646 |
| small | none | 0.476 | 8/16 | 1790 |
| **small** | **Survey** | **0.161** | **11/16** | **1933** |
| small | Walkthru | 0.224 | 11/16 | 1909 |
| gpt-4o-mini-transcribe | Survey | **not run** | — | — |
| gpt-transcribe | Walkthru | **not run** | — | — |

Survey-style hints cut small WER **0.476 → 0.161** and tags **8/16 → 11/16**. That is still #2205 / Walkthu #857: the product already *builds* the hint; desktop Survey often skips Whisper (#2147) and Walkthru local whisper does not always get the 700-char prompt.

## Per-clip, small + Survey hint (best local)

| id | WER | tags | hyp |
| --- | --- | --- | --- |
| c01 | 0.250 | 2/2 | Polcat6A to the IDF on level 2. |
| c02 | 0.143 | 1/2 (miss mullion) | Camera CAM-2-14 is mounted on the mulioN. |
| c03 | 0.000 | 1/1 | D-117 lock installed, yes. |
| c04 | 0.000 | 1/1 | Confirm power at door D-117. |
| c05 | 0.286 | 0/2 | CDM-2-40 on the west, mulion is aimed. |
| c06 | 0.000 | 3/3 | The Cat6A run in the IDF is labeled CAM-2-14. |
| c07 | 0.143 | 1/2 (miss mullion) | The mulio at door 4.2 is cracked. |
| c08 | 0.667 | 0/1 | 310H-R1400, I'm reader is kinda loose. |
| c09 | 0.125 | 1/1 | You need to replace the lock at Door 4.2. |
| c10 | 0.000 | 1/1 | VAV-12 on floor 2 is noisy. |

Hard leftovers for probe 2 (rules/dictionary): `mullion`↔mulio/mulion, `310H-R1409`↔310H-R1400, Caribbean `CAM-2-14`↔CDM-2-40, leading `Polcat6A`.

No new issue. Evidence comments on [#2205](https://github.com/IsaiahCalvo/Survey/issues/2205) and [Walkthu #857](https://github.com/IsaiahCalvo/Walkthu/issues/857).
