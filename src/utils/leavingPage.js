/**
 * leavingPage.js — saving in the last moment of a page (KAL-1052).
 *
 * A reload or a closed tab gives the page one last turn. A database write
 * asked for there is undone unless its transaction is ended by hand: it
 * otherwise waits for this page to hear the answer, and the page is gone.
 */
const STAYED_MS = 1000;
let leavingUntil = 0;
if (typeof globalThis.addEventListener === 'function') {
  const leave = () => { leavingUntil = Date.now() + STAYED_MS; };
  globalThis.addEventListener('beforeunload', leave, true);
  globalThis.addEventListener('pagehide', leave, true);
}

/** True from the start of a reload or close until a second later, for a page
 *  that stays after all. */
export const pageIsLeaving = () => Date.now() < leavingUntil;

/** Ends an IndexedDB transaction now. True when it could. */
export const commitNow = (transaction) => {
  try { transaction.commit(); return true; } catch { return false; }
};
