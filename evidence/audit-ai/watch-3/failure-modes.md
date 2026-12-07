# Failure modes (mocked, no live key)

Survey Talk + Walkthru Transcribe/Summary. Does the person see honest copy, and is their drawing/walk kept?

| id | case | copy | honest? | work kept? |
| --- | --- | --- | --- | --- |
| survey-no-key | no supabase / no key | "The Survey agent is not set up on the server yet." | yes | yes |
| survey-429-cap | HTTP 429 monthly_cap_reached | "You reached this month's Survey agent limit." | yes | yes |
| survey-429-busy | HTTP 429 busy_try_again | "The agent is busy. Try again in a moment." | yes | yes |
| survey-429-speech | HTTP 429 speech_limit_reached | "The Survey agent could not answer. Check your connection and try again." | NO | yes |
| survey-timeout-as-network | dropped fetch (what a client timeout looks like here) | "The Survey agent could not answer. Check your connection and try again." | yes | yes |
| survey-malformed-tool-json | model tool args are not JSON | "I need a valid item." | yes | yes |
| survey-fail-after-write | network after a tool already wrote | "The Survey agent could not answer. Check your connection and try again." | yes | yes |

### Survey error codes with no named line (person sees a connection problem)
- `speech_not_set_up` → The Survey agent could not answer. Check your connection and try again.
- `speech_unavailable` → The Survey agent could not answer. Check your connection and try again.
- `speech_limit_reached` → The Survey agent could not answer. Check your connection and try again.
- `transcription_not_set_up` → The Survey agent could not answer. Check your connection and try again.
- `transcription_failed` → The Survey agent could not answer. Check your connection and try again.
- `model_unavailable` → The Survey agent could not answer. Check your connection and try again.
- `photos_not_set_up` → The Survey agent could not answer. Check your connection and try again.
- `guest_not_allowed` → The Survey agent could not answer. Check your connection and try again.
- `too_large` → The Survey agent could not answer. Check your connection and try again.
- `bad_json` → The Survey agent could not answer. Check your connection and try again.
- `unsupported_audio` → The Survey agent could not answer. Check your connection and try again.
- `audio_too_large` → The Survey agent could not answer. Check your connection and try again.
- `settle_failed` → The Survey agent could not answer. Check your connection and try again.

### Walkthru
- No key: paid-ai-guard: “Cloud AI is currently disabled.” Local whisper.cpp still runs.
- 429: paid-ai-guard: “AI rate limit reached. Try again later.” Also “Too many AI jobs are already running.”
- Timeout: ai_jobs error_code provider_timeout → UI alert “The provider timed out. Retry in a moment.” Recording is kept; Transcribe stays enabled.
- Malformed JSON: Gemini/OpenAI bad JSON falls through the chain then buildFallbackMeetingIntelligence (first two sentences). Summary tab does not say the model failed — still #794.
- Generic fail: Stored provider payloads are replaced with “The job failed. Retry or contact support if it continues.” Audio and Nodes are untouched.

Timeout of a hanging Survey fetch is still #2151. Silent Walkthru Summary fallback is still #794.

Product tests `tests/surveyAgent.test.mjs` **38/38** (429 mapping, timeout option, failed request keeps history and hands back `err.changes`, bad tool JSON reported to the model). Marks stay on the drawing in every case; a mid-turn write stays and the error card offers Undo.
