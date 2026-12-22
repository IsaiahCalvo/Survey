/**
 * sheetMotionMath.js — the phone sheet's numbers and rules, with no imports
 * (KAL-966: one code base). useMobileSheetMotion.js runs them in Survey;
 * Walkthru keeps a byte-for-byte copy (apps/web/src/vendor/survey-viewer,
 * synced nightly), so a sheet in either app opens, follows a finger, settles
 * and closes the same way. The owner rulings behind each number are in
 * useMobileSheetMotion.js, beside the code that runs them.
 *
 * Pure math, no DOM and no React: keep it that way, or the copy can't sync.
 */

// demo SurveySetupSheet.tsx:51-96 — drag-dismiss thresholds
export const SHEET_DISMISS_DY = 82; // px of downward travel
export const SHEET_DISMISS_VY = 0.65; // px/ms flick velocity
// Entrance: one slide from fully offscreen on the iOS sheet ease.
// OWNER 2026-12-21 (KAL-969, picked on a card): match Drawboard's phone
// sheets, filmed settling in 450-500ms on the iOS spring.
export const SHEET_OPEN_MS = 450;
export const SHEET_OPEN_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
// Exit: quicker than the entrance, on the same curve (owner 2026-10-01).
export const SHEET_CLOSE_MS = 220;
export const SHEET_CLOSE_EASING = SHEET_OPEN_EASING;

// The two heights (owner 2026-10-01): Standard and Full.
export const SHEET_DETENT_STANDARD = 0;
export const SHEET_DETENT_FULL = 1;
// How far ahead (ms of the finger's speed) a release looks to pick the nearest
// height - a gentle throw carries past the half-way mark, a drag that stops
// does not.
export const SHEET_PROJECT_MS = 180;
// Upward travel that alone (a slow pull) is still "nearest Standard". Kept for
// the guard tests' vocabulary; the nearest-height rule decides.
export const SHEET_EXPAND_DY = 48;

// SETTLE: a critically damped spring from where the finger left the sheet,
// starting at the finger's own speed. SHEET_SPRING_OMEGA (rad/s) puts a 270px
// Standard <-> Full move at ~300ms; shorter moves finish sooner.
export const SHEET_SPRING_OMEGA = 27;
export const SHEET_SPRING_MIN_MS = 140;
export const SHEET_SPRING_MAX_MS = 420;
// The old CSS spring-back, still what a plain glide falls back to under the
// resize clock (SHEET_RESIZE_*).
export const SHEET_SPRING_MS = 260;
export const SHEET_SPRING_EASING = 'cubic-bezier(0.22, 1.15, 0.36, 1)';

// HEIGHT GLIDE: a sheet whose resting box changes glides there.
export const SHEET_RESIZE_MS = 260;
export const SHEET_RESIZE_EASING = SHEET_OPEN_EASING;

// PANEL TO PANEL: the content fades through to the new panel.
export const SHEET_SWAP_MS = 200;

// SWIPE DOWN ANYWHERE: nothing engages until the finger travels this far.
export const SHEET_SLOP_PX = 8;
// Starts at slope 3, so a close of `ms = 3 * distance / velocity` leaves the
// finger at exactly the velocity it was released with. KAL-969 (Drawboard
// filmed 2026-12-21): a swipe close is gone ~170ms after the finger lifts, so
// the slide is held to 140-200ms; a slow release leaves a little faster than
// the finger, as an iOS sheet does.
export const SHEET_FLING_EASING = 'cubic-bezier(0.2, 0.6, 0.35, 1)';
export const SHEET_FLING_MIN_MS = 140;
export const SHEET_FLING_MAX_MS = 200;
// A finger that stopped before lifting has no velocity to carry.
export const SHEET_VELOCITY_STALE_MS = 90;

/*
 * The reveal rule as numbers (screen px, + is down). `viewTop` / `viewBottom`
 * bound the part of the list you can see now; `anchorTop` is the tapped row's
 * top, `blockBottom` the opened block's bottom once laid out; `scrollRoom` is
 * how much further the list can scroll; `fullGain` how much taller the visible
 * part gets at Full (0 when the sheet cannot grow). Returns { grow, scrollBy }.
 */
