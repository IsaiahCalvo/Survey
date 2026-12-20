// OpenAI shuts down the models the Survey agent used by default: the server
// voice (gpt-4o-mini-tts) on Jan 6, 2027, the chat and photo model
// (gpt-4.1-mini) on Jan 14, and the transcribe models on Feb 26. Every default
// moves to OpenAI's named replacement, a setting that still names a retired
// model is moved too, and the voice speaks over the Realtime API because
// /v1/audio/speech does not take the replacement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentOpenAiModel, OPENAI_CHAT_MODEL, OPENAI_TRANSCRIBE_MODEL, OPENAI_VOICE_MODEL } from '../supabase/functions/_shared/openAiModels.js';
import { REALTIME_SPEECH_SAMPLE_RATE, saidTheLine, speakWithRealtime, wavFromPcm16 } from '../supabase/functions/_shared/realtimeSpeech.js';
import { SURVEY_AGENT_LIVE_DEFAULT, surveyAgentLiveSessionBody } from '../supabase/functions/_shared/surveyAgentLive.js';

const RETIRED = /gpt-4o-mini-tts|gpt-4\.1-mini|gpt-4o-mini-transcribe|'gpt-4o'|'gpt-4o-mini'|'tts-1'/;

test('retired chat, voice, transcribe and realtime models move to the named replacements', () => {
  for (const m of ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-4o-mini-2024-07-18', 'GPT-4.1-mini-2025-04-14']) {
    assert.equal(currentOpenAiModel(m), 'gpt-6-luna', m);
  }
  for (const m of ['gpt-6-luna', 'gpt-5.4-mini', 'llama-3.3-70b-versatile']) assert.equal(currentOpenAiModel(m), m);
  for (const m of ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1', 'gpt-4o-mini-transcribe-2025-12-15']) {
    assert.equal(currentOpenAiModel(m, 'transcribe'), 'gpt-transcribe', m);
  }
  assert.equal(currentOpenAiModel('gpt-live-transcribe', 'transcribe'), 'gpt-live-transcribe');
  for (const m of ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd', 'gpt-4o-mini-tts-2025-12-15']) {
    assert.equal(currentOpenAiModel(m, 'voice'), 'gpt-realtime-2.1-mini', m);
  }
  assert.equal(currentOpenAiModel('gpt-realtime-mini', 'realtime'), 'gpt-realtime-2.1-mini');
  assert.equal(currentOpenAiModel('gpt-realtime', 'realtime'), 'gpt-realtime-2.1');
  assert.equal(currentOpenAiModel('gpt-realtime-2.1-mini', 'realtime'), 'gpt-realtime-2.1-mini');
  assert.equal(currentOpenAiModel(''), '');
  assert.equal(OPENAI_CHAT_MODEL, 'gpt-6-luna');
  assert.equal(OPENAI_TRANSCRIBE_MODEL, 'gpt-transcribe');
  assert.equal(OPENAI_VOICE_MODEL, 'gpt-realtime-2.1-mini');
});

test('the agent function names no retired model as a default and no longer calls /v1/audio/speech on OpenAI', () => {
  const src = readFileSync(new URL('../supabase/functions/survey-agent/index.ts', import.meta.url), 'utf8');
  const code = src.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, RETIRED);
  assert.doesNotMatch(code, /api\.openai\.com\/v1\/audio\/speech/);
  assert.match(code, /model: OPENAI_CHAT_MODEL, priceIn: 0\.1, priceOut: 0\.5/);
  // The photo answer reasons as little as a turn does.
  assert.match(code, /\.\.\.reasoningFor\(v\.model\)/);
});

test('live talk writes the words down with gpt-transcribe', () => {
  assert.equal(SURVEY_AGENT_LIVE_DEFAULT.transcribeModel, 'gpt-transcribe');
  assert.equal(surveyAgentLiveSessionBody().session.audio.input.transcription.model, 'gpt-transcribe');
});

// A stand-in for OpenAI's Realtime socket: records what is sent and plays
// back the server events a test gives it.
function fakeSocket(script) {
  const made = [];
  class FakeSocket {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.sent = [];
      this.closed = false;
      made.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(data) {
      const event = JSON.parse(data);
      this.sent.push(event);
      if (event.type === 'response.create') {
        for (const e of script) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(e) }));
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      queueMicrotask(() => this.onclose?.());
    }
  }
  return { FakeSocket, made };
}

