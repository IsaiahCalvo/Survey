// KAL-966: phone files Walkthru mirrors byte for byte. The sheet's numbers and
// rules sit in one file with no imports; the keyboard's step 6 stands alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHEET_DETENT_FULL,
  SHEET_DETENT_STANDARD,
  SHEET_DISMISS_DY,
  chooseSheetRelease,
} from '../src/mobile/sheetMotionMath.js';
import * as hook from '../src/mobile/useMobileSheetMotion.js';

const source = readFileSync(new URL('../src/mobile/sheetMotionMath.js', import.meta.url), 'utf8');

test('sheetMotionMath.js imports nothing, so it can be mirrored as is', () => {
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /\brequire\(/);
});

test('the hook still exports the same numbers and rules', () => {
  for (const name of ['SHEET_OPEN_MS', 'SHEET_CLOSE_MS', 'SHEET_DISMISS_DY', 'SHEET_SPRING_OMEGA', 'springKeyframes', 'planSheetReveal']) {
    assert.ok(name in hook, name);
  }
});

const drag = (start, top) => ({ start, top, topStandard: 400, topFull: 100 });

test('a one-height sheet closes past the dismiss distance and settles short of it', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 400 + SHEET_DISMISS_DY + 1), 0, false), 'close');
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 420), 0, false), SHEET_DETENT_STANDARD);
});

test('from Full a hard flick down only steps to Standard', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_FULL, 300), 3, true), SHEET_DETENT_STANDARD);
});

test('a flick up from Standard goes to Full', () => {
  assert.equal(chooseSheetRelease(drag(SHEET_DETENT_STANDARD, 380), -1, true), SHEET_DETENT_FULL);
});

// KAL-966: step 6 of the keyboard controller on its own, so Walkthru's
// mirror of keyboardViewport.js can use it without the whole controller.
test('installFocusWithoutPan wraps focus for fields only and gives it back', async () => {
  const { installFocusWithoutPan } = await import('../src/mobile/keyboardViewport.js');
  const calls = [];
  class FakeElement { focus(opts) { calls.push(opts); } }
  const listeners = new Map();
  const win = {
    HTMLElement: FakeElement,
    document: { activeElement: null },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  const original = FakeElement.prototype.focus;
  const takeover = installFocusWithoutPan(win);
  assert.notEqual(FakeElement.prototype.focus, original);
  assert.deepEqual([...listeners.keys()].sort(), ['touchcancel', 'touchend', 'touchmove', 'touchstart']);
  const field = Object.assign(new FakeElement(), { nodeType: 1, tagName: 'INPUT', getAttribute: () => 'text', readOnly: false, disabled: false, isContentEditable: false });
  field.focus();
  assert.deepEqual(calls.at(-1), { preventScroll: true });
  const button = Object.assign(new FakeElement(), { nodeType: 1, tagName: 'BUTTON' });
  button.focus({ focusVisible: true });
  assert.deepEqual(calls.at(-1), { focusVisible: true });
  takeover.dispose();
  assert.equal(FakeElement.prototype.focus, original);
  assert.equal(listeners.size, 0);
});