export function planSheetReveal({ viewTop, viewBottom, anchorTop, blockBottom, scrollRoom = 0, fullGain = 0 }) {
  const hidden = blockBottom - viewBottom;
  if (!(hidden > 1)) return { grow: false, scrollBy: 0 };
  // Scrolling further than this would push the tapped row off the top.
  const keepAnchor = Math.max(0, anchorTop - viewTop);
  const room = Math.max(0, scrollRoom);
  if (hidden <= Math.min(keepAnchor, room) + 1) return { grow: false, scrollBy: Math.ceil(hidden) };
  if (fullGain > 1) {
    const stillHidden = hidden - fullGain;
    // At Full the list shows fullGain more px, so it has that much less room.
    const scrollBy = stillHidden > 1 ? Math.min(stillHidden, keepAnchor, Math.max(0, room - fullGain)) : 0;
    return { grow: true, scrollBy: Math.max(0, Math.ceil(scrollBy)) };
  }
  return { grow: false, scrollBy: Math.ceil(Math.min(hidden, keepAnchor, room)) };
}

/*
 * A critically damped spring from `from` to `to`, starting at `velocity`
 * (px/ms, same sign as the motion), sampled into Web Animations keyframes for
 * `translate` (and as plain { y, offset } points). No frame goes below `min`:
 * a held-tall sheet may never rise past Full, or its foot would lift off the
 * dock.
 */
export function springKeyframes(from, to, velocity = 0, { omega = SHEET_SPRING_OMEGA, min = -Infinity } = {}) {
  const w = omega / 1000; // per ms
  const x0 = from - to;
  const v0 = Number.isFinite(velocity) ? velocity : 0;
  const at = (t) => (x0 + (v0 + w * x0) * t) * Math.exp(-w * t);
  const speed = (t) => (v0 - w * (v0 + w * x0) * t) * Math.exp(-w * t);
  const step = 1000 / 60;
  let end = SHEET_SPRING_MIN_MS;
  for (let t = step; t <= SHEET_SPRING_MAX_MS; t += step) {
    end = t;
    if (Math.abs(at(t)) < 0.5 && Math.abs(speed(t)) < 0.05 && t >= SHEET_SPRING_MIN_MS) break;
  }
  const count = Math.max(2, Math.round(end / step));
  const points = [];
  for (let i = 0; i <= count; i += 1) {
    const t = (end * i) / count;
    const y = i === count ? to : Math.max(min, to + at(t));
    points.push({ y: Math.round(y * 100) / 100, offset: i / count });
  }
  const frames = points.map(({ y, offset }) => ({ translate: `0 ${y}px`, offset }));
  return { frames, points, ms: Math.round(end) };
}

/*
 * Where a released drag goes. `drag` is the record of the drag: the start
 * height (`start`, a SHEET_DETENT_*), the resting tops of Standard and Full
 * (`topStandard`, `topFull`), and where the top edge is now (`top`). `vy` is
 * the finger's speed (px/ms, + is down); `expandable` says the sheet has two
 * heights. Returns 'close' or a SHEET_DETENT_*.
 */
export function chooseSheetRelease(drag, vy, expandable) {
  const restTop = drag.start === SHEET_DETENT_FULL ? drag.topFull : drag.topStandard;
  const travel = drag.top - restTop; // + is down
  // From Full a pull down (even a hard flick) only steps down to Standard;
  // the next one closes (owner 2026-10-01, every sheet like Spaces).
  const canClose = !expandable || drag.start === SHEET_DETENT_STANDARD;
  const pushedBack = vy < -0.25;
  if (canClose && travel > 0 && !pushedBack && (travel > SHEET_DISMISS_DY || vy > SHEET_DISMISS_VY)) return 'close';
  if (!expandable) return SHEET_DETENT_STANDARD;
  if (-vy > SHEET_DISMISS_VY) return SHEET_DETENT_FULL;
  if (vy > SHEET_DISMISS_VY) return SHEET_DETENT_STANDARD;
  // Nearest height to where the throw is heading.
  const projected = drag.top + Math.max(-3, Math.min(3, vy)) * SHEET_PROJECT_MS;
  return Math.abs(projected - drag.topFull) < Math.abs(projected - drag.topStandard)
    ? SHEET_DETENT_FULL
    : SHEET_DETENT_STANDARD;
}
