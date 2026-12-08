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
  const at = src.indexOf('const shownPinSetRef = useRef(state.pinSet);');
  assert.ok(at > 0, 'pin set watcher');
  // Before the component's early returns, so the hook order never changes.
  assert.ok(at < src.indexOf('if (!api) return null;'));
  const effect = src.slice(at, src.indexOf('}, [state.pinSet, phone, leaving]);', at));
  assert.match(effect, /useLayoutEffect\(\(\) => \{/);
  assert.match(effect, /if \(shownPinSetRef\.current === state\.pinSet\) return;/);
  assert.match(effect, /if \(!phone \|\| !dock \|\| leaving \|\| prefersReducedMotion\(\) \|\| typeof dock\.animate !== 'function'\) return;/);
  assert.match(effect, /dock\.animate\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\], \{ duration: PIN_SET_FADE_MS, easing: 'cubic-bezier\(0\.33, 1, 0\.68, 1\)' \}\)/);
});
