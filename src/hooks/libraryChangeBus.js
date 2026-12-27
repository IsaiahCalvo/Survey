/**
 * A one-line notification that the user's document/project library changed
 * outside the hook that owns it (KAL-430).
 *
 * The Archive screen restores and permanently deletes rows, but the Documents
 * and Projects lists are held by useDocuments()/useProjects() instances mounted
 * elsewhere. Without this, a restored document would not reappear until the
 * next remount. Deliberately tiny — a set of callbacks, no state, no payload:
 * subscribers simply refetch.
 */

const listeners = new Set();

// Other tabs of this browser (tester report #1889, 2026-11-30): a project
// renamed in one tab left a second tab on the old name, so its next rename
// wrote over the first one. A rename here tells the other tabs to read again.
const CROSS_TAB_CHANNEL = 'survey-library-change';
let crossTabChannel = null;
function getCrossTabChannel() {
  if (crossTabChannel || typeof BroadcastChannel !== 'function') return crossTabChannel;
  try {
    crossTabChannel = new BroadcastChannel(CROSS_TAB_CHANNEL);
    crossTabChannel.onmessage = () => notifyLibraryChanged();
  } catch {
    crossTabChannel = null;
  }
  return crossTabChannel;
}

/** Subscribe to library changes. Returns an unsubscribe function. */
export function subscribeLibraryChange(listener) {
  if (typeof listener !== 'function') return () => {};
  getCrossTabChannel();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tell this browser's other tabs that their lists should read again. */
export function notifyLibraryChangedInOtherTabs() {
  try {
    getCrossTabChannel()?.postMessage({ at: Date.now() });
  } catch {
    // A closed channel only means no other tab refreshes; never block the save.
  }
}

/** Announce that documents and/or projects changed and lists should refetch. */
export function notifyLibraryChanged() {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      // One bad subscriber must never stop the others from refreshing.
      console.warn('[library-change] subscriber failed:', err);
    }
  }
}

/** How long the lists rest between two reads asked for by coming back. */
export const RETURN_READ_MS = 60_000;

/**
 * A teammate's new file, new name or invite reaches the lists only when they
 * read again. Read them when the window comes back into view, at most once a
 * minute, as the team list does (#2575). `onScreen()` says the lists are what
 * the person is looking at. Returns a stop function.
 */
export function readLibraryOnReturn({ onScreen = () => true, doc = globalThis.document, now = () => Date.now(), online = () => globalThis.navigator?.onLine !== false, read = notifyLibraryChanged } = {}) {
  let last = now();
  const onVisible = () => {
    if (doc.visibilityState !== 'visible' || now() - last < RETURN_READ_MS || !online() || !onScreen()) return;
    last = now();
    read();
  };
  doc.addEventListener('visibilitychange', onVisible);
  return () => doc.removeEventListener('visibilitychange', onVisible);
}

// Templates only (2026-10-07, shared templates): a template another person
// shared with you may land while the app is open; the templates lists read
// again without making the document and project lists refetch too.
const templateListeners = new Set();

/** Subscribe to template-list changes. Returns an unsubscribe function. */
export function subscribeTemplatesChange(listener) {
  if (typeof listener !== 'function') return () => {};
  templateListeners.add(listener);
  return () => templateListeners.delete(listener);
}

/** Announce that the templates lists should read again. */
export function notifyTemplatesChanged() {
  for (const listener of [...templateListeners]) {
    try {
      listener();
    } catch (err) {
      console.warn('[library-change] template subscriber failed:', err);
    }
  }
}
