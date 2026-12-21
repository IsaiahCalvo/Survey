// KAL-963 (Drawboard phone audit, 2026-12-21): on a phone, opening a document
// slides it in from the right and its back arrow slides it out again. These
// pin when the slide plays, that the swap always happens, and the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { canSlideScreens, isAppleTouch, slideBackFromHistory, slideScreens, SCREEN_SLIDE_ATTR } from '../src/mobile/screenSlide.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function fakeWindow({ phone = true, reduce = false, transitions = true, homeOnTop = true } = {}) {
  const attrs = new Map();
  const calls = [];
  const homeEl = { closest: (sel) => (sel.includes('survey-hub') ? {} : null) };
  const otherEl = { closest: () => null };
  const doc = {
    documentElement: {
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
    },
    elementFromPoint: () => (win.homeOnTop ? homeEl : otherEl),
  };
  if (transitions) {
    doc.startViewTransition = (cb) => {
      calls.push(attrs.get(SCREEN_SLIDE_ATTR));
      cb();
      return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() };
    };
  }
  const win = {
    document: doc,
    homeOnTop,
    innerWidth: 393,
    innerHeight: 793,
    navigator: { userAgent: 'iPhone' },
    screen: { width: 393, height: 852 },
    matchMedia: (q) => ({ matches: q.includes('reduce') ? reduce : phone }),
  };
  doc.defaultView = win;
  return { win, attrs, calls };
}

test('a slide plays only on a phone, with view transitions, without reduced motion', () => {
  assert.equal(canSlideScreens(fakeWindow().win), true);
  assert.equal(canSlideScreens(fakeWindow({ phone: false }).win), false);
  assert.equal(canSlideScreens(fakeWindow({ reduce: true }).win), false);
  assert.equal(canSlideScreens(fakeWindow({ transitions: false }).win), false);
});

test('opening slides in (push) and the swap runs inside the transition', async () => {
  const { win, attrs, calls } = fakeWindow({ homeOnTop: true });
  let swapped = 0;
  slideScreens('push', () => { swapped += 1; win.homeOnTop = false; }, win);
  assert.equal(swapped, 1);
  assert.deepEqual(calls, ['push']);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(attrs.has(SCREEN_SLIDE_ATTR), false, 'the mark comes off when the slide ends');
});

test('back slides out (pop); with no slide the swap still happens at once', () => {
  const a = fakeWindow({ homeOnTop: false });
  let swapped = 0;
  slideScreens('pop', () => { swapped += 1; }, a.win);
  assert.deepEqual(a.calls, ['pop']);
  const b = fakeWindow({ homeOnTop: false, transitions: false });
  slideScreens('pop', () => { swapped += 1; }, b.win);
  assert.equal(swapped, 2);
});

test('no slide when the screen is already there', () => {
  const { win, calls } = fakeWindow({ homeOnTop: true });
  let swapped = 0;
  slideScreens('pop', () => { swapped += 1; }, win);
  assert.equal(swapped, 1);
  assert.deepEqual(calls, []);
});

test('wired to Home opens and the viewer back arrow; the slide moves translate and opacity only', () => {
  const hub = read('src/home/SurveyHub.jsx');
  assert.match(hub, /slideScreens\('push', \(\) => onOpenDocument\?\.\(document, 'documents'\)\)/);
  assert.match(hub, /slideScreens\('push', \(\) => onOpenDocument\?\.\(document, 'projects'\)\)/);
  const chrome = read('src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(chrome, /slideScreens\('pop', \(\) => onBack\?\.\(event\)\)/);
  const motion = read('src/styles/motion.css');
  assert.match(motion, /:root\[data-screen-slide="push"\]::view-transition-new\(root\) \{\s*animation: sv-screen-in-right var\(--motion-screen\)/);
  assert.match(motion, /:root\[data-screen-slide="pop"\]::view-transition-old\(root\) \{\s*z-index: 1;\s*animation: sv-screen-out-right var\(--motion-screen-exit\)/);
  assert.match(motion, /mix-blend-mode: normal;/);
});

test('back through history slides out on Android, not on an iPhone (its edge swipe already slides)', () => {
  const android = fakeWindow({ homeOnTop: false });
  android.win.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile', maxTouchPoints: 5 };
  let left = 0;
  slideBackFromHistory(() => { left += 1; android.win.homeOnTop = true; }, android.win);
  assert.equal(left, 1);
  assert.deepEqual(android.calls, ['pop']);

  const iphone = fakeWindow({ homeOnTop: false });
  iphone.win.navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)', maxTouchPoints: 5 };
  let leftIos = 0;
  slideBackFromHistory(() => { leftIos += 1; }, iphone.win);
  assert.equal(leftIos, 1);
  assert.deepEqual(iphone.calls, []);
  // iPadOS reports a Mac with touch.
  assert.equal(isAppleTouch({ navigator: { userAgent: 'Macintosh; Intel Mac OS X', maxTouchPoints: 5 } }), true);
  assert.equal(isAppleTouch({ navigator: { userAgent: 'Macintosh; Intel Mac OS X', maxTouchPoints: 0 } }), false);
  assert.match(read('src/AppShell.jsx'), /installViewerBack\(window, \(\) => slideBackFromHistory\(\(\) => stableBack\(\)\)\)/);
});
