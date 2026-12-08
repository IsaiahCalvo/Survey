// src/components/collab/UndoToast.jsx
//
// Phase 35 Plan 04 — bottom-anchored undo toast. Sits BELOW any active
// sync-status banner per CONTEXT.md "must sit below any active sync-status
// banner".
//
// UX contract (locked per CONTEXT.md "Single-annotation delete (regular case,
// all roles)" + "After confirm: 6-second undo toast"):
//   - Renders nothing when toast is null.
//   - Single message line + single Undo button.
//   - Auto-dismiss timing lives in useUndoToast (5s single / 6s bulk) — this
//     component is purely presentational.
//   - role="alert" + aria-live="polite" so screen readers announce without
//     hijacking focus from the user's current cursor position.
//   - Clicking Undo invokes toast.onUndo() exactly once and then calls
//     onDismiss to clear the toast (matches Plan 35-01 test #3 — onUndo
//     fires exactly once and the toast clears).
//
// Motion (Drawboard shell audit, Chunk A, 2026-10-13): it slides up 8px and
// fades in on the shared toast token (150 ms) and, when the queue clears it
// (timer, Undo, or a dismiss), plays the shared exit (120 ms) before it leaves
// the page. During the exit it shows the last message, takes no clicks and is
// hidden from assistive tech; a new toast replaces it at once. Under reduced
// motion there is no exit, it goes at once. While it is up, <html> carries
// data-undo-toast-open so the app-toast stack (ToastHost) stands above it on
// desktop instead of overlapping it.
//
// Its place comes from CSS that follows the page (UndoToast.css: lifted 56px
// over an open phone sheet, 48px over the Survey panel's footer). When that
// place changes while it is up, it glides there instead of jumping (KAL-863,
// watchFixedPlace below).

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { exitMs, MOTION_MS, prefersReducedMotion } from '../../utils/motion.js';
import './UndoToast.css';

/*
 * KAL-863 (owner 2026-12-02: "nothing gets pushed or shoved abruptly"): the
 * toast's place used to jump 56px in one frame when a phone sheet opened or
 * closed under it. This watches its layout place while it is on screen and,
 * whenever it moves, draws it from where it was and eases it to the new place
 * with a transform (FLIP), over --motion-toast. The CSS keeps owning the place.
 *
 * It checks right after any class / aria-hidden change or node added in the
 * page (a MutationObserver runs before the next paint, so the moved place is
 * never painted first) and once a frame as a backstop. offsetTop ignores
 * transforms, so the glide never feeds back into the reading. A window resize
 * (or a phone turning) only takes the new place. Reduced motion: no glide.
 * `baseTransform` is the element's own resting transform, kept under the
 * glide's translateY.
 */
export const FIXED_PLACE_GLIDE_ID = 'fixed-place-glide';
const GLIDE_EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

export function watchFixedPlace(el, { baseTransform = '', win = typeof window !== 'undefined' ? window : undefined } = {}) {
  if (!el || !win) return () => {};
  const base = baseTransform ? `${baseTransform} ` : '';
  let lastTop = el.offsetTop;
  let resized = false;
  let frame = 0;

  const check = () => {
    const top = el.offsetTop;
    const moved = lastTop - top;
    lastTop = top;
    if (resized) { resized = false; return; }
    if (Math.abs(moved) < 0.5) return;
    if (prefersReducedMotion(win) || typeof el.animate !== 'function') return;
    // A glide still running hands over from where the element is drawn now.
    let shown = 0;
    (el.getAnimations?.() || []).forEach((anim) => {
      if (anim.id !== FIXED_PLACE_GLIDE_ID) return;
      try {
        const matrix = new win.DOMMatrixReadOnly(win.getComputedStyle(el).transform);
        shown = matrix.m42 || 0;
      } catch { shown = 0; }
      anim.cancel();
    });
    const from = moved + shown;
    if (Math.abs(from) < 0.5) return;
    const anim = el.animate(
      [{ transform: `${base}translateY(${from}px)` }, { transform: `${base}translateY(0px)` }],
      { duration: MOTION_MS.toast, easing: GLIDE_EASE_OUT },
    );
    anim.id = FIXED_PLACE_GLIDE_ID;
  };

  const tick = () => {
    check();
    frame = win.requestAnimationFrame(tick);
  };
  const onResize = () => { resized = true; };
  win.addEventListener('resize', onResize);
  let observer = null;
  if (typeof win.MutationObserver === 'function' && win.document?.body) {
    observer = new win.MutationObserver(check);
    observer.observe(win.document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'aria-hidden'],
    });
  }
  if (typeof win.requestAnimationFrame === 'function') frame = win.requestAnimationFrame(tick);

  return () => {
    if (frame && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(frame);
    win.removeEventListener('resize', onResize);
    observer?.disconnect();
  };
}


