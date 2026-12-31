/**
 * What this device still says about the last account after it leaves.
 *
 * The PDFs, page previews and Home lists were already emptied at sign-out.
 * The pictures of first pages stayed, and so did the file names in Settings →
 * Crash reports (which the next person on a shared computer can open), in the
 * open-time trace, in the console log and in the saved tabs.
 *
 * Sign-out (forgetAccountTraces) takes only what holds nobody's work: marks
 * the server does not have yet stay on the device for the same person's next
 * sign-in. Delete account (forgetDeletedAccount) takes everything of theirs,
 * since nothing can be sent for an account that is gone.
 */
import { clearSurveyMediaCopies } from './surveyMediaCopies.js';
import { forgetFileLists } from './fileLists.js';
import { thumbnailStore } from './thumbnailStore.js';
import { forgetCrashLog } from '../utils/crashLog.js';
import { forgetLoadTrace } from '../utils/loadTrace.js';
import { forgetSavedTabNames } from '../tabs/tabStrip.js';
import { forgetDocumentPeople } from '../utils/keptDocumentPeople.js';
import { readLibraryListCache } from '../hooks/libraryListCache.js';

const CONSOLE_LOG_KEY = '__consoleLogBuffer';
// The viewer's per-file keys, each followed by "<file name>-<size>" (getPDFId).
const PER_FILE_PREFIXES = ['pdfData_', 'pdfSidebar_', 'toolPrefs_', 'regionOverlayStates_', 'cloudRenderAnnotationsByPage_'];
const HISTORY_KEY = 'survey_document_history_events_v1';
const UNSENT_MARKS_KEY = 'survey.offlineUnsentMarks.v1';
// Stores several accounts share, each holding work that waits to be sent.
const SHARED_DBS = new Set([
  'survey-annotation-outbox-v2', // marks
  'survey-media-uploads', // photos, clips, recordings
  'survey-pending-uploads-v1', // new PDFs
  'survey-jobs-coming-in-v1', // jobs from Walkthru and Plot
  'survey-agent', // messages to the agent
]);

const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const session = () => { try { return globalThis.sessionStorage || null; } catch { return null; } };

function forgetConsoleLog(storage) {
  const buffer = globalThis.__consoleLogBuffer; // written back when the page closes
  if (Array.isArray(buffer)) buffer.length = 0;
  try { storage?.removeItem(CONSOLE_LOG_KEY); } catch { /* storage off */ }
}

/** Sign-out. Resolves when the pictures are gone; never rejects. */
export async function forgetAccountTraces({ storage = local(), sessionStore = session(), thumbs = thumbnailStore() } = {}) {
  const media = clearSurveyMediaCopies();
  forgetCrashLog(storage);
  forgetLoadTrace(storage);
  forgetSavedTabNames(storage);
  forgetDocumentPeople(storage);
  forgetFileLists(storage);
  forgetConsoleLog(sessionStore);
  try { await thumbs.clear(); } catch { /* pictures only */ }
  await media;
}

const storageKeys = (storage) => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(Boolean);

function editJson(storage, key, edit) {
  try {
    const value = JSON.parse(storage.getItem(key) || 'null');
    if (!value || typeof value !== 'object') return;
    const next = edit(value);
    if (Object.keys(next).length) storage.setItem(key, JSON.stringify(next)); else storage.removeItem(key);
  } catch { /* unreadable: left */ }
}

/** The account's own files, from the Home list kept on this device. */
export function accountFiles(userId, storage = local()) {
  return (readLibraryListCache(userId, 'documents:all', { storage }) || [])
    .filter((row) => row?.id && row.user_id === userId)
    .map((row) => ({ id: String(row.id), pdfId: `${row.name}-${row.file_size}` }));
}

/** Every localStorage entry of a deleted account. Another person's stay. */
export function forgetAccountStorage(userId, files, storage = local()) {
  if (!userId || !storage) return;
  const ids = new Set(files.map((file) => file.id));
  const perFile = new Set(files.flatMap((file) => PER_FILE_PREFIXES.map((prefix) => prefix + file.pdfId)));
  for (const key of storageKeys(storage)) {
    const mine = key.includes(userId) || perFile.has(key) || perFile.has(key.replace(/#\d+$/, ''))
      || [...ids].some((id) => key.includes(id));
    if (mine) try { storage.removeItem(key); } catch { /* storage off */ }
  }
  editJson(storage, UNSENT_MARKS_KEY, ({ [userId]: _gone, ...others }) => others);
  editJson(storage, HISTORY_KEY, (rows) => Object.fromEntries(Object.entries(rows).filter(([id]) => !ids.has(id))));
}

const settled = (request) => new Promise((resolve) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => resolve(null);
  request.onblocked = () => resolve(null);
});

/** Empties each of the account's mark stores. The viewer may still hold one
 *  open, which would block deleting it, so its rows go instead. */
async function forgetAccountDatabases(userId, files, indexedDb = globalThis.indexedDB) {
  if (typeof indexedDb?.databases !== 'function') return;
  const ids = files.map((file) => file.id);
  const marks = [userId, ...ids, ...files.map((file) => file.pdfId)];
  const isTheirs = (text) => marks.some((mark) => text.includes(mark));
  const names = (await indexedDb.databases()).map((entry) => entry.name).filter(Boolean);
  await Promise.all(names.map(async (name) => {
    const whole = name.includes(userId) || ids.some((id) => name === id || name.startsWith(`anno-${id}`));
    if (!whole && !SHARED_DBS.has(name)) return;
    const db = await settled(indexedDb.open(name));
    if (!db) return;
    try {
      const stores = [...db.objectStoreNames];
      if (!stores.length) return;
      const tx = db.transaction(stores, 'readwrite');
      const done = new Promise((resolve) => { tx.oncomplete = resolve; tx.onerror = resolve; tx.onabort = resolve; });
      for (const storeName of stores) {
        const store = tx.objectStore(storeName);
        if (whole) { store.clear(); continue; }
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (!at) return;
          const words = Object.values(at.value || {}).filter((value) => typeof value === 'string');
          if ([String(at.primaryKey), ...words].some(isTheirs)) at.delete();
          at.continue();
        };
      }
      await done;
    } finally {
      db.close();
    }
  }));
}

/** Delete account, after the server removed it. `files`: accountFiles(), read
 *  before the sign-out empties the Home list. Never rejects. */
export async function forgetDeletedAccount(userId, files = [], options = {}) {
  const { storage = local(), indexedDb } = options;
  forgetAccountStorage(userId, files, storage);
  // An open document writes its display copy once more as the page reloads
  // (viewerShared.js). This listener comes after that one.
  globalThis.addEventListener?.('pagehide', () => forgetAccountStorage(userId, files, storage), { once: true });
  await Promise.all([
    forgetAccountTraces(options),
    forgetAccountDatabases(userId, files, indexedDb).catch(() => {}),
  ]);
}

/** The session ended some other way (another tab signed out, or it ran out). */
export function bindAccountTracesToAuth(client, options) {
  client?.auth?.onAuthStateChange?.((event) => {
    if (event === 'SIGNED_OUT') void forgetAccountTraces(options);
  });
}
