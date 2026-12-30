// Storing a PDF's own marks waits while the page scrolls or zooms (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('work that can wait is held while the view moves, never for good', async () => {
  const heard = {};
  let now = 1000;
  const real = globalThis.performance;
  globalThis.window = { addEventListener: (type, fn) => { heard[type] = fn; } };
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true, writable: true });
  try {
    const { viewMotionWait, VIEW_MOTION_MAX_HOLD_MS } = await import('../src/utils/viewMotion.js');
    assert.equal(viewMotionWait(), 0, 'still at first');
    assert.deepEqual(Object.keys(heard).sort(), ['scroll', 'touchmove', 'wheel']);
    heard.wheel();
    assert.ok(viewMotionWait() > 0);
    now += 100; heard.scroll(); now += 100;
    assert.ok(viewMotionWait(1000) > 0, 'moved again 100 ms ago');
    now += 100;
    assert.equal(viewMotionWait(1000), 0, 'still again');
    now = 1000 + VIEW_MOTION_MAX_HOLD_MS; heard.wheel();
    assert.equal(viewMotionWait(1000), 0, 'held long enough: it goes on');
    assert.ok(viewMotionWait(now) > 0);
  } finally {
    delete globalThis.window;
    Object.defineProperty(globalThis, 'performance', { value: real, configurable: true, writable: true });
  }
});

test('the import of a PDF\'s own marks asks it before each share', () => {
  const hook = readFileSync(new URL('../src/hooks/useAnnotationDoc.js', import.meta.url), 'utf8');
  const turn = hook.slice(hook.indexOf('function scheduleImportTurn()'), hook.indexOf('function storeHeldImportMarks()'));
  assert.match(turn, /viewMotionWait\(importHeldSinceRef\.current\)/);
  assert.match(turn, /if \(pausedFor > 0\) \{[\s\S]*scheduleImportTurn\(\)/);
});
