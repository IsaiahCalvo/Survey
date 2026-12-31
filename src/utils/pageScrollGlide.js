/**
 * pageScrollGlide.js — the smooth page move (Drawboard canvas audit, chunk 6,
 * 2026-10-13).
 *
 * Drawboard scrolls to a new page over about 250 ms, easing out (measured frame
 * by frame: Next page, the typed page jump and PageDown all glide). Survey used
 * to jump in one frame, so you lost your sense of where you were. The viewer
 * (PdfjsViewerContainer) runs one of these glides when you press Previous /
 * Next page, type a page number, click a page thumbnail or press PageUp /
 * PageDown. Nothing else (opening a file, undo on another page, a search hit,
 * a link) changes: those still land at once.
 *
 * Rules:
 * - 250 ms, ease-out (the same cubic the zoom glide uses), whatever the distance.
 * - A long jump (more than LONG_JUMP_SCREENS screens away, e.g. page 1 to 300)
 *   first jumps to one screen short of the target and glides only that last
 *   screen. Gliding the whole way would draw every page in between for a
 *   single frame each (a blur of half-drawn pages and a lot of wasted
 *   rendering); jumping all the way would lose the sense of direction. One
 *   screen is the same distance a Next page press glides at Fit page.
 * - It stops the moment the person takes over: a wheel or trackpad scroll, a
 *   press or touch on the page, a zoom, or anyone else writing the scroll
 *   position (a scrollbar drag, keyboard arrows). The page simply stays where
 *   the glide had got to.
 * - Reduced motion (the system setting): no glide, it lands at once.
 * - It only ever writes scrollTop (scrollLeft for the sideways centring glide,
 *   axis 'left'). Zoom (and the zoomGeneration signal) is never touched.
 */

import { easeOutCubic } from './zoomGlide.js';
import { cubicBezier } from './iconMorph.js';

export const PAGE_GLIDE_MS = 250;
// A target further than this many screens away is reached by a jump to one
// screen short of it, then a glide of the last screen.
export const LONG_JUMP_SCREENS = 2;
export const LONG_JUMP_GLIDE_SCREENS = 1;
// Between two frames the scroll position may only differ from what the glide
// itself wrote by this much; more means someone else moved it.
export const EXTERNAL_SCROLL_EPSILON_PX = 1.5;

/** True when the person asked the system for less motion. */
export function prefersReducedMotion(win = typeof window !== 'undefined' ? window : undefined) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

const finite = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Where the glide starts and ends. `from` is the scroll position now, `to`
 * the target, `screen` the height of the view. Returns
 *   { start, to, jumped }  — start = where the glide begins (a jump there
 *   first when `jumped`), or null when there is nothing to move.
 */
export function planPageGlide({ from, to, screen }) {
  const a = finite(from);
  const b = finite(to, a);
  const distance = b - a;
  if (Math.abs(distance) < 0.5) return null;
  const h = Math.max(1, finite(screen, 800));
  if (Math.abs(distance) > LONG_JUMP_SCREENS * h) {
    const run = LONG_JUMP_GLIDE_SCREENS * h;
    return { start: b - Math.sign(distance) * run, to: b, jumped: true };
  }
  return { start: a, to: b, jumped: false };
}

/** A new glide object. `now` in ms. */
export function createPageGlide({ start, to, now = 0, durationMs = PAGE_GLIDE_MS }) {
  return {
    from: finite(start),
    to: finite(to),
    t0: finite(now),
    duration: Math.max(1, finite(durationMs, PAGE_GLIDE_MS)),
  };
}

/** The scroll position at time `now`, and whether the glide is over. */
export function stepPageGlide(glide, now) {
  if (!glide) return { top: 0, done: true };
  const u = Math.min(1, Math.max(0, (finite(now) - glide.t0) / glide.duration));
  const done = u >= 1;
  return { top: done ? glide.to : glide.from + (glide.to - glide.from) * easeOutCubic(u), done };
}

