// src/hooks/useBannerGlide.js
//
// A notice that hangs under the top chrome (--app-banner-top: the storage
// notice, the older-version bar, the locked-document banner) glides to a new
// edge instead of jumping there (owner 2026-12-02: "nothing should get pushed
// or shoved abruptly"). The edge moves in one frame when the Survey bar comes
// or goes on the desktop, or the tool strip drops in on the phone. The
// notice's `top` still changes at once (never animated: suite Motion rules);
// it is drawn from where it was with a `translate` that eases to 0 over
// --motion-panel. Reduced motion: it moves at once, as before.

import { useLayoutEffect, useRef } from 'react';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';

const GLIDE_ID = 'banner-glide';

/** Pure: how far (px) the notice must start from its new edge, or 0. */
export function bannerGlideOffset(prevTop, nextTop) {
  const prev = parseFloat(prevTop);
  const next = parseFloat(nextTop);
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return 0;
  const delta = prev - next;
  return Math.abs(delta) < 0.5 ? 0 : delta;
}

export default function useBannerGlide(ref, top) {
  const prevRef = useRef(top);
  useLayoutEffect(() => {
    const prev = prevRef.current;
    prevRef.current = top;
    const el = ref.current;
    let delta = bannerGlideOffset(prev, top);
    if (!el || !delta || prefersReducedMotion() || typeof el.animate !== 'function') return;
    // A glide still running hands over from where the notice is drawn now.
    el.getAnimations?.().forEach((anim) => {
      if (anim.id !== GLIDE_ID) return;
      const shown = parseFloat(String(getComputedStyle(el).translate || '').split(' ')[1]);
      if (Number.isFinite(shown)) delta += shown;
      anim.cancel();
    });
    const anim = el.animate(
      [{ translate: `0 ${delta}px` }, { translate: '0 0' }],
      { duration: MOTION_MS.panel, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' },
    );
    anim.id = GLIDE_ID;
  }, [ref, top]);
}
