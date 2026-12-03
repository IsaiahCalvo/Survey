// Codex recheck of PR #2005 at 2e5c543f (survey-2005-codex-test.md):
// 1. After a lease expires, an older rename that lands late must never
//    overwrite the later rename, and each rename is sent once.
// 2. With browser storage unavailable, a Library write must not hang.
// A guarded rename only replaces a name the sender saw, as the real server
// does with `.in('name', from)`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLibraryStore, libraryStatusLine, takeRepairTurn } from '../src/library/libraryStore.js';
import { newLibraryEntry, rowFromEntry } from '../src/library/libraryModel.js';

const userId = 'survey-2005-recheck';
const key = `survey.suiteLibrary.v1:${userId}`;
const id = 'category-under-test';

function fakeServer({ name = 'Original name', hidden = false } = {}) {
  let row = rowFromEntry(newLibraryEntry({ id, name, userId }));
  const sent = [];
  const landed = [];
  const holds = [];
  const client = {
    from: () => ({
      insert: async (item) => { sent.push(`add:${item.name}`); return { error: null }; },
      select: (cols) => ({
        order: async () => ({ data: hidden ? [] : [{ ...row }] }),
        eq: async () => ({ data: hidden ? [] : [{ id: row.id, name: row.name }] }),
        cols,
      }),
      update: (patch) => {
        let names = null;
        const query = {
          eq: () => query,
          in: (_col, list) => { names = list; return query; },
          select: async () => {
            sent.push(patch.name);
            const hold = holds.shift();
            if (hold) await hold;
            if (hidden) return { data: [] };
            if (names && !names.includes(row.name)) return { data: [] };
            row = { ...row, ...patch };
            landed.push(patch.name);
            return { data: [{ id }] };
          },
        };
        return query;
      },
    }),
  };
  return {
    client, sent, landed,
    get name() { return row.name; },
    setName: (next) => { row = { ...row, name: next }; },
    holdNext: () => { const gate = Promise.withResolvers(); holds.push(gate.promise); return gate; },
  };
}

function sharedStorage() {
  const disk = new Map();
  return {
    get length() { return disk.size; },
    key: (i) => [...disk.keys()][i] ?? null,
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => disk.set(k, String(v)),
    removeItem: (k) => disk.delete(k),
  };
}

const nameIn = (store) => store.getState().entries.find((e) => e.id === id)?.name;
const until = async (check, ms = 2000) => {
  const stop = performance.now() + ms;
  while (!check()) {
    if (performance.now() > stop) throw new Error('timed out waiting');
    await new Promise((r) => { setTimeout(r, 5); });
  }
};

test('#2005 recheck: a late older rename never lands over the later one, and each rename is sent once', async () => {
  const server = fakeServer();
  const storage = sharedStorage();
  const a = createLibraryStore({ client: server.client, userId, storage });
  const b = createLibraryStore({ client: server.client, userId, storage });
  await a.refresh();
  await b.refresh();

  const slow = server.holdNext();
  assert.equal(a.rename(id, 'First edit').ok, true);
  const lock = JSON.parse(storage.getItem(`${key}:flushLock`));
  const realNow = Date.now;
  Date.now = () => lock.expiresAt + 1;
  try {
    assert.equal(b.rename(id, 'Last edit').ok, true);
    const bDone = b.flush();
    await until(() => server.name === 'Last edit');
    // Codex recheck 2: A's older request is still open, so B is not done yet.
    assert.notEqual(libraryStatusLine(b.getState()), 'Synced', 'B stays pending while A\'s request is open');

    slow.resolve();
    await a.flush();
    await bDone;
    b.syncFromStorage();

    assert.equal(server.name, 'Last edit', 'the older rename did not overwrite the later one');
    assert.deepEqual(server.landed, ['Last edit'], 'only the later rename ever landed');
    assert.deepEqual(server.sent, ['First edit', 'Last edit'], 'each rename was sent once, no repair write');
    for (const store of [a, b]) {
      assert.equal(nameIn(store), 'Last edit');
      assert.equal(libraryStatusLine(store.getState()), 'Synced');
      assert.equal(store.getState().error, '');
    }
  } finally {
    Date.now = realNow;
    slow.resolve();
  }
});

