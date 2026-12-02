import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLibraryStore } from '../src/library/libraryStore.js';

test('offline adds from two already-open Library tabs both sync after reload', async () => {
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
      select: () => ({ order: async () => online ? { data: rows.slice() } : offline }),
    }),
  };
  const openTab = (id) => createLibraryStore({
    client,
    userId: 'same-owner',
    storage: {
      getItem: (key) => disk.get(key) ?? null,
      setItem: (key, value) => disk.set(key, value),
    },
    mintId: () => id,
  });
  const a = openTab('category-a');
  const b = openTab('category-b');
  assert.equal(a.add({ name: 'Doors' }).ok, true);
  await a.flush();
  assert.equal(b.add({ name: 'Cameras' }).ok, true);
  await b.flush();
  assert.deepEqual([a.getState().status, b.getState().status], ['offline', 'offline']);

  // Both tabs close without network. Only shared storage survives.
  online = true;
  const reopened = openTab('unused');
  await reopened.ready();
  assert.equal(reopened.getState().outbox.length, 0);
  assert.equal(reopened.getState().status, 'idle');
  assert.deepEqual(rows.map(({ name }) => name).sort(), ['Cameras', 'Doors']);
});
