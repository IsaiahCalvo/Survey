# Probe 15 — what user content the AI paths send, keep, and disclose

Spend **$0**. Read product code + privacy pages on `origin/main` / `origin/master` (SHAs `ae1e379ef` / `e2712a0f`).

## Map

| surface | leaves the device | provider | logged / kept by us | user is told |
| --- | --- | --- | --- | --- |
| Survey Talk text | prompt + survey items the tools need (names, tags, notes) | Groq `gpt-oss-120b` or OpenAI `gpt-4.1-mini` | `survey_agent_usage` tokens+cost; daily usage; **edit history 90 days** (privacy.html) | First-use consent in the panel (`AI_NOTICE_VERSION` 2026-11-24) + suite privacy |
| Survey Talk audio | clip bytes | Groq whisper-large-v3-turbo, else OpenAI `gpt-4o-mini-transcribe`. On phones, Apple/Google on-device STT may run first | Voice log (`survey_agent_voice_logs`) is **text + timings, audio keys stripped**. Privacy: 30 days, audio discarded | Same consent: “voice recordings… go to OpenAI or Groq” |
| Survey Look | **full JPEG/PNG/WebP** ≤1.5 MB + question ≤500 chars | Groq Llama 4 Scout or OpenAI | usage tokens+cost only. Photo is not stored in `survey_agent_voice_logs` (audio/base64 keys dropped). Edge `console.error` on failure is status/snippet, not the image | Consent lists “photos you add”. Does **not** say the whole picture is uploaded rather than OCR text |
| Survey live Talk | realtime audio in/out | OpenAI `gpt-realtime-2.1-mini` + `gpt-4o-mini-transcribe` | same usage tables | Same consent; live is not named separately |
| Survey Speak | ≤600 chars of reply text | OpenAI TTS or Groq Orpheus | usage | Consent says the models “answer you”; TTS provider is in privacy.html |
| Walkthru Transcribe | **whole recording** | OpenAI `gpt-transcribe` then Deepgram `nova-3` then AssemblyAI `universal-2` (local whisper.cpp if offline/auto) | transcript saved on the walk; billing events on success | Suite privacy.html and Walkthru `/privacy` name the four vendors. **No first-use consent screen.** Transcribe is a button |
| Walkthru Summary | **full transcript** (may include spoken names: Maria) wrapped as untrusted JSON | Gemini 2.5 flash or OpenAI `gpt-6-luna`, else Ollama, else heuristic | notes JSON saved on the walk | Same as Transcribe — policy only |
| Waiting jobs | IndexedDB 7 days | none until send | **skipped if `job.files.length`** (#2209) | not a privacy notice |

## Retention the user is told vs the providers

Suite `public/privacy.html` (last updated 3 Dec 2026): Groq/OpenAI “do not train”; **OpenAI may keep up to 30 days** for abuse. Survey voice logs 30 days (text). Edit history 90 days.

Walkthru `/privacy` names OpenAI, Gemini, Deepgram, AssemblyAI and says they do not train. It **does not** mention OpenAI’s 30-day abuse store, or that a spoken name in the recording is in the transcript sent to Gemini.

## Consent gap

Survey treats the assistant as extra permission (Apple 5.1.2(i) comment in `SurveyAgentPanel.jsx`). Walkthru Transcribe/Summary send audio and names on the same Kal Voe account **without** that gate. Sign-up agreed to privacy; that is not the same as “this recording is about to leave the phone.”

## What we do not send

Crash reports strip names/emails/file names. Voice log scrubber drops keys matching `audio|base64|token|secret`. Optional “Let Survey learn from my survey work” is off by default and is not the Talk/Look path.

## Issue

Walkthru cloud Transcribe/Summary: no first-use AI notice. Survey Look: consent does not say the **whole photo** is uploaded. File the Walkthru consent hole; Look photo-OCR is the Look ticket from probe 14.
