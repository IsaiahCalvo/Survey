// Survey Marker media picked with no signal (#1978), kept on the device and
// uploaded when the signal is back, like the answers and text beside it
// (every app works offline and syncs later). Before this the upload failed
// with "Couldn't reach media storage" and the photo was gone until it was
// picked again.
//
// One IndexedDB store of { key, documentId, markerId, kind, name, type,
// durationMs, mediaId, meta, blob, createdAt }. Project Photos (#2457) keep
// their offline adds here too, under their own documentId
// (projectPhotosOffline.js), so one store holds every file waiting to upload. Where IndexedDB is missing or
// blocked (private windows, tests) the queue lives for the session only.
//
// Each item keeps one mediaId for every try, so a retry after an upload whose
// answer was lost lands on the same stored file instead of a second copy.

const DB_NAME = 'survey-media-uploads';
const STORE = 'queued';

let opening = null;
const memory = new Map();
const listeners = new Set();
const flushing = new Map(); // documentId -> Promise

function openDb() {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('documentId', 'documentId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

async function withStore(mode, fn) {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result ?? true);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// The store is shared by every tab of this browser, so each hears the others'
// changes: a file one tab sent stops saying "Waiting" in the rest (KAL-1051).
let channel = null;
function otherTabs() {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(DB_NAME);
  channel.unref?.(); // Node: an open channel must not hold a finished run
  channel.onmessage = (event) => tellListeners(event.data);
  return channel;
}

function changed(documentId) {
  tellListeners(documentId);
  otherTabs()?.postMessage(documentId);
}

function tellListeners(documentId) {
  for (const fn of listeners) {
    try { fn(documentId); } catch { /* a listener's own error stays its own */ }
  }
}

/** Called with the documentId whenever its queue changes. Returns an unsubscribe. */
export function onSurveyMediaQueueChange(fn) {
  listeners.add(fn);
  otherTabs();
  return () => listeners.delete(fn);
}

/**
 * True when an upload failed for want of a signal, or because our server is
 * down, so the file should wait on the device. A refusal (no permission, too large, storage full) is not
 * kept: it would fail the same way later.
 */
export function isWaitForSignalError(error, { online = typeof navigator === 'undefined' ? true : navigator.onLine !== false } = {}) {
  if (error?.code === 'network' || error?.code === 'server') return true;
  return online === false && !['forbidden', 'too-large', 'quota', 'unsupported-type', 'not-set-up', 'no-document', 'no-marker', 'empty-file'].includes(error?.code);
}

/**
 * Keeps a file for later. Returns the queued item (without its blob).
 * mediaId: the caller's own id when it already has one (a photo whose first
 * try stored the file but lost the answer). meta: small extra facts the
 * caller's upload needs back.
 */
export async function queueSurveyMediaUpload(args) {
  return storeItem(newItem(args));
}

function newItem({ documentId, markerId, file, kind, durationMs = null, mediaId = null, meta = null }) {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    documentId,
    markerId,
    kind,
    name: file?.name || '',
    type: file?.type || '',
    durationMs: Number(durationMs) > 0 ? Number(durationMs) : null,
    mediaId: mediaId || globalThis.crypto.randomUUID(),
    meta: meta && typeof meta === 'object' ? { ...meta } : null,
    blob: file,
    createdAt: Date.now(),
  };
}

async function storeItem(item) {
  memory.set(item.key, item);
  // Once stored, the store has the say: another tab may send the file.
  item.stored = Boolean(await withStore('readwrite', (store) => store.put(item)));
  // A private window in Safari stores no files, but it does store their bytes.
  if (!item.stored && item.blob?.arrayBuffer) {
    const bytes = await item.blob.arrayBuffer().catch(() => null);
    if (bytes) item.stored = Boolean(await withStore('readwrite', (store) => store.put({ ...item, stored: true, blob: null, bytes })));
  }
  if (!item.stored) askBeforeLeaving();
  changed(item.documentId);
  const { blob: _blob, stored, ...rest } = item;
  return { ...rest, onDevice: stored };
}

// Files a page is sending right now (KAL-1053). Each is on the device too, so
// a window closed in the middle does not lose it: the next open sends it. The
// page holds a lock with the file's key, which the browser lets go of when the
// page ends, however it ends. While it is held the file is nobody else's, and
// it does not count as waiting.
const sendingHere = new Set();
const SENDING_LOCK = `${DB_NAME}:sending:`;
const SENDING_NO_LOCKS_MS = 15 * 60 * 1000;

function holdLock(key) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    locks.request(SENDING_LOCK + key, () => new Promise((letGo) => resolve(letGo))).catch(() => resolve(() => {}));
  });
}

