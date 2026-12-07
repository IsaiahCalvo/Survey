// Sketch: Walkthru TTS job should not POST api.openai.com.
// Product tts-actions.ts only enqueues. Not a product PR.

export function ttsWorkerPlan({ openaiKey, text }) {
  if (!String(text || '').trim()) return { action: 'skip', reason: 'empty' };
  return {
    action: 'device',
    engine: 'speechSynthesis',
    openai: false,
    hasKey: Boolean(openaiKey),
  };
}
