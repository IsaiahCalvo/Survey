/**
 * answerSets.js — the answers a template's checklist items can take.
 *
 * Today every item is Y / N / N/A. A template may carry its own set
 * (`template.answerSet`), e.g. Pass / Fail / N/A. Each answer has a `tone`
 * that drives its colors: good (green), bad (red), neutral (grey). Good and
 * neutral answers count as "done" for the auto-entity rule, as Y and N/A do.
 * An export kit may carry a set too (`kit.answerSet`); the template's own wins.
 */
import { getExportKit } from './exportFormats/registry.js';
import {
  ANSWER_MEANS_MAX, APP_ONLY_KINDS as APP_ONLY_KINDS_LIST, checklistItemKind, itemAnswerFor, itemAnswerHint, scoreScaleOf, typedAnswerIsIssue, validateAnswerSet,
} from '../../supabase/functions/_shared/kitShape.js';
import { categoriesOf, checklistOf, modulesOf } from './templateConfigShape.js';

export { ANSWER_MEANS_MAX, ANSWER_TONES, MIN_ANSWERS, validateAnswerSet } from '../../supabase/functions/_shared/kitShape.js';

export const DEFAULT_ANSWER_SET = Object.freeze([
  Object.freeze({ value: 'Y', tone: 'good' }),
  Object.freeze({ value: 'N', tone: 'bad' }),
  Object.freeze({ value: 'N/A', tone: 'neutral' }),
]);

// Ready-made sets offered in the template editor.
export const ANSWER_SET_PRESETS = Object.freeze([
  Object.freeze({ id: 'yes-no-na', label: 'Y / N / N/A', answers: DEFAULT_ANSWER_SET }),
  Object.freeze({
    id: 'pass-fail-na',
    label: 'Pass / Fail / N/A',
    answers: Object.freeze([
      Object.freeze({ value: 'Pass', tone: 'good' }),
      Object.freeze({ value: 'Fail', tone: 'bad' }),
      Object.freeze({ value: 'N/A', tone: 'neutral' }),
    ]),
  }),
  Object.freeze({
    id: 'good-fair-poor-na',
    label: 'Good / Fair / Poor / N/A',
    answers: Object.freeze([
      Object.freeze({ value: 'Good', tone: 'good' }),
      Object.freeze({ value: 'Fair', tone: 'neutral' }),
      Object.freeze({ value: 'Poor', tone: 'bad' }),
      Object.freeze({ value: 'N/A', tone: 'neutral' }),
    ]),
  }),
  Object.freeze({
    id: 'installed-missing-damaged-na',
    label: 'Installed / Missing / Damaged / N/A',
    answers: Object.freeze([
      Object.freeze({ value: 'Installed', tone: 'good' }),
      Object.freeze({ value: 'Missing', tone: 'bad' }),
      Object.freeze({ value: 'Damaged', tone: 'bad' }),
      Object.freeze({ value: 'N/A', tone: 'neutral' }),
    ]),
  }),
  Object.freeze({
    id: 'works-not-working-na',
    label: 'Works / Not working / N/A',
    answers: Object.freeze([
      Object.freeze({ value: 'Works', tone: 'good' }),
      Object.freeze({ value: 'Not working', tone: 'bad' }),
      Object.freeze({ value: 'N/A', tone: 'neutral' }),
    ]),
  }),
]);

