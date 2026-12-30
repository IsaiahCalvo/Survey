// The words for a box that couldn't load when nobody kept the cause: an
// <img> or a player says only that it failed. It blames the connection only
// when there is none (KAL-1018).
import { failureWords } from './failureWords.js';

export function loadFailedWords(what) {
  return failureWords(what, globalThis.navigator?.onLine === false ? new Error('Failed to fetch') : null);
}
