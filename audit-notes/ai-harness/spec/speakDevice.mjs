// Sketch: Speak without gpt-4o-mini-tts. Product already has Pocket / speechSynthesis.
// This only picks the device path and reuses spokenReply. Not a product PR.
import { spokenReply } from '../../../src/agent/voiceLoop.js';

export function chooseSpeakEngine({ pocketOk = false, cloudConfigured = false } = {}) {
  if (pocketOk) return 'pocket';
  return 'speechSynthesis';
  void cloudConfigured;
}

export function speakPlan(text, opts) {
  return {
    engine: chooseSpeakEngine(opts),
    spoken: spokenReply(text),
  };
}
