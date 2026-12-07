// Is the PDF viewer moving (scrolling, zooming, panning)? Work that can wait
// (laying out a page's text, reading text ahead for search) waits while it
// is: on a big drawing set it took the CPU and the pdf.js worker from the
// pages scrolling into view, which stayed white for seconds (2026-11-09).

const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now()
  : Date.now());

// Longest a slice waits for the viewer to be still: past a long scroll, but a
// flag that never clears must not stop the text for good.
export const TEXT_LAYER_STILL_WAIT_MS = 10_000;
// The viewer counts as moving until this long after its last scroll or wheel.
export const TEXT_LAYER_QUIET_MS = 250;

const motionByScroller = new WeakMap();
function motionOf(scroller) {
  let motion = motionByScroller.get(scroller);
  if (!motion) {
    motion = { at: -Infinity };
    // Never earlier than a hold already set (holdViewersForLayoutMotion):
    // the glide's own scroll must not cut the hold short.
    const mark = () => { motion.at = Math.max(motion.at, now()); };
    scroller.addEventListener('scroll', mark, { passive: true });
    scroller.addEventListener('wheel', mark, { passive: true });
    motionByScroller.set(scroller, motion);
  }
  return motion;
}

/**
 * Resolves once `scroller` has been still for TEXT_LAYER_QUIET_MS (no scroll
 * or wheel, and no data-pdfjs-moving: the viewer sets it while it scrolls,
 * zooms or pans), or after `maxMs`. Null when it is still already.
 */
export function whenViewerStill(scroller, { quietMs = TEXT_LAYER_QUIET_MS, maxMs = TEXT_LAYER_STILL_WAIT_MS } = {}) {
  if (!scroller || typeof scroller.addEventListener !== 'function') return null;
  const motion = motionOf(scroller);
  const moving = () => scroller.dataset?.pdfjsMoving === 'true' || now() - motion.at < quietMs;
  if (!moving()) return null;
  const started = now();
  return new Promise((resolve) => {
    const check = () => {
      if (!moving() || now() - started >= maxMs) resolve();
      else setTimeout(check, Math.max(16, Math.min(quietMs, quietMs - (now() - motion.at))));
    };
    setTimeout(check, Math.max(16, quietMs - (now() - motion.at)));
  });
}

/**
 * Waits until every viewer on the page is still (null when they are). `maxMs`
 * bounds the whole wait, across the re-checks, so a viewer that keeps moving
 * can't hold the caller for good.
 */
export function whenViewersStill(options = {}) {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
  const deadline = options.deadline ?? now() + (options.maxMs ?? TEXT_LAYER_STILL_WAIT_MS);
  const left = deadline - now();
  if (left <= 0) return null;
  const scrollers = [...document.querySelectorAll('[data-touch-pdf-surface]')];
  const waits = scrollers.map((scroller) => whenViewerStill(scroller, { ...options, maxMs: left })).filter(Boolean);
  if (!waits.length) return null;
  // Check again once these settle: one may have started moving meanwhile.
  return Promise.all(waits).then(() => whenViewersStill({ ...options, deadline }));
}

// A side panel opening or closing moves the page for a moment (the panel's
// slide and the page's glide to its new fit, ~450 ms). For that moment every
// viewer counts as moving, so text layers and thumbnails wait instead of
// taking the frames the glide needs, and its scroll bars stay hidden: the
// page moved, nobody scrolled it (owner 2026-12-02: "the scroll bars
// shouldn't show").
export const LAYOUT_MOTION_HOLD_MS = 450;
let layoutQuietUntil = -Infinity;

// Fired on document when a hold starts, so scroll bars already showing fade
// out for the motion too (ViewportScrollbars in PdfjsViewerContainer).
export const LAYOUT_MOTION_EVENT = 'survey:layout-motion';

export function holdViewersForLayoutMotion(ms = LAYOUT_MOTION_HOLD_MS) {
  const until = now() + ms;
  layoutQuietUntil = Math.max(layoutQuietUntil, until);
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  if (typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent(LAYOUT_MOTION_EVENT));
  }
  for (const scroller of document.querySelectorAll('[data-touch-pdf-surface]')) {
    const motion = motionOf(scroller);
    // Moving until `until`: still counts as moving for TEXT_LAYER_QUIET_MS
    // after `at`, so `at` is set that much before the end of the hold.
    motion.at = Math.max(motion.at, until - TEXT_LAYER_QUIET_MS);
  }
}

/** True while a panel's open/close motion is moving the page (see above). */
export function isLayoutMotionQuiet() {
  return now() < layoutQuietUntil;
}

// The chrome above the viewer folding away or back (the tool bar, KAL-863)
// moves the viewer's top edge in one commit: the scroller grows or shrinks at
// its top. The page must stay where it is on screen in that same frame (it
// dipped half the bar's height for a frame, then landed 18px off, Dec 3).
// Just before the change every viewer notes where its page sits; right after
// it, each takes its new height at once (not a frame later, from its
// ResizeObserver) and scrolls so the page is back on that spot. Call it from
// outside a React render or effect: the viewers flush a render.
export const VIEWER_EDGE_HOLD_EVENT = 'survey:viewer-edge-hold';
export const VIEWER_EDGE_SETTLE_EVENT = 'survey:viewer-edge-settle';

export function holdPagesThroughEdgeChange(change) {
  const doc = typeof document !== 'undefined' ? document : null;
  const send = (type) => {
    try {
      if (doc && typeof doc.dispatchEvent === 'function' && typeof CustomEvent === 'function') doc.dispatchEvent(new CustomEvent(type));
    } catch { /* a viewer's handler must not stop the change */ }
  };
  send(VIEWER_EDGE_HOLD_EVENT);
  try {
    change();
  } finally {
    send(VIEWER_EDGE_SETTLE_EVENT);
  }
}

/**
 * Pure: the scroll offset that puts the page back where it was. `anchor` is
 * the screen y of the content's origin before the change (scroller top +
 * padTop - scrollTop); `scrollerTop` and `padTop` are the new ones.
 */
export function resolveEdgeHoldScrollTop({ anchor, scrollerTop, padTop, maxScrollTop }) {
  return resolveEdgeHold({ anchor, scrollerTop, padTop, maxScrollTop }).scrollTop;
}

/**
 * Pure: as resolveEdgeHoldScrollTop, plus `leftover`, the px the page still
 * sits off its old spot when scrolling can't take it all: at the top of a
 * file (scrollTop 0, where every file opens) hiding the tool bar wants a
 * negative scroll. The viewer draws the page `leftover` px lower and glides
 * it home with the bar, in one panel motion (Dec 7 tester report on 2281:
 * it jumped 36px in the first frame).
 */
export function resolveEdgeHold({ anchor, scrollerTop, padTop, maxScrollTop }) {
  const want = Number(scrollerTop) + Number(padTop) - Number(anchor);
  if (!Number.isFinite(want)) return { scrollTop: 0, leftover: 0 };
  const scrollTop = Math.min(Math.max(0, want), Math.max(0, Number(maxScrollTop) || 0));
  const leftover = scrollTop - want;
  return { scrollTop, leftover: Math.abs(leftover) < 0.5 ? 0 : leftover };
}
