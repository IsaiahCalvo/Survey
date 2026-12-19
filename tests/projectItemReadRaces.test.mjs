import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';

// Mount the real hook with an isolated client. Avoid the app's singleton and
// live auth, but keep the production pagination and save sequencing intact.
const url = new URL('../src/projectItems/projectItemsData.js', import.meta.url);
const source = readFileSync(url, 'utf8')
  .replace("import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';",
    'const defaultClient = null, isSupabaseAvailable = () => true;')
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace(/from '(\.{1,2}\/[^']+)'/g, (_, relative) => `from '${new URL(relative, url).href}'`);
const { useProjectItems, deleteItemComment, addItemComment } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const projectA = '11111111-1111-1111-1111-111111111111';
const projectB = '22222222-2222-2222-2222-222222222222';
const row = { id: 'a', kind: 'issue', title: 'Original', archived_at: null };
const added = { id: 'b', kind: 'issue', title: 'Created' };
const offline = async () => { throw new Error('Offline'); };

async function mount(t) {
  const dom = new JSDOM('<main></main>');
  const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
  });
  const store = {
    rows: [row],
    insert() { this.rows = [added, ...this.rows]; return { data: added }; },
    update(patch) { this.rows = [{ ...row, ...patch }]; return { data: this.rows[0] }; },
    remove() { this.rows = []; return { data: [{ id: row.id }] }; },
  };
  const client = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        range(start, end) {
          if (start === 0 && store.delay) {
            const delay = store.delay;
            store.delay = null;
            return delay;
          }
          return { data: store.rows.slice(start, end + 1) };
        },
        insert() { return { select() { return this; }, single: () => store.insert() }; },
        update(patch) {
          return {
            eq() { return this; },
            select() { return this; },
            single: () => store.update(patch),
            in: (key, ids) => ({ select: columns => {
              assert.equal(columns, 'id');
              return store.update(patch, key, ids);
            } }),
          };
        },
        delete() { return { in: (key, ids) => ({ select: () => store.remove(key, ids) }) }; },
      };
    },
  };
  let hook;
  function Probe({ enabled, projectId }) {
    hook = useProjectItems({ projectId, enabled, client });
    return null;
  }
  const render = (enabled, projectId = projectA) => act(async () => root.render(createElement(Probe, { enabled, projectId })));
  await render(true);
  assert.deepEqual(hook.items, [row]);
  function stallReload() {
    let release;
    const snapshot = store.rows;
    store.delay = new Promise((resolve) => { release = () => resolve({ data: snapshot }); });
    const pending = hook.reload();
    return () => act(async () => { release(); await pending; });
  }
  return { store, render, stallReload, get current() { return hook; } };
}

test('a late project read cannot restore rows after disabling the hook', async (t) => {
  const view = await mount(t);
  const release = view.stallReload();
  await view.render(false);
  await release();
  assert.deepEqual(view.current.items, []);
  assert.equal(view.current.loading, false);
});

for (const action of ['insert', 'update']) {
  test(`a reload started before a successful ${action} cannot undo the write`, async (t) => {
    const view = await mount(t);
    const release = view.stallReload();
    await act(async () => {
      const result = action === 'insert'
        ? await view.current.create('issue', { title: added.title })
        : await view.current.update(row.id, { title: 'Revised' });
      assert.ok(result.item);
    });
    assert.equal(view.current.items[0].title, action === 'insert' ? added.title : 'Revised');
    await release();
    assert.equal(view.current.items[0].title, action === 'insert' ? added.title : 'Revised');
    assert.equal(view.current.loading, false);
  });
}

for (const [action, method, args] of [
  ['insert', 'create', ['issue']],
  ['update', 'update', [row.id, { title: 'Rejected' }]],
  ['update', 'archive', [[row.id]]],
  ['remove', 'remove', [[row.id]]],
]) {
  test(`offline ${method} returns an error and restores the last confirmed register`, async (t) => {
    const view = await mount(t);
    view.store[action] = offline;
    await act(async () => {
      const result = await view.current[method](...args);
      assert.ok(result.error);
    });
    assert.deepEqual(view.current.items, [row]);
    assert.equal(view.current.loading, false);
  });
}

test('a slow read from a previous project cannot replace a different register', async (t) => {
  const view = await mount(t);
  const release = view.stallReload();
  view.store.rows = [added];
  await view.render(true, projectB);
  await release();
  assert.deepEqual(view.current.items, [added]);
});

test('returning to a project starts a new scope even if an old insert completes there', async (t) => {
  const view = await mount(t);
  let resolve;
  view.store.insert = () => new Promise(done => { resolve = done; });
  const insertion = view.current.create('issue');
  await view.render(true, projectB);
  await view.render(true, projectA);
  await act(async () => {
    resolve({ data: added });
    assert.equal((await insertion).stale, true);
  });
  assert.deepEqual(view.current.items, [row]);
});

test('a slow reload preserves an edit but still loads unrelated new rows', async (t) => {
  const view = await mount(t);
  view.store.rows = [row, added];
  const release = view.stallReload();
  await act(async () => { await view.current.update('a', { title: 'Edited' }); });
  await release();
  assert.equal(view.current.items.find(({ id }) => id === row.id)?.title, 'Edited');
  assert.deepEqual(view.current.items.find(({ id }) => id === added.id), added);
});

test('two rejected edits to one field roll back to the last server value', async (t) => {
  const view = await mount(t);
  view.store.update = () => ({ error: { code: '42501', message: 'Permission denied' } });
  await act(async () => {
    const results = await Promise.all([
      view.current.update(row.id, { title: 'Failed first edit' }),
      view.current.update(row.id, { title: 'Failed second edit' }),
    ]);
    for (const result of results) assert.ok(result.error);
  });
  assert.equal(view.current.items[0].title, row.title);
});