/**
 * Run a glide on a scrolling element. Returns a controller
 *   { cancel(reason), retarget(to), isRunning(), target }
 * or null when it landed at once (reduced motion, nothing to move).
 *
 * Options:
 *   el            the scroller
 *   fromFirstFrame  use the frame clock, starting at the first frame
 *   pairedAnimation  CSS animation whose start time drives the glide's start
 *   shiftNode     with pairedAnimation: the node that holds the pages. The
 *                 glide then rides the paired animation instead (see below)
 *   fromExact     where the page really shows now, when a scroll write just
 *                 rounded it (a side room change): the glide starts there
 *   to            target scrollTop (scrollLeft with axis 'left')
 *   screen        view height (defaults to el.clientHeight; width across)
 *   axis          'top' (default) or 'left': which scroll position it moves
 *   reducedMotion force the instant path (defaults to the system setting)
 *   shouldStop()  checked every frame: true stops the glide (a zoom started)
 *   onEnd(reason) 'done' | 'instant' | 'wheel' | 'pointer' | 'touch' |
 *                 'external' | 'zoom' | 'cancel' | 'retarget-instant' |
 *                 'key' | 'press' on a control (riding a panel only)
 *   raf / caf / now  injectable clock (tests)
 */
export function startPageGlide({
  el,
  to,
  screen,
  axis = 'top',
  reducedMotion,
  shouldStop = null,
  onEnd = null,
  durationMs = PAGE_GLIDE_MS,
  raf = (fn) => window.requestAnimationFrame(fn),
  caf = (id) => window.cancelAnimationFrame(id),
  now = () => performance.now(),
  fromFirstFrame = false,
  pairedAnimation = null,
  shiftNode = null,
  fromExact = null,
} = {}) {
  if (!el) return null;
  const across = axis === 'left';
  const pos = across ? 'scrollLeft' : 'scrollTop';
  const view = across ? el.clientWidth : el.clientHeight;
  const maxTop = Math.max(0, finite(across ? el.scrollWidth : el.scrollHeight) - finite(view));
  const clampTop = (v) => Math.min(maxTop, Math.max(0, finite(v)));
  const target = clampTop(to);
  const reduce = reducedMotion ?? prefersReducedMotion();
  const plan = reduce ? null : planPageGlide({ from: el[pos], to: target, screen: screen ?? view });
  if (!plan) {
    el[pos] = target;
    onEnd?.('instant');
    return null;
  }
  if (!plan.jumped && pairedAnimation && typeof shiftNode?.animate === 'function') {
    return startPairedShift({
      el, pos, across, target, fromExact, pairedAnimation, shiftNode,
      shouldStop, onEnd, raf, caf,
      restart: (start, next) => startPageGlide({
        el, to: next, screen, axis, reducedMotion: reduce, shouldStop, onEnd, durationMs, raf, caf, now,
      }),
    });
  }
  if (plan.jumped) el[pos] = clampTop(plan.start);
  let glide = createPageGlide({ start: el[pos], to: target, now: now(), durationMs });
  let lastWritten = el[pos];
  let frame = 0;
  let running = true;
  let waitFirstFrame = fromFirstFrame;

  const listeners = [];
  const listen = (type, reason, options) => {
    const handler = () => stop(reason);
    el.addEventListener(type, handler, options);
    listeners.push([type, handler, options]);
  };
  const detach = () => {
    listeners.forEach(([type, handler, options]) => el.removeEventListener(type, handler, options));
    listeners.length = 0;
  };
  // A wheel mid-ride (Codex recheck3 on #2007: a -1 px wheel 100 ms into the
  // Pages close snapped the page 36 px). A wheel along the other axis does
  // not touch this move at all, and the shift keeps riding the panel. One
  // along it puts the shift into the scroll position only where the scroll
  // can take all of it; at an end of the scroll range it keeps riding.
  const onWheel = (event) => {
    if (!running) return;
    const dx = Math.abs(finite(event?.deltaX));
    const dy = Math.abs(finite(event?.deltaY));
    const sideways = event?.shiftKey ? dy > 0 || dx > 0 : dx > dy;
    if (across ? !sideways : sideways) return;
    const left = readShift(shiftNode, across);
    if (Math.abs(left) > 0.01) {
      const before = finite(el[pos]);
      el[pos] = before - left;
      if (Math.abs((before - finite(el[pos])) - left) > 0.5) {
        el[pos] = before;
        return;
      }
      el[pos] = before;
    }
    stop('wheel');
  };
  function stop(reason) {
    if (!running) return;
    running = false;
    if (frame) caf(frame);
    frame = 0;
    detach();
    onEnd?.(reason);
  }
  const tick = (frameTime) => {
    frame = 0;
    if (!running) return;
    if (Math.abs(el[pos] - lastWritten) > EXTERNAL_SCROLL_EPSILON_PX) { stop('external'); return; }
    if (shouldStop?.()) { stop('zoom'); return; }
    const time = fromFirstFrame && Number.isFinite(frameTime) ? frameTime : now();
    if (waitFirstFrame) {
      if (pairedAnimation?.pending && pairedAnimation.startTime == null) {
        frame = raf(tick);
        return;
      }
      waitFirstFrame = false;
      glide.t0 = pairedAnimation?.startTime ?? time;
    }
    const { top, done } = stepPageGlide(glide, time);
    el[pos] = top;
    lastWritten = el[pos];
    if (done) { stop('done'); return; }
    frame = raf(tick);
  };
  // The person takes over: wheel / trackpad, a press, a touch.
  listen('wheel', 'wheel', { capture: true, passive: true });
  listen('pointerdown', 'pointer', { capture: true, passive: true });
  listen('touchstart', 'touch', { capture: true, passive: true });
  frame = raf(tick);

  return {
    get target() { return glide.to; },
    isRunning: () => running,
    cancel: (reason = 'cancel') => stop(reason),
    // A second press while gliding: carry on from where the page is shown now
    // toward the new target, on a fresh 250 ms ease-out (a long way off is
    // still jump-then-glide).
    retarget: (nextTo) => {
      if (!running) return false;
      const nextTarget = clampTop(nextTo);
      if (Math.abs(nextTarget - glide.to) < 0.5) return true;
      const next = planPageGlide({ from: el[pos], to: nextTarget, screen: screen ?? view });
      if (!next) { el[pos] = nextTarget; stop('retarget-instant'); return true; }
      if (next.jumped) el[pos] = clampTop(next.start);
      lastWritten = el[pos];
      glide = createPageGlide({ start: el[pos], to: nextTarget, now: now(), durationMs });
      return true;
    },
  };
}

