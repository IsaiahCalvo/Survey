import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { keepSending, libraryStatusLine } from '../src/library/libraryStore.js';

const fakeStore = () => {
  const listeners = new Set();
  let state = { outbox: [], status: 'idle' };
  const store = {
    sends: 0,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    getState: () => state,
    set(next) { state = { ...state, ...next }; listeners.forEach((fn) => fn()); },
    flush() { store.sends += 1; store.set({ status: 'syncing' }); store.set(store.reached ? { status: 'idle', outbox: [] } : { status: 'offline' }); },
  };
  return store;
};

test('a change that could not be sent is tried again by itself, less and less often, until it lands', (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const store = fakeStore();
  keepSending(store);
  store.set({ outbox: [{ op: 'add' }], status: 'offline' });
  mock.timers.tick(14_999);
  assert.equal(store.sends, 0);
  mock.timers.tick(1);
  assert.equal(store.sends, 1);
  mock.timers.tick(29_999);
  assert.equal(store.sends, 1, 'the second wait is twice the first');
  store.reached = true;
  mock.timers.tick(1);
  assert.equal(store.sends, 2);
  mock.timers.tick(600_000);
  assert.equal(store.sends, 2, 'nothing waits, so nothing is sent');
});

test('the words beside the name are short enough for a phone', () => {
  assert.equal(libraryStatusLine({ status: 'offline', outbox: [{}] }), 'Offline. 1 change waiting.');
  assert.equal(libraryStatusLine({ status: 'offline', outbox: [{}, {}] }), 'Offline. 2 changes waiting.');
  // With a connection it is the server that didn't take it.
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  try {
    assert.equal(libraryStatusLine({ status: 'offline', outbox: [{}] }), 'Saved locally. 1 change waiting.');
  } finally {
    if (was) Object.defineProperty(globalThis, 'navigator', was);
    else delete globalThis.navigator;
  }
});
