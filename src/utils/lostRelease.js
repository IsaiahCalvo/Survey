// A screenshot shortcut, a system window or a switch to another program can
// take the mouse in the middle of a drag. The button is then let go where the
// browser never hears of it, and the next thing it hears is a mouse with no
// button down, wherever the mouse comes back. Each drag took that spot as its
// end, so a mark jumped there, or a panel went on following a mouse nobody
// pressed. The release is said here instead, at the last spot the button was
// known to be down, before any drag hears of the move (KAL-1053).
const MOUSE = 'mouse';

/** Once, at the start, ahead of every other listener. Returns the way out. */
export function endLostDrags(win = window) {
  let held = null;
  const spot = (event) => ({ clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY });
  const onDown = (event) => {
    if (event.pointerType !== MOUSE || !event.isTrusted) return;
    held = { id: event.pointerId, on: event.target, at: spot(event), button: event.button };
  };
  const onEnd = (event) => { if (event.pointerType === MOUSE && event.isTrusted) held = null; };
  const onMove = (event) => {
    if (!held || event.pointerType !== MOUSE || !event.isTrusted) return;
    if (event.buttons !== 0) { held.at = spot(event); held.on = event.target; return; }
    const { id, on, at, button } = held;
    held = null;
    event.stopImmediatePropagation();
    const end = {
      ...at, button, buttons: 0, bubbles: true, cancelable: true, composed: true, view: win,
      ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
    };
    const to = on?.isConnected ? on : win.document;
    to.dispatchEvent(new win.PointerEvent('pointerup', { ...end, pointerId: id, pointerType: MOUSE, isPrimary: true }));
    to.dispatchEvent(new win.MouseEvent('mouseup', end));
  };
  const listeners = [['pointerdown', onDown], ['pointerup', onEnd], ['pointercancel', onEnd], ['pointermove', onMove]];
  for (const [type, fn] of listeners) win.addEventListener(type, fn, true);
  return () => { for (const [type, fn] of listeners) win.removeEventListener(type, fn, true); };
}