// More ready-made sets, shown only with the nightly 'custom-answers' flag.
const freezeSet = (pairs) => Object.freeze(pairs.map(([value, tone]) => Object.freeze({ value, tone })));
export const EXTRA_ANSWER_SET_PRESETS = Object.freeze([
  Object.freeze({ id: 'yes-no-na-words', label: 'Yes / No / N/A', answers: freezeSet([['Yes', 'good'], ['No', 'bad'], ['N/A', 'neutral']]) }),
  Object.freeze({ id: 'yes-no', label: 'Y / N', answers: freezeSet([['Y', 'good'], ['N', 'bad']]) }),
  Object.freeze({ id: 'done', label: 'Done', answers: freezeSet([['Done', 'good']]) }),
  Object.freeze({
    id: 'small-medium-large',
    label: 'Small / Medium / Large',
    answers: freezeSet([['Small', 'neutral'], ['Medium', 'neutral'], ['Large', 'neutral']]),
  }),
  Object.freeze({
    id: 'score-1-5',
    label: 'Rating 1 to 5',
    answers: freezeSet([['1', 'bad'], ['2', 'bad'], ['3', 'neutral'], ['4', 'good'], ['5', 'good']]),
  }),
  Object.freeze({ id: 'yes-no-words', label: 'Yes / No', answers: freezeSet([['Yes', 'good'], ['No', 'bad']]) }),
  Object.freeze({ id: 'ok-not-ok-na', label: 'OK / Not OK / N/A', answers: freezeSet([['OK', 'good'], ['Not OK', 'bad'], ['N/A', 'neutral']]) }),
  Object.freeze({ id: 'pass-fail', label: 'Pass / Fail', answers: freezeSet([['Pass', 'good'], ['Fail', 'bad']]) }),
  // Not tested is a problem: the device still needs a visit.
  Object.freeze({
    id: 'pass-fail-not-tested-na',
    label: 'Pass / Fail / Not tested / N/A',
    answers: freezeSet([['Pass', 'good'], ['Fail', 'bad'], ['Not tested', 'bad'], ['N/A', 'neutral']]),
  }),
  Object.freeze({
    id: 'compliant-na',
    label: 'Compliant / Not compliant / N/A',
    answers: freezeSet([['Compliant', 'good'], ['Not compliant', 'bad'], ['N/A', 'neutral']]),
  }),
  Object.freeze({ id: 'safe-unsafe-na', label: 'Safe / Unsafe / N/A', answers: freezeSet([['Safe', 'good'], ['Unsafe', 'bad'], ['N/A', 'neutral']]) }),
  Object.freeze({
    id: 'excellent-good-fair-poor-na',
    label: 'Excellent / Good / Fair / Poor / N/A',
    answers: freezeSet([['Excellent', 'good'], ['Good', 'good'], ['Fair', 'neutral'], ['Poor', 'bad'], ['N/A', 'neutral']]),
  }),
  Object.freeze({
    id: 'present-missing-na',
    label: 'Present / Missing / N/A',
    answers: freezeSet([['Present', 'good'], ['Missing', 'bad'], ['N/A', 'neutral']]),
  }),
  Object.freeze({
    id: 'complete-incomplete-na',
    label: 'Complete / Incomplete / N/A',
    answers: freezeSet([['Complete', 'good'], ['Incomplete', 'bad'], ['N/A', 'neutral']]),
  }),
  Object.freeze({ id: 'open-closed', label: 'Open / Closed', answers: freezeSet([['Open', 'neutral'], ['Closed', 'neutral']]) }),
  Object.freeze({
    id: 'score-1-5-na',
    label: 'Rating 1 to 5 / N/A',
    answers: freezeSet([['1', 'bad'], ['2', 'bad'], ['3', 'neutral'], ['4', 'good'], ['5', 'good'], ['N/A', 'neutral']]),
  }),
  Object.freeze({
    id: 'score-1-10',
    label: 'Rating 1 to 10',
    answers: freezeSet(Array.from({ length: 10 }, (_, i) => [String(i + 1), i < 3 ? 'bad' : i < 6 ? 'neutral' : 'good'])),
  }),
  Object.freeze({ id: 'low-medium-high', label: 'Low / Medium / High', answers: freezeSet([['Low', 'neutral'], ['Medium', 'neutral'], ['High', 'neutral']]) }),
]);

// The starter lists the answer picker offers, one per kind of question
// (owner 2026-11-12: six starters, then people make their own). The other
// presets stay defined so a template already using one still matches it by
// name elsewhere; the picker shows such a list as the template's own.
export const STARTER_ANSWER_SETS = Object.freeze([
  Object.freeze({ label: 'Yes or no', id: 'yes-no-na' }),
  Object.freeze({ label: 'Pass or fail', id: 'pass-fail-na' }),
  Object.freeze({ label: 'Condition', id: 'good-fair-poor-na' }),
  Object.freeze({ label: 'Status', id: 'installed-missing-damaged-na' }),
  Object.freeze({ label: 'Rating', id: 'score-1-5-na' }),
  Object.freeze({ label: 'Size', id: 'small-medium-large' }),
]);

/** The starter presets, in picker order, each with its `group` label. */
export function starterAnswerSets() {
  const all = [...ANSWER_SET_PRESETS, ...EXTRA_ANSWER_SET_PRESETS];
  return STARTER_ANSWER_SETS.map((s) => ({ ...all.find((p) => p.id === s.id), group: s.label }));
}

/** The presets the template editor offers. */
export function answerSetPresets({ extras = false } = {}) {
  return extras ? [...ANSWER_SET_PRESETS, ...EXTRA_ANSWER_SET_PRESETS] : ANSWER_SET_PRESETS;
}

const setKey = (set) => JSON.stringify(set.map((a) => (a.means ? [a.value, a.tone, a.means] : [a.value, a.tone])));

/** The preset id a set matches; '' when it is the template's own list. */
export function answerPresetIdOf(set, presets = ANSWER_SET_PRESETS) {
  if (!set) return 'yes-no-na';
  const key = setKey(set);
  return presets.find((p) => setKey(p.answers) === key)?.id || '';
}

