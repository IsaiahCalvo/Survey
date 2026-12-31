// After sign-out or Delete account this device no longer names the last
// account's files where the next person can look (Settings → Crash reports).
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { accountFiles, bindAccountTracesToAuth, forgetAccountTraces, forgetDeletedAccount } from '../src/services/forgetAccountTraces.js';
import { writeLibraryListCache } from '../src/hooks/libraryListCache.js';
import { noteAction, recentActions, recordCrash, readCrashReports } from '../src/utils/crashLog.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    map,
  };
};
const pictures = () => ({ cleared: 0, async clear() { this.cleared += 1; } });

const put = (idb, name, store, rows) => new Promise((resolve, reject) => {
  const open = idb.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(store);
  open.onerror = reject;
  open.onsuccess = () => {
    const tx = open.result.transaction(store, 'readwrite');
    for (const [k, v] of rows) tx.objectStore(store).put(v, k);
    tx.oncomplete = () => { open.result.close(); resolve(); };
  };
});
const keys = (idb, name, store) => new Promise((resolve) => {
  const open = idb.open(name);
  open.onsuccess = () => {
    const all = open.result.transaction(store).objectStore(store).getAllKeys();
    all.onsuccess = () => { open.result.close(); resolve(all.result); };
  };
});

test('sign-out forgets file names and pictures, and keeps work and tabs', async () => {
  const storage = memoryStorage(); const sessionStore = memoryStorage(); const thumbs = pictures();
  noteAction('Tower plans.pdf');
  recordCrash({ kind: 'error', message: 'x', actions: ['Tower plans.pdf'] }, { storage });
  assert.equal(readCrashReports(storage).length, 1);
  storage.setItem('surveyLoadTrace', '["Tower plans.pdf"]');
  storage.setItem('surveyLoadTracePrev', '["Tower plans.pdf"]');
  storage.setItem('survey.openTabs.v1:u1', JSON.stringify({ v: 1, tabs: [{ id: 'd1', name: 'Tower plans.pdf' }], active: 'd1' }));
  storage.setItem('annotationsByPage_Tower', '{"1":{}}');
  storage.setItem('kalvoe.appearance', 'dark');
  sessionStore.setItem('__consoleLogBuffer', '["Tower plans.pdf"]');
  await forgetAccountTraces({ storage, sessionStore, thumbs });
  assert.equal(thumbs.cleared, 1);
  assert.deepEqual(recentActions(), []);
  assert.deepEqual([...storage.map.keys()].sort(), ['annotationsByPage_Tower', 'kalvoe.appearance', 'survey.openTabs.v1:u1']);
  assert.deepEqual(JSON.parse(storage.getItem('survey.openTabs.v1:u1')), { v: 1, tabs: [{ id: 'd1', name: '' }], active: 'd1' });
  assert.equal(sessionStore.length, 0);
});

test('Delete account takes everything of theirs, and nothing of anyone else', async () => {
  const storage = memoryStorage(); const indexedDb = new IDBFactory();
  writeLibraryListCache('u1', 'documents:all', [
    { id: 'd1', user_id: 'u1', name: 'Plan.pdf', file_size: 10 },
    { id: 's1', user_id: 'u2', name: 'Shared.pdf', file_size: 5 },
  ], { storage });
  const files = accountFiles('u1', storage);
  assert.deepEqual(files, [{ id: 'd1', pdfId: 'Plan.pdf-10' }]);
  for (const key of ['pdfData_Plan.pdf-10', 'pdfSidebar_Plan.pdf-10', 'cloudRenderAnnotationsByPage_Plan.pdf-10#1', 'survey:drive-dirty:d1',
    'survey.home.extras.u1', 'pdfData_Plan.pdf-101', 'annotationsByPage_Plan.pdf-10', 'survey.home.extras.u2', 'survey:drive-dirty:s1']) storage.setItem(key, '{}');
  storage.setItem('survey.offlineUnsentMarks.v1', JSON.stringify({ u1: { d1: {} }, u2: { d9: {} } }));
  storage.setItem('survey_document_history_events_v1', JSON.stringify({ d1: [{}], d9: [{}] }));
  await put(indexedDb, 'anno-d1-actor-u1-g0', 'updates', [[1, 'a']]);
  await put(indexedDb, 'anno-s1-actor-u1-g0', 'updates', [[1, 'a']]);
  await put(indexedDb, 'anno-d9-actor-u2-g0', 'updates', [[1, 'a']]);
  await put(indexedDb, 'survey-annotation-outbox-v2', 'pending', [['d1\u0000u1', 'a'], ['d9\u0000u2', 'b']]);
  // Work that was still waiting to be sent, in the stores accounts share.
  await put(indexedDb, 'survey-pending-uploads-v1', 'files', [['u1\u0000n1', { bytes: 1 }], ['u2\u0000n2', { bytes: 1 }]]);
  await put(indexedDb, 'survey-jobs-coming-in-v1', 'files', [['u1\u0000file:j', { bytes: 1 }], ['u2\u0000file:j', { bytes: 1 }]]);
  await put(indexedDb, 'survey-media-uploads', 'queued', [['k1', { documentId: 'd1' }], ['k9', { documentId: 'd9' }]]);
  await put(indexedDb, 'survey-agent', 'waiting', [['a1', { docKey: 'Plan.pdf-10' }], ['a9', { docKey: 'Other.pdf-3' }]]);
  await forgetDeletedAccount('u1', files, { storage, sessionStore: memoryStorage(), thumbs: pictures(), indexedDb });
  assert.deepEqual([...storage.map.keys()].sort(), [
    'annotationsByPage_Plan.pdf-10', 'pdfData_Plan.pdf-101', 'survey.home.extras.u2', 'survey.offlineUnsentMarks.v1', 'survey:drive-dirty:s1', 'survey_document_history_events_v1',
  ].sort());
  assert.deepEqual(JSON.parse(storage.getItem('survey.offlineUnsentMarks.v1')), { u2: { d9: {} } });
  assert.deepEqual(JSON.parse(storage.getItem('survey_document_history_events_v1')), { d9: [{}] });
  assert.deepEqual(await keys(indexedDb, 'anno-d1-actor-u1-g0', 'updates'), []);
  assert.deepEqual(await keys(indexedDb, 'anno-s1-actor-u1-g0', 'updates'), []);
  assert.deepEqual(await keys(indexedDb, 'anno-d9-actor-u2-g0', 'updates'), [1]);
  assert.deepEqual(await keys(indexedDb, 'survey-annotation-outbox-v2', 'pending'), ['d9\u0000u2']);
  assert.deepEqual(await keys(indexedDb, 'survey-pending-uploads-v1', 'files'), ['u2\u0000n2']);
  assert.deepEqual(await keys(indexedDb, 'survey-jobs-coming-in-v1', 'files'), ['u2\u0000file:j']);
  assert.deepEqual(await keys(indexedDb, 'survey-media-uploads', 'queued'), ['k9']);
  assert.deepEqual(await keys(indexedDb, 'survey-agent', 'waiting'), ['a9']);
});

test('a session that ends in another tab clears here too; a sign-in clears nothing', async () => {
  let fire; const thumbs = pictures();
  bindAccountTracesToAuth({ auth: { onAuthStateChange: (fn) => { fire = fn; } } }, { storage: memoryStorage(), sessionStore: memoryStorage(), thumbs });
  fire('SIGNED_IN'); fire('INITIAL_SESSION'); fire('TOKEN_REFRESHED');
  assert.equal(thumbs.cleared, 0);
  fire('SIGNED_OUT');
  assert.equal(thumbs.cleared, 1);
});
