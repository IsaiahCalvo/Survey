# Watch 4 probe (b) — OpenAI call sites

2026-12-07T15:21:13.955Z. Spend **$0**. Product code only (Survey edge + Walkthru web).

| Replaceability | Sites |
| --- | ---: |
| deterministic now | 6 |
| small local model | 2 |
| frontier | 2 |

| App | file:line | Model | Purpose | Replace |
| --- | --- | --- | --- | --- |
| Survey | `supabase/functions/survey-agent/index.ts:679` | gpt-4.1-mini (SURVEY_AGENT_MODEL) | Talk turn: tools + item answers on the open drawing | **deterministic now** |
| Survey | `supabase/functions/survey-agent/index.ts:804` | gpt-4.1-mini (SURVEY_AGENT_VISION_MODEL, same default) | Look: photo of a sheet → text | **deterministic now** |
| Survey | `supabase/functions/survey-agent/index.ts:548` | gpt-4o-mini-transcribe (SURVEY_AGENT_STT_MODEL) | PTT / hands-free clip → words | **small local model** |
| Survey | `supabase/functions/survey-agent/index.ts:491` | gpt-4o-mini-tts voice marin (SURVEY_AGENT_TTS_MODEL) | Speak: read the reply aloud | **deterministic now** |
| Survey | `supabase/functions/survey-agent/index.ts:602` | gpt-realtime-2.1-mini (SURVEY_AGENT_LIVE_MODEL) | Live duplex WebRTC session; $1.50 hold | **frontier** |
| Survey | `supabase/functions/_shared/surveyAgentLive.js:86` | gpt-4o-mini-transcribe (SURVEY_AGENT_LIVE_TRANSCRIBE_MODEL) | Chat transcript of the Live session | **frontier** |
| Walkthru | `apps/web/src/lib/openai-transcription-provider.ts:113` | gpt-transcribe (WALKTHROUGH_OPENAI_TRANSCRIBE_MODEL) | Walk Transcribe: recording → words | **small local model** |
| Walkthru | `apps/web/src/lib/openai-transcription-provider.ts:131` | gpt-4o-transcribe-diarize (WALKTHROUGH_OPENAI_TIMING_MODEL, off unless "on") | Line times + speakers; ~$0.02/min extra | **deterministic now** |
| Walkthru | `apps/web/src/lib/meeting-intelligence-server.ts:233` | gpt-6-luna (WALKTHROUGH_OPENAI_NOTES_MODEL; fallback gpt-4.1-mini) | Summary notes JSON from transcript | **deterministic now** |
| Walkthru | `apps/web/src/app/actions/tts-actions.ts:80` | tts-1 appears in tests only | Queue a TTS job; no product worker POSTs api.openai.com | **deterministic now** |

Frontier is only Live. Everything else is local STT or rules. Comment on #2195 / Walkthu #843.