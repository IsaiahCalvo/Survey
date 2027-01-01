// Long press → context menu on every touch screen (docs/GESTURE-CONTRACT.md
// L1; Drawboard touch audit 2026-10-13, T1/S2). iPads and touch laptops use the
// desktop layout now, and there the long press used to do nothing because it
// was gated on the phone layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LONG_PRESS_MS, startHold,
  LONG_PRESS_MOVE_CANCEL_PX,
  TOUCH_MENU_ROW_PX,
  contextMenuInputOf,
  PRESS_HANDLE_SELECTOR,
  createLongPressTracker,
  dropsBrowserLongPress,
  isTouchMenuInput,
  longPressMayArm,
  markLongPressEvent,
  pointerDrivesLongPress,
} from '../src/utils/touchLongPress.js';
import { DRAW_MODES } from '../src/utils/pencilMode.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    setTimer: (fn, ms) => { seq += 1; timers.set(seq, { fn, at: now + ms }); return seq; },
    clearTimer: (id) => { timers.delete(id); },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) { timers.delete(id); t.fn(); }
      }
    },
    pending: () => timers.size,
  };
}

test('the numbers: 380 ms still, 10 px slop, 44 px touch rows', () => {
  assert.equal(LONG_PRESS_MS, 380);
  assert.equal(LONG_PRESS_MOVE_CANCEL_PX, 10);
  assert.equal(TOUCH_MENU_ROW_PX, 44);
});

test('who may arm it: finger and pen by default; Pencil only = the pen only; never a mouse', () => {
  assert.equal(longPressMayArm('touch', DRAW_MODES.TOUCH), true);
  assert.equal(longPressMayArm('pen', DRAW_MODES.TOUCH), true);
  assert.equal(longPressMayArm('touch', DRAW_MODES.PEN), false, 'Pencil only: a finger navigates (P2)');
  assert.equal(longPressMayArm('pen', DRAW_MODES.PEN), true, 'Pencil only: the pen still opens the menu');
  assert.equal(longPressMayArm('mouse', DRAW_MODES.TOUCH), false);
  assert.equal(longPressMayArm('mouse', DRAW_MODES.PEN), false);
  assert.equal(longPressMayArm(undefined), false);
});

