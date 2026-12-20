// Live talk for the Survey agent (KAL-527, Nightly flag survey-agent-live):
// the person talks with OpenAI's realtime voice model straight from the app
// over WebRTC. The survey-agent function checks who is asking, holds the
// most a session could cost on the shared AI credit, and hands the app a
// short-lived key for one session; the app runs the same Survey tools on the
// open document and reports the session's token use when it ends, which
// settles the hold. Shared by the edge function and the app.
import { surveyAgentSystemMessages } from './surveyAgentSpec.js';

export const SURVEY_AGENT_LIVE_LIMITS = Object.freeze({
  // A walk is talked in bursts; a session closes itself after this long and
  // the person starts another. OpenAI's own limit is 60 minutes.
  maxSeconds: 15 * 60,
  // The key only has to last until the app connects.
  keySeconds: 120,
  maxOutputTokens: 1024,
});

// Owner 2026-12-01: the apps' AI runs on the monthly OpenAI API credits.
// gpt-realtime-2.1-mini is the cheap realtime model with tool use. USD per
// million tokens (OpenAI pricing page, 2026-12-01).
export const SURVEY_AGENT_LIVE_DEFAULT = Object.freeze({
  model: 'gpt-realtime-2.1-mini',
  voice: 'marin',
  // gpt-4o-mini-transcribe, used before, shuts down Feb 26, 2027.
  transcribeModel: 'gpt-transcribe',
  prices: Object.freeze({
    audioIn: 10, audioOut: 20, audioCached: 0.3,
    textIn: 0.6, textOut: 2.4, textCached: 0.06,
    // The transcript shown in the chat: gpt-4o-mini-transcribe's token
    // rates, kept until OpenAI lists token rates for gpt-transcribe (it
    // lists $0.0045 a minute).
    transcribeIn: 1.25, transcribeOut: 5,
  }),
});

// The full model, for a SURVEY_AGENT_LIVE_MODEL override. Any other model
// is priced as this one, the dearer, so the cap never under-counts.
const FULL_PRICES = Object.freeze({
  audioIn: 32, audioOut: 64, audioCached: 0.4,
  textIn: 4, textOut: 24, textCached: 0.4,
  transcribeIn: 1.25, transcribeOut: 5,
});
const MINI = /^gpt-realtime(-[0-9.]+)?-mini(-|$)/;

/** USD per million tokens for a realtime model. */
export function livePricesFor(model) {
  return MINI.test(String(model || '')) ? SURVEY_AGENT_LIVE_DEFAULT.prices : FULL_PRICES;
}

// The most one session can cost, held on the credit before it starts. A
// full 15 minutes of talk re-reads the conversation on each reply (mostly
// cached) and speaks perhaps a third of the time; $1.50 covers that with
// room. Settled down to the real use when the session ends.
export const SURVEY_AGENT_LIVE_HOLD_MICROS = 1_500_000;

/** The hold for a model: the mini's, scaled up for a dearer model. */
export function liveHoldMicros(model) {
  return livePricesFor(model) === SURVEY_AGENT_LIVE_DEFAULT.prices ? SURVEY_AGENT_LIVE_HOLD_MICROS : SURVEY_AGENT_LIVE_HOLD_MICROS * 4;
}

const LIVE_NOTE = `This is a live voice conversation. Speak briefly and naturally: one short sentence, no lists, no markdown. Call the tools at once, with nothing said first: never announce what you are about to do ("got it", "let me think", "let me record that"). Then say what you did in a few words, for example "Door 117: cables yes, reader no." If you are not sure which item the person means, ask one short question. The person may talk over you; stop and listen.`;

/**
 * The session's instructions: the agent's own prompt plus the live note.
 * @param {string} [lang]
 * @param {{ noteStyle?: string | null }} [options]
 */
export function surveyAgentLiveInstructions(lang, { noteStyle = null } = {}) {
  return [...surveyAgentSystemMessages(lang, { noteStyle }).map((m) => m.content), LIVE_NOTE].join('\n\n');
}

/**
 * Chat-style tools ({ type, function: {...} }) in the realtime shape.
 * @param {any[]} [chatTools]
 */
export function surveyAgentLiveTools(chatTools = []) {
  return chatTools
    .filter((t) => t?.type === 'function' && t.function?.name)
    .map(({ function: f }) => ({ type: 'function', name: f.name, description: f.description || '', parameters: f.parameters || { type: 'object', properties: {} } }));
}

const LANG_CODES = { en: 'en', es: 'es' };

/**
 * The body of POST /v1/realtime/client_secrets for one live session.
 * @param {{ lang?: string, noteStyle?: string | null, tools?: any[], model?: string, voice?: string, transcribeModel?: string }} [options]
 */
