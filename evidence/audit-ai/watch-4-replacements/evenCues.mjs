// Sketch: Walkthru line times without gpt-4o-transcribe-diarize.
// Same split as product buildEvenTranscriptCues (no lookbehind). Not a product PR.

const ABBREV = ['Rev', 'No', 'Mr', 'Mrs', 'Ms', 'Dr', 'vs', 'Fig'];

export function splitSentences(text) {
  let trimmed = String(text || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return [];
  for (const a of ABBREV) {
    const re = new RegExp(`\\b${a}\\. (?=[A-Za-z0-9])`, 'g');
    trimmed = trimmed.replace(re, `${a}.\u0000`);
  }
  return trimmed
    .replace(/([.!?]) /g, '$1\n')
    .replace(/\u0000/g, ' ')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function evenCues(text, durationMs) {
  const sentences = splitSentences(text);
  if (!sentences.length) return [];
  const ms = Math.max(1000, Number(durationMs) || sentences.length * 3000);
  const weight = sentences.map((s) => Math.max(1, s.split(/\s+/).filter(Boolean).length));
  const total = weight.reduce((a, b) => a + b, 0);
  let cursor = 0;
  return sentences.map((sentence, i) => {
    const last = i === sentences.length - 1;
    const slice = last ? ms - cursor : Math.max(600, Math.round((weight[i] / total) * ms));
    const startMs = cursor;
    const endMs = last ? ms : Math.min(ms, startMs + slice);
    cursor = endMs;
    return { startMs, endMs: Math.max(startMs + 250, endMs), text: sentence };
  });
}
