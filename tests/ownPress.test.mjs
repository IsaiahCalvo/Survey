import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ownPressOnly, watchPresses } from '../src/utils/ownPress.js';

function fakeWindow() {
  const heard = {};
  let later = null;
  return {
    addEventListener: (type, fn) => { heard[type] = fn; },
    removeEventListener: (type) => { delete heard[type]; },
    setTimeout: (fn) => { later = fn; return 1; },
    clearTimeout: () => { later = null; },
    fire: (type, event = {}) => heard[type]?.(event),
    wait: () => later?.(),
  };
}
const click = (detail = 1) => {
  const seen = { stopped: false };
  ownPressOnly.onClickCapture({ detail, preventDefault() {}, stopPropagation() { seen.stopped = true; } });
  return seen.stopped;
};

test('the lift of a press that began on the page does not press the bar that opened under it', (t) => {
  const win = fakeWindow();
  t.after(watchPresses(win));
  win.fire('pointerdown');
  win.fire('pointerup');
  assert.equal(click(), true);
  assert.equal(click(), false, 'only that one click is dropped');
});

test('a finger held on the tick for long is still that press', (t) => {
  const win = fakeWindow();
  t.after(watchPresses(win));
  win.fire('pointerdown');
  win.wait();
  assert.equal(click(), true);
});

test('a press on the bar itself, the keyboard and a screen reader all work', (t) => {
  const win = fakeWindow();
  t.after(watchPresses(win));
  win.fire('pointerdown');
  ownPressOnly.onPointerDownCapture();
  win.fire('pointerup');
  assert.equal(click(), false);
  win.fire('pointerdown');
  assert.equal(click(0), false, 'Enter on the bar');
  win.fire('pointerup');
  win.wait();
  assert.equal(click(), false, 'a click with no press of its own, later');
});

test('a second finger on the page does not spoil a press on the bar', (t) => {
  const win = fakeWindow();
  t.after(watchPresses(win));
  win.fire('pointerdown', { isPrimary: true });
  ownPressOnly.onPointerDownCapture();
  win.fire('pointerdown', { isPrimary: false });
  assert.equal(click(), false);
});

test('the bar over a picked mark takes only its own presses', () => {
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /className="selection-quick-bar"\n\s+\{\.\.\.ownPressOnly\}/);
});
