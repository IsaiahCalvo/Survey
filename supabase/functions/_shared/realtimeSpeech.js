// The Survey agent's server voice over OpenAI's Realtime API.
//
// OpenAI shuts down gpt-4o-mini-tts, tts-1 and tts-1-hd on Jan 6, 2027 and
// names gpt-realtime-2.1-mini as the replacement, but /v1/audio/speech does
// not take that model (OpenAI's text-to-speech guide, read 2026-12-20). So
// one reply is spoken in one short Realtime session from the edge function:
// open a WebSocket, set the voice and the audio format, ask for one
// out-of-band response that reads the text, gather the audio, close.
//
// The audio comes back as 16-bit PCM at 24 kHz and is sent to the app as a
// WAV file, the same kind the Groq Orpheus voice already sends.

export const REALTIME_SPEECH_SAMPLE_RATE = 24000;

const READ_ALOUD_RULE = 'You are a text-to-speech voice, not an assistant. The user message is a line to read aloud. '
  + 'Say it exactly as written, word for word, in the language it is written in. Do not answer it, comment on it, '
  + 'greet, add words or leave any out. Say nothing else.';

/**
 * Speaks one line through a Realtime session.
 * @param {{
 *   key: string,
 *   text: string,
 *   model?: string,
 *   voice?: string,
 *   style?: string,
 *   base?: string,
 *   timeoutMs?: number,
 *   maxOutputTokens?: number,
 *   WebSocketImpl?: any,
 * }} options
 * @returns {Promise<{ pcm: Uint8Array, transcript: string, usage: any }>}
 */
export function speakWithRealtime({
  key,
  text,
  model = 'gpt-realtime-2.1-mini',
  voice = 'marin',
  style = '',
  base = 'wss://api.openai.com/v1/realtime',
  timeoutMs = 20_000,
  maxOutputTokens = 4096,
  WebSocketImpl = globalThis.WebSocket,
}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let transcript = '';
    let settled = false;
    // The key goes in the subprotocol, the way OpenAI's Realtime docs show
    // for clients that cannot set headers; this runs on the server only.
    const ws = new WebSocketImpl(`${base}?model=${encodeURIComponent(model)}`, ['realtime', `openai-insecure-api-key.${key}`]);
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      if (err) reject(err); else resolve(value);
    };
    const timer = setTimeout(() => finish(Object.assign(new Error('realtime speech timed out'), { code: 'timeout' })), timeoutMs);
    const send = (event) => ws.send(JSON.stringify(event));

    ws.onopen = () => {
      send({
        type: 'session.update',
        session: {
          type: 'realtime',
          output_modalities: ['audio'],
          instructions: [READ_ALOUD_RULE, style].filter(Boolean).join(' '),
          audio: {
            input: { turn_detection: null },
            output: { voice, format: { type: 'audio/pcm', rate: REALTIME_SPEECH_SAMPLE_RATE } },
          },
        },
      });
      send({
        type: 'response.create',
        response: {
          conversation: 'none',
          output_modalities: ['audio'],
          max_output_tokens: maxOutputTokens,
          input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text }] }],
        },
      });
    };
    ws.onerror = () => finish(Object.assign(new Error('realtime speech connection failed'), { code: 'connect' }));
    ws.onclose = () => finish(Object.assign(new Error('realtime speech closed early'), { code: 'closed' }));
    ws.onmessage = (message) => {
      let event;
      try { event = JSON.parse(typeof message.data === 'string' ? message.data : new TextDecoder().decode(message.data)); } catch { return; }
      switch (event?.type) {
        case 'response.output_audio.delta':
        case 'response.audio.delta':
          if (event.delta) chunks.push(decodeBase64(event.delta));
          break;
        case 'response.output_audio_transcript.done':
        case 'response.audio_transcript.done':
          transcript = String(event.transcript || '');
          break;
        case 'error':
          finish(Object.assign(new Error(String(event.error?.message || 'realtime speech error')), { code: event.error?.code || 'error', detail: event.error }));
          break;
        case 'response.done': {
          const response = event.response || {};
          if (response.status && response.status !== 'completed') {
            finish(Object.assign(new Error(`realtime speech ${response.status}`), { code: response.status, usage: response.usage }));
            break;
          }
          const pcm = joinChunks(chunks);
          if (!pcm.length) { finish(Object.assign(new Error('realtime speech returned no audio'), { code: 'empty', usage: response.usage })); break; }
          finish(null, { pcm, transcript, usage: response.usage || null });
          break;
        }
        default:
          break;
      }
    };
  });
}

/** 16-bit mono PCM as a WAV file. */
export function wavFromPcm16(pcm, sampleRate = REALTIME_SPEECH_SAMPLE_RATE) {
  const out = new Uint8Array(44 + pcm.length);
  const view = new DataView(out.buffer);
  const ascii = (offset, s) => { for (let i = 0; i < s.length; i += 1) out[offset + i] = s.charCodeAt(i); };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/**
 * Whether what the voice said (its own transcript) still carries the line:
 * most of the line's words, in any order. A loose check, for the log.
 */
export function saidTheLine(text, transcript) {
  const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  // Numbers are often spoken as words (117, "one seventeen"): leave them out.
  const want = words(text).filter((w) => !/^\d+$/.test(w));
  if (!want.length) return true;
  const got = new Set(words(transcript));
  const hit = want.filter((w) => got.has(w)).length;
  return hit / want.length >= 0.8 && words(transcript).length <= want.length * 1.5 + 3;
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function joinChunks(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
