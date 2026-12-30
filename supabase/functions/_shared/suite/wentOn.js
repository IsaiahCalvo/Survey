// A device that goes on to another drawing leaves its marker behind, out of
// sight (MARKER_WENT_TO in surveyMarkerDocSync.js), with a print of what it
// held then. What somebody filled in on it there since, with no internet or in
// the same moment, is told from the print and goes after it (KAL-1055).
// src/suite/wentOn.js takes it there.
import { MARKER_WENT_TO, stableStringify } from '../surveyMarkerDocSync.js';

export { WENT_ON_META } from './wentOnMeta.js';

const wordsOf = (marker) => (typeof marker?.note === 'string' ? marker.note : marker?.note?.text || '');
const mediaOf = (marker) => (Array.isArray(marker?.note?.media) ? marker.note.media : []);

/** Short, since a drawing may keep a thousand of them. */
function print(value) {
  let hash = 0x811c9dc5;
  for (const char of stableStringify(value ?? null)) hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193) >>> 0;
  return hash.toString(36);
}

// Where it is, what each app last said of it and the parts looked at one by one.
const own = (key) => !['id', 'pageNumber', 'bounds', 'checklistResponses', 'note', 'updatedAt'].includes(key) && !key.startsWith('suite');

function printOf(marker) {
  return {
    steps: Object.fromEntries(Object.entries(marker.checklistResponses || {}).map(([id, answer]) => [id, print(answer)])),
    words: print(wordsOf(marker)),
    media: mediaOf(marker).map((item) => item?.id).filter(Boolean),
    at: print(marker.bounds),
    rest: Object.fromEntries(Object.keys(marker).filter((key) => own(key) && marker[key] !== undefined).map((key) => [key, print(marker[key])])),
  };
}

/**
 * The marker that stays behind. `to`: { documentId, from?, to?, moves? }, with the frames of the plan's step when the
 * whole page went (src/suite/planMove.js).
 */
export const goneOn = (marker, to, seen = marker) => ({ ...marker, [MARKER_WENT_TO]: { ...to, was: printOf(seen) } });

/** The note for one whose late work has gone after it. */
export const caughtUp = (marker) => ({ ...marker[MARKER_WENT_TO], was: printOf(marker) });

/** Was anything filled in on it, or was it moved, since it went on? */
export const hasLateWork = (marker) => stableStringify(printOf(marker)) !== stableStringify(marker[MARKER_WENT_TO].was);

/**
 * The device on its new drawing, with what was filled in since on the one left behind. A thing changed on both: the marker
 * worked on last has it, else the new drawing. Words typed on both are both kept.
 */
export function withLateWork(there, late) {
  const { was } = late[MARKER_WENT_TO];
  const newer = String(late.updatedAt || '') > String(there.updatedAt || '');
  const takes = (now, here, then) => print(now) !== then && (here === undefined || print(here) === then || newer);
  const next = { ...there };

  const answers = Object.entries(late.checklistResponses || {}).filter(([id, answer]) => takes(answer, there.checklistResponses?.[id], was.steps[id]));
  if (answers.length) next.checklistResponses = { ...there.checklistResponses, ...Object.fromEntries(answers) };

  const [words, wordsThere] = [wordsOf(late), wordsOf(there)];
  const typed = print(words) !== was.words && words !== wordsThere;
  const text = !typed ? wordsThere : !wordsThere || print(wordsThere) === was.words ? words : `${wordsThere}\n${words}`;
  const has = new Set([...was.media, ...mediaOf(there).map((item) => item?.id)]);
  const media = mediaOf(late).filter((item) => !has.has(item?.id));
  if (media.length) next.note = { ...(typeof there.note === 'object' ? there.note : {}), text, media: [...mediaOf(there), ...media] };
  else if (typed) next.note = typeof there.note === 'object' && there.note ? { ...there.note, text } : text;

  for (const key of Object.keys(late)) if (own(key) && takes(late[key], there[key], was.rest[key])) next[key] = late[key];
  if (newer) next.updatedAt = late.updatedAt;
  return next;
}

/** What somebody filled in on a device, in short: the same later means nobody did more. */
export const workPrint = (marker) => print([marker?.checklistResponses || {}, marker?.note || null]);

/** WENT_ON_META with more devices that went: `went` is [key, documentId, the marker there][]. */
export function withDevicesGone(meta, at, went) {
  const devices = { ...meta?.devices };
  for (const [key, documentId, there] of went) {
    for (const [id, keys] of Object.entries(devices)) if (keys[key] && id !== documentId) devices[id] = Object.fromEntries(Object.entries(keys).filter(([one]) => one !== key));
    devices[documentId] = { ...devices[documentId], [key]: workPrint(there) };
  }
  return { ...meta, at, devices };
}

/** Was it moved there since? */
export const movedLate = (late) => print(late.bounds) !== late[MARKER_WENT_TO].was.at;