/** Takes away the files some page is sending right now. */
async function notBeingSent(rows) {
  if (!rows.some((row) => row.sending)) return rows;
  let held = null;
  try { held = (await globalThis.navigator?.locks?.query?.())?.held?.map((lock) => lock.name) || null; } catch { /* no locks here */ }
  return rows.filter((row) => {
    if (!row.sending) return true;
    if (sendingHere.has(row.key)) return false;
    return held ? !held.includes(SENDING_LOCK + row.key) : Date.now() - row.createdAt > SENDING_NO_LOCKS_MS;
  });
}

/**
 * Keeps a file on the device while this page sends it. Returns at once (a
 * long video need not be stored before it starts to go):
 *   mediaId   send it under this id, so a second try can't make a second file
 *   sent()    it is on its marker: the copy goes
 *   wait()    no signal: the copy stays and waits. -> as queueSurveyMediaUpload
 */
export function holdSurveyMediaWhileSending(args) {
  const item = { ...newItem(args), sending: true };
  sendingHere.add(item.key);
  let letGo = () => {};
  const held = (async () => {
    letGo = await holdLock(item.key);
    await storeItem(item);
  })();
  const end = async (work) => {
    await held;
    try { return await work(); } finally {
      sendingHere.delete(item.key);
      letGo();
    }
  };
  return {
    mediaId: item.mediaId,
    sent: () => end(() => removeQueuedSurveyMedia(item)),
    wait: async () => {
      const kept = await end(() => { delete item.sending; return storeItem(item); });
      changed(item.documentId);
      return kept;
    },
  };
}

