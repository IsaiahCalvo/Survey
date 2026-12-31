/**
 * The bytes of PDFs added with no connection, until the server has them
 * (offlineLibrary.js). They are the only copy of that work, so unlike
 * offlineDocuments.js signing out does not empty this store: each file is kept
 * under the account that added it, and only that account reads it.
 */
import { readStoredBytes, storableBytes } from '../utils/storedBytes.js';

const DB_NAME = 'survey-pending-uploads-v1';
const STORE = 'files';
const keyOf = (userId, documentId) => `${userId}\u0000${documentId}`;

export function createPendingUploadFiles({ indexedDb = globalThis.indexedDB, name = DB_NAME } = {}) {
  let opening = null;
  const open = () => {
    opening ||= new Promise((resolve, reject) => {
      if (!indexedDb?.open) { reject(new Error('This device can’t keep files.')); return; }
      const request = indexedDb.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); opening = null; };
        resolve(request.result);
      };
    }).catch((error) => { opening = null; throw error; });
    return opening;
  };
  // Settles when the write is on the disk, not when it was asked for.
  const run = async (mode, ask) => {
    const database = await open();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      const request = ask(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || new Error('This device could not keep the file.'));
    });
  };
  return {
    /** Rejects when there is no room: the caller must say so. */
    put: (userId, documentId, bytes) => run('readwrite', (store) => store.put({ key: keyOf(userId, documentId), userId, documentId, bytes: storableBytes(bytes) })),
    read: async (userId, documentId) => await readStoredBytes((await run('readonly', (store) => store.get(keyOf(userId, documentId))))?.bytes) ?? null,
    remove: (userId, documentId) => run('readwrite', (store) => store.delete(keyOf(userId, documentId))),
    /** Document ids of this person's files. */
    ids: async (userId) => ((await run('readonly', (store) => store.getAllKeys())) || [])
      .filter((key) => key.startsWith(keyOf(userId, ''))).map((key) => key.slice(keyOf(userId, '').length)),
  };
}

let shared = null;
export function pendingUploadFiles() {
  shared ||= createPendingUploadFiles();
  return shared;
}
