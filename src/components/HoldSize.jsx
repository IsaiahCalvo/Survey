/**
 * HoldSize.jsx — things drawn on the page at a fixed screen size that are not
 * a pick's grabbers: a measurement's reading, a shape's corners and ticks while
 * it is drawn, the scale bar. They grew to five times their size in a pinch and
 * snapped back at its end (KAL-1053). utils/liveHandleZoom.js does the work.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { trackHandleZoom, untrackHandleZoom } from '../utils/liveHandleZoom.js';

/** A group whose `data-hold-size` parts keep one screen size through a zoom. */
export function HoldSizeGroup({ pageWidth, inverseScale, children, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    trackHandleZoom(el, { source: el.ownerSVGElement, pageWidth, renderedInverseScale: inverseScale });
  }, [pageWidth, inverseScale]);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => untrackHandleZoom(el);
  }, []);
  return <g ref={ref} data-hold-size-group {...rest}>{children}</g>;
}

/** Props for one part: it scales about the page point it belongs to. */
export const holdSizeAt = (x, y) => ({ 'data-hold-size': '', style: { transformOrigin: `${x}px ${y}px` } });

/** Drawn again at the live zoom on each frame of a zoom. For one small thing whose length is a real length. */
export function LiveSizeGroup({ pageWidth, inverseScale, draw }) {
  const ref = useRef(null);
  const [live, setLive] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current;
    let shown = null;
    trackHandleZoom(el, {
      source: el.ownerSVGElement,
      pageWidth,
      renderedInverseScale: inverseScale,
      onLive(now) {
        const next = now > 0 && Math.abs(now / inverseScale - 1) > 0.002 ? now : null;
        if (next === shown) return false;
        shown = next;
        flushSync(() => setLive(next));
        return true;
      },
    });
    setLive(null);
  }, [pageWidth, inverseScale]);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => untrackHandleZoom(el);
  }, []);
  return <g ref={ref} style={{ '--handle-zoom-k': 1, pointerEvents: 'none' }}>{draw(live ?? inverseScale)}</g>;
}
