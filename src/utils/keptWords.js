/**
 * keptWords.js — words typed in a comment, a reply or a pin and not sent yet
 * (KAL-1052).
 *
 * They lived only in the box, so a reload, a closed tab, Back or a crash lost
 * them. They are written to the device on every change (localStorage: it is
 * done before the page can go) and come back when the same box opens again.
 * Sending them, or discarding or cancelling the box, forgets them.
 *
 * A key names the person, the file and the box (`keptWordsKey`): one person's
 * words never show for another, and Delete account finds them by the ids.
 */
const PREFIX = 'surveyTypedWords_';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export const keptWordsKey = (userId, documentId, box) => (
  documentId && box ? `${PREFIX}${userId || 'guest'}_${documentId}_${box}` : null
);

/** `{ text, mentions, ...place }`, or null. */
export function readKeptWords(key, now = Date.now()) {
  if (!key) return null;
  try {
    const kept = JSON.parse(storage()?.getItem(key) || 'null');
    if (!kept || typeof kept.text !== 'string' || !kept.text.trim()) return null;
    if (!(now - Number(kept.at) < KEEP_MS)) { dropKeptWords(key); return null; }
    return kept;
  } catch { return null; }
}

/** Blank words forget the box. A full or blocked store loses nothing on screen. */
export function keepWords(key, words, now = Date.now()) {
  if (!key) return;
  if (!words?.text?.trim()) { dropKeptWords(key); return; }
  try { storage()?.setItem(key, JSON.stringify({ ...words, at: now })); } catch { /* full or blocked */ }
}

export function dropKeptWords(key) {
  if (!key) return;
  try { storage()?.removeItem(key); } catch { /* blocked */ }
}
