/*
 * The chosen option's raised spot slides from the old choice to the new one
 * (KAL-1064, owner 2026-12-30: no switch in a drawer may jump). The spot is the
 * chosen button's own ::before, so nothing is laid out twice. A choice made
 * while it slides starts from where the spot is.
 */
import { useLayoutEffect, useRef } from 'react';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const placeOf = (group, chosen) => {
  const [g, r] = [group.getBoundingClientRect(), chosen.getBoundingClientRect()];
  // A drawer still sliding or growing in is scaled; the ratio takes that out.
  const k = group.offsetWidth ? g.width / group.offsetWidth : 1;
  return { x: (r.left - g.left) / (k || 1), y: (r.top - g.top) / (k || 1), w: chosen.offsetWidth, h: chosen.offsetHeight };
};

export function useSlidingChoice(value, selector = '.is-active') {
  const group = useRef(null);
  const last = useRef(null);
  useLayoutEffect(() => {
    const node = group.current;
    if (!node) { last.current = null; return; }
    const found = node.querySelectorAll(`:scope > ${selector}`);
    const chosen = found.length === 1 ? found[0] : null;
    const before = last.current;
    const to = chosen ? placeOf(node, chosen) : null;
    if (before?.value === value && before?.chosen === chosen) { if (to && !before.run) before.to = to; return; }
    last.current = to ? { value, chosen, to, run: null } : null;
    if (!to?.w || !before || !chosen.animate || prefersReducedMotion()) return;
    const done = before.run?.effect?.getComputedTiming().progress ?? 1;
    const from = { ...before.to };
    if (before.from && done < 1) for (const k of ['x', 'y', 'w', 'h']) from[k] = before.from[k] + (before.to[k] - before.from[k]) * done;
    before.run?.cancel();
    const run = chosen.animate(
      [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})` }, { transform: 'none' }],
      { duration: MOTION_MS.panel, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', pseudoElement: '::before' },
    );
    Object.assign(last.current, { from, run });
    run.onfinish = () => { if (last.current?.run === run) last.current.run = null; };
  });
  return group;
}