export function surveyAgentLiveSessionBody({ lang = 'en', noteStyle = null, tools = [], model, voice, transcribeModel } = {}) {
  const language = LANG_CODES[lang] || 'en';
  return {
    expires_after: { anchor: 'created_at', seconds: SURVEY_AGENT_LIVE_LIMITS.keySeconds },
    session: {
      type: 'realtime',
      model: model || SURVEY_AGENT_LIVE_DEFAULT.model,
      instructions: surveyAgentLiveInstructions(lang, { noteStyle }),
      output_modalities: ['audio'],
      max_output_tokens: SURVEY_AGENT_LIVE_LIMITS.maxOutputTokens,
      tools: surveyAgentLiveTools(tools),
      tool_choice: 'auto',
      audio: {
        input: {
          // Owner 2026-11-24: one thought must never split into two turns.
          // Semantic turn-taking waits for the person to finish the thought.
          // Timed on the live service 2026-12-01: 'low' and 'medium' waited
          // about 7 s after a finished sentence before answering, 'high'
          // about 2 s. If the person goes on talking, the reply stops and the
          // model hears the rest (interrupt_response), so a pause costs no
          // words.
          turn_detection: { type: 'semantic_vad', eagerness: 'high', create_response: true, interrupt_response: true },
          transcription: { model: transcribeModel || SURVEY_AGENT_LIVE_DEFAULT.transcribeModel, language },
          noise_reduction: { type: 'far_field' },
        },
        output: { voice: voice || SURVEY_AGENT_LIVE_DEFAULT.voice },
      },
    },
  };
}

const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/**
 * Adds one response.done usage (or one transcription usage, kind
 * 'transcribe') to a running total the app keeps for the session.
 */
export function addLiveUsage(total = {}, usage = {}, kind = 'response') {
  const next = { ...emptyLiveUsage(), ...total };
  if (!usage || typeof usage !== 'object') return next;
  if (kind === 'transcribe') {
    next.transcribeIn += n(usage.input_tokens);
    next.transcribeOut += n(usage.output_tokens);
    return next;
  }
  const inDetails = usage.input_token_details || {};
  const cachedDetails = inDetails.cached_tokens_details || {};
  const outDetails = usage.output_token_details || {};
  next.audioIn += n(inDetails.audio_tokens);
  next.textIn += n(inDetails.text_tokens);
  next.audioCached += n(cachedDetails.audio_tokens);
  next.textCached += n(cachedDetails.text_tokens);
  // Only a total for the cached part: count it as text (the cheaper rate is
  // close for both).
  if (!cachedDetails.audio_tokens && !cachedDetails.text_tokens) next.textCached += n(inDetails.cached_tokens);
  next.audioOut += n(outDetails.audio_tokens);
  next.textOut += n(outDetails.text_tokens);
  // A usage with totals only: count it all at the dearer audio rates.
  if (!usage.input_token_details && !usage.output_token_details) {
    next.audioIn += n(usage.input_tokens);
    next.audioOut += n(usage.output_tokens);
  }
  next.responses += 1;
  return next;
}

export function emptyLiveUsage() {
  return { audioIn: 0, audioCached: 0, textIn: 0, textCached: 0, audioOut: 0, textOut: 0, transcribeIn: 0, transcribeOut: 0, responses: 0 };
}

/**
 * What a session's use cost, in micro-dollars. Cached tokens are part of the
 * input counts, so they are charged at the cached rate instead.
 * @param {Record<string, number>} [usage]
 * @param {Record<string, number>} [prices]
 */
export function surveyAgentLiveCostMicros(usage = {}, prices = SURVEY_AGENT_LIVE_DEFAULT.prices) {
  const u = { ...emptyLiveUsage(), ...usage };
  const audioFresh = Math.max(0, n(u.audioIn) - n(u.audioCached));
  const textFresh = Math.max(0, n(u.textIn) - n(u.textCached));
  return Math.ceil(
    audioFresh * n(prices.audioIn) + n(u.audioCached) * n(prices.audioCached)
    + textFresh * n(prices.textIn) + n(u.textCached) * n(prices.textCached)
    + n(u.audioOut) * n(prices.audioOut) + n(u.textOut) * n(prices.textOut)
    + n(u.transcribeIn) * n(prices.transcribeIn) + n(u.transcribeOut) * n(prices.transcribeOut),
  );
}

/** A usage report from the app, cleaned: only known counts, whole numbers. */
export function cleanLiveUsage(raw) {
  const out = emptyLiveUsage();
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(out)) out[key] = Math.min(50_000_000, Math.floor(n(raw[key])));
  return out;
}