test('#2005 recheck: renaming back to the first name still ends on the later name, with one repair', async () => {
  const server = fakeServer({ name: 'Doors' });
  const storage = sharedStorage();
  const a = createLibraryStore({ client: server.client, userId, storage });
  const b = createLibraryStore({ client: server.client, userId, storage });
  await a.refresh();
  await b.refresh();

  const slow = server.holdNext();
  assert.equal(a.rename(id, 'Gates').ok, true);
  const lock = JSON.parse(storage.getItem(`${key}:flushLock`));
  const realNow = Date.now;
  Date.now = () => lock.expiresAt + 1;
  try {
    assert.equal(b.rename(id, 'Doors').ok, true);
    const bDone = b.flush();
    await until(() => server.sent.length === 2);
    assert.equal(server.name, 'Doors');
    // A's request can still land over "Doors": B must not say Synced yet.
    assert.notEqual(libraryStatusLine(b.getState()), 'Synced', 'B stays pending while A\'s request is open');

    // The old request still matches "Doors" and lands; the repair puts the
    // later name back once.
    slow.resolve();
    await a.flush();
    await bDone;
    await b.flush();
    assert.equal(server.name, 'Doors');
    assert.deepEqual(server.sent, ['Gates', 'Doors', 'Doors']);
    for (const store of [a, b]) {
      store.syncFromStorage();
      assert.equal(nameIn(store), 'Doors');
      assert.equal(libraryStatusLine(store.getState()), 'Synced');
    }
  } finally {
    Date.now = realNow;
    slow.resolve();
  }
});

test('#2005 recheck: a rename made elsewhere first is kept, not overwritten or reported as refused', async () => {
  const server = fakeServer({ name: 'Cameras' });
  const store = createLibraryStore({ client: server.client, userId, storage: sharedStorage() });
  await store.refresh();
  server.setName('Cameras (lobby)');
  assert.equal(store.rename(id, 'Cameras - L1').ok, true);
  await store.flush();
  assert.equal(server.name, 'Cameras (lobby)', 'the other rename stays on the server');
  assert.deepEqual(server.landed, []);
  assert.equal(nameIn(store), 'Cameras (lobby)', 'the screen shows the server name');
  assert.equal(store.getState().error, '');
  assert.equal(libraryStatusLine(store.getState()), 'Synced');
});

test('#2005 recheck: a rename the rules hide is still reported as refused', async () => {
  const server = fakeServer({ name: 'Cameras' });
  const store = createLibraryStore({ client: server.client, userId, storage: sharedStorage() });
  await store.refresh();
  server.client.from = ((base) => () => {
    const table = base();
    return { ...table, select: (cols) => (cols === 'id, name' ? { eq: async () => ({ data: [] }) } : table.select(cols)), update: (patch) => {
      const query = { eq: () => query, in: () => query, select: async () => { server.sent.push(patch.name); return { data: [] }; } };
      return query;
    } };
  })(server.client.from);
  assert.equal(store.rename(id, 'Cameras - L1').ok, true);
  await store.flush();
  assert.notEqual(store.getState().error, '', 'the refusal is shown');
  assert.equal(server.name, 'Cameras');
});

test('#2005 recheck: with browser storage blocked, an add and a rename send once and the store stays responsive', async () => {
  const server = fakeServer({ name: 'Cameras' });
  const store = createLibraryStore({ client: server.client, userId, storage: null });
  await store.refresh();

  const watchdog = (promise) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Library write hung')), 900).unref?.()),
  ]);

  assert.equal(store.add({ name: 'Readers' }).ok, true);
  await watchdog(store.flush());
  assert.equal(store.rename(id, 'Cameras - L1').ok, true);
  await watchdog(store.flush());

  assert.deepEqual(server.sent, ['add:Readers', 'Cameras - L1']);
  assert.equal(server.name, 'Cameras - L1');
  assert.equal(store.getState().outbox.length, 0);
  assert.equal(libraryStatusLine(store.getState()), 'Synced');
});

