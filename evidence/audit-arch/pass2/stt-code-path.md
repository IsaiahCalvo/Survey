# STT code path (no paid call)

Recorded 2026-12-07 against the Survey tree on `audit/arch`.

## Hops

1. `src/components/SurveyAgentPanel.jsx` — `blobToBase64(file)` then `call({ action: 'transcribe', audio, mime })`.
2. `src/agent/surveyAgentClient.js`
   - `CALL_TIMEOUT_MS.transcribe = 30_000`
   - `supabase.functions.invoke('survey-agent', { body: payload, timeout })`
   - `withRetries` delays `[1000, 3000]` on `network`, `server_error`, `busy_try_again`, `model_unavailable`, `transcription_failed`
3. `supabase/functions/survey-agent/index.ts`
   - `MAX_AUDIO_BYTES = 4 * 1024 * 1024`
   - request size allows `MAX_AUDIO_BYTES * 1.4` for base64
   - `transcriber()` → OpenAI `gpt-4o-mini-transcribe` or Groq `whisper-large-v3-turbo`

## Measured

Local mock of hop 2 with 85,476-byte JSON (Playwright route, no edge function): 97, 83, 83, 81, 82 ms. p50 83 ms, p95 97 ms.

Worst-case client wait: 30s + 1s + 30s + 3s + 30s = **94,000 ms**.

## Why it is slow / expensive even before the model

- Audio is JSON base64 inside `functions.invoke`, not a multipart/binary upload.
- A 4 MB clip becomes ~5.6 MB of JSON.
- Two automatic retries can triple a hung 30 s timeout.
- Live talk is a second path (`src/agent/liveTalk.js`, WebRTC) and always bills a realtime model plus a transcribe (see #2122).