/**
 * The paired animation's own timing: duration, delay and the keyframe curve.
 * A CSS animation keeps its timing function on its keyframes, not on the
 * effect (whose easing reads 'linear'), so the keyframes are read first.
 */
export function pairedTiming(animation) {
  const effect = animation?.effect;
  let timing = {};
  try { timing = effect?.getTiming?.() || {}; } catch { timing = {}; }
  let frames = [];
  try { frames = effect?.getKeyframes?.() || []; } catch { frames = []; }
  const keyed = frames.find((frame) => frame?.easing && frame.easing !== 'linear')?.easing;
  const own = timing.easing && timing.easing !== 'linear' ? timing.easing : null;
  const duration = Number(timing.duration);
  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : PAGE_GLIDE_MS,
    delay: finite(timing.delay),
    keyEasing: keyed || 'linear',
    easing: own || 'linear',
  };
}

/** A re-fit's ride home: the page's old size and place, then its own. */
export function refitKeyframes({ z0 = 1, tx0 = 0, ty0 = 0, easing = 'linear' } = {}) {
  return [
    { scale: `${Math.max(1e-4, z0 || 1)}`, translate: `${tx0 || 0}px ${ty0 || 0}px`, easing },
    { scale: '1', translate: '0px 0px' },
  ];
}

const NAMED_EASINGS = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

