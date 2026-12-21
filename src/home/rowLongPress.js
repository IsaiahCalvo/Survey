/**
 * rowLongPress.js — press and hold a phone list row to open its menu, as
 * Drawboard's Dashboard does (KAL-963, Drawboard phone audit 2026-12-21: a
 * held document card opens Open / Share / Rename / Duplicate / Delete).
 *
 * The numbers are the page's own long press (utils/touchLongPress.js): held
 * still for 380 ms by a finger or a pen. A mouse never arms it: it has the
 * right button. The slop is the swipe's intent slop less one, so a row that
 * starts to slide (SwipeActionsRow takes it at 8 px sideways) never also
 * opens its menu.
 *
 * Once the hold fires, the rest of that press is swallowed (moves, the lift
 * and its click): the row does not open the document under the menu, the
 * swipe never starts, and the menu's outside-press guard does not read the
 * trailing click as a press outside it and shut the menu at once.
 */
import { useRef } from 'react';
import { createLongPressTracker, LONG_PRESS_MS, LONG_PRESS_MOVE_CANCEL_PX } from '../utils/touchLongPress.js';
import { SWIPE_INTENT_SLOP } from '../utils/swipeActions.js';
import { swallowRestOfPress } from '../components/dismissRules.js';

export const ROW_HOLD_SLOP_PX = Math.min(LONG_PRESS_MOVE_CANCEL_PX, SWIPE_INTENT_SLOP - 1);

const isFingerOrPen = (event) => event?.pointerType === 'touch' || event?.pointerType === 'pen';

const buzz = () => {
  try { globalThis.navigator?.vibrate?.(10); } catch { /* no haptics */ }
};

/**
 * One row press at a time. `onHold({ x, y, input, row, element })` runs when
 * a press is held. Timers, the swallow and the buzz are injected for tests.
 */
export function createRowHold({
  onHold,
  delayMs = LONG_PRESS_MS,
  slopPx = ROW_HOLD_SLOP_PX,
  setTimer,
  clearTimer,
  swallow = swallowRestOfPress,
  vibrate = buzz,
} = {}) {
  let current = null;
  const tracker = createLongPressTracker({
    delayMs,
    slopPx,
    ...(setTimer ? { setTimer } : {}),
    ...(clearTimer ? { clearTimer } : {}),
    onFire: (press) => {
      const held = current;
      current = null;
      if (!held) return;
      swallow({ type: 'pointerdown', pointerId: held.pointerId });
      vibrate();
      onHold?.({ ...press, row: held.row, element: held.element });
    },
  });
  const down = (event, row) => {
    // A second finger is a pinch or a scroll, never a hold.
    if (current || !isFingerOrPen(event) || event.isPrimary === false) {
      tracker.cancel();
      current = null;
      return;
    }
    current = { row, element: event.currentTarget || null, pointerId: event.pointerId };
    tracker.start(event.clientX, event.clientY, event.pointerType);
  };
  const move = (event) => {
    if (!current || (event.pointerId != null && event.pointerId !== current.pointerId)) return;
    tracker.move(event.clientX, event.clientY);
    if (!tracker.isArmed()) current = null;
  };
  const end = () => {
    tracker.cancel();
    current = null;
  };
  // A touch screen's own long press (Android) sends contextmenu: the hold
  // above is the menu, so the browser's never shows.
  const contextMenu = (event) => {
    if (isFingerOrPen(event) || event?.sourceCapabilities?.firesTouchEvents) event.preventDefault?.();
  };
  return { down, move, end, contextMenu, isArmed: () => tracker.isArmed() };
}

/**
 * React glue: `const hold = useRowHold(onHold)` then spread
 * `hold.props(row, enabled)` on the row. `onHold` may change every render.
 */
export function useRowHold(onHold) {
  const onHoldRef = useRef(onHold);
  onHoldRef.current = onHold;
  const ref = useRef(null);
  if (!ref.current) ref.current = createRowHold({ onHold: (press) => onHoldRef.current?.(press) });
  const hold = ref.current;
  return {
    props: (row, enabled = true) => (enabled ? {
      onPointerDown: (event) => hold.down(event, row),
      onPointerMove: hold.move,
      onPointerUp: hold.end,
      onPointerCancel: hold.end,
      onContextMenu: hold.contextMenu,
    } : {}),
    cancel: hold.end,
  };
}
