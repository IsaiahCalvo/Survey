// A list that changes under your eyes: the rows make room in one glide, and a
// new row fades in, so nothing snaps down when somebody else draws a mark or
// answers a comment (KAL-1053). Transforms, opacity and a clip only; nothing
// under reduced motion. Scrolled down, the browser keeps the line you read in place,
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
    // A line that got taller opens at its foot as the lines under it move away,
    // or they would lie over its new part for a moment.
    const grown = Math.round((now.height - (was.shown ?? was.height)) * 10) / 10;
    const fade = was.fade < 1;
    if (Math.abs(x) >= 1 || Math.abs(y) >= 1 || grown >= 1 || fade) moves.push({ key, x, y, ...(grown >= 1 ? { grown } : null), ...(fade ? { fade: was.fade } : null) });
  });
  return moves;
}

function framesOf({ fresh, x, y, grown, fade }) {
  if (fresh) return [{ opacity: 0 }, { opacity: 1 }];
  const from = { transform: `translate(${x}px, ${y}px)` };
  const to = { transform: 'none' };
  // The foot alone is cut: a ring or a shadow at the other sides stays whole.
  if (grown) { from.clipPath = `inset(-8px -8px ${grown}px -8px)`; to.clipPath = 'inset(-8px -8px 0px -8px)'; }
  if (fade !== undefined) { from.opacity = fade; to.opacity = 1; }
  return [from, to];
}

/** What a glide still under way hides of a line, so the next one goes on from there. */
function stillHidden(node) {
  if (!node.getAnimations?.().some((a) => a.id === GLIDE_ID)) return { cut: 0, fade: 1 };
  const { clipPath, opacity } = getComputedStyle(node);
  return { cut: parseFloat(/^inset\(\S+ \S+ (\S+)/.exec(clipPath)?.[1]) || 0, fade: Number(opacity) };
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
    const { cut, fade } = stillHidden(node);
    const outer = node.parentElement.closest('[data-glide]');
    places.set(key, { top: r.top - top, left: r.left - left, height: r.height, shown: r.height - cut, fade, inside: outer && root.contains(outer) ? outer.getAttribute('data-glide') : undefined });
  }
  return { nodes, places };
}

/** Whether a line ends where it did before, and so does the line it stands in (pure). */
export function endsTheSame(key, before, after) {
  const was = before.get(key);
  const now = after.get(key);
  if (!was || !now || was.inside !== now.inside) return false;
  return ['top', 'left', 'height'].every((side) => Math.abs(was[side] - now[side]) < 1) && (!now.inside || endsTheSame(now.inside, before, after));
}

/**
 * `rootRef` holds the list; every child with `data-glide="<its own name>"` is
 * carried, one inside another too. `when` is what the list is made of;
 * `still` is what the person just typed or chose, which changes the list at
 * once.
 */
export function useListGlide(rootRef, when, still = '') {
  const seen = useRef({ when, still, before: null });
  // What is on its way, and where each line ends.
  const under = useRef({ glides: new Map(), ends: new Map() });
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
    const { glides, ends } = under.current;
    const at = new Map();
    glides.forEach(({ animation }, key) => {
      if (animation.playState === 'running' || animation.playState === 'paused') at.set(key, animation.currentTime || 0);
      animation.cancel();
    });
    const { nodes, places } = readLines(root);
    under.current = { glides: new Map(), ends: places };
    const { top } = root.getBoundingClientRect();
    const play = (key, frames, time = 0) => {
      const node = nodes.get(key);
      if (typeof node?.animate !== 'function') return;
      const animation = node.animate(frames, { duration: MOTION_MS.panel, easing: EASE_OUT, id: GLIDE_ID });
      if (time) animation.currentTime = time;
      else fromFirstFrame(animation);
      under.current.glides.set(key, { animation, frames });
    };
    // The list was read again in the middle of a glide (a save is answered): a
    // line that ends where it was going goes on from the same moment.
    at.forEach((time, key) => { if (endsTheSame(key, ends, places)) play(key, glides.get(key).frames, time); });
    for (const move of listGlideMoves(before, places, { from: -top, to: window.innerHeight - top })) {
      if (!under.current.glides.has(move.key)) play(move.key, framesOf(move));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `when` is the list itself
  }, [when, still]);
}
