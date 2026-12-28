import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { swallowRestOfTap } from '../src/utils/restOfTap.js';

function fakeWindow() {
  const target = new EventTarget();
  return Object.assign(target, { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) });
}
const fire = (win, type) => {
  const event = new Event(type, { cancelable: true });
  let heard = false;
  const hear = () => { heard = true; };
  win.addEventListener(type, hear);
  win.dispatchEvent(event);
  win.removeEventListener(type, hear);
  return heard && !event.defaultPrevented;
};

test("a finger's own mousedown and click are swallowed once, and the next tap is not", () => {
  const win = fakeWindow();
  swallowRestOfTap({ pointerType: 'touch' }, { win });
  assert.equal(fire(win, 'mousedown'), false);
  assert.equal(fire(win, 'click'), false);
  assert.equal(fire(win, 'click'), true, 'over after its click');
  swallowRestOfTap({ pointerType: 'touch' }, { win });
  fire(win, 'pointerdown');
  assert.equal(fire(win, 'click'), true, 'a new press ends it');
});

test('a mouse keeps its click', () => {
  const win = fakeWindow();
  swallowRestOfTap({ pointerType: 'mouse' }, { win });
  assert.equal(fire(win, 'click'), true);
});

test('placing a page comment swallows the rest of its tap', () => {
  const source = readFileSync(new URL('../src/components/pins/PagePinsLayer.jsx', import.meta.url), 'utf8');
  assert.match(source, /swallowRestOfTap\(e\.nativeEvent\);\s*const \{ kind \} = getPagePinsState\(\);\s*setPagePinsState\(\{ draft:/);
});