const pcmChunk = (samples) => Buffer.from(new Int16Array(samples).buffer).toString('base64');

test('the voice reads one line in one realtime session and comes back as WAV with its use', async () => {
  const usage = { output_token_details: { audio_tokens: 120, text_tokens: 10 }, input_token_details: { text_tokens: 80 } };
  const { FakeSocket, made } = fakeSocket([
    { type: 'session.updated' },
    { type: 'response.output_audio.delta', delta: pcmChunk([1, 2, 3]) },
    { type: 'response.output_audio.delta', delta: pcmChunk([4, 5]) },
    { type: 'response.output_audio_transcript.done', transcript: 'Door 117: cables yes, reader no.' },
    { type: 'response.done', response: { status: 'completed', usage } },
  ]);
  const out = await speakWithRealtime({ key: 'sk-test_key', text: 'Door 117: cables yes, reader no.', voice: 'marin', style: 'Speak like a coworker.', WebSocketImpl: FakeSocket });
  const ws = made[0];
  assert.equal(ws.url, 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini');
  assert.deepEqual(ws.protocols, ['realtime', 'openai-insecure-api-key.sk-test_key']);
  const [update, create] = ws.sent;
  assert.equal(update.type, 'session.update');
  assert.equal(update.session.type, 'realtime');
  assert.deepEqual(update.session.output_modalities, ['audio']);
  assert.equal(update.session.audio.output.voice, 'marin');
  assert.deepEqual(update.session.audio.output.format, { type: 'audio/pcm', rate: 24000 });
  assert.equal(update.session.audio.input.turn_detection, null);
  assert.match(update.session.instructions, /exactly as written/);
  assert.match(update.session.instructions, /Speak like a coworker\./);
  assert.equal(create.type, 'response.create');
  assert.equal(create.response.conversation, 'none');
  assert.deepEqual(create.response.input, [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Door 117: cables yes, reader no.' }] }]);
  assert.deepEqual([...new Int16Array(out.pcm.buffer, out.pcm.byteOffset, out.pcm.length / 2)], [1, 2, 3, 4, 5]);
  assert.equal(out.transcript, 'Door 117: cables yes, reader no.');
  assert.deepEqual(out.usage, usage);
  assert.equal(ws.closed, true);
});

test('a refused, empty, closed or slow voice reply fails with a code the function maps', async () => {
  const fail = async (script, opts = {}) => {
    const { FakeSocket } = fakeSocket(script);
    return speakWithRealtime({ key: 'k', text: 'Hi', WebSocketImpl: FakeSocket, ...opts }).then(() => null, (err) => err);
  };
  assert.equal((await fail([{ type: 'error', error: { code: 'rate_limit_exceeded', message: 'slow down' } }])).code, 'rate_limit_exceeded');
  const failed = await fail([{ type: 'response.done', response: { status: 'failed', usage: { output_tokens: 3 } } }]);
  assert.equal(failed.code, 'failed');
  assert.deepEqual(failed.usage, { output_tokens: 3 });
  assert.equal((await fail([{ type: 'response.done', response: { status: 'completed' } }])).code, 'empty');
  assert.equal((await fail([], { timeoutMs: 20 })).code, 'timeout');
});

test('the WAV header says 16-bit mono at 24 kHz and the right length', () => {
  const pcm = new Uint8Array([1, 0, 2, 0]);
  const wav = wavFromPcm16(pcm);
  const view = new DataView(wav.buffer);
  assert.equal(Buffer.from(wav.subarray(0, 4)).toString(), 'RIFF');
  assert.equal(Buffer.from(wav.subarray(8, 12)).toString(), 'WAVE');
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), REALTIME_SPEECH_SAMPLE_RATE);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 4);
  assert.equal(wav.length, 48);
});

test('the line check catches a voice that answered instead of reading', () => {
  assert.equal(saidTheLine('Door 117: cables yes, reader no.', 'Door 117, cables yes, reader no.'), true);
  assert.equal(saidTheLine('Puerta 117: cables sí.', 'Puerta ciento diecisiete: cables sí.'), true);
  assert.equal(saidTheLine('Door 117: cables yes, reader no.', 'Sure! I can help you with door 117. What would you like to know about the cables and the reader?'), false);
});
