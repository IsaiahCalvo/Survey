// KAL-1028 (GitHub #2801): the browser gives a site about 10 MB of
// localStorage (5 MB in Safari). Survey keeps a display copy of every cloud
// document's marks there (viewerShared.js, saveCloudRenderAnnotationsByPage) so
// a reopen paints at once, and nothing ever cleared the copies of documents
// opened long ago. Once they filled the store, every other write failed: a new
// upload, a mark on a local file, a photo in a note, the queue of offline work.
//
// What may be cleared, and what never:
//   - only keys that start with RENDER_COPY_PREFIX. Any other key may be the
//     only copy of somebody's work;
//   - and only a copy known to hold nothing the document's own store lacks. A
//     document whose store is empty is filled from what the copy painted
//     (useAnnotationDoc.js), so a mark drawn before that store opened can be in
//     the copy alone. The viewer says so with each save (`settled` in the
//     index); services/renderCopyCheck.js asks the server about older copies.
// A cleared copy leaves a small index with no pages behind. Without it the next
// open of some documents would paint an old backup (`annotationsByPage_*`),
// bringing deleted marks back.

export const RENDER_COPY_PREFIX = 'cloudRenderAnnotationsByPage_';
// All display copies together, in characters (Chrome's 10 MB is 5.2 million).
export const RENDER_COPIES_MAX_CHARS = 4_000_000;
// The most any browser gives a site.
export const STORE_MAX_CHARS = 5_242_880;

export const isStorageFullError = (error) => error?.name === 'QuotaExceededError'
  || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  || error?.code === 22;

// viewerShared.js, which writes the copies: `isOpen(pdfId)` this tab holds the
// document, `job(pdfId)` a save being written now, `cleared(pdfId)`.
let owner = { isOpen: () => false, job: () => null, cleared: () => {} };
export const setRenderCopyOwner = (next) => { owner = next; };

// A page key is `<prefix><pdfId>#<page number>`; the index key has no such
// ending. A pdfId can hold a '#' of its own ("Plan #3.pdf-1234").
const PAGE_KEY_ENDING = /#\d+$/;
// The facts sit in front of the pages in the index.
const INDEX_HEAD = 400;

/** Every display copy in `storage`, the ones to clear first in front. */
export const listRenderCopies = (storage) => {
  const copies = new Map();
  const count = storage.length;
  for (let i = 0; i < count; i += 1) {
    const key = storage.key(i);
    if (!key?.startsWith(RENDER_COPY_PREFIX)) continue;
    const page = key.match(PAGE_KEY_ENDING);
    const pdfId = key.slice(RENDER_COPY_PREFIX.length, page ? page.index : undefined);
    let copy = copies.get(pdfId);
    if (!copy) copies.set(pdfId, copy = { pdfId, indexKey: null, pageKeys: [], savedAt: 0 });
    if (page) copy.pageKeys.push(key); else copy.indexKey = key;
  }
  for (const copy of copies.values()) {
    const index = copy.indexKey ? storage.getItem(copy.indexKey) || '' : '';
    const head = index.slice(0, INDEX_HEAD);
    copy.savedAt = Date.parse(index.match(/"savedAt":"([^"]+)"/)?.[1]) || 0;
    copy.documentId = head.match(/"documentId":"([^"]+)"/)?.[1] || null;
    copy.cutoverTs = head.match(/"cutoverTs":"([^"]+)"/)?.[1] || null;
    copy.settled = head.includes('"settled":true');
    copy.cleared = head.includes('"cleared":true');
    // Written before copies said so: ask (services/renderCopyCheck.js).
    copy.unknown = Boolean(copy.documentId) && !copy.settled && !copy.cleared && !head.includes('"chars":');
    copy.chars = Number(head.match(/"chars":(\d+)/)?.[1]) || copy.pageKeys.reduce(
      (sum, key) => sum + key.length + (storage.getItem(key)?.length || 0),
      (copy.indexKey?.length || 0) + index.length,
    );
    copy.open = owner.isOpen(copy.pdfId);
  }
  // A document open here goes last; else the one saved longest ago goes first.
  return [...copies.values()].sort((a, b) => a.open - b.open || a.savedAt - b.savedAt);
};