// More than one UndoToast can be mounted (viewer + Home); count the visible
// ones so the <html> flag clears only when the last one goes.
let openCount = 0;
function markOpen(delta) {
  if (typeof document === 'undefined') return;
  openCount = Math.max(0, openCount + delta);
  if (openCount > 0) document.documentElement.setAttribute('data-undo-toast-open', '');
  else document.documentElement.removeAttribute('data-undo-toast-open');
}

export function UndoToast({ toast, onDismiss, className = '' }) {
  // `shown` is what is on screen: the live toast, or the last one while it
  // plays its exit.
  const [shown, setShown] = useState(toast);
  const [leaving, setLeaving] = useState(false);
  const exitTimerRef = useRef(null);

  // Derived state: follow the queue in the same render (no extra frame where
  // the old toast is gone and the exit has not started).
  if (toast && (toast !== shown || leaving)) {
    setShown(toast);
    setLeaving(false);
  } else if (!toast && shown && !leaving) {
    if (exitMs('toast') > 0) setLeaving(true);
    else setShown(null);
  }

  useEffect(() => {
    if (!leaving) return undefined;
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      setShown(null);
      setLeaving(false);
    }, exitMs('toast'));
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    };
  }, [leaving]);

  const visible = Boolean(shown);
  useEffect(() => {
    if (!visible) return undefined;
    markOpen(1);
    return () => markOpen(-1);
  }, [visible]);

  const nodeRef = useRef(null);
  // translateX(-50%) is the toast's own centring (UndoToast.css).
  useLayoutEffect(() => {
    if (!visible) return undefined;
    return watchFixedPlace(nodeRef.current, { baseTransform: 'translateX(-50%)' });
  }, [visible]);

  if (!shown) return null;

  // UX: Undo button is the single action — 5/6s timer auto-dismisses on
  // its own; users do not need a separate "Dismiss" affordance per
  // CONTEXT.md (kept minimal).
  const handleUndoClick = () => {
    if (leaving || !toast) return;
    if (typeof toast.onUndo === 'function') {
      toast.onUndo();
    }
    if (typeof onDismiss === 'function') {
      onDismiss();
    }
  };

  // KAL-461 (owner 2026-09-30: "toasts must never be hidden"): portalled to
  // <body>. Rendered in place it sat inside the viewer's own layer (a z 5000
  // stacking context), so its z-index could never lift it over a phone bottom
  // sheet: a delete made in an open sheet showed its Undo behind the sheet.
  const node = (
    <div
      ref={nodeRef}
      // `className` lets a host style its own toast (the home's: hub.css
      // .undo-toast.hub-undo-toast) — a wrapper class cannot reach it in <body>.
      className={`undo-toast${className ? ` ${className}` : ''}${leaving ? ' undo-toast--leaving' : ''}`}
      role="alert"
      aria-live="polite"
      aria-hidden={leaving ? 'true' : undefined}
      data-state={leaving ? 'closing' : 'open'}
    >
      <span className="undo-toast__message">{shown.message}</span>
      <button
        type="button"
        className="undo-toast__action"
        onClick={handleUndoClick}
        disabled={leaving}
      >
        Undo
      </button>
    </div>
  );
  return typeof document !== 'undefined' && document.body ? createPortal(node, document.body) : node;
}
