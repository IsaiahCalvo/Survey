// A checklist step's words for another app, which has only its words and its answer: "84" says nothing without its
// unit, nor "3" without what it is out of.
import { checklistItemKind, itemAnswerFields } from '../kitShape.js';

const clean = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');
const lower = (value) => clean(value).toLowerCase();

const ownWords = (item) => clean(item?.text) || clean(item?.name);

export function stepWords(item) {
  const words = ownWords(item);
  const { unit, scale } = itemAnswerFields(item);
  const kind = checklistItemKind(item);
  const more = kind === 'number' ? clean(unit) : kind === 'score' ? `1 to ${scale}` : '';
  return words && more && !lower(words).includes(`(${lower(more)})`) ? `${words} (${more})` : words;
}

/** Whether a job file's label is this step's: its own words, or as stepWords says them. */
export const saysStep = (item, label) => Boolean(lower(label)) && [ownWords(item), stepWords(item)].some((words) => lower(words) === lower(label));
