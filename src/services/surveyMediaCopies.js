/**
 * Survey Marker photos, videos and recordings kept on this device beside a
 * document that is kept here (offlineDocuments.js: every document opened in
 * the desktop app, and any document switched to "Make available offline").
 *
 * The files live in Storage and open through signed links, so with no internet
 * a kept document showed its markers with empty pictures and recordings that
 * would not play, the ones added on this very computer included (KAL-1037).
 * What this device sends or shows is now kept here too. Nothing is downloaded
 * ahead of time: files nobody opened on this device still need a connection.
 *
 * A copy goes when its document's copy goes, when its file is removed, when
 * the server refuses it, and at sign-out.
 */
import { offlineDocuments, heldOfflineCopy, OFFLINE_DOCS_CHANGED_EVENT } from './offlineDocuments.js';

const DB_NAME = 'survey-media-copies';
const STORE = 'copies';
export const MEDIA_COPY_MAX_BYTES = 25 * 1024 * 1024;

const keyOf = (actorId, path) => `${actorId}|${path}`;
const documentOf = (path) => String(path || '').split('/')[0];

let opening = null;
function openDb() {
  opening ||= new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null); // no IndexedDB (private windows, tests)
    }
  });
  return opening;
}

/** Runs one request; undefined when the store can't be used. */
async function withStore(mode, fn) {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function isKept(actorId, documentId, docs = offlineDocuments()) {
  await docs.load(actorId);
  return docs.isPinned(actorId, documentId) || heldOfflineCopy(documentId);
}

/** True when files of the document at `path` are kept on this device. */
export async function keepsMediaCopies(actorId, path) {
  if (!actorId || !path) return false;
  try { return await isKept(actorId, documentOf(path)); } catch { return false; }
}

/** Keeps one file. Resolves true when it is kept. Never rejects. */
export async function keepSurveyMediaCopy(actorId, path, blob) {
  if (!blob?.size || blob.size > MEDIA_COPY_MAX_BYTES || !(await keepsMediaCopies(actorId, path))) return false;
  return (await withStore('readwrite', (store) => store.put(blob, keyOf(actorId, path)))) !== undefined;
}

/** The kept file, or null. */
export async function readSurveyMediaCopy(actorId, path) {
  if (!actorId || !path) return null;
  return (await withStore('readonly', (store) => store.get(keyOf(actorId, path)))) || null;
}

async function forgetWhere(gone) {
  const keys = await withStore('readonly', (store) => store.getAllKeys());
  const drop = (keys || []).filter((key) => gone(key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)));
  if (drop.length) await withStore('readwrite', (store) => { drop.forEach((key) => store.delete(key)); });
}

export function forgetSurveyMediaCopies(paths) {
  const gone = new Set(paths);
  return forgetWhere((_actorId, path) => gone.has(path));
}

/** Sign-out: nothing of any account stays. */
export const clearSurveyMediaCopies = () => withStore('readwrite', (store) => store.clear());

/** Drops the files of documents this account no longer keeps here, and other accounts' files. */
export async function sweepSurveyMediaCopies(actorId, docs = offlineDocuments()) {
  await docs.load(actorId);
  await forgetWhere((owner, path) => owner !== actorId
    || !(docs.isPinned(actorId, documentOf(path)) || heldOfflineCopy(documentOf(path))));
}

try {
  globalThis.addEventListener?.(OFFLINE_DOCS_CHANGED_EVENT, ({ detail }) => {
    if (detail?.actorId) void sweepSurveyMediaCopies(detail.actorId).catch(() => {});
  });
} catch { /* no DOM events (tests, workers) */ }
