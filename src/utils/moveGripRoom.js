// The finger's Move grip stands above the pick and the rotate grabber below
// (KAL-968). When the view's own bars cover the spot below, rotate flips above
// (rotateGrabberRoom.js), right onto the grip; and at the top of a page the
// settings strip hid the grip. So the grip takes the first of these spots that
// is in sight and clear of the rotate grabber.
import { useEffect, useState } from 'react';
import { grabberSpotFree } from './rotateGrabberRoom.js';

/** Far enough beside the rotate grabber that a finger's two pads never meet. */
export const MOVE_GRIP_SIDE_PX = 44;

/** `above` the pick or below it, `side` in screen pixels off its middle. */
export const MOVE_GRIP_SPOTS = [
  { above: true, side: 0 },
  { above: true, side: MOVE_GRIP_SIDE_PX },
  { above: true, side: -MOVE_GRIP_SIDE_PX },
  { above: false, side: 0 },
  { above: false, side: MOVE_GRIP_SIDE_PX },
  { above: false, side: -MOVE_GRIP_SIDE_PX },
];

/**
 * The index of the spot to use. `points` are the spots' centres on screen,
 * `rotate` the rotate grabber's ({ x, y }) or null. It never asks where the
 * grip is now, so it can't flip back and forth. No spot free: the first one.
 */
export function pickMoveGripSpot({ points, rotate = null, radius = 12, spotFree }) {
  const clear = (p) => !rotate || Math.hypot(p.x - rotate.x, p.y - rotate.y) >= MOVE_GRIP_SIDE_PX - 2;
  const free = points.findIndex((p) => clear(p) && spotFree(p.x, p.y, radius));
  if (free >= 0) return free;
  return Math.max(0, points.findIndex(clear));
}

/**
 * The spot for the grip drawn in `node`. `placements` are the spots' centres
 * in page units ({ x, y }), `key` changes when they do.
 */
export function useMoveGripSpot(node, placements, key) {
  const [spot, setSpot] = useState(0);
  useEffect(() => {
    const viewer = node?.closest?.('.survey-pdfjs-viewer');
    const page = node?.parentNode;
    if (!viewer || typeof page?.getScreenCTM !== 'function') return undefined;
    const doc = node.ownerDocument;
    const check = () => {
      const ctm = page.getScreenCTM();
      if (!ctm) return;
      const points = placements.map(({ x, y }) => ({ x: ctm.a * x + ctm.c * y + ctm.e, y: ctm.b * x + ctm.d * y + ctm.f }));
      const box = viewer.querySelector('[data-rotation-handle="mtr"] > circle')?.getBoundingClientRect();
      const rotate = box && box.width > 0 ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
      setSpot(pickMoveGripSpot({
        points,
        rotate,
        radius: node.querySelector('circle')?.getBoundingClientRect().height / 2 || 12,
        spotFree: (x, y, r) => grabberSpotFree(doc, viewer, x, y, r),
      }));
    };
    // After the rotate grabber has picked its own side: it looks on the next
    // frame, and once more 250 ms after a pick.
    let frame = 0;
    const soon = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { frame = 0; check(); }); });
    };
    soon();
    const settle = setTimeout(check, 300);
    viewer.addEventListener('scroll', soon, { passive: true });
    return () => {
      viewer.removeEventListener('scroll', soon);
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
    // `placements` is a new array each render; `key` stands for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, key]);
  return spot;
}
