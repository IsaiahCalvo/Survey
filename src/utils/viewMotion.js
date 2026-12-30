// src/utils/viewMotion.js
//
// Is the page being scrolled, zoomed or dragged right now? Work that can wait
// (storing a PDF's own marks after the first open) stays out of its way
// (KAL-1053). Listens on the window, so no viewer code has to tell it.

const QUIET_MS = 160;
// Never held for longer than this, however long the view keeps moving.
export const VIEW_MOTION_MAX_HOLD_MS = 4000;

let lastMoveAt = -Infinity;
let listening = false;

const moved = () => { lastMoveAt = performance.now(); };

function listen() {
  if (listening || typeof window === 'undefined' || !window.addEventListener) return;
  listening = true;
  for (const type of ['wheel', 'scroll', 'touchmove']) {
    window.addEventListener(type, moved, { capture: true, passive: true });
  }
}

/** Milliseconds until the view has been still for a moment; 0 when it is, or when `heldSince` is too long ago. */
export function viewMotionWait(heldSince = null) {
  listen();
  const now = performance.now();
  if (heldSince != null && now - heldSince >= VIEW_MOTION_MAX_HOLD_MS) return 0;
  return Math.max(0, lastMoveAt + QUIET_MS - now);
}
