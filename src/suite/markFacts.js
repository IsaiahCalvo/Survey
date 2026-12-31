// What people write about a drawn mark, its Note and its Subject, as it goes from app to app (KAL-1055, round 95).
//
// It is not part of how the mark looks (markPrint), so it is followed on its own: words only the sender changed come
// in, words only the crew changed stay and Plot is asked. Each mark in the list of what a job brought keeps the
// sender's last words in a few letters (`facts`: Note, Subject), to tell who changed them.

import { isLinkMark } from '../utils/linkTool.js';
import { cleanMarkNote, markNoteOf, withMarkNote } from '../utils/markNote.js';
import { cleanMarkSubject, markSubjectOf, withMarkSubject } from '../utils/markSubject.js';

const FACTS = [
  // A sticky note's words are the mark itself.
  { name: 'note', clean: cleanMarkNote, of: (object) => (object?.data?.type === 'note' ? null : markNoteOf(object) || ''), put: withMarkNote },
  // A link's Subject says it is a link.
  { name: 'subject', clean: cleanMarkSubject, of: (object) => (isLinkMark(object) ? null : markSubjectOf(object) || ''), put: withMarkSubject },
];

function short(words) {
  if (!words) return '';
  let letters = 0x811c9dc5;
  for (const letter of words) letters = Math.imul(letters ^ letter.codePointAt(0), 0x01000193);
  return `${words.length.toString(36)}.${(letters >>> 0).toString(36)}`;
}

/** What this mark says now, for the list of what went or came. */
export const factsKept = (object) => FACTS.map(({ of }) => short(of(object)));

/**
 * For Plot: what the mark says, and which of it the crew changed since the job file came, when the list tells.
 * `factsSeen` is the last take of Plot's that file knew of: after a later one, Plot looks at what it took itself.
 */
export function factsToTell(object, entry) {
  const said = FACTS.map(({ of }) => of(object));
  return {
    ...Object.fromEntries(FACTS.flatMap(({ name }, at) => (said[at] ? [[name, said[at]]] : []))),
    ...(Array.isArray(entry?.facts) ? { changedFacts: FACTS.flatMap(({ name }, at) => (said[at] !== null && short(said[at]) !== entry.facts[at] ? [name] : [])), factsSeen: entry.factsTaken } : {}),
  };
}

/**
 * The words a mark that came again should have here, and what to keep of the file's.
 * @param {object} own  the mark as it was before this file
 * @param {object} now  the same mark after its look was settled
 * @param {object} mark  the file's
 * @param {{facts?:string[], factsTaken?:string}} entry
 */
export function settleFacts(own, now, mark, entry) {
  // Plot took these very words from the field, so what it says now is newer. Each take counts once.
  const took = mark.factsTaken?.at && mark.factsTaken.at !== entry.factsTaken ? mark.factsTaken : null;
  let object = now;
  const facts = FACTS.map(({ name, clean, of, put }, at) => {
    const theirs = clean(mark[name] ?? '');
    const mine = of(own);
    if (mine === null) return '';
    const was = entry.facts?.[at];
    const asCame = was === undefined ? !mine : short(mine) === was;
    const wanted = asCame || (took && clean(took[name] ?? '') === mine) ? theirs : mine;
    object = put(object, wanted) || object;
    return short(theirs);
  });
  return { object, kept: { facts, ...(mark.factsTaken?.at ? { factsTaken: mark.factsTaken.at } : {}) } };
}
