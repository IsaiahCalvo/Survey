// src/tabs/tabStripGlide.js
//
// The tab strip glides when a tab opens or closes (owner 2026-12-02: "nothing
// should get pushed or shoved abruptly"). The tabs share the strip's width
// (flex), so one tab coming or going resizes every other tab in one frame.
// This plays that change as one glide over --motion-panel, by FLIP:
//
//  - every tab that stays slides from where it was drawn on screen to its new
//    place (`translate` only: widths are never animated, suite Motion rules).
//    Places are read in viewport terms, so a scroll to the active tab, or a
//    scroll the browser clamps after a close, is part of the same glide;
//  - a tab that got wider shows its old width and opens to the new one
//    (clip-path); one that got narrower keeps the room it lost with a strip
//    of its own fill (the app's CSS, [data-tab-filling]::after) that folds
//    away (scaleX) while its neighbour slides up to it, so the two stay edge
//    to edge and no gap opens;
//  - a new tab grows in from its left edge (clip-path) and fades in;
//  - a closed tab is copied, laid where it was drawn, and shrinks out the
//    same way back while its neighbours slide into its space.
//
// A drag cancels the glide. Reduced motion: nothing plays, the strip changes
// at once.
//
// Shared (KAL-966): Walkthru mirrors this file byte for byte. What differs
// between the apps (how a tab is marked in the page) is passed in, so keep
// this file free of either app's own names. Survey's strip: tabStripFlip.js.

import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';
const MOVE_ID = 'tab-flip-move';
const SIZE_ID = 'tab-flip-size';
const FILL_ID = 'tab-flip-fill';
const OWN_IDS = new Set([MOVE_ID, SIZE_ID, FILL_ID]);

function stopFill(node) {
  node.removeAttribute('data-tab-filling');
  node.style.removeProperty('--tab-flip-fill');
}

function cancelGlide(node) {
  node.getAnimations?.({ subtree: true }).forEach((anim) => { if (OWN_IDS.has(anim.id)) anim.cancel(); });
  stopFill(node);
}

/**
 * The glide for one app's tab strip.
 *
 * @param {object} strip
 * @param {string} strip.tabs selector for every tab, the Home tab included
 * @param {(node: HTMLElement) => string} strip.keyOf a tab's own steady key
 * @param {string} strip.closeButton selector for a tab's X, inside the tab
 * @param {string[]} strip.strip attributes to take off a closed tab's copy,
 *   so nothing finds the copy and takes it for a real tab
 */
export function createTabStripGlide({ tabs, keyOf, closeButton, strip }) {
  const tabNodes = (scroller) => Array.from(scroller.querySelectorAll(tabs));

  /**
   * Where each tab is DRAWN now (its glide included, so a glide already
   * running hands over from where it is). Read during render, before React
   * commits the change.
   */
  function snapshotTabs(scroller) {
    if (!scroller) return null;
    const rects = new Map();
    for (const node of tabNodes(scroller)) {
      const rect = node.getBoundingClientRect();
      rects.set(keyOf(node), { viewLeft: rect.left, width: rect.width, node });
    }
    return rects;
  }

  /**
   * Stop every glide on the strip at once. A drag picks a tab up: its
   * transform must have the tabs to itself, and its measures must see them
   * where they really are.
   */
  function cancelTabFlip(scroller) {
    if (!scroller) return;
    tabNodes(scroller).forEach(cancelGlide);
  }

  /** Play the glide from `before` (snapshotTabs) to the strip as laid out now. */
  function playTabFlip(scroller, before) {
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
      const now = node.getBoundingClientRect();
      const dx = old.viewLeft - now.left;
      if (Math.abs(dx) >= 0.5) {
        const anim = node.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], timing);
        anim.id = MOVE_ID;
      }
      const change = now.width - old.width;
      if (change >= 0.5) {
        const anim = node.animate(
          [{ clipPath: `inset(0 ${change}px 0 0)` }, { clipPath: 'inset(0 0 0 0)' }],
          timing,
        );
        anim.id = SIZE_ID;
      } else if (change <= -0.5) {
        foldLostRoom(node, -change, timing);
      }
    }
    playClosedTabs(scroller, [...before].filter(([key, old]) => !seen.has(key) && old.node), timing);
  }

  function foldLostRoom(node, lost, timing) {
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
    if (fill) { fill.onfinish = done; fill.oncancel = done; } else setTimeout(done, timing.duration);
    // Its X starts where it was drawn and rides in with the fold.
    const close = node.querySelector(`:scope > ${closeButton}`);
    if (close) {
      const ride = close.animate([{ translate: `${lost}px 0` }, { translate: '0 0' }], timing);
      ride.id = FILL_ID;
    }
  }

  // A closed tab: a lifeless copy shrinks out where it was. It lies in a
  // frame over the scroller but outside it, so it never adds to the scroll
  // width (that kept Survey's "N" button up after a close), and the frame
  // clips it to the strip's own lane.
  function playClosedTabs(scroller, gone, timing) {
    const layer = scroller.parentElement;
    if (!layer || gone.length === 0) return;
    const layerBox = layer.getBoundingClientRect();
    const laneBox = scroller.getBoundingClientRect();
    const frame = document.createElement('div');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('data-tab-ghost-frame', '');
    Object.assign(frame.style, {
      position: 'absolute',
      top: `${laneBox.top - layerBox.top}px`,
      left: `${laneBox.left - layerBox.left}px`,
      width: `${laneBox.width}px`,
      height: `${laneBox.height}px`,
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '1',
    });
    layer.appendChild(frame);
    let left = gone.length;
    for (const [, old] of gone) {
      const ghost = old.node.cloneNode(true);
      [...strip, 'data-tab-filling', 'id'].forEach((name) => ghost.removeAttribute(name));
      ghost.setAttribute('inert', '');
      ghost.setAttribute('data-tab-ghost', '');
      Object.assign(ghost.style, {
        position: 'absolute',
        top: '0px',
        left: `${old.viewLeft - laneBox.left}px`,
        width: `${old.width}px`,
        minWidth: '0px',
        maxWidth: 'none',
        transform: 'none',
        translate: 'none',
        pointerEvents: 'none',
      });
      frame.appendChild(ghost);
      const anim = ghost.animate(
        [{ clipPath: 'inset(0 0 0 0)', opacity: 1 }, { clipPath: 'inset(0 100% 0 0)', opacity: 0 }],
        { ...timing, fill: 'forwards' },
      );
      const drop = () => {
        ghost.remove();
        left -= 1;
        if (left === 0) frame.remove();
      };
      anim.onfinish = drop;
      anim.oncancel = drop;
    }
  }

  return { snapshotTabs, cancelTabFlip, playTabFlip };
}
