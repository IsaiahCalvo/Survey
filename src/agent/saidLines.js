// #2302: typed turns answered checklist lines the person never spoke about
// ("D-1-17 has no power at the door" set Cables Pulled, Frame and Door to Y).
// Wrong field data is worse than none, so a plain rule, not the model's
// choice: an answer is written only to a line whose own words the person
// (or the question they are answering) used. Words every line or the item
// shares ("door" on a Door's lines) don't count: they don't say which line.

import { moduleKind } from '../../supabase/functions/_shared/surveyAgentMeaning.js';

const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'at', 'to', 'in', 'on', 'for', 'with', 'by', 'from', 'is', 'are', 'was', 'were',
  'be', 'it', 'its', 'this', 'that', 'has', 'have', 'had', 'no', 'not', 'yes', 'y', 'n', 'na', 'ok', 'okay',
]);

/** A word cut to a rough root, so "pulled", "pulls" and "pull" match. */
export function rootOf(word) {
  let w = String(word || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith('er')) w = w.slice(0, -2);
  // "cable" and "cabl(es)", "prep" and "prepp(ed)" meet on one root.
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1);
  return w;
}

const rootsOf = (text) => String(text || '').split(/[^A-Za-z0-9]+/).filter(Boolean)
  .map(rootOf).filter((w) => w && !STOP.has(w));

/**
 * Whether the person spoke about this line. `shared`: words of the item,
 * its category and its answers, which name no line.
 */
export function lineWasSaid(lineText, heard, { shared = [] } = {}) {
  const said = new Set(rootsOf(heard));
  const skip = new Set(shared.flatMap((t) => rootsOf(t)));
  const own = rootsOf(lineText).filter((w) => !skip.has(w));
  return own.some((w) => said.has(w));
}

const ALL_SAID = /\b(all|every|everything|fully|complete|completed|done|finished|whole|entire)\b/i;
// Words that cover every line of a module of that kind, as the module rules
// tell the model (surveyAgentMeaning.js): "D-117 installed" is every
// installation line; "it works" or "no power" is every commissioning line.
const KIND_ALL_SAID = {
  installation: /\b(install|installed|installs|mounted|prepped|all in|it'?s in|is in)\b/i,
  commissioning: /\b(works?|working|tested|passed|good|online|programmed|checks out|doesn'?t work|not working|failed|dead|offline|no power)\b/i,
};

/**
 * Whether the words cover every line at once ("all done", "fully
 * installed"; "D-117 installed" in an installation module).
 */
export function allLinesSaid(heard, moduleName = null) {
  const text = String(heard || '');
  if (ALL_SAID.test(text)) return true;
  const kindTest = KIND_ALL_SAID[moduleKind(moduleName)];
  return Boolean(kindTest && kindTest.test(text));
}

// The words a typed turn's answers must come from (#2302): what the person
// said, plus the agent's last reply when it asked a question ("Are the
// cables pulled?" "Yes").
export function heardForLines(said, history = []) {
  const last = [...(history || [])].reverse().find((m) => m?.role === 'assistant');
  const asked = typeof last?.content === 'string' && /\?\s*$/.test(last.content) ? last.content : '';
  return [asked, String(said || '')].filter(Boolean).join('\n');
}
