# Watch 2 — local/cheap model swap

Spend **$0**. No Ollama in this VM (no 7–8B run). whisper.cpp tiny/base/small exist; synth p01–p48 wavs transcribe as `[MUSIC]` / alarms, so they are not a quality test. Prototype uses **saved gold + typical-heard fixtures** through grammar-v2, and the existing rule Walkthru summary.

## Prototype quality vs cost (Survey Talk, 48 lines)

| path | handled | leftover OpenAI turns | cost |
| --- | --- | --- | --- |
| Gold transcript + grammar-v2 | **40/48** | 8 | **$0** (leftovers would be $0.0136 if sent to gpt-4.1-mini) |
| Typical-heard STT + grammar-v2 | **40/48** | 8 | **$0** (leftovers $0.0136) |
| Same tool+item gold vs heard | **48/48** | — | — |
| Cloud OpenAI STT + every turn | 48/48 if the model is perfect | 48 | ~$0.08/walk of 40 clips + STT |

A 7–8B instruct model is **not required** for the 40 gold lines. It would only cover the leftover 8 (described items, Walkthru-style notes, D-129). Pin those with `tool_choice` + JSON args, T=0, or leave them as “ask”.

Walkthru Summary swap: rule-based path already matches the `MeetingIntelligence` keys, keeps `Rev. A` / `Door 4.2`, and finds `should/replace` anywhere. gpt-6-luna is **$0.0007/walk**. Enum `sections[].kind` if a 7B stays.

## Contracts

| Site | In | Out / schema | Today | Local/cheap? |
| --- | --- | --- | --- | --- |
| Survey transcribe | audio (wav/webm), seconds | { text } / plain string; no timestamps required | Groq whisper-large-v3-turbo or OpenAI gpt-4o-mini-transcribe | YES — whisper.cpp small. Synth fixtures are junk; real EdAcc tag acc 12/24 small vs 11/24 base. ($0 local vs $0.00072/min Groq vs $0.003/min OpenAI) |
| Survey turn (Talk) | messages + buildSurveyAgentTools JSON | tool_calls[{name, arguments}] / OpenAI tools; additionalProperties false; set_answers.item_id NOT required | gpt-4.1-mini T=0.2 tool_choice auto, or Groq gpt-oss-120b $0 | YES for 40/48 via grammar-v2 (no model). 7–8B only if tool_choice pinned and T=0. No Ollama in this VM. ($0 grammar vs $0.0017/OpenAI turn on leftovers) |
| Survey markup (mark_on_plan) | same Talk tools with annotations:true | open_markup_tools then mark_on_plan{shape, item_id|plan_match_id|on_screen, color} / shape enum circle|box|cloud; exactly one target | same Talk model | YES — regex on circle/cloud/box + item snap. 7B not needed. ($0) |
| Survey speak | ≤600 chars | audio bytes / none | gpt-4o-mini-tts marin or Groq Orpheus | YES — Pocket ONNX / speechSynthesis already in the app ($0 device vs ~$0.0015/80 chars OpenAI) |
| Survey look | image jpeg/png/webp | text caption / none | Llama 4 Scout (Groq) or gpt-4.1-mini | PARTIAL — Tesseract/OCR for tags; 7B caption optional ($0 OCR) |
| Survey live | WebRTC audio | realtime tokens + tool calls / same tools + live note | gpt-realtime-2.1-mini, hold $1.50 / 15 min | NO — no local realtime duplex in-repo. Clip Talk + grammar instead. (~$0.10/min; 100 sessions = $150 (#2195)) |
| Walkthru transcribe | recording bytes + estimatedSeconds | { text, cues? } / text required; line times optional | gpt-transcribe → Deepgram nova-3 → AssemblyAI universal-2 | YES words — whisper.cpp. NO even-spread times (#793). ($0 local vs $0.0045/min; 1000×15 min = $68 (#843)) |
| Walkthru summary | transcript string (untrusted JSON wrapper) | MeetingIntelligence JSON / json_schema walkthrough_meeting_intelligence; sections[].kind is a FREE STRING | Gemini 2.5 flash or gpt-6-luna T~0.1 | YES — rule summary already scored on 3 walks. 7B only if kind is an enum. ($0 rules vs $0.0007/walk OpenAI) |
| Walkthru polish | transcript text | cleaned text / none | regex (not a model) | already local. Still eats like/kind of (#796). ($0) |

## What to swap first

1. Survey Talk → grammar-v2 (40/48, $0). #2157.
2. Walkthru Summary → rule JSON ($0). #795 / #794.
3. Walkthru STT → whisper.cpp for words; never invent line times. #793 / #843.
4. Survey live → do not swap to a 7B; it has no duplex. Clip Talk instead. #2195.

Still unhandled on gold:
- p27 (model)
- p40 (set_answers)
- p41 (model)
- p42 (model)
- p43 (model)
- p44 (model)
- p45 (model)
- p46 (model)
