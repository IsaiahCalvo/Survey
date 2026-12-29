// KAL-975: with a dialog open, Delete deleted the mark picked behind it, and
// tool letters and zoom keys still worked the page. One listener holds back
// every key the open dialog has no use for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { menuKeyVerdict, modalKeyVerdict, topOpenModal } from '../src/hooks/modalKeyGuard.js';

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

test('an open menu keeps the page\'s keys away from the page behind it', () => {
  for (const key of ['r', 'p', 'Delete', 'Backspace', '?', 'ArrowLeft', 'PageDown']) assert.equal(menuKeyVerdict({ key, focused: true }), 'hold', key);
  for (const key of ['z', 'y', 'a']) assert.equal(menuKeyVerdict({ key, mod: true, focused: true, inMenu: true }), 'hold', key);
  assert.equal(menuKeyVerdict({ key: 'r', focused: true, inMenu: true }), 'hold', 'no menu picks a row by its letter');
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Tab', 'Escape']) assert.equal(menuKeyVerdict({ key, focused: true }), 'pass', key);
  for (const key of ['ArrowRight', 'Home', 'End']) assert.equal(menuKeyVerdict({ key, focused: true, inMenu: true }), 'pass', key);
  assert.equal(menuKeyVerdict({ key: 'r', typing: true, focused: true, inMenu: true }), 'pass', 'a search box in a menu');
});

test('a dialog that is closing gives the keys back to the page', () => {
  const entry = (name, { leaving = false, modal = true, isConnected = true } = {}) => {
    const container = { name, isConnected, closest: (selector) => ((selector.includes('inert') ? leaving : modal) ? container : null) };
    return { containerRef: { current: container } };
  };
  assert.equal(topOpenModal([entry('open')])?.name, 'open');
  assert.equal(topOpenModal([entry('sliding shut', { leaving: true })]), null, 'zoom keys work while the phone sheet slides away');
  assert.equal(topOpenModal([entry('under'), entry('sliding shut', { leaving: true })])?.name, 'under', 'the dialog under it still holds them');
  assert.equal(topOpenModal([entry('under'), entry('picker', { modal: false })]), null);
  assert.equal(topOpenModal([]), null);
});

test('both focus traps load the guard', () => {
  for (const file of ['src/hooks/useFocusTrap.js', 'src/home/useModalFocusTrap.js']) {
    assert.match(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), /import '[./a-z]*modalKeyGuard\.js';/, file);
  }
});
