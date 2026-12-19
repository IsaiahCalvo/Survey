/**
 * KAL-863: on a phone the pinned tools row swaps between Survey's pins and
 * the markup pins as Survey starts or ends, often right as a sheet slides
 * away and the row fades back in (phoneDockFadesWithSheet). The row used to
 * change set (and size) in one frame at full strength; the new set now fades
 * in on the dialog time. Phone only; never while the dock is leaving; reduced
 * motion: at once.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTION_MS } from '../src/utils/motion.js';

const src = readFileSync(new URL('../src/components/PinnedToolsDock.jsx', import.meta.url), 'utf8');

test('the fade is the dialog time', () => {
  const ms = Number(src.match(/const PIN_SET_FADE_MS = (\d+);/)?.[1]);
  assert.equal(ms, MOTION_MS.dialog);
});

test('a phone pin set change fades the new set in, guarded', () => {
  const at = src.indexOf('const shownPinSetRef = useRef({ pinSet: state.pinSet, pins: state.pins });');
  assert.ok(at > 0, 'pin set watcher');
  // Before the component's early returns, so the hook order never changes.
  assert.ok(at < src.indexOf('if (!api) return null;'));
  const effect = src.slice(at, src.indexOf('}, [state.pinSet, phone, leaving]);', at));
  assert.match(effect, /useLayoutEffect\(\(\) => \{/);
  assert.match(effect, /if \(before\.pinSet === state\.pinSet\) return undefined;/);
  assert.match(effect, /if \(!phone \|\| !dock \|\| leaving \|\| prefersReducedMotion\(\) \|\| typeof dock\.animate !== 'function'\) return undefined;/);
  assert.match(effect, /animate\?\.\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\], \{ duration: PIN_SET_FADE_MS, easing: 'cubic-bezier\(0\.33, 1, 0\.68, 1\)' \}\)/);
});

// PR 2441 iPhone check: opening Survey swapped the set on the frame its sheet
// began to rise, so the row blinked out instead of fading. The row keeps the
// set it shows until it is hidden (swap unseen) or, with no sheet coming,
// still fully shown a few frames on (swap with the fade).
test('a phone swap keeps the old set while a sheet takes the row away', () => {
  assert.match(src, /const shownSet = heldSet \|\| state;/);
  assert.match(src, /const pins = shownSet\.pins\.filter\(/);
  const at = src.indexOf('const shownPinSetRef = useRef({ pinSet: state.pinSet, pins: state.pins });');
  const effect = src.slice(at, src.indexOf('}, [state.pinSet, phone, leaving]);', at));
  assert.match(effect, /setHeldSet\(before\);/);
  assert.match(effect, /if \(shown <= 0\.01\) \{ setHeldSet\(null\); return; \}/);
  assert.match(effect, /if \(shown >= 0\.99 && frames >= PIN_SET_LOOK_FRAMES\) \{/);
  assert.match(effect, /return \(\) => \{ window\.cancelAnimationFrame\(raf\); setHeldSet\(null\); \};/);
});
