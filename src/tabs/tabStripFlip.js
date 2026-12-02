// src/tabs/tabStripFlip.js
//
// The tab strip glides when a tab opens or closes (owner 2026-12-02: "nothing
// should get pushed or shoved abruptly"). The tabs share the strip's width
// (flex), so one tab coming or going resizes every other tab in one frame.
// This plays that change as one glide over --motion-panel, by FLIP:
//
//  - every tab that stays slides from where it was drawn to its new place
//    (`translate` only: widths are never animated, suite Motion rules);
//  - a tab that got wider shows its old width and opens to the new one
//    (clip-path); one that got narrower keeps the room it lost with a strip
//    of its own fill (TabBar.css ::after) that folds away (scaleX) while its
//    neighbour slides up to it, so the two stay edge to edge and no gap opens;
//  - a new tab grows in from its left edge (clip-path) and fades in;
//  - a closed tab is copied, laid where it was drawn, and shrinks out the
//    same way back while its neighbours slide into its space.
//
// A drag cancels the glide (cancelTabFlip). Reduced motion: nothing plays,
// the strip changes at once as before.

import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';
const MOVE_ID = 'tab-flip-move';
const SIZE_ID = 'tab-flip-size';
const FILL_ID = 'tab-flip-fill';
const OWN_IDS = new Set([MOVE_ID, SIZE_ID, FILL_ID]);

const tabNodes = (scroller) => Array.from(scroller.querySelectorAll('[data-pdf-tab-id], [data-home-tab]'));
const keyOf = (node) => (node.hasAttribute('data-home-tab') ? '__home__' : node.dataset.pdfTabId);
const closeButtonOf = (node) => node.querySelector(':scope > button');

function stopFill(node) {
  node.removeAttribute('data-tab-filling');
  node.style.removeProperty('--tab-flip-fill');
}

function cancelGlide(node) {
  node.getAnimations?.({ subtree: true }).forEach((anim) => { if (OWN_IDS.has(anim.id)) anim.cancel(); });
  stopFill(node);
}

/**
 * Where each tab is DRAWN now (its glide included, so a glide already running
 * hands over from where it is): relative to the scroller's content (`left`)
 * and to the viewport (`viewLeft`). Read during render, before React commits
 * the change.
 */
export function snapshotTabs(scroller) {
  if (!scroller) return null;
  const base = scroller.getBoundingClientRect();
  const rects = new Map();
  for (const node of tabNodes(scroller)) {
    const rect = node.getBoundingClientRect();
    rects.set(keyOf(node), {
      left: rect.left - base.left + scroller.scrollLeft,
      viewLeft: rect.left,
      width: rect.width,
      node,
    });
  }
  return rects;
}

/**
 * Stop every glide on the strip at once. A drag picks a tab up: dnd-kit's
 * transform must have the tabs to itself, and its measures must see them
 * where they really are.
 */
export function cancelTabFlip(scroller) {
  if (!scroller) return;
  tabNodes(scroller).forEach(cancelGlide);
}

/** Play the glide from `before` (snapshotTabs) to the strip as laid out now. */
export function playTabFlip(scroller, before) {
  if (!scroller || !before || prefersReducedMotion()) return;
  if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return;
  const duration = MOTION_MS.panel;
  const timing = { duration, easing: EASE_OUT };
  const seen = new Set();
  for (const node of tabNodes(scroller)) {
    const key = keyOf(node);
    seen.add(key);
    // A glide still running is replaced; its start was read above.
    cancelGlide(node);
    const old = before.get(key);
    if (!old) {
      node.animate(
        [{ clipPath: 'inset(0 100% 0 0)', opacity: 0 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }],
        timing,
      );
      continue;
    }
    const dx = old.left - node.offsetLeft;
    if (Math.abs(dx) >= 0.5) {
      const anim = node.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], timing);
      anim.id = MOVE_ID;
    }
    const change = node.offsetWidth - old.width;
    if (change >= 0.5) {
      const anim = node.animate(
        [{ clipPath: `inset(0 ${change}px 0 0)` }, { clipPath: 'inset(0 0 0 0)' }],
        timing,
      );
      anim.id = SIZE_ID;
    } else if (change <= -0.5) {
      const lost = -change;
      node.style.setProperty('--tab-flip-fill', `${lost}px`);
      node.setAttribute('data-tab-filling', '');
      let fill = null;
      try {
        fill = node.animate(
          [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
          { ...timing, pseudoElement: '::after' },
        );
        fill.id = FILL_ID;
      } catch { /* no pseudo-element animation here: the strip goes at the end */ }
      const done = () => stopFill(node);
      if (fill) { fill.onfinish = done; fill.oncancel = done; } else setTimeout(done, duration);
      // Its X starts where it was drawn and rides in with the fold.
      const close = closeButtonOf(node);
      if (close) {
        const ride = close.animate([{ translate: `${lost}px 0` }, { translate: '0 0' }], timing);
        ride.id = FILL_ID;
      }
    }
  }
  // A closed tab: a lifeless copy shrinks out where it was. It lies in the
  // strip's frame OUTSIDE the scroller, so it never adds to the scroller's
  // scroll width (that kept the "N" button up after a close).
  const layer = scroller.parentElement;
  if (!layer) return;
  const layerLeft = layer.getBoundingClientRect().left;
  for (const [key, old] of before) {
    if (seen.has(key) || !old.node) continue;
    const ghost = old.node.cloneNode(true);
    ['data-pdf-tab-id', 'data-home-tab', 'data-tab-filling', 'id'].forEach((name) => ghost.removeAttribute(name));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    ghost.setAttribute('data-tab-ghost', '');
    Object.assign(ghost.style, {
      position: 'absolute',
      top: '0px',
      left: `${old.viewLeft - layerLeft}px`,
      width: `${old.width}px`,
      minWidth: '0px',
      maxWidth: 'none',
      transform: 'none',
      translate: 'none',
      pointerEvents: 'none',
      zIndex: '1',
    });
    layer.appendChild(ghost);
    const anim = ghost.animate(
      [{ clipPath: 'inset(0 0 0 0)', opacity: 1 }, { clipPath: 'inset(0 100% 0 0)', opacity: 0 }],
      { ...timing, fill: 'forwards' },
    );
    const drop = () => ghost.remove();
    anim.onfinish = drop;
    anim.oncancel = drop;
  }
}
