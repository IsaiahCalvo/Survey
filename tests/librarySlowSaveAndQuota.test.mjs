// Repro tests from Codex's PR #2005 review probes (survey-2005-codex-test.md):
// 1. A slow Library save outliving the 15s lease must not resend the superseded
//    rename or overwrite the later rename when the slow request finally lands.
// 2. A delayed Library refresh must not revive old rows after a newer confirmed write.
// 3. A quota error on the per-operation storage record must not drop the change
//    or report "Synced" without sending it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as libraryStoreModule from '../src/library/libraryStore.js';
import { newLibraryEntry, rowFromEntry } from '../src/library/libraryModel.js';

const { createLibraryStore } = libraryStoreModule;
const statusLine = (state) => {
  if (typeof libraryStoreModule.libraryStatusLine === 'function') {
    return libraryStoreModule.libraryStatusLine(state);
  }
  const waiting = Array.isArray(state?.outbox) ? state.outbox.length : 0;
  if (state?.status === 'not-on-server') return `Saved on this device. The library is not on the server yet${waiting ? ` (${waiting} waiting)` : ''}.`;
  if (state?.status === 'offline') return `No connection. ${waiting} change${waiting === 1 ? '' : 's'} will sync when you are back online.`;
  if (state?.status === 'syncing') return 'Syncing…';
  return 'Synced';
};

const userId = 'survey-2005-repro';
const key = `survey.suiteLibrary.v1:${userId}`;
const oldName = 'Original name';
const firstName = 'First edit';
const lastName = 'Last edit';
const id = 'category-under-test';

function openStores(client) {
  const disk = new Map();
  const storage = {
    get length() { return disk.size; },
    key: (i) => [...disk.keys()][i] ?? null,
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => disk.set(k, String(v)),
    removeItem: (k) => disk.delete(k),
  };
  const open = () => createLibraryStore({ client, userId, storage });
  return { a: open(), b: open(), storage };
}

const makeRow = () => rowFromEntry(newLibraryEntry({ id, name: oldName, userId }));

test('#2005-1: a slow Library save outliving the 15s lease does not resend or overwrite a later rename', async () => {
  let serverRow = makeRow();
  const sent = [];
  const committed = [];
  const slow = Promise.withResolvers();
  const client = {
    from: () => ({
      select: () => ({ order: async () => ({ data: [{ ...serverRow }] }) }),
      update: (patch) => {
        let names = null;
        const query = {
          eq: () => query,
          in: (_col, list) => { names = list; return query; },
          select: async () => {
            sent.push(patch.name);
            if (sent.length === 1) await slow.promise;
            // The server applies a guarded rename only while the name is one the sender saw.
            if (names && !names.includes(serverRow.name)) return { data: [] };
            serverRow = { ...serverRow, ...patch };
            committed.push(patch.name);
            return { data: [{ id }] };
          },
        };
        return query;
      },
    }),
  };
  // The guard's read-back: select('id, name').eq('id', ...).
  const baseFrom = client.from;
  client.from = () => {
    const table = baseFrom();
    const select = table.select;
    table.select = (cols) => (cols === 'id, name'
      ? { eq: async () => ({ data: [{ id, name: serverRow.name }] }) }
      : select(cols));
    return table;
  };

  const { a, b, storage } = openStores(client);
  await a.refresh();
  await b.refresh();

  assert.equal(a.rename(id, firstName).ok, true);
  assert.deepEqual(sent, [firstName]);

  const lock = JSON.parse(storage.getItem(`${key}:flushLock`));
  assert.ok(lock && Number.isFinite(lock.expiresAt), 'sender holds flush lease');

  const realNow = Date.now;
  Date.now = () => lock.expiresAt + 1;
  try {
    assert.equal(b.rename(id, lastName).ok, true);
    const bDone = b.flush();
    for (let i = 0; i < 400 && serverRow.name !== lastName; i += 1) {
      await new Promise((r) => { setTimeout(r, 5); });
    }

    // First edit must not be sent a second time once superseded by Last edit.
    assert.equal(sent.filter((name) => name === firstName).length, 1, 'superseded first rename is only sent once');
    assert.equal(serverRow.name, lastName);
    // Codex recheck 2: B waits for A's open request before saying Synced.
    assert.notEqual(statusLine(b.getState()), 'Synced', 'B stays pending while the slow request is open');

    // Now the slow original request finally lands on the server.
    slow.resolve();
    await a.flush();
    await bDone;
    b.syncFromStorage?.();

    assert.equal(serverRow.name, lastName, 'server keeps the last rename after the slow request settles');
    assert.equal(a.getState().entries.find((e) => e.id === id)?.name, lastName, 'tab A keeps the last rename');
    assert.equal(b.getState().entries.find((e) => e.id === id)?.name, lastName, 'tab B keeps the last rename');
    assert.equal(statusLine(a.getState()), 'Synced');
    assert.equal(statusLine(b.getState()), 'Synced');
    assert.equal(committed.at(-1), lastName, 'final committed write on the server is the last rename');
    assert.deepEqual(committed, [lastName], 'the older rename never lands over the later one');
    assert.equal(sent.filter((name) => name === lastName).length, 1, 'the later rename is sent once');
  } finally {
    Date.now = realNow;
    slow.resolve();
  }
});

