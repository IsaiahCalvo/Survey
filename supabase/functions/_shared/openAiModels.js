// OpenAI models the Survey agent may be pointed at, and what replaces the ones
// OpenAI shuts down (OpenAI's deprecations page, read 2026-12-20). A setting
// typed by hand in the dashboard (SURVEY_AGENT_MODEL and the rest) can still
// name a retired model; it is moved to OpenAI's named replacement here, so the
// agent keeps working on the shutdown day without anyone touching a secret.
//
//   Jan 6, 2027:  gpt-4o-mini-tts, tts-1, tts-1-hd (voice). Replacement:
//                 gpt-realtime-2.1-mini, which /v1/audio/speech does not take,
//                 so the server voice now speaks over the Realtime API
//                 (realtimeSpeech.js).
//   Jan 14, 2027: gpt-4o, gpt-4o-mini, gpt-4.1, gpt-4.1-mini. Replacement:
//                 gpt-6-luna (it also reads photos).
//   Jan 20, 2027: gpt-realtime, gpt-realtime-mini and the 4o realtime
//                 models. Replacements: gpt-realtime-2.1, gpt-realtime-2.1-mini.
//   Feb 26, 2027: gpt-4o-mini-transcribe, gpt-4o-transcribe, whisper-1.
//                 Replacement: gpt-transcribe.

export const OPENAI_CHAT_MODEL = 'gpt-6-luna';
export const OPENAI_TRANSCRIBE_MODEL = 'gpt-transcribe';
export const OPENAI_VOICE_MODEL = 'gpt-realtime-2.1-mini';

const CHAT_RETIRED = /^(gpt-4o|gpt-4o-mini|gpt-4\.1|gpt-4\.1-mini)(-\d{4}-\d{2}-\d{2})?$/;
const TRANSCRIBE_RETIRED = /^(gpt-4o-mini-transcribe|gpt-4o-transcribe|whisper-1)(-\d{4}-\d{2}-\d{2})?$/;
const REALTIME_RETIRED = /^(gpt-realtime|gpt-realtime-mini|gpt-4o-realtime(-preview)?|gpt-4o-mini-realtime(-preview)?)(-\d{4}-\d{2}-\d{2})?$/;
const VOICE_RETIRED = /^(gpt-4o-mini-tts|tts-1|tts-1-hd)(-\d{4}-\d{2}-\d{2})?$/;

/**
 * The model to send to OpenAI for a named one: itself, or OpenAI's
 * replacement when the named one is retired.
 * @param {string} model
 * @param {'chat' | 'transcribe' | 'voice' | 'realtime'} kind
 */
export function currentOpenAiModel(model, kind = 'chat') {
  const name = String(model || '').trim();
  if (!name) return name;
  const id = name.toLowerCase();
  if (kind === 'transcribe') return TRANSCRIBE_RETIRED.test(id) ? OPENAI_TRANSCRIBE_MODEL : name;
  if (kind === 'realtime') {
    if (!REALTIME_RETIRED.test(id)) return name;
    return /mini/.test(id) ? 'gpt-realtime-2.1-mini' : 'gpt-realtime-2.1';
  }
  if (kind === 'voice') return VOICE_RETIRED.test(id) ? OPENAI_VOICE_MODEL : name;
  return CHAT_RETIRED.test(id) ? OPENAI_CHAT_MODEL : name;
}
