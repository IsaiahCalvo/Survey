// Focus that should not pop a tooltip chip. When a dialog or menu closes, its
// focus trap hands focus back to the control that opened it; that is not the
// person moving focus, so the control's chip must stay hidden (design review
// 2026-10-27: after Esc closed Keyboard shortcuts, the rail button's chip
// stayed up beside it). The focus event fires inside el.focus(), so the mark
// only lives for that call.
const quiet = new WeakSet();

export function focusQuietly(el) {
  if (!el?.focus) return;
  quiet.add(el);
  try {
    el.focus();
  } finally {
    quiet.delete(el);
  }
}

export const isQuietFocus = (el) => quiet.has(el);

// Return on a phone's keyboard saves a name and moves focus on to a button.
// The browser counts that as keyboard focus, so the button's tooltip came up
// and stayed, though touch never shows one. Only Tab, from a real keyboard on
// a tablet, is somebody asking for it.
let lastPointer = null;
let lastKey = null;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (event) => { lastKey = event.key; }, true);
  window.addEventListener('pointerdown', (event) => { lastPointer = event.pointerType; lastKey = null; }, true);
}

/** True when a finger is in use and focus did not move by the Tab key. */
export function isTouchFocus(pointer = lastPointer, key = lastKey) {
  return pointer === 'touch' && key !== 'Tab';
}