/** A CSS easing (a keyword or cubic-bezier()) as a function of 0..1. */
export function cssEasing(text) {
  const value = String(text || 'linear').trim();
  const named = NAMED_EASINGS[value];
  const m = value.match(/^cubic-bezier\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)$/);
  const points = named || (m ? m.slice(1, 5).map(Number) : null);
  if (!points || points.some((n) => !Number.isFinite(n)) || value === 'linear') return (x) => Math.min(1, Math.max(0, x));
  return cubicBezier(...points);
}

/**
 * How much of a move is still to go at frame time `now` when it rides a
 * panel's slide: 1 before the slide's clock starts, 0 at its end, on the
 * slide's own curve and length. `start` is when the move began, the slide's
 * own start time unless the page was held up (a stalled frame). null when the
 * slide is gone (cancelled, replaced).
 */
export function pairedLeft(animation, now, start = animation?.startTime) {
  if (!animation) return null;
  if (animation.startTime == null) {
    // Paused: it waits for its first frame in Safari (safariFirstFrames.js).
    return animation.pending || animation.playState === 'paused' ? { left: 1, done: false } : null;
  }
  if (animation.playState === 'idle') return null;
  const { duration, delay, keyEasing, easing } = pairedTiming(animation);
  const p = Math.min(1, Math.max(0, (finite(now) - finite(start, animation.startTime) - delay) / duration));
  if (p >= 1) return { left: 0, done: true };
  const curve = keyEasing !== 'linear' ? keyEasing : easing;
  return { left: 1 - cssEasing(curve)(p), done: false };
}

/** The node's current `translate` along one axis, in px (0 when none). */
export function readShift(node, across) {
  let value = '';
  try { value = String(getComputedStyle(node).translate || ''); } catch { value = ''; }
  if (!value || value === 'none') return 0;
  const parts = value.trim().split(/\s+/);
  const n = parseFloat(across ? parts[0] : (parts[1] ?? '0'));
  return Number.isFinite(n) ? n : 0;
}

/*
 * A glide that rides a side panel's slide (Codex on #2007, Dec 8: the page
 * moved 1 px on the panel's first moving frame and only crossed the next
 * frame; every page x was a whole pixel while the panel's was fractional).
 * A scroll position written from requestAnimationFrame rounds to a whole
 * pixel and is painted by the main thread, while the panel's CSS slide runs on
 * the compositor with its own start time and curve, so the two could not stay
 * in step. Here the scroll position lands on the target at once, and the
 * pages are drawn back where they were with a `translate` on `shiftNode`
 * that a Web Animation returns to 0 with the panel's own duration, curve and
 * start time. Both animations then start in the same frame and are at the
 * same progress on every frame, with no rounding. `translate` stacks with the
 * node's own `transform` (the live zoom), so neither overwrites the other.
 *
 * Stopping keeps the page where it is shown: the leftover shift goes back
 * into the scroll position in the same task, then the animation is dropped.
 */
