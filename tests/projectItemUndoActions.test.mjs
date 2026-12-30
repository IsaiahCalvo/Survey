import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createToastStore } from '../src/utils/toastQueue.js';
import { plainRequestError } from '../src/utils/plainRequestError.js';

// Exercise the panel's action callbacks with a real toast queue. The five
// second delete timer remains independent of the toast's hover / exit timer.
const panel = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
const callbacks = panel.slice(panel.indexOf('  const archiveIds ='), panel.indexOf('  const duplicateItem ='));

function setup(t, max = 4, result = null) {
  const queue = createToastStore({ max, exitMs: () => 0, setTimeout: () => null });
  t.after(() => queue.dispose());
  const pending = [];
  const calls = [];
  const data = Object.fromEntries(['archive', 'unarchive', 'remove'].map(method => [
    method, async (ids) => { calls.push([method, ids]); return result ?? { confirmed: ids }; },
  ]));
  // Nothing here waits for a signal, so every comment is on the server.
  data.dropComment = () => false;
  let hidden = new Set();
  let selected = new Set(['a', 'b']);
  let hiddenComments = new Set();
  const bindings = {
    k: { one: 'Issue', many: 'Issues' },
    data, hideOwnerRef: { current: new Map() },
    openId: null, setOpenId() {}, setSel(update) { selected = typeof update === 'function' ? update(selected) : update; },
    setHiddenIds(update) { hidden = update(hidden); },
    setHiddenComments(update) { hiddenComments = update(hiddenComments); },
    deleteItemComment: async (id) => { calls.push(['comment', id]); return result ?? { error: null }; },
    showToast: (message, type, options) => queue.add({ message, type, ...options }),
    dismissToast: queue.dismiss,
    plainRequestError,
    afterUndoWindow(callback, ms) { assert.equal(ms, 5000); pending.push(callback); },
  };
  const methods = Function(...Object.keys(bindings), `${callbacks}\nreturn { archiveIds, unarchiveIds, deleteIds, deleteComment };`)(...Object.values(bindings));
  return {
    ...methods, queue, calls, hidden: () => [...hidden], hiddenComments: () => [...hiddenComments], selected: () => [...selected],
    expire: async () => { for (const callback of pending.splice(0)) await callback(); },
  };
}

test('equal delete messages leave an independent Undo for each item', async t => {
  const panel = setup(t);
  panel.deleteIds(['a']);
  panel.deleteIds(['b']);
  const actions = panel.queue.getToasts();
  assert.equal(actions.length, 2);
  assert.ok(panel.queue.runAction(actions[1].id));
  assert.deepEqual(panel.hidden(), ['a']);
  await panel.expire();
  assert.deepEqual(panel.calls, [['remove', ['a']]]);
  assert.deepEqual(panel.hidden(), []);
  assert.equal(panel.queue.runAction(actions[0].id), false);
});

test('an evicted notification cancels just the delete that lost its Undo', async t => {
  const panel = setup(t, 1);
  panel.deleteIds(['a', 'b']);
  panel.deleteIds(['c', 'd']);
  assert.deepEqual(panel.hidden(), ['c', 'd']);
  panel.queue.add({ message: 'Connection lost' });
  assert.deepEqual(panel.hidden(), []);
  await panel.expire();
  assert.deepEqual(panel.calls, []);
});

for (const [method, inverse] of [['archive', 'unarchive'], ['unarchive', 'archive']]) {
  test(`two ${method} actions can be undone independently`, async t => {
    const panel = setup(t);
    await panel[method + 'Ids'](['a']);
    await panel[method + 'Ids'](['b']);
    const actions = panel.queue.getToasts();
    assert.equal(actions.length, 2);
    assert.ok(panel.queue.runAction(actions[1].id));
    assert.ok(panel.queue.runAction(actions[0].id));
    assert.deepEqual(panel.calls, [[method, ['a']], [method, ['b']], [inverse, ['b']], [inverse, ['a']]]);
  });
}

for (const [method, inverse] of [['archive', 'unarchive'], ['unarchive', 'archive']]) {
  test(`partial ${method} only offers Undo for the changed items`, async t => {
    const panel = setup(t, 4, { error: 'One item unavailable', confirmed: ['a'] });
    await panel[method + 'Ids'](['a', 'b']);
    assert.deepEqual(panel.selected(), ['b']);
    const toasts = panel.queue.getToasts();
    assert.ok(toasts.some(t => t.type === 'error'));
    const undo = toasts.find(t => t.action);
    assert.equal(undo.action.id, 'a');
    assert.ok(panel.queue.runAction(undo.id));
    assert.deepEqual(panel.calls, [[method, ['a', 'b']], [inverse, ['a']]]);
  });
}

test('an unconfirmed archive offers no Undo and keeps the selection', async t => {
  const panel = setup(t, 4, { error: 'Access changed', confirmed: [] });
  await panel.archiveIds(['a', 'b']);
  assert.deepEqual(panel.selected(), ['a', 'b']);
  assert.deepEqual(panel.queue.getToasts().map(toast => toast.type), ['error']);
});

// #2551: one press on the trash removed a comment for good.
test('a deleted comment leaves the server only when its Undo has gone', async t => {
  const panel = setup(t);
  panel.deleteComment('a');
  panel.deleteComment('b');
  assert.deepEqual(panel.hiddenComments(), ['a', 'b']);
  assert.deepEqual(panel.calls, []);
  assert.ok(panel.queue.runAction(panel.queue.getToasts()[0].id));
  assert.deepEqual(panel.hiddenComments(), ['b']);
  await panel.expire();
  assert.deepEqual(panel.calls, [['comment', 'b']]);
  assert.deepEqual(panel.hiddenComments(), ['b']);
});

test('a comment the server would not delete comes back', async t => {
  const panel = setup(t, 4, { error: 'refused' });
  panel.deleteComment('a');
  await panel.expire();
  assert.deepEqual(panel.hiddenComments(), []);
  assert.match(panel.queue.getToasts().at(-1).message, /could not delete that comment/);
});
