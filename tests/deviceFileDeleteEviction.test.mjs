import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { createDeviceFileDelete } from '../src/home/deviceFileDelete.js';
import { showToast } from '../src/utils/toast.js';
import { createToastStore } from '../src/utils/toastQueue.js';

const files = ['a', 'b'].map((id) => ({ id: 'device-' + id, name: 'Plan.pdf' }));

function setup(t, exitMs = 120) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = createToastStore({ exitMs: () => exitMs });
  // Same bus and queue as ToastHost. No browser or device storage is needed.
  const previous = globalThis.window;
  const bus = new EventTarget();
  globalThis.window = bus;
  bus.addEventListener('app-toast', ({ detail }) => store.add(detail));
  bus.addEventListener('app-toast-dismiss', ({ detail }) => store.dismiss(detail.id));
  t.after(() => {
    store.dispose();
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const removed = [];
  const changes = [];
  const batch = createDeviceFileDelete({
    remove(id) { removed.push(id); return true; },
    announce() { changes.push([...batch.hiddenIds]); },
  });
  return { ...batch, removed, changes, store };
}

for (const exitMs of [0, 120]) {
  test('evicting a merged Undo cancels the whole batch with a ' + exitMs + 'ms exit', async (t) => {
    const { deleteFiles, hiddenIds, removed, changes, store } = setup(t, exitMs);
    assert.equal(deleteFiles([files[0]]), true);
    t.mock.timers.tick(4000);
    assert.equal(deleteFiles([files[1]]), true);
    t.mock.timers.tick(5999);
    for (let i = 1; i <= 3; i++) showToast('Notice ' + i);
    assert.equal(hiddenIds.size, 2);
    showToast('Notice 4');
    assert.deepEqual(store.getToasts().filter((item) => !item.leaving).map((item) => item.message),
      ['Notice 1', 'Notice 2', 'Notice 3', 'Notice 4']);
    assert.deepEqual(changes.at(-1), [], 'the Documents list must immediately show both files again');
    assert.equal(hiddenIds.size, 0);
    t.mock.timers.tick(12000);
    t.mock.timers.tick(exitMs); // Let the four unrelated notices finish leaving.
    await setImmediate();
    assert.deepEqual(removed, []);
    assert.equal(store.pendingTimers(), 0);
    assert.equal(deleteFiles([files[1]]), true, 'the next deletion starts a new batch');
    t.mock.timers.tick(6000);
    await setImmediate();
    assert.deepEqual(removed, [files[1].id]);
  });
}

test('an identical message without an Undo action cannot stand in for the new Undo', async (t) => {
  const { deleteFiles, hiddenIds, removed, store } = setup(t);
  const first = showToast('Plan.pdf deleted from this device', 'info');
  assert.equal(deleteFiles([files[0]]), false);
  assert.equal(hiddenIds.size, 0);
  assert.equal(store.getToasts()[0].id, first);
  t.mock.timers.tick(6000);
  await setImmediate();
  assert.deepEqual(removed, []);
});

test('disposing the host during the Undo window restores the files', async (t) => {
  const { deleteFiles, hiddenIds, removed, store } = setup(t);
  deleteFiles(files);
  store.dispose();
  assert.equal(hiddenIds.size, 0);
  t.mock.timers.tick(6000);
  await setImmediate();
  assert.deepEqual(removed, []);
});

test('manually closing Undo keeps the six-second deadline even if the queue fills', async (t) => {
  const { deleteFiles, removed, store } = setup(t);
  deleteFiles(files);
  store.dismiss(store.getToasts()[0].id);
  for (let i = 0; i < 5; i++) showToast('Notice ' + i);
  t.mock.timers.tick(5999);
  assert.deepEqual(removed, []);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.deepEqual(removed, files.map((file) => file.id));
});

test('only the queue dropping an active action counts as eviction', (t) => {
  const { store } = setup(t);
  const evicted = [];
  let clicked = 0;
  const add = (message) => showToast(message, 'info', {
    duration: 200, onEvict: () => evicted.push(message),
    action: { label: 'Undo', onClick: () => clicked++ },
  });
  add('Expires');
  store.dismiss(add('Closed'));
  store.runAction(add('Clicked'));
  t.mock.timers.tick(200);
  add('Still open');
  store.dispose();
  assert.equal(clicked, 1);
  assert.deepEqual(evicted, ['Still open']);
});