// Codex recheck 3 of PR #2005 at d8493901 (survey-2005-codex-recheck3.md):
// 1. The in-flight note expired by age, so B said "Synced" while A's request,
//    open for over a minute, could still land. It now lives while A beats.
// 2. The repair was a read then a write, so two tabs could both queue it.

test('#2005 recheck 3: a request open for many minutes keeps the other tab pending while its tab beats', async () => {
  const server = fakeServer();
  const storage = sharedStorage();
  const a = createLibraryStore({ client: server.client, userId, storage, inflightBeatMs: 5 });
  const b = createLibraryStore({ client: server.client, userId, storage });
  await a.refresh();
  await b.refresh();

  const slow = server.holdNext();
  assert.equal(a.rename(id, 'First edit').ok, true);
  const lock = JSON.parse(storage.getItem(`${key}:flushLock`));
  const realNow = Date.now;
  // Ten minutes on: far past any fixed age, but A's tab is still alive.
  Date.now = () => lock.expiresAt + 10 * 60_000;
  try {
    // A's tab beats on its note in that time (here every 5 ms).
    await new Promise((r) => { setTimeout(r, 30); });
    assert.equal(b.rename(id, 'Last edit').ok, true);
    const bDone = b.flush();
    await until(() => server.name === 'Last edit');
    await new Promise((r) => { setTimeout(r, 60); });
    assert.notEqual(libraryStatusLine(b.getState()), 'Synced', 'B stays pending while A still beats on its open request');

    slow.resolve();
    await a.flush();
    await bDone;
    for (const store of [a, b]) {
      store.syncFromStorage();
      assert.equal(nameIn(store), 'Last edit');
      assert.equal(libraryStatusLine(store.getState()), 'Synced');
    }
    assert.equal([...Array(storage.length).keys()].map((i) => storage.key(i)).some((k) => k.includes(':inflight:')), false, 'no in-flight note is left');
  } finally {
    Date.now = realNow;
    slow.resolve();
  }
});

test('#2005 recheck 3: a note left by a tab that stopped beating does not hold the others', async () => {
  const server = fakeServer({ name: 'Cameras' });
  const storage = sharedStorage();
  storage.setItem(`${key}:flushLock:inflight:closed-tab`, JSON.stringify({ opId: 'gone', beat: Date.now() - 10 * 60_000 }));
  const store = createLibraryStore({ client: server.client, userId, storage });
  await store.refresh();
  assert.equal(store.rename(id, 'Cameras - L1').ok, true);
  await store.flush();
  assert.equal(server.name, 'Cameras - L1');
  assert.equal(libraryStatusLine(store.getState()), 'Synced');
});

function racingTabs(options) {
  const queue = [];
  const decideFor = (tab) => () => {
    if (queue.length) return false;
    queue.push(tab);
    return true;
  };
  return Promise.all(['A', 'B'].map((tab) => takeRepairTurn('repair:cat', decideFor(tab), { ...options, tabId: tab })))
    .then((results) => ({ queue, results }));
}

test('#2005 recheck 3: two tabs reaching a repair at once queue it once (Web Locks)', async () => {
  let chain = Promise.resolve();
  const requested = [];
  const locks = {
    request: (name, _opts, fn) => {
      requested.push(name);
      const run = chain.then(fn);
      chain = run.catch(() => {});
      return run;
    },
  };
  const { queue, results } = await racingTabs({ locks });
  assert.deepEqual(requested, ['repair:cat', 'repair:cat']);
  assert.equal(queue.length, 1, 'one repair queued');
  assert.deepEqual(results.filter(Boolean).length, 1);
});

test('#2005 recheck 3: two tabs reaching a repair at once queue it once (no Web Locks)', async () => {
  const storage = sharedStorage();
  const { queue, results } = await racingTabs({ storage, waitMs: 5 });
  assert.equal(queue.length, 1, 'one repair queued');
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(storage.getItem('repair:cat'), null, 'the claim is cleared after');
});
