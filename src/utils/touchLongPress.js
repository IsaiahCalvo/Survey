/**
 * touchLongPress.js — the long press that opens the page / mark menu by touch
 * (docs/GESTURE-CONTRACT.md rule L1; Drawboard touch audit 2026-10-13, T1/S2).
 *
 * A finger or pen held still for 380 ms on the page (Pan or Select tool)
 * opens the same menu a right-click opens. Until 2026-10-13 this only ran in
 * the phone layout; iPads and touch laptops now use the desktop layout, so it
 * runs on every touch screen (PdfjsViewerContainer's `touchSurface`).
 *
 * The rules, kept here so the viewer and the tests read the same numbers:
 *   - 380 ms still, 10 px slop. Drawboard's 666 ms with zero slop was
 *     measured as fragile (a fingertip always wobbles); ours stays.
 *   - Moving past the slop, a second finger, or lifting first cancels it, so
 *     a long press never fires while a pan, a pinch or a drag is under way.
 *   - Pencil only (utils/pencilMode.js, rule P2): a finger always navigates,
 *     so a finger's long press opens nothing; the pen's still does.
 *   - Pencil or Touch (the default): finger and pen alike.
 *   - A mouse never: it has the right button.
 *
 * The menu opened this way takes 44 px rows (`TOUCH_MENU_ROW_PX`): the
 * synthesized `contextmenu` event carries the input that made it
 * (`markLongPressEvent`), and the menu reads it back (`contextMenuInputOf`).
 * A touch screen's own long-press `contextmenu` (Chrome on Windows / Android
 * sends a PointerEvent with pointerType 'touch') gets the same rows off the
 * page, and is dropped on it (`dropsBrowserLongPress`).
 */
import { DRAW_MODES } from './pencilMode.js';

export const LONG_PRESS_MS = 380;
export const LONG_PRESS_MOVE_CANCEL_PX = 10;
/** Menu row height when the menu was opened by a finger or a pen. */
export const TOUCH_MENU_ROW_PX = 44;

/**
 * A picked mark's grabbers. A finger that lands on one is there to move, size
 * or turn the mark, however slowly it starts, so it never opens the page's or
 * the mark's menu.
 */
export const PRESS_HANDLE_SELECTOR = [
  '[data-resize-handle]', '[data-rotation-handle]', '[data-handle-hit-pad]',
  '[data-box-move-grip]', '[data-add-vertex]', '[data-curve-handle]',
  '[data-line-grabber]', '[data-handle]', '[data-callout-grabber]',
  '[data-counter-rotate-grabber]', '[data-caption-turn-grabber]',
  '[data-text-range-handle-hit-target]',
].join(', ');

/** A corner or side of a picked polygon or polyline has a menu of its own. */
const POINT_MENU_SELECTOR = '[data-poly-vertex-index], [data-poly-edge-hit]';
/** A finger that has gone this far is dragging, even a slow one. */
export const DRAG_WANDER_PX = 3;

/**
 * Should the page drop this `contextmenu`? Android sends one of its own for a
 * finger held near one spot. It comes later than ours and lets the finger
 * wander further, so it opened the page's menu in the middle of a slow drag.
 * On the page ours is the only long press; the browser's is kept only for a
 * corner or a side held still. A pen's is left alone: it can be the pen's own
 * button. `wanderPx`: how far this finger has gone since it landed.
 */
export function dropsBrowserLongPress(event, wanderPx = 0) {
  if (event?.isTrusted !== true || event.pointerType !== 'touch') return false;
  return !event.target?.closest?.(POINT_MENU_SELECTOR) || wanderPx > DRAG_WANDER_PX;
}

const INPUT_KEY = '__surveyLongPressInput';

/**
 * May this contact arm the long-press menu?
 * `input`: 'touch' (a finger), 'pen' (a stylus Touch or a pen pointer), or
 * 'mouse'. `drawMode`: the Pencil-only setting (DRAW_MODES).
 */
export function longPressMayArm(input, drawMode = DRAW_MODES.TOUCH) {
  if (input === 'pen') return true;
  if (input === 'touch') return drawMode !== DRAW_MODES.PEN;
  return false;
}

/** Tag a synthesized contextmenu event with the input that made it. */
export function markLongPressEvent(event, input) {
  if (event && (input === 'touch' || input === 'pen')) {
    try { event[INPUT_KEY] = input; } catch (_) { /* frozen event: rows stay default */ }
  }
  return event;
}

/** 'touch' | 'pen' | 'mouse' — what opened this contextmenu event. */
export function contextMenuInputOf(event) {
  if (!event) return 'mouse';
  const tagged = event[INPUT_KEY];
  if (tagged === 'touch' || tagged === 'pen') return tagged;
  if (event.pointerType === 'touch' || event.pointerType === 'pen') return event.pointerType;
  return 'mouse';
}

/** Should a menu opened by `input` use the 44 px touch rows? */
export const isTouchMenuInput = (input) => input === 'touch' || input === 'pen';

/** A hold that ends this late means the app was too busy to hear the finger. */
const LATE_MS = 50;
/** Long enough for a lift that waits its turn to be heard. */
const HEAR_LIFT_MS = 60;

/**
 * Calls `onHeld` once a finger has been down for `ms`; returns what stops it.
 * While the app is busy it hears nothing, so a quick tap looked like a hold
 * and opened a menu. When the time is up late, it lets a waiting lift or move
 * be heard first, and that stops it.
 */
export function startHold(onHeld, ms, win = globalThis) {
  const due = Date.now() + ms;
  let timer = win.setTimeout(() => {
    if (Date.now() - due > LATE_MS) timer = win.setTimeout(onHeld, HEAR_LIFT_MS);
    else onHeld();
  }, ms);
  return () => win.clearTimeout(timer);
}

/**
 * One press at a time: start / move / cancel, fire once after `delayMs` held
 * within `slopPx`. Timers are injected so the tests run without a clock.
 */
// Whether a pointer event moves or ends the armed press. A finger's touch
// events stop reaching the scroller when the element it landed on is
// re-rendered away mid-gesture (a selected mark redraws while it moves), so
// the finger's pointer stream must also move/lift the press, or the menu opens
// after the finger is already up.
export function pointerDrivesLongPress(event, penId) {
  if (event?.pointerType === 'touch') return true;
  return event?.pointerType === 'pen' && penId != null && event.pointerId === penId;
}

export function createLongPressTracker({
  onFire,
  delayMs = LONG_PRESS_MS,
  slopPx = LONG_PRESS_MOVE_CANCEL_PX,
  setTimer = startHold,
  clearTimer = (stop) => stop(),
} = {}) {
  let timer = null;
  let press = null;
  const cancel = () => {
    if (timer != null) clearTimer(timer);
    timer = null;
    press = null;
  };
  const start = (x, y, input) => {
    cancel();
    press = { x, y, input };
    timer = setTimer(() => {
      const fired = press;
      timer = null;
      press = null;
      if (fired) onFire?.(fired);
    }, delayMs);
  };
  const move = (x, y) => {
    if (!press) return;
    if (Math.abs(x - press.x) > slopPx || Math.abs(y - press.y) > slopPx) cancel();
  };
  return { start, move, cancel, isArmed: () => press != null };
}
