// src/mobile/screenSlide.js
//
// KAL-963 (Drawboard phone audit, 2026-12-21): on a phone, opening a document
// slides its screen in from the right over the home list, and its back arrow
// slides it out to the right again, the way Drawboard and every iPhone app
// move between a list and what you opened. Before, both were hard cuts.
//
// Built on the browser's view transitions: the old screen is kept as a
// picture while React draws the new one, then the two pictures slide. Where
// the browser has no view transitions (iOS before 18, old Android web views),
// or the person asked for less motion, the screens swap at once as before.
//
// The system back swipe (iOS) and the Android back button do not come here:
// iOS already slides the page under your finger, and a second slide on top
// of it would play twice.
import { flushSync } from 'react-dom';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { prefersReducedMotion } from '../utils/motion.js';

export const SCREEN_SLIDE_ATTR = 'data-screen-slide';

/** True when a slide would play here (a phone, view transitions, no reduce). */
export function canSlideScreens(win = typeof window !== 'undefined' ? window : undefined) {
  const doc = win?.document;
  if (!doc || typeof doc.startViewTransition !== 'function') return false;
  if (prefersReducedMotion(win)) return false;
  return isPhoneLayout(win);
}

// One slide at a time: a second tap while one plays just swaps at once.
let running = null;

// The home screen's root (SurveyHub: `survey-hub hub-tab-<tab>`). It stays
// on the page under an open document, so "home is showing" means it is what
// the middle of the screen shows.
const HOME_ROOT = '.survey-hub[class*="hub-tab-"]';

function homeOnTop(doc) {
  const view = doc.defaultView;
  const el = doc.elementFromPoint?.((view?.innerWidth || 0) / 2, (view?.innerHeight || 0) / 2);
  return Boolean(el?.closest?.(HOME_ROOT));
}

/** True when the screen `direction` leads to is already showing. */
export function screenArrived(direction, doc) {
  const home = homeOnTop(doc);
  return direction === 'pop' ? home : !home;
}

/**
 * Run `update` (the state change that swaps the screens) inside a slide.
 * `direction` is 'push' (open: the new screen comes in from the right) or
 * 'pop' (back: the open screen leaves to the right). The old screen slides
 * as a picture; the new one slides live, so a swap that lands a frame or two
 * late (a file kept on this device is read first; the viewer hides itself on
 * the next frame) still shows up inside the slide. The browser does not wait
 * for it: it pauses drawing while the update runs, which would stall a swap
 * made on the next frame. The slide never stops the swap or throws. With a
 * slide, `update` runs a frame later (once the old screen is pictured), so
 * nothing it returns is passed back.
 */
export function slideScreens(direction, update, win = typeof window !== 'undefined' ? window : undefined) {
  if (running || !canSlideScreens(win)) { update(); return; }
  const dir = direction === 'pop' ? 'pop' : 'push';
  // Already there (the document was open in another way): nothing to slide.
  if (screenArrived(dir, win.document)) { update(); return; }
  const root = win.document.documentElement;
  root.setAttribute(SCREEN_SLIDE_ATTR, dir);
  let ran = false;
  let transition;
  try {
    transition = win.document.startViewTransition(() => {
      flushSync(() => { ran = true; update(); });
    });
  } catch {
    root.removeAttribute(SCREEN_SLIDE_ATTR);
    if (!ran) update();
    return;
  }
  running = transition;
  const done = () => {
    if (running === transition) running = null;
    root.removeAttribute(SCREEN_SLIDE_ATTR);
  };
  // A skipped or failed transition still ran `update` (the spec runs the
  // callback either way), so only the attribute needs clearing.
  Promise.resolve(transition.finished).then(done, done);
  Promise.resolve(transition.ready).catch(() => {});
  // An error in `update` must still be seen, as it would be with no slide.
  Promise.resolve(transition.updateCallbackDone).catch((error) => console.error(error));
}

/** An iPhone or iPad (iPadOS reports itself as a Mac with touch). */
export function isAppleTouch(win = typeof window !== 'undefined' ? window : undefined) {
  const nav = win?.navigator;
  const ua = String(nav?.userAgent || '');
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1);
}

/**
 * Back that came through history (Android's back button, the browser's own
 * back): the document slides out as its back arrow makes it. Not on an
 * iPhone or iPad, where back through history is the edge swipe, which
 * already slides the page under the finger; a second slide after it would
 * play the motion twice.
 */
export function slideBackFromHistory(update, win = typeof window !== 'undefined' ? window : undefined) {
  if (isAppleTouch(win)) { update(); return; }
  slideScreens('pop', update, win);
}