function startPairedShift({
  el, pos, across, target, fromExact, pairedAnimation, shiftNode,
  shouldStop, onEnd, raf, caf, restart,
}) {
  const live = finite(el[pos]);
  const shown = Number.isFinite(Number(fromExact)) && Math.abs(Number(fromExact) - live) <= EXTERNAL_SCROLL_EPSILON_PX
    ? Number(fromExact)
    : live;
  el[pos] = target;
  const landed = finite(el[pos]);
  const offset = landed - shown;
  if (Math.abs(offset) < 0.01) {
    onEnd?.('instant');
    return null;
  }
  const { duration, delay, keyEasing, easing } = pairedTiming(pairedAnimation);
  const at = (px) => (across ? `${px}px 0px` : `0px ${px}px`);
  const shift = shiftNode.animate(
    [{ translate: at(offset), easing: keyEasing }, { translate: at(0) }],
    { duration, delay, easing, fill: 'backwards' },
  );
  const sameStart = () => {
    const start = pairedAnimation?.startTime;
    if (running && start != null && shift.startTime !== start) shift.startTime = start;
  };
  let running = true;
  let frame = 0;
  let resting = landed;
  // The panel already running: take its start time now. Pending: both start
  // in the same frame; the ready promise re-checks it (a cancelled slide
  // rejects it, and the page then finishes on its own clock).
  sameStart();
  pairedAnimation?.ready?.then?.(sameStart, () => {});

  const listeners = [];
  const listen = (type, reason, options, target = el) => {
    if (typeof target?.addEventListener !== 'function') return;
    const handler = (event) => stop(typeof reason === 'function' ? reason(event) : reason);
    target.addEventListener(type, handler, options);
    listeners.push([target, type, handler, options]);
  };
  const detach = () => {
    listeners.forEach(([target, type, handler, options]) => target.removeEventListener(type, handler, options));
    listeners.length = 0;
  };
  // Put the shift still shown into the scroll position, then drop it.
  const settle = () => {
    const left = readShift(shiftNode, across);
    if (Math.abs(left) > 0.01) el[pos] = finite(el[pos]) - left;
    shift.onfinish = null;
    try { shift.cancel(); } catch { /* already gone */ }
    return el[pos];
  };
  // A wheel mid-ride (Codex recheck3 on #2007: a -1 px wheel 100 ms into the
  // Pages close snapped the page 36 px). A wheel along the other axis does
  // not touch this move at all, and the shift keeps riding the panel. One
  // along it puts the shift into the scroll position only where the scroll
  // can take all of it; at an end of the scroll range it keeps riding.
  const onWheel = (event) => {
    if (!running) return;
    const dx = Math.abs(finite(event?.deltaX));
    const dy = Math.abs(finite(event?.deltaY));
    const sideways = event?.shiftKey ? dy > 0 || dx > 0 : dx > dy;
    if (across ? !sideways : sideways) return;
    const left = readShift(shiftNode, across);
    if (Math.abs(left) > 0.01) {
      const before = finite(el[pos]);
      el[pos] = before - left;
      if (Math.abs((before - finite(el[pos])) - left) > 0.5) {
        el[pos] = before;
        return;
      }
      el[pos] = before;
    }
    stop('wheel');
  };
  function stop(reason) {
    if (!running) return;
    running = false;
    if (frame) caf(frame);
    frame = 0;
    detach();
    if (reason === 'done') {
      shift.onfinish = null;
      try { shift.cancel(); } catch { /* already gone */ }
    } else {
      settle();
    }
    onEnd?.(reason);
  }
  shift.onfinish = () => stop('done');
  const tick = () => {
    frame = 0;
    if (!running) return;
    if (Math.abs(finite(el[pos]) - resting) > EXTERNAL_SCROLL_EPSILON_PX) { stop('external'); return; }
    if (shouldStop?.()) { stop('zoom'); return; }
    frame = raf(tick);
  };
  if (typeof el.addEventListener === 'function') {
    const wheelOptions = { capture: true, passive: true };
    el.addEventListener('wheel', onWheel, wheelOptions);
    listeners.push([el, 'wheel', onWheel, wheelOptions]);
  }
  listen('pointerdown', 'pointer', { capture: true, passive: true });
  listen('touchstart', 'touch', { capture: true, passive: true });
  // While it rides, the scroll position already reads the target. A press or
  // a key anywhere (a zoom button, Ctrl +) settles it first, so whatever it
  // starts reads the page where it is shown.
  // 'press': on a control, not on the page, so nobody has taken hold of it.
  listen('pointerdown', (event) => (el.contains?.(event?.target) === false ? 'press' : 'pointer'), true, el.ownerDocument);
  listen('keydown', 'key', true, el.ownerDocument);
  frame = raf(tick);

  let handoff = null;
  return {
    get target() { return handoff ? handoff.target : target; },
    isRunning: () => (handoff ? handoff.isRunning() : running),
    cancel: (reason = 'cancel') => (handoff ? handoff.cancel(reason) : stop(reason)),
    // A new target while riding the panel: carry on from where the page is
    // shown, as an ordinary glide.
    retarget: (nextTo) => {
      if (handoff) return handoff.retarget(nextTo);
      if (!running) return false;
      running = false;
      if (frame) caf(frame);
      frame = 0;
      detach();
      const from = settle();
      resting = from;
      handoff = restart(from, nextTo);
      return true;
    },
  };
}
