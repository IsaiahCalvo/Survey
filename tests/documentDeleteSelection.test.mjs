import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { documentDeleteBlock, deleteDocumentSelection } from '../src/home/documentSelectionShare.js';
import { createDeviceFileDelete } from '../src/home/deviceFileDelete.js';
import { createToastStore } from '../src/utils/toastQueue.js';
import { activateOrExplain } from '../src/utils/disabledReasonToast.js';

const mine = { id: 'a', user_id: 'owner' };
const shared = { id: 'b', user_id: 'someone', my_role: 'viewer' };
const files = Array.from({ length: 7 }, (_, i) => ({ id: 'device-' + i, device_file: true, name: 'Drawing.pdf' }));

test('mixed deletion never starts local removal or archiving, in either order', async () => {
  for (const docs of [[mine, ...files], [files[0], mine], [files[0], shared]]) {
    const messages = [];
    const blocked = documentDeleteBlock(docs, 'owner');
    assert.equal(activateOrExplain(blocked, assert.fail, (toast) => messages.push(toast.message)), false);
    assert.match(messages[0], /separately.*Only account files go to Archive/);
    assert.equal(await deleteDocumentSelection(docs, 'owner', assert.fail, assert.fail), false);
  }
});

test('only the intended handler runs, and rejection or cancellation keeps the selection', async () => {
  const calls = [];
  const capture = (docs) => { calls.push(docs); };
  assert.equal(await deleteDocumentSelection(files, null, capture, assert.fail), true);
  assert.equal(await deleteDocumentSelection([mine], 'owner', assert.fail, capture), true);
  assert.equal(await deleteDocumentSelection([mine], 'owner', assert.fail, () => false), false);
  assert.equal(await deleteDocumentSelection([mine, shared], 'owner', assert.fail, assert.fail), false);
  assert.equal(await deleteDocumentSelection([], null, assert.fail, assert.fail), false);
  assert.deepEqual(calls, [files, [mine]]);
});

function setup(t, remove) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = createToastStore({ exitMs: () => 0 });
  t.after(() => store.dispose());
  const queue = createDeviceFileDelete({
    remove,
    announce() {},
    show: (message, type, options) => store.add({ message, type, ...options }),
    dismiss: store.dismiss,
  });
  return { ...queue, store };
}

test('one Undo protects all seven same-name files despite the four-toast limit', async (t) => {
  const { deleteFiles, hiddenIds, store } = setup(t, assert.fail);
  assert.equal(deleteFiles(files), true);
  assert.equal(hiddenIds.size, 7);
  assert.equal(store.getToasts().length, 1);
  const [toast] = store.getToasts();
  assert.equal(toast.message, '7 files deleted from this device');
  t.mock.timers.tick(5999);
  assert.equal(store.runAction(toast.id), true);
  assert.equal(hiddenIds.size, 0);
  t.mock.timers.tick(6001);
  await setImmediate();
  assert.equal(store.getToasts().length, 0);
});

test('rapid swipes keep one working Undo and restart the deadline', (t) => {
  const { deleteFiles, hiddenIds, store } = setup(t, assert.fail);
  deleteFiles([files[0]]);
  const [first] = store.getToasts();
  t.mock.timers.tick(5000);
  deleteFiles([files[1]]);
  first.action.onClick();
  t.mock.timers.tick(5000);
  assert.equal(hiddenIds.size, 2);
  assert.equal(store.getToasts().length, 1);
  assert.equal(store.runAction(store.getToasts()[0].id), true);
  assert.equal(hiddenIds.size, 0);
});

test('after expiry the toast can no longer promise Undo and failed deletes reappear with feedback', async (t) => {
  const removed = [];
  const { deleteFiles, hiddenIds, store } = setup(t, async (id) => {
    removed.push(id);
    if (id === files[1].id) throw new Error('unavailable');
    return id !== files[2].id;
  });
  assert.equal(deleteFiles([files[0], mine]), false);
  assert.equal(deleteFiles(files), true);
  const [toast] = store.getToasts();
  store.pause(toast.id);
  t.mock.timers.tick(6000);
  await setImmediate();
  assert.equal(store.runAction(toast.id), false);
  assert.deepEqual(removed, files.map((row) => row.id));
  assert.equal(hiddenIds.size, 0);
  assert.match(store.getToasts()[0].message, /Could not delete 2 files/);
});

test('no destructive timer is kept when Undo cannot be shown', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const queue = createDeviceFileDelete({ remove: assert.fail, announce() {}, show: () => null });
  assert.equal(queue.deleteFiles(files), false);
  assert.equal(queue.hiddenIds.size, 0);
  t.mock.timers.tick(7000);
});

test('phone, desktop and context menu share a single delete path with selected count feedback', () => {
  const source = readFileSync(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
  assert.match(source, /onDelete=\{deleteSelected\}/);
  assert.match(source, /activateOrExplain\(selectionBlock\('delete'\), deleteSelected\)/);
  assert.match(source, /reason: selectionBlock\('delete'\), onClick: deleteSelected/);
  assert.doesNotMatch(source, /forEach\(deleteDeviceFile\)/);
  assert.match(source, /<b>\{selectedRaw.length\}<\/b> selected/);
});
