// src/hooks/useSurveyRowExit.js
//
// The Survey bar leaves the way it came (owner 2026-12-02: "nothing should
// get pushed or shoved abruptly"). It drops in with survey-surface-in, but the
// viewer drops it from #chrome-survey-row-slot in one frame when it is no
// longer wanted. Rather than hold the live bar (and all of its state) in the
// viewer for its exit, this lays a lifeless copy of the bar where it was drawn
// and fades it up and out over --motion-panel, the same way row 2 leaves
// (useLeavingRow). The copy takes no clicks, no focus and no space: it lies
// over whatever comes up under it, so nothing waits for it.
//
// No copy when the viewer itself goes (Home, another tab), when another row
// takes the slot in the same step, or under reduced motion.

import { useEffect, useRef } from 'react';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const GHOST_ATTR = 'data-survey-row-ghost';
const isGhost = (node) => node.nodeType === 1 && node.hasAttribute(GHOST_ATTR);

export default function useSurveyRowExit(slotEl, { enabled, tabId }) {
  const stateRef = useRef({ enabled, tabId });
  stateRef.current = { enabled, tabId };

  useEffect(() => {
    if (!slotEl || typeof MutationObserver === 'undefined') return undefined;
    let shownOnTab = stateRef.current.tabId;
    const observer = new MutationObserver((records) => {
      let removed = null;
      let added = false;
      for (const record of records) {
        record.addedNodes.forEach((node) => { if (node.nodeType === 1 && !isGhost(node)) added = true; });
        record.removedNodes.forEach((node) => { if (node.nodeType === 1 && !isGhost(node)) removed = node; });
      }
      const { enabled: on, tabId: tab } = stateRef.current;
      if (added) {
        // The bar is back: its old copy goes at once.
        shownOnTab = tab;
        slotEl.querySelectorAll(`[${GHOST_ATTR}]`).forEach((ghost) => ghost.remove());
      }
      if (!removed || added || !on || tab !== shownOnTab || prefersReducedMotion()) return;
      if (Array.from(slotEl.children).some((child) => !isGhost(child))) return;
      if (typeof removed.animate !== 'function') return;

      const ghost = removed.cloneNode(true);
      // A copy, not the bar: nothing may find it, measure it or push the page
      // for it (data-viewer-top-push is what pushes the page down).
      [ghost, ...ghost.querySelectorAll('[id], [data-viewer-top-push], [data-chrome-strip]')].forEach((el) => {
        el.removeAttribute('id');
        el.removeAttribute('data-viewer-top-push');
        el.removeAttribute('data-chrome-strip');
      });
      ghost.classList.remove('survey-surface-in');
      ghost.setAttribute(GHOST_ATTR, '');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('inert', '');
      Object.assign(ghost.style, {
        position: 'absolute',
        top: '0px',
        left: '0px',
        right: '0px',
        pointerEvents: 'none',
      });
      slotEl.appendChild(ghost);
      const anim = ghost.animate(
        [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -5px' }],
        { duration: MOTION_MS.panel, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', fill: 'forwards' },
      );
      const drop = () => ghost.remove();
      anim.onfinish = drop;
      anim.oncancel = drop;
    });
    observer.observe(slotEl, { childList: true });
    return () => {
      observer.disconnect();
      slotEl.querySelectorAll(`[${GHOST_ATTR}]`).forEach((ghost) => ghost.remove());
    };
  }, [slotEl]);
}
