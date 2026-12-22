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
// installation line; "it works" is every commissioning line.
const KIND_ALL_SAID = {
  installation: /\b(install|installed|installs|mounted|prepped|all in|it'?s in|is in)\b/i,
  commissioning: /\b(works?|working|tested|passed|good|online|programmed|checks out)\b/i,
};
// A fault ("no power", "dead") covers every commissioning line too, but only
// with a fail answer: fault words never write Y (#2302 recheck: "D-1-17 has
// no power" set all three lines to Y). It is checked before the pass words,
// since "not working" holds "working".
const FAULT_SAID = /\b(no power|not working|doesn'?t work|does not work|won'?t work|failed|fails|dead|offline|not online|broken|no signal)\b/i;

/**
 * The words with every fault phrase taken out: a line named only inside a
 * fault ("Power at door" in "no power") can take a fail answer, never a pass.
 */
export function withoutFaults(heard) {
  return String(heard || '').replace(new RegExp(FAULT_SAID.source, 'gi'), ' ');
}

// One statement at a time: "lock installed", "yes".
const clausesOf = (text) => String(text || '').split(/[.,;:!?\n]+|\b(?:and|but|though|although)\b/i).map((c) => c.trim()).filter(Boolean);
const QUANTIFIER = /\b(every|everything|fully|whole|entire)\b/i;

// Whether one of the words that cover every line was said of the whole item.
// "Lock installed" speaks of the lock, not of the door's other lines (#2276).
function saidOfWhole(test, text, lines, shared) {
  if (!test.test(text)) return false;
  if (!lines.length || QUANTIFIER.test(text)) return true;
  // "Installed" itself never names a line: "D-117 installed" is all of them.
  const skip = [...shared, 'installed'];
  return clausesOf(text).some((c) => test.test(c) && !lines.some((l) => lineWasSaid(l, c, { shared: skip })));
}

const FINE_SAID = /\b(yes|yeah|yep|yup|good|fine|ok|okay|installed|mounted|pulled|prepped|done|completed?|finished|works?|working|tested|passed|online|programmed|ready|has (?:got )?power)\b/i;
// Any word that could make a fail answer right. Wide on purpose: with one of
// these in the words, the model's answer stands.
const NOT_FINE_SAID = /n['\u2019]t\b|\b(no|nope|nah|not|cannot|never|none|without|missing|fail\w*|brok\w*|dead|offline|off|out|loose\w*|damag\w*|bent|crack\w*|bad\w*|wrong\w*|crooked|short\w*|needs?|needed|still|yet|wait\w*|until|except|only|half\w*|part\w*|almost|nearly|incomplete|un\w+|pending|open|nois\w*|loud\w*|leak\w*|stuck|jam\w*|rust\w*|corro\w*|dirty|upside|backwards?|sideways|gone|lost|stolen|torn|ripped|burn\w*|hang\w*|sag\w*|slopp\w*|poor\w*|rough\w*|beat|bust\w*|smash\w*|fall\w*|fell|problem\w*|issues?|fault\w*|trouble|remov\w*|disconnect\w*|later|tomorrow|next|skip\w*|should|supposed|if|temp\w*|scratch\w*|dent\w*|chip\w*|worn|weak\w*|flicker\w*|intermittent\w*|slow\w*|misalign\w*|tilt\w*|drop\w*|blocked|hard|wobbl\w*|expos\w*|cut|n\/a)\b/i;
const FILLER = /^(?:it|its|it's|we|they|he|she|i|you|there|here|now|also|too|got|get|been|door|item|line|one|um|uh|so|then|just)$/i;

/**
 * Whether the words say this line (or, with no line, the whole item) is fine
 * and nothing else: then a fail answer is the model's slip, not what was
 * said (#2276: Live wrote N for "lock installed, yes"). `lines`: the texts
 * of all the item's lines, to tell where the talk moves on to another one.
 */
export function saidFine(heard, { line = null, lines = [], shared = [] } = {}) {
  const text = String(heard || '');
  if (line == null) return FINE_SAID.test(text) && !NOT_FINE_SAID.test(text);
  const clauses = clausesOf(text);
  const names = (l, c) => lineWasSaid(l, c, { shared });
  const others = lines.filter((l) => l !== line);
  const known = new Set([line, ...lines, ...shared].flatMap(rootsOf));
  let fine = false;
  for (let i = clauses.findIndex((c) => names(line, c)); i >= 0 && i < clauses.length; i += 1) {
    const c = clauses[i];
    // The next line's own statement, once this one has its verdict.
    if (fine && others.some((l) => names(l, c)) && !names(line, c)) break;
    if (NOT_FINE_SAID.test(c)) return false;
    if (FINE_SAID.test(c)) fine = true;
    // "Lock hanging, reader installed": a word this rule doesn't know is a
    // verdict it can't read. "Lock, reader and cables: yes" reads on.
    else if (!fine && !rootsOf(c).every((w) => known.has(w) || /^\d+$/.test(w) || FILLER.test(w))) return false;
  }
  return fine;
}

/**
 * What the words let one answer cover at once: 'any' for every line with
 * any answer ("all done", "fully installed"; "D-117 installed" in an
 * installation module), 'bad' for every line with a fail answer only (a
 * fault in a commissioning module), or null. `fault` is the fault word heard.
 * `lines` and `shared`: the item's line texts and the words that name none
 * of them, so "lock installed" is not taken for the whole item.
 */
export function linesCover(heard, moduleName = null, { lines = [], shared = [] } = {}) {
  const text = String(heard || '');
  const kind = moduleKind(moduleName);
  const fault = text.match(FAULT_SAID)?.[0] || null;
  if (kind === 'commissioning' && fault) return { cover: 'bad', fault };
  const kindTest = KIND_ALL_SAID[kind];
  if (kindTest && saidOfWhole(kindTest, text, lines, shared)) return { cover: 'any', fault };
  // Installation lines are steps, not tests: "everything is installed, no
  // power" is still every line installed, with the power in the note.
  if (saidOfWhole(ALL_SAID, text, lines, shared)) return { cover: fault && kind !== 'installation' ? 'bad' : 'any', fault };
  return { cover: null, fault };
}

/** Whether the words cover every line at once, with some answer. */
export function allLinesSaid(heard, moduleName = null) {
  return linesCover(heard, moduleName).cover != null;
}

const KNOWN_BAD = new Set(['n', 'no', 'fail', 'failed', 'poor', 'missing', 'damaged', 'not working', 'open', 'bad']);

/** Whether an answer is a fail answer: its tone in the set, else its word. */
export function isFailAnswer(set, value) {
  const found = (Array.isArray(set) ? set : []).find((a) => a != null && String(a.value) === String(value));
  if (found?.tone) return found.tone === 'bad';
  return KNOWN_BAD.has(String(value ?? '').trim().toLowerCase());
}

const isQuestion = (m) => m?.role === 'assistant' && typeof m.content === 'string' && /\?\s*$/.test(m.content);
// The person's own words in a sent message, without the app's [notes].
const ownWords = (m) => String(typeof m?.content === 'string' ? m.content : '').split('\n').filter((l) => !/^\s*\[/.test(l)).join('\n');
// Whether the turn wrote answers: its words are used up.
const wroteAnswers = (turn) => turn.some((m) => (m.tool_calls || []).some((c) => c.function?.name === 'set_answers'
  && !/^Error:/.test(String(turn.find((t) => t.role === 'tool' && t.tool_call_id === c.id)?.content || ''))));

// The words a turn's answers must come from (#2302): what the person said,
// plus the agent's last reply when it asked a question ("Are the cables
// pulled?" "Yes"), plus what it asked about while nothing was written yet
// ("Lock installed, yes." "Which door?" "117").
export function heardForLines(said, history = []) {
  const parts = [String(said || '')];
  const list = history || [];
  let at = list.findLastIndex((m) => m?.role === 'assistant');
  while (at >= 0 && isQuestion(list[at])) {
    parts.unshift(list[at].content);
    let from = at - 1;
    while (from >= 0 && list[from]?.role !== 'user') from -= 1;
    if (from < 0 || wroteAnswers(list.slice(from, at))) break;
    parts.unshift(ownWords(list[from]));
    at = from - 1;
  }
  return parts.filter(Boolean).join('\n');
}
