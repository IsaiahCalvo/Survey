// KAL-963 (Drawboard phone audit, 2026-12-21): press and hold a phone
// document row to open its menu, as Drawboard's Dashboard does. These pin
// the hold's numbers, what cancels it, and the wiring on the row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createRowHold, ROW_HOLD_SLOP_PX } from '../src/home/rowLongPress.js';
import { LONG_PRESS_MS } from '../src/utils/touchLongPress.js';
import { SWIPE_INTENT_SLOP } from '../src/utils/swipeActions.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function rig() {
  const timers = [];
  const held = [];
  const swallowed = [];
  let buzzes = 0;
  const hold = createRowHold({
    onHold: (press) => held.push(press),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    swallow: (e) => swallowed.push(e),
    vibrate: () => { buzzes += 1; },
  });
  const fire = () => timers.forEach((t) => { const fn = t.fn; t.fn = null; fn?.(); });
  return { hold, held, swallowed, timers, fire, buzzes: () => buzzes };
}

const ev = (over = {}) => ({ pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: 100, clientY: 200, currentTarget: { id: 'row-el' }, ...over });

test('a finger held still opens the menu at the finger, once', () => {
  const r = rig();
  r.hold.down(ev(), { id: 'doc-1' });
  assert.equal(r.timers[0].ms, LONG_PRESS_MS);
  r.hold.move(ev({ clientX: 103, clientY: 198 }));
  r.fire();
  assert.equal(r.held.length, 1);
  assert.deepEqual({ x: r.held[0].x, y: r.held[0].y, input: r.held[0].input }, { x: 100, y: 200, input: 'touch' });
  assert.equal(r.held[0].row.id, 'doc-1');
  assert.equal(r.held[0].element.id, 'row-el');
  // The rest of the press is swallowed, so the lift does not open the
  // document and does not shut the menu it just opened.
  assert.deepEqual(r.swallowed, [{ type: 'pointerdown', pointerId: 7 }]);
  assert.equal(r.buzzes(), 1);
});

test('a pen holds too; a mouse never does', () => {
  const pen = rig();
  pen.hold.down(ev({ pointerType: 'pen' }), { id: 'a' });
  pen.fire();
  assert.equal(pen.held.length, 1);
  const mouse = rig();
  mouse.hold.down(ev({ pointerType: 'mouse' }), { id: 'a' });
  mouse.fire();
  assert.equal(mouse.held.length, 0);
});

test('moving, lifting early, a scroll or a second finger cancels it', () => {
  for (const cancel of [
    (h) => h.move(ev({ clientX: 100 + ROW_HOLD_SLOP_PX + 1 })),
    (h) => h.move(ev({ clientY: 200 - ROW_HOLD_SLOP_PX - 1 })),
    (h) => h.end(),
    (h) => h.down(ev({ pointerId: 8, isPrimary: false }), { id: 'b' }),
  ]) {
    const r = rig();
    r.hold.down(ev(), { id: 'doc-1' });
    cancel(r.hold);
    r.fire();
    assert.equal(r.held.length, 0);
    assert.equal(r.swallowed.length, 0);
  }
});

test('the hold gives up before the row starts to slide', () => {
  assert.ok(ROW_HOLD_SLOP_PX < SWIPE_INTENT_SLOP);
});

test('the browser\'s own touch long press menu never shows on the row', () => {
  const r = rig();
  let prevented = false;
  r.hold.contextMenu({ pointerType: 'touch', preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
});

test('the phone document card is wired to the hold, outside select mode', () => {
  const src = read('src/home/DocumentsLedger.jsx');
  assert.match(src, /useRowHold\(/);
  assert.match(src, /\{\.\.\.rowHold\.props\(d, !docSelectMode\)\}/);
  assert.match(src, /setDocMenu\(\{ id: row\.id, ids: \[row\.id\], point: \{ x, y \}/);
});
