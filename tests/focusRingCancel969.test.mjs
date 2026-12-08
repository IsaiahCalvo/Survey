// Codex on Walkthru #969 (third look): two ways a focus move that wasn't the
// key's still turned rings on. A held Space, then Escape, then Space up
// counted Escape's focus return as Space's press. And leaving the window or
// hiding the page didn't end the watch, so a focus move on return counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFocusRingSource, resetFocusRingSourceForTests } from '../src/utils/focusRingSource.js';

function fakeWindow() {
  const handlers = {};
  const docHandlers = {};
  const attrs = {};
  const timers = [];
  const doc = {
    activeElement: 'opener',
    visibilityState: 'visible',
    documentElement: { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; } },
    addEventListener: (type, fn) => { docHandlers[type] = fn; },
  };
  const win = {
    attrs, doc,
    document: doc,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    setTimeout: (fn) => { timers.push(fn); },
    fire: (type, event = {}) => handlers[type](event),
    fireDoc: (type, event = {}) => docHandlers[type](event),
    flush: () => { while (timers.length) timers.shift()(); },
  };
  return win;
}

function start() {
  resetFocusRingSourceForTests();
  const win = fakeWindow();
  installFocusRingSource(win);
  win.fire('pointerdown');
  return win;
}

const moveFocus = (win, to) => {
  win.doc.activeElement = to;
  win.fire('focusin', { target: { nodeType: 1 } });
};

test('Escape\'s focus return never counts as a held Space\'s press', () => {
  const win = start();
  win.doc.activeElement = 'dialog-button';
  win.fire('keydown', { key: ' ' });
  win.fire('keydown', { key: 'Escape' });
  moveFocus(win, 'opener');
  win.fire('keyup', { key: ' ' });
  win.flush();
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
});

test('leaving the window ends the watch; an element\'s own blur does not', () => {
  let win = start();
  win.fire('keydown', { key: 'Enter' });
  win.fire('blur', { target: win });
  moveFocus(win, 'dialog-button');
  assert.equal(win.attrs['data-focus-ring'], 'pointer');

  win = start();
  win.fire('keydown', { key: 'Enter' });
  win.fire('blur', { target: { nodeType: 1 } });
  moveFocus(win, 'dialog-button');
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

test('hiding the page ends the watch', () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  win.doc.visibilityState = 'hidden';
  win.fireDoc('visibilitychange');
  moveFocus(win, 'dialog-button');
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
});

test('a Space that opens a dialog on key up still counts', () => {
  const win = start();
  win.fire('keydown', { key: ' ' });
  win.doc.activeElement = 'dialog-button';
  win.fire('keyup', { key: ' ' });
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

// Codex on Walkthru #969 (fourth look): a Shift tap while Space is held must
// not clear it; the browser still presses the button on Space up.
test('a held Space still counts after a Shift, Control, Alt or Meta tap', () => {
  for (const modifier of ['Shift', 'Control', 'Alt', 'Meta']) {
    const win = start();
    win.fire('keydown', { key: ' ' });
    win.fire('keydown', { key: modifier });
    win.fire('keyup', { key: modifier });
    win.doc.activeElement = 'dialog-button';
    win.fire('keyup', { key: ' ' });
    assert.equal(win.attrs['data-focus-ring'], 'keyboard', modifier);
  }
});
