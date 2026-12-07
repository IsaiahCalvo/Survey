// Sketch: deterministic Walkthru Summary fallback (watch 4 c + h). Not product code.
// Copies first sentences; action titles only when the sentence starts with a trigger.
// Never invents owner/due. Does not run a model.

const TRIGGERS = [
  'follow up',
  'send',
  'schedule',
  'replace',
  'repair',
  'check',
  'confirm',
  'call',
  'email',
  'order',
  'fix',
];

export function splitSentences(text) {
  const trimmed = String(text || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return [];
  return trimmed.replace(/([.!?]) /g, '$1\n').split('\n').map((s) => s.trim()).filter(Boolean);
}

export function extractActionItemTitles(text) {
  const seen = new Set();
  const titles = [];
  for (const sentence of splitSentences(text)) {
    const trimmed = sentence.replace(/[.!?]+$/g, '').trim();
    const lower = trimmed.toLowerCase();
    if (!TRIGGERS.some((t) => lower.startsWith(t))) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    titles.push(trimmed);
  }
  return titles;
}

/**
 * @param {string} transcript
 * @returns {{ summary: string, talkingPoints: string[], actionItems: { owner: null, title: string, due: null, evidenceQuote: string }[], nextSteps: string[] }}
 */
export function buildFallbackMeetingIntelligence(transcript) {
  const sentences = splitSentences(transcript);
  const titles = extractActionItemTitles(transcript);
  const actionItems = titles.map((title) => ({
    owner: null,
    title,
    due: null,
    evidenceQuote: title,
  }));
  return {
    summary: sentences.slice(0, 2).join(' ') || 'No summary generated.',
    talkingPoints: sentences.slice(0, 8),
    actionItems,
    nextSteps: titles.slice(0, 5),
  };
}
