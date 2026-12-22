// #2574: with cookies blocked, Chrome throws on every use of localStorage and
// sessionStorage, and Survey opened as a blank page. index.html swaps in a
// store kept in memory before anything else runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const firstScript = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/)[1];

function boot(makeStore) {
  const window = {};
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(window, name, { configurable: true, get: makeStore });
  }
  const context = vm.createContext({ window, location: { hostname: 'localhost' } });
  vm.runInContext(firstScript, context);
  return window;
}

const denied = () => { throw new Error('Access is denied for this document.'); };

for (const [how, makeStore] of [
  ['reading the property throws', denied],
  ['every method throws', () => ({ getItem: denied, setItem: denied, removeItem: denied })],
]) {
  test(`blocked storage works for this page when ${how}`, () => {
    const { localStorage: store, sessionStorage } = boot(makeStore);
    assert.equal(store.getItem('a'), null);
    store.setItem('a', 1);
    store.setItem('b', 'two');
    assert.equal(store.getItem('a'), '1');
    assert.equal(store.length, 2);
    assert.equal(store.key(1), 'b');
    assert.equal(store.key(5), null);
    assert.deepEqual([...Object.keys(store)], ['a', 'b']);
    store.removeItem('a');
    assert.deepEqual([...Object.keys(store)], ['b']);
    store.clear();
    assert.equal(store.length, 0);
    assert.equal(sessionStorage.getItem('b'), null);
  });
}

test('a working store is left alone, even a full one', () => {
  const real = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(boot(() => real).localStorage, real);
});

test('the page says its language', () => {
  assert.match(html, /^<!doctype html>\s*<html lang="en">/);
});