test('fires once after the delay when held still (small wobble allowed)', () => {
  const clock = fakeClock();
  const fired = [];
  const press = createLongPressTracker({ onFire: (p) => fired.push(p), setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  press.start(100, 200, 'touch');
  press.move(106, 194); // inside the 10 px slop
  clock.advance(379);
  assert.equal(fired.length, 0);
  clock.advance(1);
  assert.deepEqual(fired, [{ x: 100, y: 200, input: 'touch' }]);
  assert.equal(press.isArmed(), false);
  clock.advance(1000);
  assert.equal(fired.length, 1, 'only once');
});

test('a drag past the slop, a lift or a second finger cancels it — never mid-gesture', () => {
  const clock = fakeClock();
  const fired = [];
  const press = createLongPressTracker({ onFire: (p) => fired.push(p), setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  // Pan / stroke: moved 11 px, then held still for a long time.
  press.start(0, 0, 'touch');
  press.move(11, 0);
  clock.advance(2000);
  assert.equal(fired.length, 0);
  // Moving back inside the slop does not re-arm it.
  press.move(0, 0);
  clock.advance(2000);
  assert.equal(fired.length, 0);
  // Lift before the delay.
  press.start(0, 0, 'pen');
  clock.advance(200);
  press.cancel();
  clock.advance(2000);
  assert.equal(fired.length, 0);
  assert.equal(clock.pending(), 0);
  // A restart (the Apple Pencil's touch after its pointer) keeps one timer.
  press.start(5, 5, 'pen');
  press.start(5, 5, 'pen');
  assert.equal(clock.pending(), 1);
  clock.advance(380);
  assert.equal(fired.length, 1);
});

test('the menu learns what opened it', () => {
  const synthetic = markLongPressEvent({ type: 'contextmenu' }, 'touch');
  assert.equal(contextMenuInputOf(synthetic), 'touch');
  assert.equal(contextMenuInputOf(markLongPressEvent({}, 'pen')), 'pen');
  assert.equal(contextMenuInputOf(markLongPressEvent({}, 'mouse')), 'mouse', 'a mouse is never tagged');
  // A touch screen's own long-press contextmenu (Chrome: a PointerEvent).
  assert.equal(contextMenuInputOf({ pointerType: 'touch' }), 'touch');
  assert.equal(contextMenuInputOf({ pointerType: 'pen' }), 'pen');
  assert.equal(contextMenuInputOf({ pointerType: 'mouse' }), 'mouse');
  assert.equal(contextMenuInputOf({}), 'mouse');
  assert.equal(contextMenuInputOf(null), 'mouse');
  assert.equal(isTouchMenuInput('touch'), true);
  assert.equal(isTouchMenuInput('pen'), true);
  assert.equal(isTouchMenuInput('mouse'), false);
});

test('wiring: every touch surface arms it (not the phone flag); Pencil only and the pen are honoured', () => {
  const viewer = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /if \(!el \|\| !touchSurface \|\| !mobileLongPressContextMenu\) return undefined;/);
  assert.doesNotMatch(viewer, /!isMobileSurface \|\| !mobileLongPressContextMenu/);
  assert.match(viewer, /longPressMayArm\(input, drawMode\(\)\)/);
  assert.match(viewer, /addEventListener\('pointerdown', onPenDown/);
  assert.match(viewer, /markLongPressEvent\(ev, input\)/);
  const pdfViewer = read('src/PDFViewer.jsx');
  assert.match(pdfViewer, /mobileLongPressContextMenu=\{activeTool === 'pan' \|\| activeTool === 'select'\}/);
  assert.doesNotMatch(pdfViewer, /mobileLongPressContextMenu=\{mobileMode &&/);
});

test('wiring: a menu opened by touch on the desktop layout gets 44 px rows; the phone menu keeps its own', () => {
  const menu = read('src/hooks/useAnnotationContextMenu.jsx');
  assert.match(menu, /input: contextMenuInputOf\(event\)/);
  assert.match(menu, /const touchRows = !isMobileMenu && isTouchMenuInput\(ctx\.input\);/);
  assert.match(menu, /data-touch-rows=\{touchRows \? 'true' : undefined\}/);
  const css = read('src/styles/touchTargets.css');
  assert.match(css, /\[data-annotation-context-menu\]\[data-touch-rows='true'\] \[role='menuitem'\] \{[^}]*min-height: 44px;/);
});

test('a finger lift on the pointer stream cancels the press (touch target re-rendered away)', () => {
  assert.equal(pointerDrivesLongPress({ pointerType: 'touch', pointerId: 7 }, null), true);
  assert.equal(pointerDrivesLongPress({ pointerType: 'pen', pointerId: 3 }, 3), true);
  assert.equal(pointerDrivesLongPress({ pointerType: 'pen', pointerId: 4 }, 3), false);
  assert.equal(pointerDrivesLongPress({ pointerType: 'pen', pointerId: 3 }, null), false);
  assert.equal(pointerDrivesLongPress({ pointerType: 'mouse', pointerId: 1 }, null), false);
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/components/PdfjsViewerContainer.jsx'), 'utf8');
  assert.match(src, /const onPenEnd = \(event\) => \{\s*if \(!pointerDrivesLongPress\(event, penId\)\) return;/);
  assert.match(src, /const onPenMove = \(event\) => \{\s*if \(pointerDrivesLongPress\(event, penId\)\) press\.move/);
});

// KAL-1018: a slow drag of a picked mark by its Move handle opened the page's
// menu and dropped the drag, on Android.
test('a finger on any grabber never opens a menu, the Move handle too', () => {
  for (const grip of ['data-box-move-grip', 'data-resize-handle', 'data-rotation-handle', 'data-line-grabber', 'data-callout-grabber', 'data-add-vertex', 'data-counter-rotate-grabber', 'data-caption-turn-grabber', 'data-text-range-handle-hit-target']) {
    assert.ok(PRESS_HANDLE_SELECTOR.includes(`[${grip}]`), grip);
  }
  const viewer = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /const onHandle = [^\n]*PRESS_HANDLE_SELECTOR/);
  assert.match(viewer, /window\.addEventListener\('contextmenu', onBrowserPress, true\)/);
});

test("the browser's own long press is dropped on the page, but for a corner or side held still", () => {
  const at = (found) => ({ closest: () => (found ? {} : null) });
  const press = (over) => ({ isTrusted: true, pointerType: 'touch', target: at(false), ...over });
  assert.equal(dropsBrowserLongPress(press()), true);
  assert.equal(dropsBrowserLongPress(press({ target: at(true) }), 0), false, 'Delete point / Add point here');
  assert.equal(dropsBrowserLongPress(press({ target: at(true) }), 8), true, 'a slow drag of a corner');
  assert.equal(dropsBrowserLongPress(press({ isTrusted: false })), false, 'ours');
  assert.equal(dropsBrowserLongPress(press({ pointerType: 'pen' })), false, "a pen's button");
  assert.equal(dropsBrowserLongPress(press({ pointerType: 'mouse' })), false);
});

test('a quick tap on a busy app is no hold, and a finger still down is', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let held = 0;
  const lifts = startHold(() => { held += 1; }, LONG_PRESS_MS);
  // The app hears nothing for 800 ms: the time is up, the lift still waits.
  t.mock.timers.setTime(800);
  t.mock.timers.tick(1);
  assert.equal(held, 0);
  lifts();
  t.mock.timers.tick(1000);
  assert.equal(held, 0, 'the lift was heard first');

  startHold(() => { held += 1; }, LONG_PRESS_MS);
  t.mock.timers.setTime(Date.now() + 800);
  t.mock.timers.tick(1);
  t.mock.timers.tick(100);
  assert.equal(held, 1, 'no lift came: the finger is held');

  startHold(() => { held += 1; }, LONG_PRESS_MS);
  t.mock.timers.tick(LONG_PRESS_MS);
  assert.equal(held, 2, 'an app that keeps up waits no longer than before');
});

test('the lift after a hold on the bare page drops the pick and leaves the menu up', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /addEventListener\('survey-long-press', onHeld\)/);
  for (const reason of ['pan-empty-click', 'select-other-page-empty-click']) {
    assert.ok(viewer.includes(`clearAnnotationSelectionForContextChange('${reason}', { keepMenu: start.held })`), reason);
  }
  assert.match(viewer, /if \(!keepMenu\) closeAnnotationContextMenu\(\);/);
});
