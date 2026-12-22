import { useState } from 'react';
import { MOVE_GRIP_SPOTS, useMoveGripSpot } from '../utils/moveGripRoom.js';

/**
 * Puts the finger's Move grip where it can be seen and grabbed
 * (moveGripRoom.js). `above` and `below` are boxMoveGripPlacement's results for
 * the two sides of the pick. Its own component, so a grip that changes sides
 * doesn't draw the whole page layer again. `children(grip, ref)` draws it;
 * `grip.originX` is the pick's middle, which a live pinch scales about.
 */
export default function MoveGripSpot({ above, below, inverseScale = 1, children }) {
  const [node, setNode] = useState(null);
  const spots = MOVE_GRIP_SPOTS.map((spot) => {
    const base = spot.above ? above : below;
    return { ...base, originX: base.cx, cx: base.cx + spot.side * inverseScale };
  });
  const spot = useMoveGripSpot(
    node,
    spots.map(({ cx, cy }) => ({ x: cx, y: cy })),
    `${above.cx},${above.cy},${below.cy},${inverseScale}`,
  );
  return children(spots[spot], setNode);
}