test('a failed second edit respects the first successful save', async (t) => {
  const view = await mount(t);
  let count = 0;
  view.store.update = () => ++count === 1 ? { data: { ...row, title: 'Confirmed' } } : offline();
  await act(async () => {
    const results = await Promise.all([
      view.current.update(row.id, { title: 'Confirmed' }),
      view.current.update(row.id, { title: 'Rejected' }),
    ]);
    assert.equal(results[0].item.title, 'Confirmed');
    assert.ok(results[1].error);
  });
  assert.equal(view.current.items[0].title, 'Confirmed');
});

for (const operation of ['remove', 'archive', 'unarchive']) {
  test(`delayed ${operation} still reaches the original item after switching projects`, async (t) => {
    const view = await mount(t);
    const delayed = view.current[operation];
    const calls = [];
    view.store.remove = (key, ids) => {
      calls.push({ key, ids });
      return { data: [{ id: row.id }] };
    };
    view.store.update = (patch, key, ids) => {
      calls.push({ key, ids, archived: Boolean(patch.archived_at) });
      return { data: [{ id: row.id }] };
    };
    view.store.rows = [added];
    await view.render(true, projectB);
    await act(async () => {
      const result = await delayed([row.id]);
      assert.equal(result.error, null);
    });
    assert.deepEqual(calls, [{
      key: 'id', ids: [row.id],
      ...(operation === 'remove' ? {} : { archived: operation === 'archive' }),
    }]);
    assert.deepEqual(view.current.items, [added]);
  });
}


for (const method of ['archive', 'unarchive']) {
  test(`${method} confirms affected IDs and rolls back missing rows on a partial write`, async t => {
    const view = await mount(t);
    const initial = method === 'archive' ? null : '2026-01-01T00:00:00Z';
    view.store.rows = [row, added].map(r => ({ ...r, archived_at: initial }));
    await act(async () => { await view.current.reload(); });
    view.store.update = (patch) => {
      view.store.rows[0] = { ...view.store.rows[0], ...patch };
      return { data: [{ id: row.id }], error: null };
    };
    await act(async () => {
      const result = await view.current[method]([row.id, added.id]);
      assert.ok(result.error);
      assert.deepEqual(result.confirmed, [row.id]);
    });
    assert.equal(view.current.items.find(r => r.id === added.id).archived_at, initial);
    assert.equal(Boolean(view.current.items.find(r => r.id === row.id).archived_at), method === 'archive');
  });

  test(`${method} rejects silent permission denials in the current project and after navigation`, async t => {
    const view = await mount(t);
    const denied = view.current[method];
    view.store.update = () => ({ data: [], error: null });
    for (const active of [true, false]) {
      if (!active) await view.render(true, projectB);
      await act(async () => {
        const result = await denied([row.id]);
        assert.ok(result.error);
        assert.deepEqual(result.confirmed, []);
      });
      assert.deepEqual(view.current.items, [row]);
    }
  });
}

test('a different row cannot confirm a single edit or permanent delete', async t => {
  const view = await mount(t);
  view.store.update = () => ({ data: added });
  view.store.remove = () => ({ data: [{ id: added.id }] });
  await act(async () => { assert.ok((await view.current.update(row.id, { title: 'Rejected' })).error); });
  assert.deepEqual(view.current.items, [row]);
  await act(async () => { assert.ok((await view.current.remove([row.id])).error); });
  assert.deepEqual(view.current.items, [row]);
});

test('a comment requires a confirmed insert or the exact deleted id', async () => {
  let result;
  const client = { from: () => ({
    insert: () => ({ select: () => ({ single: () => result }) }),
    delete: () => ({ eq: () => ({ select: () => result }) }),
  }) };
  result = { data: null, error: null };
  assert.ok((await addItemComment('issue', 'Draft', { client })).error);
  result = { data: { id: 'a', body: 'Draft' } };
  assert.equal((await addItemComment('issue', 'Draft', { client })).comment.id, 'a');
  for (const data of [null, [], [{ id: 'b' }]]) {
    result = { data, error: null };
    assert.ok((await deleteItemComment('a', { client })).error);
  }
  result = { data: [{ id: 'a' }], error: null };
  assert.equal((await deleteItemComment('a', { client })).error, null);
});

test('partial permanent delete restores only rejected rows when reload fails', async t => {
  const view = await mount(t);
  view.store.rows = [row, added];
  await act(async () => { await view.current.reload(); });
  view.store.remove = () => ({ data: [{ id: row.id }] });
  view.store.delay = Promise.resolve({ error: { message: 'Offline' } });
  await act(async () => { assert.ok((await view.current.remove([row.id, added.id])).error); });
  assert.deepEqual(view.current.items, [added]);
  assert.equal(view.current.error, 'Offline');
});


test('a refused edit is rolled back even when the offline outbox can save work', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const writes = [];
  const storage = { getItem: () => null, setItem: (...args) => writes.push(args) };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const view = await mount(t);
  view.store.update = () => ({ error: { code: 'PGRST116', details: 'The result contains 0 rows' } });
  await act(async () => {
    const result = await view.current.update(row.id, { title: 'Refused' });
    assert.match(result.error, /can.t edit this project/);
  });
  assert.deepEqual(view.current.pending, []);
  assert.deepEqual(writes, []);
  assert.equal(view.current.items[0].title, row.title);
});