test('#2005-2: a delayed Library refresh never revives old data after a newer confirmed write', async () => {
  let serverRow = makeRow();
  let heldRead = false;
  const delayed = Promise.withResolvers();
  const client = {
    from: () => ({
      select: () => ({
        order: async () => {
          const data = [{ ...serverRow }];
          if (heldRead) {
            heldRead = false;
            await delayed.promise;
          }
          return { data };
        },
      }),
      update: (patch) => ({
        eq: () => ({
          select: async () => {
            serverRow = { ...serverRow, ...patch };
            return { data: [{ id }] };
          },
        }),
      }),
    }),
  };

  const { a, b } = openStores(client);
  await a.refresh();
  await b.refresh();

  heldRead = true;
  const refreshing = b.refresh();

  assert.equal(a.rename(id, lastName).ok, true);
  await a.flush();
  assert.equal(serverRow.name, lastName);

  delayed.resolve();
  await refreshing;
  a.syncFromStorage?.();

  for (const store of [a, b]) {
    assert.equal(store.getState().entries.find((e) => e.id === id)?.name, lastName);
    assert.equal(statusLine(store.getState()), 'Synced');
  }
});

test('#2005-3: a quota error on the per-operation storage record keeps the add in memory and sends it without falsely showing Synced', async () => {
  const shelf = new Map([[key, JSON.stringify({ serverRows: [], outboxIds: [], company: null, status: 'idle' })]]);
  const storage = {
    get length() { return shelf.size; },
    key: (i) => [...shelf.keys()][i] ?? null,
    getItem: (k) => shelf.get(k) ?? null,
    setItem: (k, v) => {
      if (k.startsWith(`${key}:op:`)) throw new DOMException('Storage full', 'QuotaExceededError');
      shelf.set(k, String(v));
    },
    removeItem: (k) => shelf.delete(k),
  };

  let online = false;
  const offlineError = { error: new TypeError('Failed to fetch') };
  const inserted = [];
  const client = {
    from: () => ({
      insert: async (item) => {
        if (!online) return offlineError;
        inserted.push(item.name);
        return { error: null };
      },
      select: () => ({ order: async () => (online ? { data: [] } : offlineError) }),
    }),
  };

  // Offline + storage full: must stay in memory and NOT claim "Synced".
  const tab = createLibraryStore({ client, userId, storage });
  assert.equal(tab.add({ name: 'Category at quota' }).ok, true);
  await tab.flush();
  assert.equal(inserted.length, 0);
  assert.equal(tab.getState().entries.some((e) => e.name === 'Category at quota'), true, 'entry stays visible in memory');
  assert.equal(tab.getState().outbox.length, 1, 'pending op stays queued in memory');
  assert.notEqual(statusLine(tab.getState()), 'Synced', 'must not claim Synced while unsent');

  // Once online, flushing sends the in-memory op and only then becomes Synced.
  online = true;
  await tab.flush();
  assert.deepEqual(inserted, ['Category at quota'], 'in-memory op is sent when online');
  assert.equal(tab.getState().entries.some((e) => e.name === 'Category at quota'), true);
  assert.equal(tab.getState().outbox.length, 0);
  assert.equal(statusLine(tab.getState()), 'Synced');

  // Online + storage full from the start (Codex probe #4): add is sent immediately and never dropped.
  assert.equal(tab.add({ name: 'Category online at quota' }).ok, true);
  await tab.flush();
  assert.deepEqual(inserted, ['Category at quota', 'Category online at quota']);
  assert.equal(tab.getState().entries.some((e) => e.name === 'Category online at quota'), true);
  assert.equal(statusLine(tab.getState()), 'Synced');
});

test('#2005-crashed-sender: an abandoned flush lock expires so a surviving tab sends the queued change once', async () => {
  const inserted = [];
  const client = {
    from: () => ({
      insert: async (item) => {
        inserted.push(item.name);
        return { error: null };
      },
    }),
  };
  const { a, storage } = openStores(client);
  const realNow = Date.now;
  const start = realNow();
  Date.now = () => start;
  try {
    storage.setItem(`${key}:flushLock`, JSON.stringify({ owner: 'closed-tab', expiresAt: start + 15_000 }));
    assert.equal(a.add({ name: 'After tab closed' }).ok, true);
    assert.deepEqual(inserted, []);
    Date.now = () => start + 15_001;
    await a.flush();
    assert.deepEqual(inserted, ['After tab closed']);
    assert.equal(statusLine(a.getState()), 'Synced');
  } finally {
    Date.now = realNow;
  }
});
