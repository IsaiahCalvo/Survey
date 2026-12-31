import assert from 'node:assert/strict';
import test from 'node:test';

// Some browsers and frames throw when a page only asks whether a store is
// there. Survey's own checks ("is there an indexedDB?") then threw too, and no
// document opened.
test('a store that throws when it is looked at is left out before the app starts', async () => {
  const kept = {};
  const insecure = () => { throw new Error('The operation is insecure.'); };
  const fake = { location: { protocol: 'file:' } };
  Object.defineProperty(fake, 'indexedDB', { configurable: true, get: insecure });
  Object.defineProperty(fake, 'caches', { configurable: true, value: kept });
  fake.top = fake;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fake });
  try {
    await import('../src/leaveOutRefusedStores.js');
    assert.equal(fake.indexedDB, undefined);
    assert.equal(fake.caches, kept, 'one that answers stays');
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before); else delete globalThis.window;
  }
});
