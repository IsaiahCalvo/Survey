import { isWebKit } from './motion.js';

/*
 * Safari starts a motion's clock when the change is made, and the frame that
 * draws the change is the slowest one: a side panel that slides for 200 ms was
 * half way, or all the way, at the first frame a person saw (KAL-1053). Chrome
 * and Firefox start the clock with that frame. So for a moment after a press,
 * a new motion in Safari waits at its first picture until that picture is on
 * screen. What starts together (a panel and the page beside it) waits and
 * leaves together.
 *
 * It is caught as soon as the page has changed, ahead of the next frame: that
 * frame begins by handing each running transform and opacity to a thread of
 * its own, and one caught after that was seen to arrive, hop back and arrive
 * again.
 */
const WATCH_MS = 700;
const LATE_MS = 34;
const MOST_FRAMES = 5;
const MOST_LOOKS = 10;
const waited = new Set();

/** How much of the motions that waited is still to come, in ms. */
export function heldMotionLeft() {
  let left = 0;
  for (const a of waited) {
    const end = a.playState === 'running' || a.playState === 'paused' ? a.effect?.getComputedTiming().endTime : 0;
    if (end > (a.currentTime ?? 0) && Number.isFinite(end)) left = Math.max(left, end - (a.currentTime ?? 0));
    else waited.delete(a);
  }
  return left;
}

/**
 * Take a thing off the screen when its way out is done: after `ms`, and later
 * by what its motion waited. A plain timer took a side panel away in Safari
 * before it had moved. Gives back the function that calls it off.
 */
export function afterExit(done, ms) {
  let looks = 0; let timer = setTimeout(look, ms);
  function look() {
    const left = looks < MOST_LOOKS ? heldMotionLeft() : 0;
    looks += 1;
    if (left > 0) timer = setTimeout(look, Math.max(16, Math.min(left, 100))); else done();
  }
  return () => clearTimeout(timer);
}

/**
 * `ridden`: a script draws something in step with a motion, by the motion's
 * clock (Survey's page beside a side panel). Those clocks need one start, which
 * only a set startTime gives. Without a rider, play(): a start given inside a
 * frame reaches Safari's own thread a frame late, and a page that moves by
 * transform is seen to jump back (Walkthru, by film, 200px).
 */
export function installFirstFrames(win = window, on = isWebKit(), { ridden = false } = {}) {
  const doc = win?.document;
  if (!on || typeof doc?.getAnimations !== 'function' || !doc.timeline) return () => {};
  let until = 0; let pressed = null; let seen = new WeakSet(); let held = null; let last = 0;
  const canWait = (a) => {
    if (a.playState !== 'running' || !a.effect) return false;
    // Already drawn, or put part way by script.
    if (a.startTime == null ? a.currentTime > 0 : a.startTime < pressed) return false;
    try { return Number.isFinite(a.effect.getComputedTiming().endTime); } catch { return false; }
  };
  const look = () => {
    if (pressed == null) return;
    for (const a of doc.getAnimations()) {
      if (seen.has(a)) continue;
      seen.add(a);
      if (!canWait(a)) continue;
      // One given its start by script has run on since the press.
      if (a.startTime != null) a.currentTime = 0;
      a.pause();
      // One that comes while others wait leaves with them.
      held ??= { frames: 0, of: [] };
      held.of.push(a);
      waited.add(a);
    }
  };
  const changes = new win.MutationObserver(look);
  const frame = () => {
    const now = doc.timeline.currentTime;
    if (held) {
      held.frames += 1;
      // The frames after the first are slow too while the page settles.
      if ((held.frames > 1 && now - last < LATE_MS) || held.frames >= MOST_FRAMES) {
        for (const a of held.of) {
          if (a.playState !== 'paused') continue;
          if (ridden) a.startTime = now; else a.play();
        }
        held = null;
      }
    }
    last = now;
    if (held || now < until) { win.requestAnimationFrame(frame); return; }
    pressed = null;
    changes.disconnect();
  };
  const watch = (event) => {
    // A letter typed in a field moves nothing, and looking takes time.
    if (event?.key?.length === 1 && !event.metaKey && !event.ctrlKey && (event.target?.isContentEditable || /^(INPUT|TEXTAREA)$/.test(event.target?.tagName))) return;
    const now = doc.timeline.currentTime;
    until = now + WATCH_MS;
    if (pressed != null) return;
    pressed = now;
    // What already runs has been drawn.
    seen = new WeakSet(doc.getAnimations());
    changes.observe(doc.documentElement, { subtree: true, childList: true, attributes: true });
    win.requestAnimationFrame(frame);
  };
  const events = ['click', 'pointerup', 'keydown'];
  events.forEach((name) => win.addEventListener(name, watch, true));
  return () => {
    changes.disconnect();
    events.forEach((name) => win.removeEventListener(name, watch, true));
  };
}
