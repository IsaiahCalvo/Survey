import { useLayoutEffect, useRef } from 'react';
import { LOADOUT_MOTION, prefersReducedMotion } from '../utils/loadoutTransition.js';
import { MOTION_MS } from '../utils/motion.js';

/**
 * The rail's survey block (marker-shape chip, category and entity columns)
 * comes and goes with Survey mode. Owner 2026-12-02: "nothing should get pushed
 * or shoved abruptly". It used to pop in and out in one frame; now, on the
 * group glide's own clock (LOADOUT_MOTION, as useRailGroupMotion):
 *
 *   - a chip that is already in the column and moves (a short landscape phone
 *     promotes the survey columns above the tools) glides from where it was;
 *   - what arrives fades in, its discs growing from LOADOUT_MOTION.growFrom
 *     one after another;
 *   - what leaves stays a moment where it was, fixed over its old spot and
 *     out of the flow, and fades and shrinks out.
 *
 * The survey items stay direct children of the column (the landscape `order`
 * rules in mobilePdfViewer.css need that), so this works on the column's
 * children with a FLIP instead of a wrapper. Their places before the change
 * are read during the render that flips `on`, while the DOM still shows the
 * old column; only those renders measure. Instant with reduced motion.
 */
const DISC_STAGGER_MS = 18;
const GLIDE_ID = 'rail-survey-glide';
const GHOST_ATTR = 'data-rail-survey-ghost';

// The column's own children: never the copies of chips that are leaving.
const liveChildren = (main) => Array.from(main.children).filter((element) => !element.hasAttribute(GHOST_ATTR));

// Where each chip is DRAWN now: a glide still running from the last toggle
// is part of it, so a quick second toggle hands over from there.
const measureChildren = (main) => {
  if (!main) return null;
  return liveChildren(main).map((element) => ({ element, rect: element.getBoundingClientRect() }));
};

export default function useRailSurveyMotion(main, on) {
  const stateRef = useRef({ on, before: null });
  if (stateRef.current.on !== on) {
    stateRef.current = {
      on,
      before: main && !prefersReducedMotion() ? measureChildren(main) : null,
    };
  }

  useLayoutEffect(() => {
    const before = stateRef.current.before;
    stateRef.current.before = null;
    if (!before || !main || typeof main.animate !== 'function') return;
    // A toggle within the last one's time: the chips still leaving go now,
    // so they never stay painted over the chips arriving in their place.
    main.querySelectorAll(`:scope > [${GHOST_ATTR}]`).forEach((ghost) => ghost.remove());
    const timing = { duration: LOADOUT_MOTION.durationMs, easing: LOADOUT_MOTION.easing };
    const previous = new Map(before.map(({ element, rect }) => [element, rect]));
    let disc = 0;
    liveChildren(main).forEach((element) => {
      const was = previous.get(element);
      if (was) {
        // Take the last glide off first, so its offset is not read as part
        // of the chip's new place.
        element.getAnimations?.().forEach((animation) => {
          if (animation.id === GLIDE_ID) animation.cancel();
        });
        const dy = was.top - element.getBoundingClientRect().top;
        if (Math.abs(dy) > 0.5) {
          const glide = element.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], timing);
          glide.id = GLIDE_ID;
        }
        return;
      }
      element.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      const discs = element.matches('button') ? [element] : Array.from(element.querySelectorAll('button'));
      discs.forEach((button) => {
        button.animate(
          [{ scale: LOADOUT_MOTION.growFrom }, { scale: 1 }],
          { ...timing, delay: Math.min(disc, 8) * DISC_STAGGER_MS, fill: 'backwards' },
        );
        disc += 1;
      });
    });
    // What left: React has let these nodes go whole, so the node itself is
    // the picture of what was there.
    before.forEach(({ element, rect }) => {
      if (element.isConnected || !(rect.height > 0)) return;
      element.getAnimations?.().forEach((animation) => animation.cancel());
      Object.assign(element.style, {
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        pointerEvents: 'none',
      });
      element.setAttribute(GHOST_ATTR, '');
      element.setAttribute('aria-hidden', 'true');
      element.inert = true;
      main.appendChild(element);
      const out = element.animate(
        [{ opacity: 1, scale: 1 }, { opacity: 0, scale: LOADOUT_MOTION.growFrom }],
        { duration: MOTION_MS.menu + 40, easing: 'ease-in', fill: 'forwards' },
      );
      const drop = () => element.remove();
      out.addEventListener('finish', drop);
      out.addEventListener('cancel', drop);
    });
  }, [main, on]);
}
