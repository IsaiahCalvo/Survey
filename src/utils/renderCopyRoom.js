// KAL-1028 (GitHub #2801): the browser gives a site about 10 MB of
// localStorage (5 MB in Safari). Survey keeps a display copy of every cloud
// document's marks there (viewerShared.js, saveCloudRenderAnnotationsByPage) so
// a reopen paints at once, and nothing ever cleared the copies of documents
// opened long ago. Once they filled the store, every other write failed: a new
// upload, a mark on a local file, a photo in a note, the queue of offline work.
//
// The display copies are the ONLY thing cleared here. The saved marks of a
// cloud document live in its shared document (IndexedDB and the server), which
// replaces the copy right after the first paint. Every other key may be the only
// copy of somebody's work and is never touched: no other key starts with
// RENDER_COPY_PREFIX.

export const RENDER_COPY_PREFIX = 'cloudRenderAnnotationsByPage_';
// All display copies together, in characters (Chrome's 10 MB is 5.2 million).
export const RENDER_COPIES_MAX_CHARS = 4_000_000;
// Longer than any browser's whole store: clearing copies can't make it fit.
export const STORE_MAX_CHARS = 5_242_880;

export const isStorageFullError = (error) => error?.name === 'QuotaExceededError'
  || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  || error?.code === 22;

const clearedListeners = new Set();
/** `listener({ pdfId, chars })` runs after a display copy was cleared for room. */
export const onRenderCopyCleared = (listener) => {
  clearedListeners.add(listener);
  return () => clearedListeners.delete(listener);
};

// A page key is `<prefix><pdfId>#<page number>`; the index key has no such
// ending. A pdfId can hold a '#' of its own ("Plan #3.pdf-1234").
const PAGE_KEY_ENDING = /#\d+$/;

/** The display copies in `storage`: pdfId, keys, size, last use; oldest first. */
export const listRenderCopies = (storage) => {
  const copies = new Map();
  const count = storage.length;
  for (let i = 0; i < count; i += 1) {
    const key = storage.key(i);
    if (!key?.startsWith(RENDER_COPY_PREFIX)) continue;
    const page = key.match(PAGE_KEY_ENDING);
    const pdfId = key.slice(RENDER_COPY_PREFIX.length, page ? page.index : undefined);
    let copy = copies.get(pdfId);
    // No index yet: a write cut short. It can't be painted, so it goes first.
    if (!copy) copies.set(pdfId, copy = { pdfId, keys: [], chars: 0, savedAt: 0 });
    const value = storage.getItem(key) || '';
    // The index first: a clear cut short then leaves pages nothing paints,
    // never an index whose pages are gone.
    if (page) copy.keys.push(key); else copy.keys.unshift(key);
    copy.chars += key.length + value.length;
    if (!page) copy.savedAt = Date.parse(value.match(/"savedAt":"([^"]+)"/)?.[1]) || 0;
  }
  return [...copies.values()].sort((a, b) => a.savedAt - b.savedAt);
};

const clearCopy = (storage, { pdfId, keys, chars }) => {
  for (const key of keys) storage.removeItem(key);
  for (const listener of clearedListeners) listener({ pdfId, chars });
};

/** Clears the oldest copies, never `keepPdfId`'s, until all fit in `maxChars`. */
export const trimRenderCopies = (storage, keepPdfId, maxChars = RENDER_COPIES_MAX_CHARS) => {
  const copies = listRenderCopies(storage);
  let total = copies.reduce((sum, copy) => sum + copy.chars, 0);
  for (const copy of copies) {
    if (total <= maxChars) return;
    if (copy.pdfId === keepPdfId) continue;
    clearCopy(storage, copy);
    total -= copy.chars;
  }
};

/**
 * Runs `write`. While the store is full, clears one display copy at a time
 * (oldest first, never `keepPdfId`'s) and tries again. Throws the store's own
 * error when it still does not fit.
 */
export const writeWithRoom = (storage, write, keepPdfId = null) => {
  let copies = null;
  for (;;) {
    try {
      return write();
    } catch (error) {
      if (!isStorageFullError(error)) throw error;
      copies ||= listRenderCopies(storage).filter((copy) => copy.pdfId !== keepPdfId);
      if (!copies.length) throw error;
      clearCopy(storage, copies.shift());
    }
  }
};

/**
 * Makes every localStorage write in the app clear display copies when the
 * store is full, instead of failing. One place, because some seventy modules
 * (and the sign-in library) write there, many of them the only copy of work.
 */
export const installStorageRoom = (win = globalThis.window) => {
  let storage;
  try { storage = win?.localStorage; } catch { return; } // storage blocked
  const proto = storage && Object.getPrototypeOf(storage);
  if (!proto?.setItem || proto.setItem.makesRoom) return;
  const setItem = proto.setItem;
  const setItemWithRoom = function setItemWithRoom(key, value) {
    try {
      return setItem.call(this, key, value);
    } catch (error) {
      // sessionStorage has no copies; a display copy's own write makes room
      // itself (viewerShared.js), so it never clears a page it just wrote.
      if (this !== storage || !isStorageFullError(error)
        || String(key).startsWith(RENDER_COPY_PREFIX)
        || String(value).length > STORE_MAX_CHARS) throw error;
      return writeWithRoom(storage, () => setItem.call(storage, key, value));
    }
  };
  setItemWithRoom.makesRoom = true;
  proto.setItem = setItemWithRoom;
};
