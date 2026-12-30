// Owner 2026-12-30 (KAL-1063): "the move and rotate handles need to be next to
// each other always". They are one pair: same line, same gap, below the picked
// frame, rotate on the left and Move on the right. When the view's own bars
// cover a part of the pair, or it falls outside the view, the PAIR goes above
// the frame or slides along its edge. One never leaves the other.
// A mouse or pen moves a mark by its inside, so it has no Move grip: rotate
// stands alone in the middle.
import { useLayoutEffect, useRef, useState } from 'react';
import { BOX_MOVE_GRIP_HIT_PX } from './boxDragMove.js';
import { grabberSpotFree, guardRotateFlip } from './rotateGrabberRoom.js';

/** Where the pair may stand, best first. In gaps: `slide` along the edge, `out` further off it. */
export const HANDLE_PAIR_SPOTS = [
  { above: false, slide: 0 },
  { above: true, slide: 0 },
  { above: false, slide: -0.5 },
  { above: false, slide: 0.5 },
  { above: true, slide: -0.5 },
  { above: true, slide: 0.5 },
  { above: false, slide: -1 },
  { above: false, slide: 1 },
  { above: true, slide: -1 },
  { above: true, slide: 1 },
  // The frame has just left the view and a bar covers the pair: a step
  // further out it can still be reached.
  { above: false, slide: 0, out: 1 },
  { above: true, slide: 0, out: 1 },
];

const positive = (n, fallback) => (Number(n) > 0 && Number.isFinite(Number(n)) ? Number(n) : fallback);

/**
 * The space between the two centres, in page units: 40 px on screen, so a
 * finger's two catch areas never meet. `handleScale` is the discs' own scale
 * (capped when zoomed far out), `inverseScale` the raw one.
 */
export function handlePairGap({ inverseScale = 1, handleScale = inverseScale } = {}) {
  const raw = positive(inverseScale, 1);
  return (BOX_MOVE_GRIP_HIT_PX / 2) * raw + 22 * positive(handleScale, raw);
}

/**
 * Every spot's centres, in the frame's own unturned space. `top` and `bottom`
 * are the middles of its edges, `offset` how far off the edge the handles
 * stand. `rotate` or `move` false leaves that handle out, and one alone stands
 * in the middle.
 */
export function handlePairPlaces({ top, bottom, offset, gap, rotate = true, move = true }) {
  const both = rotate && move;
  return HANDLE_PAIR_SPOTS.map(({ above, slide, out = 0 }) => {
    const edge = above ? top : bottom;
    const x = edge.x + slide * gap;
    const off = offset + out * gap;
    const y = edge.y + (above ? -off : off);
    return {
      above,
      edge: { x: edge.x, y: edge.y },
      rotate: rotate ? { x: both ? x - gap / 2 : x, y } : null,
      move: move ? { x: both ? x + gap / 2 : x, y } : null,
    };
  });
}

/**
 * A counter pin turns by a handle past its own point, so the pair can't hang
 * off a frame: the Move grip stands level with the handle, right then left,
 * else (the pin itself is there) beside it across the pin's point.
 * `clearance` is how far the grip's centre stays from the pin's `centre`.
 */
export function counterGripPlaces({ centre, rotate, gap, clearance }) {
  const length = Math.hypot(rotate.x - centre.x, rotate.y - centre.y) || 1;
  const across = { x: -(rotate.y - centre.y) / length, y: (rotate.x - centre.x) / length };
  const steps = [{ x: 1, y: 0 }, { x: -1, y: 0 }, across, { x: -across.x, y: -across.y }];
  return steps
    .map((step) => ({ rotate, move: { x: rotate.x + step.x * gap, y: rotate.y + step.y * gap } }))
    .filter(({ move }, index) => index > 1 || Math.hypot(move.x - centre.x, move.y - centre.y) >= clearance);
}

/**
 * The index of the first place whose handles are all free. None free: it stays
 * at `current`, so nothing flickers. `toScreen` maps a point to the screen.
 */
export function pickHandlePairPlace({ places, current = 0, radius = 0, toScreen = (p) => p, spotFree }) {
  const free = places.findIndex((place) => [place.rotate, place.move].every((point) => {
    if (!point) return true;
    const at = toScreen(point);
    return spotFree(at.x, at.y, radius);
  }));
  return free >= 0 ? free : current;
}

/**
 * The place to use for handles drawn inside `node` (an svg element whose own
 * space the places are in). `radius` is a disc's radius in that space, `key`
 * changes when the places do. It looks again when the view scrolls.
 */
export function useHandlePairPlace(node, places, radius, key) {
  const [spot, setSpot] = useState(0);
  const guard = useRef({ key: null, flips: 0 });
  const latest = useRef(null);
  latest.current = { places, radius };
  const current = spot < places.length ? spot : 0;
  useLayoutEffect(() => {
    const doc = node?.ownerDocument;
    const viewer = node?.closest?.('.survey-pdfjs-viewer');
    if (!doc || !viewer || typeof node.getScreenCTM !== 'function') return undefined;
    const check = () => {
      const m = node.getScreenCTM();
      if (!m) return;
      const wanted = pickHandlePairPlace({
        places: latest.current.places,
        current,
        radius: latest.current.radius * Math.hypot(m.a, m.b),
        toScreen: ({ x, y }) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }),
        spotFree: (x, y, r) => grabberSpotFree(doc, viewer, x, y, r),
      });
      const where = `${key}|${Math.round(viewer.scrollLeft)},${Math.round(viewer.scrollTop)}`;
      setSpot(guardRotateFlip(guard.current, where, current, wanted));
    };
    check();
    // Once more after the frame settles: on the first paint of a pick the
    // page's screen transform can still be moving into place.
    let frame = requestAnimationFrame(() => { frame = 0; check(); });
    const settle = setTimeout(check, 250);
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; check(); });
    };
    viewer.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewer.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, [node, key, current]);
  return places[current];
}
