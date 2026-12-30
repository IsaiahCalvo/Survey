/**
 * heldRowMenu.js: a finger held on a row opens the menu a right click opens.
 *
 * An iPad and an iPhone never send `contextmenu` for a held finger, and Android
 * sends it later than Survey's own holds. So the rows whose menu had no button
 * of its own (a mark in Annotations, a layer, a bookmark, a Space) had no menu
 * at all on an iPad: no Rename, no Delete. A file held in Home opened instead.
 *
 * A row asks for it with `data-held-menu`. Held still for 380 ms, the row gets
 * a `contextmenu` that says a finger made it, so its own handler decides, as it
 * does for a mouse. If the handler took it, the rest of the press does nothing:
 * the row under the menu is not opened too. If it did not (a name being typed,
 * the phone's own rows), the press goes on as a plain tap.
 *
 * tests/heldRowMenu.test.mjs fails a list row that has a right-click menu and
 * neither this mark, a button for the menu, nor a hold of its own.
 */
import { createLongPressTracker } from './touchLongPress.js';
import { textEntryFieldOf } from './listContextMenu.js';
import { HELD_ROW_EVENT } from './nativeContextMenuGuard.js';
import { swallowRestOfPress } from '../components/dismissRules.js';

export const HELD_MENU_ATTR = 'data-held-menu';
/** A grip is held to be dragged. */
const GRIP = '[data-drag-handle]';

const isFingerOrPen = (event) => event?.pointerType === 'touch' || event?.pointerType === 'pen';

/** The row this press may open the menu of, or null. */
export function heldMenuRowOf(target) {
  const row = target?.closest?.(`[${HELD_MENU_ATTR}]`) || null;
  if (!row || target.closest(GRIP)) return null;
  // A name being typed is held for the system's text tools. One that is not
  // is part of its row, as for a right click (listContextMenu.isTypingTarget).
  return textEntryFieldOf(target) && target.ownerDocument.activeElement === target ? null : row;
}

export function installHeldRowMenu(win = typeof window !== 'undefined' ? window : null, { swallow = swallowRestOfPress } = {}) {
  if (!win?.addEventListener || win.__heldRowMenuTeardown) return win?.__heldRowMenuTeardown || (() => {});
  let press = null;
  // The menu is up from this press: the browser's own long press comes later.
  let opened = false;

  const tracker = createLongPressTracker({
    setTimer: (fn, ms) => win.setTimeout(fn, ms),
    clearTimer: (id) => win.clearTimeout(id),
    slopPx: 7,
    onFire: ({ x, y }) => {
      const held = press;
      press = null;
      if (!held?.target.isConnected) return;
      const PointerEventType = win.PointerEvent || win.MouseEvent;
      const event = new PointerEventType('contextmenu', {
        bubbles: true, cancelable: true, view: win, clientX: x, clientY: y,
        pointerId: held.pointerId, pointerType: held.pointerType, isPrimary: true,
      });
      event[HELD_ROW_EVENT] = true;
      held.target.dispatchEvent(event);
      // The row's handler prevents the default when it opens its menu.
      if (!event.defaultPrevented) return;
      opened = true;
      swallow({ type: 'pointerdown', pointerId: held.pointerId });
    },
  });
  const drop = () => { tracker.cancel(); press = null; };

  const onDown = (event) => {
    drop();
    opened = false;
    if (!isFingerOrPen(event) || event.isPrimary === false) return;
    if (!heldMenuRowOf(event.target)) return;
    press = { target: event.target, pointerId: event.pointerId, pointerType: event.pointerType };
    tracker.start(event.clientX, event.clientY, event.pointerType);
  };
  const onMove = (event) => {
    if (press && event.pointerId === press.pointerId) tracker.move(event.clientX, event.clientY);
  };
  const onBrowserMenu = (event) => {
    if (!event.isTrusted) return;
    if (opened && isFingerOrPen(event)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    drop();
  };

  // The lift of that finger must not put the caret in a name under it.
  const onTouchEnd = (event) => { if (opened && event.cancelable) event.preventDefault(); };
  // An iPad lifts a file that is held and then dragged: the menu makes room.
  const onDragStart = () => {
    drop();
    if (!opened) return;
    opened = false;
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  };

  const listeners = [
    ['pointerdown', onDown], ['pointermove', onMove],
    ['pointerup', drop], ['pointercancel', drop], ['contextmenu', onBrowserMenu],
    ['dragstart', onDragStart],
  ];
  for (const [type, fn] of listeners) win.addEventListener(type, fn, true);
  win.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
  win.__heldRowMenuTeardown = () => {
    drop();
    for (const [type, fn] of listeners) win.removeEventListener(type, fn, true);
    win.removeEventListener('touchend', onTouchEnd, true);
    win.__heldRowMenuTeardown = null;
  };
  return win.__heldRowMenuTeardown;
}
