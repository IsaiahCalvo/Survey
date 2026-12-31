// A dialog that gets taller or shorter while it is open (a message comes, a
// step changes) grows in one glide with its buttons, never in one snap that
// moves the button from under the pointer (KAL-1053). The card stands alone in
// a fixed cover, so its height is cheap to animate: nothing else is laid out.
import { useLayoutEffect } from 'react';
import { MOTION_MS, fromFirstFrame, prefersReducedMotion } from '../utils/motion.js';

const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

/** True when the change is the dialog's own, big enough to see (pure). */
export const dialogGrows = (was, now) => Boolean(was) && Math.abs(now.height - was.height) >= 4
  && now.width === was.width && now.windowHeight === was.windowHeight;

export function useDialogGrow(cardRef, open) {
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!open || !card || typeof ResizeObserver === 'undefined' || typeof card.animate !== 'function') return undefined;
    let was = null;
    let glide = null;
    const read = () => ({ height: card.offsetHeight, width: card.offsetWidth, windowHeight: window.innerHeight });
    const look = () => {
      if (glide) return;
      const now = read();
      const before = was;
      was = now;
      if (!dialogGrows(before, now) || prefersReducedMotion()) return;
      // No scroll bar flashes in the part that is still on its way.
      const parts = [...card.children].filter((part) => /auto|scroll/.test(getComputedStyle(part).overflowY)).map((part) => [part, part.style.overflowY]);
      parts.forEach(([part]) => { part.style.overflowY = 'hidden'; });
      glide = fromFirstFrame(card.animate([{ height: `${before.height}px` }, { height: `${now.height}px` }], { duration: MOTION_MS.panel, easing: EASE_OUT }));
      const end = () => {
        glide = null;
        parts.forEach(([part, own]) => { part.style.overflowY = own; });
        was = read();
      };
      glide.onfinish = end;
      glide.oncancel = end;
    };
    const observer = new ResizeObserver(look);
    observer.observe(card);
    return () => { observer.disconnect(); if (glide) { glide.onfinish = null; glide.oncancel = null; glide.cancel(); } };
  }, [cardRef, open]);
}
