// A list that changes under your eyes: the rows make room in one glide, and a
// new row fades in, so nothing snaps down when somebody else draws a mark or
// answers a comment (KAL-1053). Transforms and opacity only; nothing under
// reduced motion. Scrolled down, the browser keeps the line you read in place,
// so nothing glides there.
import { useLayoutEffect, useRef } from 'react';
import { MOTION_MS, prefersReducedMotion } from './motion.js';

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
  after.forEach((now, key) => {
    const was = before.get(key);
    if (now.top > to || now.top + now.height < from) return;
    if (!was) { moves.push({ key, fresh: true }); return; }
    const x = Math.round((was.left - now.left) * 10) / 10;
    const y = Math.round((was.top - now.top) * 10) / 10;
    if (Math.abs(x) >= 1 || Math.abs(y) >= 1) moves.push({ key, x, y });
  });
  return moves;
}

/**
 * `rootRef` holds the list; every child with `data-glide="<its own name>"`
 * is carried (never one inside another). `when` is what the list is made of; `still` is what the person
 * just typed or chose, which changes the list at once.
 */
export function useListGlide(rootRef, when, still = '') {
  const last = useRef({ places: new Map(), still });
  useLayoutEffect(() => {
    const root = rootRef.current;
    const { places: before, still: wasStill } = last.current;
    if (!root?.querySelectorAll) { last.current = { places: new Map(), still }; return; }
    const { top, left } = root.getBoundingClientRect();
    const nodes = new Map();
    const drawn = new Map();
    for (const node of root.querySelectorAll('[data-glide]')) {
      const key = node.getAttribute('data-glide');
      nodes.set(key, node);
      const running = node.getAnimations?.().filter((a) => a.id === GLIDE_ID) || [];
      if (!running.length) continue;
      // Caught on its way: it goes on from where it is drawn now.
      const shown = node.getBoundingClientRect();
      running.forEach((a) => a.cancel());
      const rest = node.getBoundingClientRect();
      drawn.set(key, { x: shown.left - rest.left, y: shown.top - rest.top });
    }
    const after = new Map();
    nodes.forEach((node, key) => { const r = node.getBoundingClientRect(); after.set(key, { top: r.top - top, left: r.left - left, height: r.height }); });
    last.current = { places: after, still };
    if (!before.size || !after.size || still !== wasStill || prefersReducedMotion()) return;
    const box = scrollerOf(root);
    if (box?.scrollTop > 0) return;
    const start = new Map(before);
    drawn.forEach(({ x, y }, key) => { const was = start.get(key); if (was) start.set(key, { ...was, left: was.left + x, top: was.top + y }); });
    const options = { duration: MOTION_MS.panel, easing: EASE_OUT, id: GLIDE_ID };
    for (const move of listGlideMoves(start, after, { from: -top, to: window.innerHeight - top })) {
      const node = nodes.get(move.key);
      if (typeof node.animate !== 'function') return;
      node.animate(move.fresh ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translate(${move.x}px, ${move.y}px)` }, { transform: 'none' }], options);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `when` is the list itself
  }, [when, still]);
}
