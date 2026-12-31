// Extra regression coverage for #1998 (two-tab Library outbox coordination &
// honest "Synced" status) and #1999 (bounded realtime catch-up retry,
// generation cancellation, wake trigger, and view-model safety).
// Uses namespace imports for new helpers so this file loads cleanly on main
// and fails at its behavioral assertions before the fix.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as Y from 'yjs';
import * as libraryStoreModule from '../src/library/libraryStore.js';
import * as annotationDocSyncModule from '../src/services/annotationDocSync.js';
import { getSyncStatusViewModel } from '../src/utils/syncStatusViewModel.js';

const { createLibraryStore } = libraryStoreModule;
const { openAnnotationDoc, __test } = annotationDocSyncModule;

function statusLineOf(state) {
  if (typeof libraryStoreModule.libraryStatusLine === 'function') {
    return libraryStoreModule.libraryStatusLine(state);
  }
  const waiting = Array.isArray(state?.outbox) ? state.outbox.length : 0;
  if (state?.status === 'not-on-server') return `Saved on this device. The library is not on the server yet${waiting ? ` (${waiting} waiting)` : ''}.`;
  if (state?.status === 'offline') return `No connection. ${waiting} change${waiting === 1 ? '' : 's'} will sync when you are back online.`;
  if (state?.status === 'syncing') return 'Syncing…';
  return 'Synced';
}

