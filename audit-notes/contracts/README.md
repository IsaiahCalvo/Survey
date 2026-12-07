# Deterministic AI contracts (audit drafts)

Notes only. Not product code. Every cloud AI call site in Survey and Walkthru, with the schema / `tool_choice` / enum the product should pin so a 1–3B or a grammar can replace `gpt-4.1-mini`.

| File | App | Call site | Product today | Draft pin |
| --- | --- | --- | --- | --- |
| `survey-talk.json` | Survey | `survey-agent` `action=turn` | `tool_choice: auto`, T=0.2, no json_schema | Per-turn `tool_choice` + existing tool JSON schemas |
| `survey-look.json` | Survey | `action=look` | free text, T=0.1, no tools | `json_schema` `{readable,text,guess}` |
| `survey-stt.json` | Survey | `action=transcribe` | Whisper JSON `text`; hints = checklist + marker names | Same JSON + manufacturer list |
| `survey-live.json` | Survey | `action=live` Realtime | `tool_choice: auto`, no T | Same tools as Talk, claim check |
| `survey-speak.json` | Survey | `action=speak` | TTS wav/mp3 | No schema (not a reasoning call) |
| `walkthru-stt.json` | Walkthru | OpenAI / Deepgram / AssemblyAI / whisper.cpp | OpenAI prompt only | Hints on every engine |
| `walkthru-notes.json` | Walkthru | OpenAI `json_schema` / Gemini JSON mime | `sections[].kind` free string | Enum kinds |
| `manufacturer-hints.json` | both | STT prompt / keywords | missing on Survey; Walkthru only if a node title | Shared 60-cap list for #2205 |
| `replacement-map.md` | both | every cloud call | mixed Groq/OpenAI | rules vs 1–3B vs frontier + $/user/mo |

Linked from the matching `[Audit-AI]` issues after this watch's notes land on `audit/ai`.