const mayClear = (copy) => {
  const job = owner.job(copy.pdfId);
  if (job) return job.settled;
  // Pages with no index are a write cut short: nothing ever reads them.
  return copy.settled || (!copy.indexKey && copy.pageKeys.length > 0);
};

const clearCopy = (storage, { pdfId, indexKey, pageKeys, documentId, cutoverTs, savedAt }) => {
  if (indexKey) storage.removeItem(indexKey);
  for (const key of pageKeys) storage.removeItem(key);
  if (indexKey) {
    try {
      storage.setItem(indexKey, JSON.stringify({
        version: 2, savedAt: new Date(savedAt).toISOString(), documentId, cutoverTs, cleared: true, pages: {},
      }));
    } catch { /* storage blocked */ }
  }
  owner.cleared(pdfId);
};

/** Clears copies, never `keepPdfId`'s, until all of them fit in `maxChars`. */
export const trimRenderCopies = (storage, keepPdfId = null, maxChars = RENDER_COPIES_MAX_CHARS) => {
  const copies = listRenderCopies(storage);
  let total = copies.reduce((sum, copy) => sum + copy.chars, 0);
  for (const copy of copies) {
    if (total <= maxChars) return;
    if (copy.pdfId === keepPdfId || !mayClear(copy)) continue;
    clearCopy(storage, copy);
    total -= copy.chars;
  }
};

const usedChars = (storage) => {
  let used = 0;
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    used += key.length + (storage.getItem(key)?.length || 0);
  }
  return used;
};

/**
 * Runs `write`. While the store is full, clears one copy at a time (never
 * `keepPdfId`'s) and tries again. Throws the store's own error when nothing is
 * left to clear, and at once when `need` more characters could not fit even
 * with every copy gone.
 */
export const writeWithRoom = (storage, write, { keepPdfId = null, need = 0 } = {}) => {
  let copies = null;
  for (;;) {
    try {
      return write();
    } catch (error) {
      if (!isStorageFullError(error)) throw error;
      if (!copies) {
        copies = listRenderCopies(storage).filter((copy) => copy.pdfId !== keepPdfId && mayClear(copy));
        const freed = copies.reduce((sum, copy) => sum + copy.chars, 0);
        if (usedChars(storage) - freed + need > STORE_MAX_CHARS) throw error;
      }
      if (!copies.length) throw error;
      clearCopy(storage, copies.shift());
    }
  }
};

/** Copies of these documents hold nothing their store lacks (renderCopyCheck.js). */
export const markRenderCopiesSettled = (storage, documentIds) => {
  for (const copy of listRenderCopies(storage)) {
    if (!copy.unknown || copy.open || !documentIds.has(copy.documentId)) continue;
    const index = storage.getItem(copy.indexKey);
    const marked = index.replace('{', `{"settled":true,"chars":${copy.chars},`);
    try {
      storage.setItem(copy.indexKey, marked);
    } catch {
      clearCopy(storage, copy); // no room for even that
    }
  }
};

let sparing = false;
/** Runs a write that is not worth a display copy: a second copy of safe work. */
export const withoutClearingCopies = (write) => {
  const before = sparing;
  sparing = true;
  try { return write(); } finally { sparing = before; }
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
      if (this !== storage || sparing || !isStorageFullError(error)
        || String(key).startsWith(RENDER_COPY_PREFIX)) throw error;
      const text = String(value);
      const need = text.length - (storage.getItem(key)?.length || 0);
      return writeWithRoom(storage, () => setItem.call(storage, key, text), { need });
    }
  };
  setItemWithRoom.makesRoom = true;
  proto.setItem = setItemWithRoom;
};
