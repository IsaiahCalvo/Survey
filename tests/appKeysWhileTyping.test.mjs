import test from 'node:test';
import assert from 'node:assert/strict';
import { installAppKeys, isAppKey } from '../src/utils/appKeys.js';
import { modalKeyVerdict } from '../src/hooks/modalKeyGuard.js';

const KEYS = ['s', 'S', 'p', 'k', '0', '1', '2', '=', '+', '-'];

test('save, print, pin, fit and zoom are app keys; the keys that edit text are not', () => {
  for (const key of KEYS) {
    assert.ok(isAppKey({ key, ctrlKey: true }), key);
    assert.ok(isAppKey({ key, metaKey: true }), key);
    assert.ok(!isAppKey({ key }), `${key} alone is typed`);
    assert.ok(!isAppKey({ key, ctrlKey: true, altKey: true }), `AltGr+${key} types a sign`);
  }
  for (const key of ['a', 'c', 'x', 'v', 'z', 'y', 'b']) assert.ok(!isAppKey({ key, ctrlKey: true }), key);
});

test('in a field no app key is left to the browser, and the app hears it first', () => {
  const list = [];
  const win = {
    addEventListener: (_t, fn, capture = false) => list.push({ fn, capture }),
    removeEventListener: (_t, fn, capture = false) => {
      const at = list.findIndex((l) => l.fn === fn && l.capture === capture);
      if (at >= 0) list.splice(at, 1);
    },
  };
  const press = (key, field) => {
    const event = { key, ctrlKey: true, defaultPrevented: false, target: { closest: () => (field ? {} : null) }, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    for (const l of list.filter((x) => x.capture)) l.fn(event);
    event.stopPropagation(); // a field that keeps its keys to itself
    if (!event.stopped) for (const l of list.filter((x) => !x.capture)) l.fn(event);
    return event;
  };
  const remove = installAppKeys(win);
  let heard = null;
  win.addEventListener('keydown', (event) => { heard = event.defaultPrevented; });
  for (const key of KEYS) {
    assert.ok(press(key, true).defaultPrevented, key);
    assert.equal(heard, false, `${key}: the app's own handler runs before the key is claimed`);
    assert.ok(!press(key, false).defaultPrevented, `${key} outside a field is not touched here`);
  }
  assert.ok(press('c', true).stopped, 'any other key stays in the field');
  remove();
  assert.equal(list.length, 1);
});

test('a field in a dialog keeps the app keys from the browser and from the page behind', () => {
  for (const key of KEYS) assert.equal(modalKeyVerdict({ key, mod: true, typing: true }), 'block', key);
  for (const key of ['a', 'c', 'v', 'z']) assert.equal(modalKeyVerdict({ key, mod: true, typing: true }), 'pass', key);
});