function fullStorage(map = new Map()) {
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('#1998: concurrent flush between two tabs sends each op once, preserves mid-flight adds, and stays syncing until all reach the server', async () => {
  const disk = new Map();
  const inserts = [];
  let releaseFirstInsert;
  const firstInsertStarted = new Promise((resolve) => {
    releaseFirstInsert = resolve;
  });
  let unblockFirstInsert;
  const firstInsertGate = new Promise((resolve) => {
    unblockFirstInsert = resolve;
  });
  const rows = [];
  const client = {
    from: () => ({
      insert: async (row) => {
        inserts.push(row.name);
        if (row.name === 'Doors') {
          releaseFirstInsert();
          await firstInsertGate;
        }
        rows.push(row);
        return { error: null };
      },
      select: () => ({ order: async () => ({ data: rows.slice(), error: null }) }),
    }),
  };

  let counter = 0;
  const openTab = () => createLibraryStore({
    client,
    userId: 'same-owner',
    storage: fullStorage(disk),
    mintId: () => `cat-${++counter}`,
  });

  const tabA = openTab();
  const tabB = openTab();

  assert.equal(tabA.add({ name: 'Doors' }).ok, true);
  await firstInsertStarted;

  // While Tab A is mid-request sending Doors, Tab B adds Cameras and flushes.
  assert.equal(tabB.add({ name: 'Cameras' }).ok, true);
  const flushB = tabB.flush();
  assert.notEqual(statusLineOf(tabB.getState()), 'Synced');

  // Give Tab B a chance to contend on the lock — it must not double-send Doors.
  await delay(40);
  assert.deepEqual(inserts, ['Doors'], 'Tab B waits for Tab A flush lock instead of duplicate-sending');

  unblockFirstInsert();
  await Promise.all([tabA.flush(), flushB]);

  assert.deepEqual(inserts, ['Doors', 'Cameras'], 'each queued op sent exactly once, in order');
  assert.deepEqual(rows.map((r) => r.name), ['Doors', 'Cameras']);
  assert.equal(tabA.getState().outbox.length, 0);
  assert.equal(tabB.getState().outbox.length, 0);
  assert.equal(statusLineOf(tabA.getState()), 'Synced');
  assert.equal(statusLineOf(tabB.getState()), 'Synced');
});

test('#1998: separate per-op records survive a clobbered main manifest key', async () => {
  const disk = new Map();
  const rows = [];
  let online = false;
  const offline = { error: new TypeError('Failed to fetch') };
  const client = {
    from: () => ({
      insert: async (row) => {
        if (!online) return offline;
        rows.push(row);
        return { error: null };
      },
      select: () => ({ order: async () => (online ? { data: rows.slice(), error: null } : offline) }),
    }),
  };
  let n = 0;
  const openTab = () => createLibraryStore({
    client,
    userId: 'race-owner',
    storage: fullStorage(disk),
    mintId: () => `id-${++n}`,
  });

  const a = openTab();
  const b = openTab();
  assert.equal(a.add({ name: 'Doors' }).ok, true);
  await a.flush();
  assert.equal(b.add({ name: 'Cameras' }).ok, true);
  await b.flush();

  // Simulate a simultaneous localStorage main-key overwrite that dropped Doors's opId
  // from the manifest while its separate :op: record remained on disk.
  const mainKey = 'survey.suiteLibrary.v1:race-owner';
  const manifest = JSON.parse(disk.get(mainKey));
  assert.ok(Array.isArray(manifest.outboxIds), 'manifest stores outboxIds for per-op records');
  assert.equal(manifest.outboxIds.length, 2);
  disk.set(mainKey, JSON.stringify({ ...manifest, outboxIds: [manifest.outboxIds[1]] }));

  online = true;
  const reopened = openTab();
  assert.equal(reopened.getState().outbox.length, 2);
  assert.notEqual(statusLineOf(reopened.getState()), 'Synced');
  await reopened.ready();
  assert.equal(reopened.getState().outbox.length, 0);
  assert.equal(statusLineOf(reopened.getState()), 'Synced');
  assert.deepEqual(rows.map((r) => r.name).sort(), ['Cameras', 'Doors']);
});

test('#1998: libraryStatusLine never reports Synced while pending changes remain and LibraryScreen uses it', () => {
  assert.equal(typeof libraryStoreModule.libraryStatusLine, 'function', 'libraryStore exports libraryStatusLine');
  const { libraryStatusLine } = libraryStoreModule;
  assert.equal(libraryStatusLine({ status: 'idle', outbox: [] }), 'Synced');
  assert.notEqual(libraryStatusLine({ status: 'idle', outbox: [{ op: 'add' }] }), 'Synced');
  assert.notEqual(libraryStatusLine({ status: 'syncing', outbox: [] }), 'Synced');
  assert.notEqual(libraryStatusLine({ status: 'offline', outbox: [{ op: 'add' }] }), 'Synced');
  assert.notEqual(libraryStatusLine({ status: 'not-on-server', outbox: [{ op: 'add' }] }), 'Synced');

  const screen = readFileSync(new URL('../src/library/LibraryScreen.jsx', import.meta.url), 'utf8');
  assert.match(screen, /import \{ libraryStatusLine \} from '\.\/libraryStore\.js';/);
  assert.match(screen, /return libraryStatusLine\(state\);/);
});

test('#1999: catch-up retry cancels on CLOSED and on a newer SUBSCRIBED join, and wake triggers retry immediately', async () => {
  assert.equal(
    typeof annotationDocSyncModule.retryPendingRealtimeCatchups,
    'function',
    'annotationDocSync exports retryPendingRealtimeCatchups',
  );
  const { retryPendingRealtimeCatchups } = annotationDocSyncModule;
  const doc = new Y.Doc();
  const author = new Y.Doc();
  const log = [];
  let onStatus;
  let failReads = false;
  let tailReads = 0;
  // A channel the server shut stays shut (rowNotes.js): the next SUBSCRIBED comes
  // on a new one, asked for at once when somebody signs in again.
  let signedIn;
  let joins = 0;
  const signInAgain = async () => {
    signedIn('SIGNED_IN', { access_token: `token-${joins}` });
    await delay(5);
  };
  const client = {
    auth: { onAuthStateChange(cb) { signedIn = cb; } },
    from(table) {
      if (table === 'annotation_snapshots') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
      }
      let cursor;
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query,
        gt: (_key, seq) => { cursor = Number(seq); return query; },
        then(resolve) {
          if (cursor == null) return resolve({ data: [] });
          tailReads += 1;
          if (failReads) return resolve({ error: { code: 'XX000', message: 'temporary outage' } });
          return resolve({ data: log.filter(({ seq }) => seq > cursor) });
        },
      };
      return query;
    },
    channel: () => ({
      on() { return this; },
      subscribe(cb) { joins += 1; onStatus = cb; return this; },
    }),
    removeChannel: async () => {},
  };

  let handle;
  try {
    handle = await openAnnotationDoc({
      documentId: 'catchup-cancel-doc', actorUserId: 'editor', clientId: 'reader',
      doc, supabase: client, enableLocal: false, enableRealtime: true,
    });
    await onStatus('SUBSCRIBED');
    assert.equal(handle.getSyncStatus().stage, 'idle');

    // Disconnect, add a remote mark, rejoin with failing reads, then immediately CLOSE.
    onStatus('CLOSED');
    author.getMap('marks').set('m-1', { id: 'm-1', pageNumber: 1, type: 'rect' });
    log.push({ seq: 1, client_id: 'writer', data: __test.bytesToPgHex(Y.encodeStateAsUpdate(author)) });

    failReads = true;
    await signInAgain();
    assert.equal(joins, 2);
    await onStatus('SUBSCRIBED');
    assert.equal(handle.getSyncStatus().stage, 'error');
    const readsAfterFail = tailReads;

    // Closing the channel must cancel the pending retry timer.
    onStatus('CLOSED');
    await delay(400);
    assert.equal(tailReads, readsAfterFail, 'no catch-up retry fires after channel CLOSED');
    assert.equal(handle.getSyncStatus().stage, 'error');

    // Rejoin with failing read, let backoff schedule, then recover endpoint and wake immediately.
    await signInAgain();
    assert.equal(joins, 3);
    await onStatus('SUBSCRIBED');
    assert.equal(handle.getSyncStatus().stage, 'error');
    failReads = false;
    retryPendingRealtimeCatchups('catchup-cancel-doc');
    await delay(50);

    assert.equal(doc.getMap('marks').has('m-1'), true, 'wake-triggered catch-up applies missed mark');
    assert.equal(handle.getSyncStatus().stage, 'idle');
    assert.equal(getSyncStatusViewModel(handle.getSyncStatus(), 0, false, { offline: false }).label, 'Up to date');
  } finally {
    await handle?.destroy();
    author.destroy();
    doc.destroy();
  }
});

test('#1999: syncStatusViewModel never reports Up to date when unhealthy or catching up, and YDocProvider wakes pending catch-ups', () => {
  assert.notEqual(getSyncStatusViewModel({ stage: 'idle', healthy: false }, 0, false, { offline: false }).label, 'Up to date');
  assert.notEqual(getSyncStatusViewModel({ stage: 'catching-up', healthy: true }, 0, false, { offline: false }).label, 'Up to date');
  assert.notEqual(getSyncStatusViewModel({ stage: 'connecting', healthy: true }, 0, false, { offline: false }).label, 'Up to date');
  assert.equal(getSyncStatusViewModel({ stage: 'idle', healthy: true }, 0, false, { offline: false }).label, 'Up to date');

  const ydocProvider = readFileSync(new URL('../src/components/collab/YDocProvider.jsx', import.meta.url), 'utf8');
  assert.match(ydocProvider, /retryPendingRealtimeCatchups\(docId\)/);
});
