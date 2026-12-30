import test from 'node:test';
import assert from 'node:assert/strict';
import { lookWhileMoving } from '../src/utils/lookWhileMoving.js';

/** A window whose frames and timers run only when told to. */
function stillWindow() {
  const listeners = new Map();
  const win = {
    frame: null,
    timer: null,
    requestAnimationFrame(fn) { win.frame = fn; return 1; },
    cancelAnimationFrame() { win.frame = null; },
    setTimeout(fn) { win.timer = fn; return 1; },
    clearTimeout() { win.timer = null; },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); },
    listeners,
    draw() { const fn = win.frame; win.frame = null; fn?.(); return Boolean(fn); },
    tick() { const fn = win.timer; win.timer = null; fn?.(); return Boolean(fn); },
  };
  return win;
}
const drawUntilStill = (win) => { let frames = 0; while (win.draw() && frames < 500) frames += 1; return frames; };

test('looks every frame while things move, then rests', () => {
  const win = stillWindow();
  let moves = 5;
  lookWhileMoving(() => { moves -= 1; return moves > 0; }, win);
  const frames = drawUntilStill(win);
  assert.ok(frames > 5 && frames < 60, `${frames} frames`);
  assert.equal(win.frame, null);
  assert.ok(win.timer, 'still looks now and then');
});

test('a sign of movement, or a slow look that finds some, brings every frame back', () => {
  const win = stillWindow();
  let moved = false;
  lookWhileMoving(() => moved, win);
  drawUntilStill(win);
  win.listeners.get('wheel')();
  assert.ok(win.frame);
  drawUntilStill(win);
  moved = true;
  win.tick();
  assert.ok(win.frame);
});

test('stopping leaves nothing behind', () => {
  const win = stillWindow();
  const stop = lookWhileMoving(() => false, win);
  stop();
  assert.equal(win.frame, null);
  assert.equal(win.timer, null);
  assert.equal(win.listeners.size, 0);
});
