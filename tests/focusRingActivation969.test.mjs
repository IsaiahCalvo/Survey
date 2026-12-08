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
  const clock = { now: 0 };
  const doc = {
    activeElement: 'opener',
    documentElement: { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; } },
  };
  return {
    attrs, doc, clock,
    document: doc,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    setTimeout: (fn, ms = 0) => { timers.push({ fn, at: clock.now + ms }); },
    fire: (type, event = {}) => handlers[type](event),
    flush: () => { while (timers.length) timers.shift().fn(); },
    // Moves the clock on `ms`: runs, in time order, the timers due by then.
    advance: (ms) => {
      clock.now += ms;
      timers.sort((a, b) => a.at - b.at);
      while (timers.length && timers[0].at <= clock.now) timers.shift().fn();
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

// Codex on #969 (second look): an Enter or arrow that moved nothing, then an
// Escape that shuts a dialog and sends focus back inside the window, must not
// turn rings on.
test('an Escape focus return never counts as an earlier key\'s move', () => {
  const win = start();
  for (const key of ['Enter', 'ArrowDown']) {
    win.fire('keydown', { key });
    win.advance(50);
    win.fire('keydown', { key: 'Escape' });
    win.doc.activeElement = key === 'Enter' ? 'dialog-button' : 'opener';
    win.fire('focusin');
    assert.equal(win.attrs['data-focus-ring'], 'pointer', key);
  }
});

test('a move a microtask later counts', async () => {
  const win = start();
  win.fire('keydown', { key: 'Enter' });
  queueMicrotask(() => { win.doc.activeElement = 'dialog-button'; win.fire('focusin'); });
  await Promise.resolve();
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
});

test('a move at 299 ms counts and one at 301 ms does not', () => {
  const later = (win, ms) => {
    win.setTimeout(() => { win.doc.activeElement = 'dialog-button'; win.fire('focusin'); }, ms);
  };
  let win = start();
  win.fire('keydown', { key: 'Enter' });
  later(win, 299);
  win.advance(299);
  assert.equal(win.attrs['data-focus-ring'], 'keyboard');
  win = start();
  win.fire('keydown', { key: 'Enter' });
  later(win, 301);
  win.advance(301);
  assert.equal(win.attrs['data-focus-ring'], 'pointer');
});
