import { isWebKit } from './motion.js';

/*
 * Safari starts a motion's clock when the change is made, and the frame that
 * draws the change is the slowest one: a side panel that slides for 200 ms was
 * half way, or all the way, at the first frame a person saw (KAL-1053). Chrome
 * and Firefox start the clock with that frame. So after a press, Safari's first
 * frames are watched, and a frame that came late does not skip a motion ahead:
 * it goes on from where it was drawn. What runs together (a panel and the page
 * beside it) shares one start and is moved as one.
 */
const FRAME = 1000 / 60;
const LATE = 34;
const FRAMES = 5;

const made = new Set();
/** A motion made by script beside a panel's: it may run out before the first frame, and Safari then lists it no more. */
export const watchFirstFrames = (animation) => { if (isWebKit()) made.add(animation); return animation; };

export function installFirstFrames(win = window, on = isWebKit()) {
  const doc = win?.document;
  if (!on || typeof doc?.getAnimations !== 'function' || !doc.timeline) return () => {};
  let left = 0; let pressed = 0; let last = null; let known = new Set();
  const finite = (a) => { try { return Number.isFinite(a.effect?.getComputedTiming().endTime); } catch { return false; } };
  const step = () => {
    const now = doc.timeline.currentTime;
    const late = last == null ? 0 : now - last;
    last = now;
    const all = doc.getAnimations().filter(finite);
    // Safari no longer lists one that ran out inside the late frame.
    for (const a of new Set([...known, ...made, ...all])) {
      if (a.startTime == null || a.playState === 'idle' || a.playState === 'paused') continue;
      // Started by the press and not drawn yet: it starts here.
      if (!known.has(a)) { if (a.startTime >= pressed && now - a.startTime > FRAME) a.startTime = now; }
      else if (late > LATE) a.startTime += late - FRAME;
    }
    known = new Set([...known, ...all].filter((a) => a.playState === 'running'));
    made.clear();
    left -= 1;
    if (left > 0) win.requestAnimationFrame(step); else { last = null; known = new Set(); }
  };
  const watch = () => {
    if (left <= 0) { pressed = doc.timeline.currentTime; win.requestAnimationFrame(step); }
    left = FRAMES;
  };
  const events = ['click', 'pointerup', 'keydown'];
  events.forEach((name) => win.addEventListener(name, watch, true));
  return () => events.forEach((name) => win.removeEventListener(name, watch, true));
}
