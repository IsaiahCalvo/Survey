// src/tabs/tabStripFlip.js
//
// The tab strip glides when a tab opens or closes (owner 2026-12-02: "nothing
// should get pushed or shoved abruptly"). The tabs share the strip's width
// (flex), so one tab coming or going resizes every other tab in one frame.
// This plays that change as one glide over --motion-panel, by FLIP:
//
//  - every tab that stays slides from where it was drawn to its new place
//    (transform only: widths are never animated, suite Motion rules);
//  - a new tab grows in from its left edge (clip-path) and fades in;
//  - a closed tab is copied, laid where it was drawn, and shrinks out the
//    same way back while its neighbours slide into its space.
//
// Reduced motion: nothing plays, the strip changes at once as before.

import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';
const MOVE_ID = 'tab-flip-move';
const SIZE_ID = 'tab-flip-size';

const tabNodes = (scroller) => Array.from(scroller.querySelectorAll('[data-pdf-tab-id], [data-home-tab]'));
const keyOf = (node) => (node.hasAttribute('data-home-tab') ? '__home__' : node.dataset.pdfTabId);

/**
 * Where each tab is DRAWN now (its transform included, so a glide already
 * running hands over from where it is), relative to the scroller's content.
 * Read during render, before React commits the change.
 */
export function snapshotTabs(scroller) {
  if (!scroller) return null;
  const base = scroller.getBoundingClientRect();
  const rects = new Map();
  for (const node of tabNodes(scroller)) {
    const rect = node.getBoundingClientRect();
    rects.set(keyOf(node), {
      left: rect.left - base.left + scroller.scrollLeft,
      width: rect.width,
      node,
    });
  }
  return rects;
}

/** Play the glide from `before` (snapshotTabs) to the strip as laid out now. */
export function playTabFlip(scroller, before) {
  if (!scroller || !before || prefersReducedMotion()) return;
  if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return;
  const duration = MOTION_MS.panel;
  const seen = new Set();
  for (const node of tabNodes(scroller)) {
    const key = keyOf(node);
    seen.add(key);
    // A glide still running is replaced; its start was read above.
    node.getAnimations?.().forEach((anim) => { if (anim.id === MOVE_ID || anim.id === SIZE_ID) anim.cancel(); });
    const old = before.get(key);
    if (!old) {
      // A new tab grows in from its left edge.
      node.animate(
        [{ clipPath: 'inset(0 100% 0 0)', opacity: 0 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }],
        { duration, easing: EASE_OUT },
      );
      continue;
    }
    const dx = old.left - node.offsetLeft;
    if (Math.abs(dx) >= 0.5) {
      const anim = node.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }],
        { duration, easing: EASE_OUT },
      );
      anim.id = MOVE_ID;
    }
    // A tab that got wider shows its old width first and opens to the new
    // one, so it meets its sliding neighbour edge to edge all the way.
    const grow = node.offsetWidth - old.width;
    if (grow >= 0.5) {
      const anim = node.animate(
        [{ clipPath: `inset(0 ${grow}px 0 0)` }, { clipPath: 'inset(0 0 0 0)' }],
        { duration, easing: EASE_OUT },
      );
      anim.id = SIZE_ID;
    }
  }
  // A closed tab: a lifeless copy shrinks out where it was.
  for (const [key, old] of before) {
    if (seen.has(key) || !old.node) continue;
    const ghost = old.node.cloneNode(true);
    ghost.removeAttribute('data-pdf-tab-id');
    ghost.removeAttribute('id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    ghost.setAttribute('data-tab-ghost', '');
    Object.assign(ghost.style, {
      position: 'absolute',
      top: '0px',
      left: `${old.left}px`,
      width: `${old.width}px`,
      minWidth: '0px',
      maxWidth: 'none',
      transform: 'none',
      pointerEvents: 'none',
      zIndex: '1',
    });
    scroller.appendChild(ghost);
    const anim = ghost.animate(
      [{ clipPath: 'inset(0 0 0 0)', opacity: 1 }, { clipPath: 'inset(0 100% 0 0)', opacity: 0 }],
      { duration, easing: EASE_OUT, fill: 'forwards' },
    );
    const drop = () => ghost.remove();
    anim.onfinish = drop;
    anim.oncancel = drop;
  }
}
