// KAL-975: with a dialog open, Delete deleted the mark picked behind it, and
// tool letters and zoom keys still worked the page. One listener holds back
// every key the open dialog has no use for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { modalKeyVerdict } from '../src/hooks/modalKeyGuard.js';

test('keys for the page behind a dialog are held back', () => {
  for (const key of ['Delete', 'Backspace', 'v', 'r', '?']) {
    assert.equal(modalKeyVerdict({ key }), 'hold', `${key}, nothing focused`);
    assert.equal(modalKeyVerdict({ key, focused: true }), 'hold', `${key}, a button focused`);
  }
  assert.equal(modalKeyVerdict({ key: 'ArrowLeft' }), 'hold', 'no nudge once a press took focus off the controls');
  assert.equal(modalKeyVerdict({ key: 'z', mod: true, focused: true }), 'hold');
});

test('the app\'s own Cmd keys do not fall through to the browser', () => {
  for (const key of ['s', 'S', 'p', 'f', '+', '0']) assert.equal(modalKeyVerdict({ key, mod: true }), 'block', key);
  assert.equal(modalKeyVerdict({ key: 'c', mod: true }), 'hold', 'copying the dialog\'s words still works');
});

test('the dialog keeps its own keys', () => {
  for (const key of ['Tab', 'Escape']) assert.equal(modalKeyVerdict({ key }), 'pass', key);
  for (const key of ['Enter', ' ', 'ArrowRight', 'Home']) assert.equal(modalKeyVerdict({ key, focused: true }), 'pass', key);
  for (const key of ['Backspace', 'a', 'Delete']) assert.equal(modalKeyVerdict({ key, typing: true, focused: true }), 'pass', key);
  assert.equal(modalKeyVerdict({ key: 'b', focused: true, inMenu: true }), 'pass', 'type-ahead in a list');
});

test('both focus traps load the guard', () => {
  for (const file of ['src/hooks/useFocusTrap.js', 'src/home/useModalFocusTrap.js']) {
    assert.match(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), /import '[./a-z]*modalKeyGuard\.js';/, file);
  }
});
