// The same shortcut on every keyboard: src/utils/keyboardLetters.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agreedKey, isWordBuildingKey } from '../src/utils/keyboardLetters.js';
import { isRedoKeyEvent, isUndoKeyEvent } from '../src/utils/undoRedoHotkeys.js';

const press = (key, code, held = {}) => {
  const event = { key, code, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...held };
  return { ...event, ...agreedKey(event) };
};

test('a US keyboard is left as it is', () => {
  for (const [key, code, held] of [['r', 'KeyR'], ['R', 'KeyR', { shiftKey: true }], ['1', 'Digit1'], ['!', 'Digit1', { shiftKey: true }], ['+', 'Equal', { shiftKey: true }],
    ['?', 'Slash', { shiftKey: true }], ['/', 'Slash'], ['}', 'BracketRight', { shiftKey: true }], ['√', 'KeyV', { altKey: true }], ['Enter', 'Enter'], [' ', 'Space'], ['-', 'NumpadSubtract'], ['1', 'Numpad1'], ['Dead', 'KeyE', { altKey: true }]]) {
    assert.equal(agreedKey({ key, code, ...held }), null, `${key} at ${code}`);
  }
});

test('German: Ctrl+Y gives back and Ctrl+Z takes back, wherever the keys sit', () => {
  const redo = press('y', 'KeyZ', { ctrlKey: true });
  assert.equal(isUndoKeyEvent(redo), false);
  assert.equal(isRedoKeyEvent(redo), true);
  const undo = press('z', 'KeyY', { ctrlKey: true });
  assert.equal(isUndoKeyEvent(undo), true);
  assert.equal(isRedoKeyEvent(undo), false);
});

test('signs go by what is printed on the key', () => {
  assert.equal(press('-', 'Slash', { ctrlKey: true }).code, 'Minus');
  assert.equal(press('+', 'BracketRight', { ctrlKey: true }).code, 'Equal');
  assert.deepEqual(agreedKey({ key: '/', code: 'Digit7', shiftKey: true }), { code: 'Slash', shiftKey: false });
  assert.deepEqual(agreedKey({ key: ']', code: 'Digit6', altKey: true }), { code: 'BracketRight', altKey: false });
});

test('French: 1 to 9 without Shift, and M beside L', () => {
  assert.deepEqual(agreedKey({ key: '&', code: 'Digit1' }), { key: '1' });
  assert.deepEqual(agreedKey({ key: 'à', code: 'Digit0' }), { key: '0' });
  assert.deepEqual(agreedKey({ key: '1', code: 'Digit1', shiftKey: true }), { shiftKey: false });
  assert.equal(press('m', 'Semicolon').code, 'KeyM');
  assert.equal(press('-', 'Digit6', { ctrlKey: true }).key, '-');
});

test('Russian, Greek, Korean, and a Chinese input left on: by the place', () => {
  assert.equal(press('к', 'KeyR').key, 'r');
  assert.equal(press('К', 'KeyR', { shiftKey: true }).key, 'R');
  assert.equal(press('ζ', 'KeyZ').key, 'z');
  assert.equal(press('ㄱ', 'KeyR').key, 'r');
  assert.equal(press('Process', 'KeyR').key, 'r');
  assert.equal(press('.', 'Slash', { ctrlKey: true }).key, '/');
});

test('words typed in a field, and a name typed to find it in a list, are left alone', () => {
  assert.equal(agreedKey({ key: 'к', code: 'KeyR' }, { typing: true }), null);
  assert.equal(agreedKey({ key: 'z', code: 'KeyY' }, { typing: true }), null);
  assert.equal(agreedKey({ key: 'к', code: 'KeyR' }, { inList: true }), null);
});

test('Enter that picks a Japanese word is not the app\'s Enter', () => {
  assert.equal(isWordBuildingKey({ key: 'Enter', keyCode: 229 }), true);
  assert.equal(isWordBuildingKey({ key: 'Escape', keyCode: 229 }), true);
  assert.equal(isWordBuildingKey({ key: 'Enter', keyCode: 13 }), false);
  assert.equal(isWordBuildingKey({ key: 'Unidentified', keyCode: 229 }), false, 'a letter from a phone keyboard');
});

test('it hears a key before any other part of the app', () => {
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const order = [...main.matchAll(/^import .*?['"](.+?)['"]/gm)].map((m) => m[1]);
  assert.ok(order.indexOf('./agreeOnKeys.js') < order.findIndex((from) => /customKeyboardShortcuts|App/.test(from)));
  assert.ok(order.indexOf('./agreeOnKeys.js') <= 3);
});
