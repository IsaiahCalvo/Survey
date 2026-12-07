# Walkthru AI surfaces beyond Summary

Inventory plus rule drafts. No live model. Summary already has pass-3 `walk-summary.mjs`.

| Surface | In the UI? | Model today | Rule equivalent |
| --- | --- | --- | --- |
| Transcribe | yes — Transcribe on the recording | whisper.cpp local, else gpt-transcribe → Deepgram → AssemblyAI | Local whisper.cpp first (already wired). No grammar on this surface. |
| Polish / cleaned transcript | yes — the cleaned transcript is what the person reads | none — cleanTranscriptText + find/replace (Verkada, …) | polish-v2: strip um/uh/you know and sentence-initial Like; keep degree “kind of loose” (#796). |
| Summary / action items | yes — Summary tab | Gemini or OpenAI json_schema or Ollama, else first-two-sentences | pass-3 walk-summary.mjs (rooms, devices, issues, follow-ups anywhere). |
| Line times / diarize | yes — tapping a line jumps the recording (#793) | WALKTHROUGH_OPENAI_TIMING_MODEL=on; else even-spread clocks | Keep even-spread. Do not turn on diarize by default. |
| TTS | no speaker in the viewer | queued job + paid-ai-guard; server action exists | No playback UI yet. Leave off. Browser speechSynthesis later, not a cloud voice. |
| Chat / Ask | no | none — no in-app chat | ask-v2: tag / issue / place lookup in the transcript. No chat model. |
| Voice commands | no | none — record is ordinary audio | When built, Survey grammar-v2, not a chat model. |

## Polish-v2 vs product `cleanTranscriptText`

| walk | product ate “kind of”? | product ate any “like”? | v2 keeps “kind of”? |
| --- | --- | --- | --- |
| w1 | true | true | true |
| w2 | false | false | false |
| w3 | false | false | false |
| product-test | false | true | false |

### product-test (from `transcription.test.ts`)
- product: we need to, we need to replace the panel. send the report tomorrow.
- v2: we need to, we need to replace the panel. send the report tomorrow.

### w1 (kind of loose / Like we said)
- product: We're on level 2 by the east stair. Door 4.2 closer is missing, need to replace the lock. 310H-R1409 reader is loose. Confirm power at door D-117 with Maria tomorrow. Rev A drawings still show the old strike. we said, Door 4.2 needs a closer before turnover.
- v2: We're on level 2 by the east stair. Door 4.2 closer is missing, need to replace the lock. 310H-R1409 reader is kind of loose. Confirm power at door D-117 with Maria tomorrow. Rev A drawings still show the old strike. we said, Door 4.2 needs a closer before turnover.

## Ask-v2 (no chat model)

| walk | question | kind | answer |
| --- | --- | --- | --- |
| w1 | Where are we? | place | We're on level 2 by the east stair. |
| w1 | Where is Door 4.2? | tag | Door 4.2 closer is missing, need to replace the lock. |
| w1 | What is loose? | issues | 310H-R1409 reader is kind of loose. |
| w1 | D-117 | tag | Confirm power at door D-117 with Maria tomorrow. |
| w2 | CAM-12 | tag | CAM-12 on the second floor is mounted but we should check CAM-12 tomorrow after the lift. |
| w2 | What is noisy? | issues | VAV-12 on floor 2 is noisy. |
| w3 | Door 4.2 | tag | Need to replace the lock at Door 4.2. |

There is no Walkthru chat or Ask UI. TTS is a job without a speaker. Do not add a cloud chat; tag lookup is enough for “where is Door 4.2”. Polish-v2 is the #796 fix. Summary stays the pass-3 rule path (#794/#795).
