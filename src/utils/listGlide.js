// A list that changes under your eyes: the rows make room in one glide, and a
// new row fades in, so nothing snaps down when somebody else draws a mark or
// answers a comment (KAL-1053). Transforms and opacity only; nothing under
// reduced motion. Scrolled down, the browser keeps the line you read in place,
// so nothing glides there.
import { useLayoutEffect, useRef } from 'react';
import { MOTION_MS, fromFirstFrame, prefersReducedMotion } from './motion.js';

const GLIDE_ID = 'list-glide';
const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

/** The box that scrolls the list, or null when it all fits. */
function scrollerOf(node) {
  for (let el = node; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

/** Where each thing must start, from its old place to its new one (pure). */
export function listGlideMoves(before, after, { from = 0, to = Infinity } = {}) {
  const moves = [];
  const gone = (key, side) => (before.has(key) && after.has(key) ? before.get(key)[side] - after.get(key)[side] : 0);
  after.forEach((now, key) => {
    const was = before.get(key);
    if (now.top > to || now.top + now.height < from) return;
    // What stands in a line that is new, or moves, comes along with it.
    if (now.inside && !before.has(now.inside)) return;
    if (!was) { moves.push({ key, fresh: true }); return; }
    const x = Math.round((gone(key, 'left') - gone(now.inside, 'left')) * 10) / 10;
    const y = Math.round((gone(key, 'top') - gone(now.inside, 'top')) * 10) / 10;
    if (Math.abs(x) >= 1 || Math.abs(y) >= 1) moves.push({ key, x, y });
  });
  return moves;
}

/** Every named line of the list, and where it is drawn now. */
function readLines(root) {
  const nodes = new Map();
  const places = new Map();
  // Out of sight (another tab is up), it has no places to glide from.
  if (!root?.querySelectorAll || !root.getClientRects().length) return { nodes, places };
  const { top, left } = root.getBoundingClientRect();
  for (const node of root.querySelectorAll('[data-glide]')) {
    const key = node.getAttribute('data-glide');
    const r = node.getBoundingClientRect();
    nodes.set(key, node);
    const outer = node.parentElement.closest('[data-glide]');
    places.set(key, { top: r.top - top, left: r.left - left, height: r.height, inside: outer && root.contains(outer) ? outer.getAttribute('data-glide') : undefined });
  }
  return { nodes, places };
}

/**
 * `rootRef` holds the list; every child with `data-glide="<its own name>"` is
 * carried, one inside another too. `when` is what the list is made of;
 * `still` is what the person just typed or chose, which changes the list at
 * once.
 */
export function useListGlide(rootRef, when, still = '') {
  const seen = useRef({ when, still, before: null });
  /* The old places are read while the old list still stands, just before the
     new one is put in: a place kept from an earlier change would be wrong
     after a resize, and a glide cut short goes on from where it is drawn. */
  if (seen.current.when !== when || seen.current.still !== still) {
    // A dropped row has its own glide (dragMotion.js).
    const glides = seen.current.still === still && !prefersReducedMotion() && !document.body.classList.contains('drag-rearrange-dragging');
    seen.current = { when, still, before: glides ? readLines(rootRef.current).places : null };
  }
  useLayoutEffect(() => {
    const { before } = seen.current;
    seen.current.before = null;
    const root = rootRef.current;
    if (!before?.size || !root || scrollerOf(root)?.scrollTop > 0) return;
    for (const node of root.querySelectorAll('[data-glide]')) {
      node.getAnimations?.().forEach((a) => { if (a.id === GLIDE_ID) a.cancel(); });
    }
    const { nodes, places } = readLines(root);
    const { top } = root.getBoundingClientRect();
    const options = { duration: MOTION_MS.panel, easing: EASE_OUT, id: GLIDE_ID };
    for (const move of listGlideMoves(before, places, { from: -top, to: window.innerHeight - top })) {
      const node = nodes.get(move.key);
      if (typeof node.animate !== 'function') return;
      fromFirstFrame(node.animate(move.fresh ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translate(${move.x}px, ${move.y}px)` }, { transform: 'none' }], options));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `when` is the list itself
  }, [when, still]);
}