/**
 * A typed-in list as it should be saved: values trimmed, nothing else kept.
 * Returns null when it is not usable yet, so the editor keeps the last good one.
 */
export function cleanAnswerSet(draft) {
  if (!Array.isArray(draft)) return null;
  const set = draft.map((a) => {
    const means = String(a?.means ?? '').trim();
    return { value: String(a?.value ?? '').trim(), tone: a?.tone, ...(means ? { means } : {}) };
  });
  return validateAnswerSet(set).length ? null : set;
}

/** One plain sentence for the first problem in a typed-in list, or ''. */
export function answerSetProblem(draft) {
  if (!Array.isArray(draft) || draft.length === 0) return 'Add at least one answer.';
  const values = draft.map((a) => String(a?.value ?? '').trim());
  if (values.some((v) => !v)) return 'Every answer needs a name.';
  if (values.some((v) => /[",]/.test(v))) return 'Answers can\'t have commas or quotes (Excel lists break on them).';
  if (values.some((v) => v.length > 20)) return 'Keep each answer to 20 characters.';
  // Upper and lower case are one name: a Pick many answer is matched that way.
  if (new Set(values.map((v) => v.toLowerCase())).size !== values.length) return 'Two answers have the same name.';
  if (draft.some((a) => String(a?.means ?? '').trim().length > ANSWER_MEANS_MAX)) return `Keep each meaning to ${ANSWER_MEANS_MAX} characters.`;
  return cleanAnswerSet(draft) ? '' : 'This list can\'t be used.';
}

/** The "means" line of the picked answer, or ''. */
export function answerMeans(set, selection) {
  if (selection == null || selection === '') return '';
  return (set || []).find((a) => sameAnswer(a.value, selection))?.means || '';
}

/** True when two sets have the same answers and tones in the same order. */
export function sameAnswerSet(a, b) {
  return Boolean(a) && Boolean(b) && setKey(a) === setKey(b);
}

const usable = (set) => Boolean(set) && validateAnswerSet(set).length === 0;

/**
 * The template's answer set, else its export kit's, else Y / N / N/A.
 * A bad set is skipped like a missing one.
 */
export function answerSetFor(template) {
  if (usable(template?.answerSet)) return template.answerSet;
  const kitSet = template?.exportKitId ? getExportKit(template.exportKitId)?.answerSet : null;
  return usable(kitSet) ? kitSet : DEFAULT_ANSWER_SET;
}

// Excel import can hand back a number (10) for an answer saved as text ('10').
export const sameAnswer = (a, b) => a != null && b != null && String(a) === String(b);

export function answerTone(set, value) {
  return set.find((a) => sameAnswer(a.value, value))?.tone || null;
}

/** Good and neutral answers count as done (today: Y and N/A). */
export function isDoneAnswer(set, value) {
  const tone = answerTone(set, value);
  return tone === 'good' || tone === 'neutral';
}

// Excel's limit on a typed-in drop-down list, quotes included.
export const EXCEL_LIST_MAX = 257;
/** The Excel dropdown list for the set, e.g. '"Y,N,N/A"'. */
export function excelAnswerListFormula(set) {
  return `"${set.map((a) => a.value).join(',')}"`;
}

/*
 * Item kinds (nightly 'custom-answers'). A checklist item is pick-one by
 * default (the template's answer set). `item.kind` makes it take a typed
 * answer instead: text, number (unit, min, max), score (1..5 or 1..10, an
 * issue line), count (whole number, min, max), date (issue once past) or
 * pick many (its own options, each good / bad / neutral), photo or
 * signature (filled in the app; the image is on the item's note media).
 * Answers stay plain strings in `selection`, so sync, import, history and the
 * row fingerprints need no change. The rules live in kitShape.js so the
 * agent and the connector share them.
 */
export {
  APP_ONLY_KINDS, ITEM_ANSWER_KEYS, ITEM_KINDS, ITEM_UNIT_MAX, SCORE_SCALES, TYPED_ANSWER_MAX, dateAnswerOf, itemAnswerFields, itemAnswerHint,
  itemAnswerSpec, manyOptionsOf, manyPicked, photoAnswerText, scoreScaleOf, signatureAnswerText,
  typedAnswerIsIssue,
} from '../../supabase/functions/_shared/kitShape.js';

export const itemKind = checklistItemKind;
const APP_ONLY_KINDS_SET = new Set(APP_ONLY_KINDS_LIST);

/**
 * A typed answer as it should be saved: '' for blank, else the clean value
 * ("1,200" -> "1200", "10/22/2026" -> "2026-10-22"); null when it does not fit.
 */
export function typedAnswer(item, raw) {
  return itemAnswerFor(item, raw);
}

/** Whether an item's answer counts as done (drives the auto Complete entity). */
export function isItemDone(item, set, value) {
  const kind = itemKind(item);
  if (kind === 'choice') return isDoneAnswer(set, value);
  const typed = typedAnswer(item, value);
  return typed !== null && typed !== '';
}

/**
 * Whether an item's answer is an issue: a pick-one answer marked bad, or a
 * typed answer past the item's line (out of min / max, a low score, a date
 * gone by).
 */
export function isItemIssue(item, set, value, today) {
  if (itemKind(item) === 'choice') return answerTone(set, value) === 'bad';
  return typedAnswerIsIssue(item, value, today);
}

/** The Excel cell rule for an item's column, or null for none (text). */
export function excelValidationFor(item, set) {
  const kind = itemKind(item);
  // Photo and signature cells only report what the app holds.
  if (kind === 'text' || APP_ONLY_KINDS_SET.has(kind)) return null;
  const hint = itemAnswerHint(item);
  // errorStyle 'stop' is the file format's own word for "refuse it"; 'error'
  // is not one, and readers such as openpyxl then refuse the whole export.
  const rule = (type, operator, formulae, errorTitle, error) => ({
    type, operator, allowBlank: true, formulae, showErrorMessage: true, errorStyle: 'stop', errorTitle, error,
    ...(hint && hint !== 'Number' ? { showInputMessage: true, promptTitle: 'Answer', prompt: hint.slice(0, 255) } : {}),
  });
  if (kind === 'number') {
    return rule('decimal', 'between', [-1e15, 1e15], 'Invalid number', `Please enter a number${item?.unit ? ` (${item.unit})` : ''}`);
  }
  if (kind === 'score') {
    const top = scoreScaleOf(item);
    return rule('whole', 'between', [1, top], 'Invalid score', `Please enter a whole number from 1 to ${top}`);
  }
  if (kind === 'count') return rule('whole', 'between', [0, 1e9], 'Invalid count', 'Please enter a whole number, 0 or more');
  if (kind === 'date') return rule('date', 'greaterThan', [new Date(Date.UTC(1900, 0, 1))], 'Invalid date', 'Please enter a date');
  if (kind === 'many') {
    return { ...rule('textLength', 'lessThanOrEqual', [255], 'Too long', 'Please keep it to 255 characters'), prompt: `${hint}, separated by commas`.slice(0, 255) };
  }
  const list = excelAnswerListFormula(set);
  if (list.length > EXCEL_LIST_MAX) {
    // Excel refuses a typed-in list this long: keep the answers' length rule
    // and name them in the cell's hint instead.
    return {
      type: 'textLength',
      operator: 'lessThanOrEqual',
      allowBlank: true,
      formulae: [20],
      showErrorMessage: true,
      errorStyle: 'stop',
      errorTitle: 'Invalid selection',
      error: 'Please type one of the answers',
      showInputMessage: true,
      promptTitle: 'Answers',
      prompt: `Pick one of ${set.map((a) => a.value).join(', ')}`.slice(0, 255),
      ...excelMeansPrompt(set),
    };
  }
  return {
    type: 'list',
    allowBlank: true,
    formulae: [list],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid selection',
    error: set === DEFAULT_ANSWER_SET
      ? 'Please select Y, N, or N/A'
      : `Please select ${set.map((a) => a.value).join(', ')}`,
    ...excelMeansPrompt(set),
  };
}

// Answers with a "means" line show it as the cell's input hint. Excel caps a
// hint at 255 characters.
function excelMeansPrompt(set) {
  const lines = (set || []).filter((a) => a.means).map((a) => `${a.value}: ${a.means}`);
  if (!lines.length) return {};
  return { showInputMessage: true, promptTitle: 'Answers', prompt: lines.join('\n').slice(0, 255) };
}

const TONE_FILL = Object.freeze({ good: 'FFC6EFCE', bad: 'FFFFC7CE', neutral: 'FFA6A6A6' });

/** Excel cell fills per answer, by tone: Excel's own preset green and red
 *  (KAL-1079), the same as the app's chips, and a grey for N/A. */
export function excelAnswerFills(set) {
  return set.map((a) => ({ value: a.value, argb: TONE_FILL[a.tone] || TONE_FILL.neutral }));
}

/** True when any checklist item in the template takes a typed answer. */
export function templateHasTypedItems(template) {
  return modulesOf(template).some((m) => categoriesOf(m).some((c) => checklistOf(c).some((it) => itemKind(it) !== 'choice')));
}
