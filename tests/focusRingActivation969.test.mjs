// Walkthru #969, same rule in Survey: opened with Enter, a dialog's button
// had focus but no ring until a Tab. Enter and Space now count as the
// keyboard when they MOVE focus, as the arrow keys already do. A key that
// moves nothing, and Escape, still leave rings off (owner 2026-10-26).
import test from 'node:test';
import assert from 'node:assert/strict';
import { focusSourceFromKey, installFocusRingSource, resetFocusRingSourceForTests } from '../src/utils/focusRingSource.js';

function fakeWindow() {
  const handlers = {};
  const attrs = {};
  const timers = [];
  const doc = {
    activeElement: 'opener',
    documentElement: { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; } },
  };
  return {
    attrs, doc,
    document: doc,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    setTimeout: (fn, ms = 0) => { timers.push({ fn, ms }); },
    fire: (type, event = {}) => handlers[type](event),
    flush: () => { while (timers.length) timers.shift().fn(); },
    // Runs only the timers due within `ms`, keeping later ones waiting.
    advance: (ms) => {
      const due = timers.filter((t) => t.ms <= ms);
      for (const t of due) timers.splice(timers.indexOf(t), 1);
      for (const t of due) t.fn();
    },
  };
}

function start() {
  resetFocusRingSourceForTests();
  const win = fakeWindow();
  installFocusRingSource(win);
  win.fire('pointerdown');
  return win;
}

test('Enter and Space say maybe the keyboard; Escape says nothing', () => {
  assert.equal(focusSourceFromKey({ key: 'Enter' }), 'maybe-keyboard');
  assert.equal(focusSourceFromKey({ key: ' ' }), 'maybe-keyboard');
  assert.equal(focusSourceFromKey({ key: 'Escape' }), null);
});

test('Enter that opens a dialog which takes focus turns rings on', () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  win.doc.activeElement = 'dialog-button';
  win.flush();
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

test('Space turns rings on when it opens the dialog on key up', () => {
  const win = start();
  win.fire('keydown', { key: ' ' });
  win.flush();
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
  win.doc.activeElement = 'dialog-button';
  win.fire('keyup', { key: ' ' });
  win.flush();
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

test('Enter or Space that moves nothing, and Escape that closes, leave rings off', () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  win.flush();
  win.fire('keydown', { key: ' ' });
  win.fire('keyup', { key: ' ' });
  win.flush();
  win.doc.activeElement = 'dialog-button';
  win.fire('keydown', { key: 'Escape' });
  win.doc.activeElement = 'opener';
  win.flush();
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
});

// Codex on Walkthru #969: a dialog can take focus a microtask, a frame or its
// opening motion after the key, past the next task.
test('a focus move that comes late, after the next task, still counts', () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  win.advance(16);
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
  win.doc.activeElement = 'dialog-button';
  win.fire('focusin');
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

test('the late window closes, and a press closes it early', () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  win.flush();
  win.doc.activeElement = 'dialog-button';
  win.fire('focusin');
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
  win.doc.activeElement = 'opener';
  win.fire('keydown', { key: 'Enter' });
  win.fire('pointerdown');
  win.doc.activeElement = 'dialog-button';
  win.fire('focusin');
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
});
