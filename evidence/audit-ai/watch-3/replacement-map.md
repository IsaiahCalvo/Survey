# Deterministic replacement map (watch 3 probe 1)

Notes only. Not product code. Spend **$0**. Local Supabase `127.0.0.1:54321` down. No OpenAI/Groq/Gemini keys in this VM.

**Busy user / month (one field tech, 16 site days):** 400 Talk turns, 4 Live sessions, 200 STT clips (8 s), 40 Look photos, 200 Speak replies; 12 Walkthru walks × 20 min STT + 12 summaries. Prices from product comments (2026-12-01). Groq Talk/Look/STT hold is **$0** (#2210).

| Call site | Product today | Class | Smallest that works | $/user/mo now (OpenAI default) | $ saved if replaced |
| --- | --- | --- | --- | --- | --- |
| Survey `turn` | Groq gpt-oss-120b or OpenAI gpt-4.1-mini, `tool_choice: auto`, T=0.2 | **rules today** for 40/48 command lines (`planOfflineTurn` / grammar-v2). **1–3B** for leftover notes | Skip model when grammar hits; 1–3B JSON for notes | ~$1.24 (400 × ~$0.003) | **~$1.03** (83% skip). Groq: **$0** |
| Survey `transcribe` | Groq whisper-large-v3-turbo or OpenAI gpt-4o-mini-transcribe | **small local STT** | whisper.cpp / `whisper-large-v3-turbo` already in `scripts/voice-eval` | ~$0.08 (27 min × $0.003) | **~$0.08**. Groq: **$0** |
| Survey `speak` | OpenAI gpt-4o-mini-tts or Groq Orpheus | **rules + local TTS** | Pocket ONNX / `speechSynthesis` already in app | ~$0.15 (10 min × $0.015) | **~$0.15** (already wired) |
| Survey `look` | Groq Llama 4 Scout or OpenAI vision, free text T=0.1 | **rules/OCR today** for printed tags (PDF text 54/54). **2B vision** only if OCR empty (“mounted / damaged”) | `tesseract.js` already in app; then tiny vision | ~$0.32 (40 × ~$0.008) | **~$0.22** tags. Groq: **$0** |
| Survey `live` | OpenAI `gpt-realtime-2.1-mini` + mini-transcribe, **$1.50 hold** | **frontier** only if duplex is required | Drop live; same tools as hold-to-talk. If kept: schema + claim check | **$6.00** (4 × $1.50) | **$6.00** if dropped. Heavy 100 sessions: **$150** (#2195) |
| Survey offline | `planOfflineTurn` + Prompt API / Nano | **already rules / on-device** | Keep | $0 | $0 |
| Survey `walk_summary` tool | ordinary code | **already rules** | Keep | $0 | $0 |
| Walkthru STT OpenAI | `gpt-transcribe` $0.0045/min | **small local STT** | whisper.cpp already wired; Deepgram fallback for long files | **$1.08** (240 min) | **$1.08**. Heavy 1000 jobs: **~$68** (#843) |
| Walkthru STT Deepgram / AssemblyAI | nova-3 / universal-2 | **small local STT** (cloud only if >25 MB / long) | same | in fallback chain | same as OpenAI if those engines run |
| Walkthru STT whisper.cpp | local | **already local** | Keep; pass hints (#857) | $0 | $0 |
| Walkthru `cleanTranscriptText` | find/replace | **already rules** | Keep; stop deleting “like” (#796) | $0 | $0 |
| Walkthru Summary | Gemini 2.5 flash / OpenAI json_schema / Ollama / fallback | **rules today** for IDs, rooms, owners, dues (probe 13: rules 100%, fallback 2/9 IDs) | `buildFallbackMeetingIntelligence` + node list; 1–3B only for prose | ~$0.01 | **~$0.01** |
| Walkthru TTS | job row, no speaker UI | **none** | Don’t add a cloud voice | $0 | $0 |

**Truly frontier:** Survey Live duplex (optional product). Nothing else on this list needs gpt-4.1-class reasoning if grammar + local Whisper + OCR ship.

**Typical OpenAI user / month:** ~$7.90 now → **~$0.40 leftover notes** if Live is dropped and the rest go local/rules. **Save ~$7.50.**

**Typical Groq user / month:** Talk/Look/STT already $0; Live still **$6**. Save **$6** by dropping Live.

**Heavy OpenAI (watch-list extremes):** 100 Live = **$150**; 1000 Walkthru STT = **~$68**. Those two dominate. Grammar on Talk is quality, not the bill.