// The device had no room for a file (KAL-1052): it is only in this page until
// it is sent, so leaving asks first.
let asking = false;
function askBeforeLeaving() {
  if (asking || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  asking = true;
  window.addEventListener('beforeunload', (event) => {
    if (![...memory.values()].some((row) => row.stored === false)) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

/** What to say about a file that waits. `what`: "The photo". `error`: why it did not go. */
export function waitingFileWords(what, onDevice = true, error = null) {
  if (error?.code === 'server') {
    return onDevice
      ? `Waiting for the server. ${what} is saved on this device and uploads by itself.`
      : `The server is not answering, and this device has no room left. ${what} is not saved on it. Keep Survey open until it uploads, or free up space.`;
  }
  return onDevice
    ? `No signal. ${what} is saved on this device and uploads when you're back online.`
    : `No signal, and this device has no room left. ${what} is not saved on it. Keep Survey open until you're back online, or free up space.`;
}

const withFile = ({ bytes, ...row }) => (bytes ? { ...row, blob: new Blob([bytes], { type: row.type }) } : row);

/** This document's queued files (optionally one marker's), oldest first. */
export async function listQueuedSurveyMedia(documentId, markerId = null) {
  if (!documentId) return [];
  const stored = await withStore('readonly', (store) => store.index('documentId').getAll(documentId));
  const byKey = new Map();
  for (const row of Array.isArray(stored) ? stored : []) byKey.set(row.key, row);
  for (const row of memory.values()) if (row.documentId === documentId && !byKey.has(row.key) && !(row.stored && Array.isArray(stored))) byKey.set(row.key, row);
  return (await notBeingSent([...byKey.values()]))
    .filter((row) => !markerId || row.markerId === markerId)
    .map(withFile)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/** Every document with files waiting: Map(documentId -> Set of the accounts they wait for). */
export async function listQueuedDocuments() {
  const stored = await withStore('readonly', (store) => store.getAll());
  const out = new Map();
  for (const row of await notBeingSent([...(Array.isArray(stored) ? stored : []), ...[...memory.values()].filter((row) => !(row.stored && Array.isArray(stored)))])) {
    if (!out.has(row.documentId)) out.set(row.documentId, new Set());
    out.get(row.documentId).add(row.meta?.actorId ?? null);
  }
  return out;
}

export async function removeQueuedSurveyMedia(item) {
  if (!item?.key) return;
  memory.delete(item.key);
  await withStore('readwrite', (store) => store.delete(item.key));
  changed(item.documentId);
}

function asFile(item) {
  const blob = item.blob;
  if (!blob) return null;
  if (typeof File !== 'undefined' && !(blob instanceof File)) {
    try { return new File([blob], item.name || 'photo', { type: item.type || blob.type || '' }); } catch { /* fall through */ }
  }
  return blob;
}

/**
 * Uploads this document's queued files, one at a time.
 *   upload(args)            uploadSurveyMedia
 *   addRef(markerId, ref)   returns true once the marker's note holds the ref
 *                           'gone': the marker was deleted. The file stays (an Undo
 *                           brings the marker back) and the next one is sent
 *   onDropped(item, error)  a file storage refused for good (it is removed)
 *   onRemoved(ref)          a file taken off the queue while it was being sent
 *   only(item)              false skips a file
 * Stops if storage is unreachable or the note cannot accept the ref yet. A
 * server fault may be about one file, so the next one gets its try.
 * One run per document at a time; a second call joins the running one. Tabs take
 * turns too: when two sent the same file at once, the slower one found it off
 * the queue, took that for "removed by the person" and deleted the photo the
 * other had just put on the marker (KAL-1051).
 */
export function flushSurveyMediaUploads(documentId, { upload, addRef, onDropped, onRemoved, only } = {}) {
  if (!documentId || !upload || !addRef) return Promise.resolve({ uploaded: 0 });
  const running = flushing.get(documentId);
  if (running) return running;
  const locks = globalThis.navigator?.locks;
  const inTurn = (work) => (locks?.request ? locks.request(`${DB_NAME}:${documentId}`, work) : work());
  const run = inTurn(async () => {
    let uploaded = 0;
    let faults = 0;
    for (const item of await listQueuedSurveyMedia(documentId)) {
      if (only && !only(item)) continue;
      const file = asFile(item);
      if (!file) { await removeQueuedSurveyMedia(item); continue; }
      let ref;
      try {
        ref = await upload({
          documentId,
          markerId: item.markerId,
          file,
          kind: item.kind,
          durationMs: item.durationMs,
          mediaId: item.mediaId,
          meta: item.meta || null,
          createdAt: item.createdAt,
          _allowExisting: true,
        });
      } catch (error) {
        if (error?.code === 'server' && (faults += 1) < 2) continue;
        if (isWaitForSignalError(error)) break;
        await removeQueuedSurveyMedia(item);
        onDropped?.(item, error);
        continue;
      }
      if (!(await listQueuedSurveyMedia(documentId)).some((row) => row.key === item.key)) {
        onRemoved?.(ref);
        continue;
      }
      const added = await addRef(item.markerId, ref);
      if (added === 'gone') continue;
      if (added !== true) return { uploaded, attachmentPending: true };
      await removeQueuedSurveyMedia(item);
      uploaded += 1;
    }
    return { uploaded };
  }).finally(() => flushing.delete(documentId));
  flushing.set(documentId, run);
  return run;
}

/** Tests only: forget the session copy. */
export function _resetSurveyMediaQueueForTests() {
  memory.clear();
  flushing.clear();
  sendingHere.clear();
}
