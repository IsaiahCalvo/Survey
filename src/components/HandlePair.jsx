/**
 * HandlePair.jsx - the rotate handle and the finger's Move grip, drawn as ONE
 * pair (owner 2026-12-30, KAL-1063: they "need to be next to each other
 * always"). Where the pair stands is utils/moveGripRoom.js.
 *
 * The rotate handle belongs to the selection overlay, the Move press to the
 * page layer. The layer hands its press down with MoveGripProvider, and
 * whatever draws a rotate handle draws the grip beside it. A pick with no
 * rotate handle (a line, a callout) gets the grip alone, from LoneMoveGrip.
 */
import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import rotateIconSvg from '../assets/rotate-icon.svg';
import moveIconSvg from '../assets/move-icon.svg';
import { HANDLE_EDGE, HANDLE_FILL } from '../utils/handleStyle';
import { getHandleZoomScale } from '../utils/selectionHandleVisibility.js';
import { ROTATE_HANDLE_CURSOR } from '../utils/handleCursors.js';
import { BOX_MOVE_GRIP_HIT_PX } from '../utils/boxDragMove.js';
import { counterGripPlaces, handlePairGap, handlePairPlaces, useHandlePairPlace } from '../utils/moveGripRoom.js';

const MoveGripContext = createContext(null);

function createPairStore() {
  let pairs = 0;
  const listeners = new Set();
  const change = (by) => { pairs += by; listeners.forEach((listener) => listener()); };
  return {
    add() { change(1); return () => change(-1); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    count: () => pairs,
  };
}

/** `press` starts the move; null while the pick has no grip (a mouse, a lock). */
export function MoveGripProvider({ press = null, children }) {
  const [store] = useState(createPairStore);
  const value = useMemo(() => ({ press, store }), [press, store]);
  return <MoveGripContext.Provider value={value}>{children}</MoveGripContext.Provider>;
}

/** The press for a grip drawn beside a rotate handle, or null for no grip. */
function usePairedGrip() {
  const context = useContext(MoveGripContext);
  const press = context?.press ?? null;
  const store = context?.store;
  const paired = Boolean(press);
  useLayoutEffect(() => (paired ? store.add() : undefined), [paired, store]);
  return press;
}

// While the page zooms the pair keeps its distance from the frame's edge and
// its own gap: the group scales about that edge (styles.css).
function PairGroup({ nodeRef, origin, children }) {
  return (
    <g ref={nodeRef} data-handle-pair="true" style={{ transformOrigin: `${origin.x}px ${origin.y}px` }}>
      {children}
    </g>
  );
}

/** The grip itself: the rotate handle's twin. `turn` undoes the frame's own turn, so its arrows stay upright. */
function MoveGrip({ at, radius, icon, inverseScale, turn = 0, onPointerDown }) {
  const hit = Math.max(BOX_MOVE_GRIP_HIT_PX * inverseScale, radius * 2);
  return (
    <g
      data-box-move-grip="true"
      role="button"
      aria-label="Move"
      transform={turn ? `rotate(${-turn}, ${at.x}, ${at.y})` : undefined}
      style={{ cursor: 'move', pointerEvents: 'all', touchAction: 'none' }}
      onPointerDown={onPointerDown}
    >
      {/* Invisible catch area, drawn first so the disc wins where they meet. */}
      <rect x={at.x - hit / 2} y={at.y - hit / 2} width={hit} height={hit} rx={hit / 2} fill="transparent" stroke="none" />
      <circle
        cx={at.x}
        cy={at.y}
        r={radius}
        fill={HANDLE_FILL}
        stroke={HANDLE_EDGE}
        strokeWidth={getHandleZoomScale(inverseScale)}
        style={{ filter: `drop-shadow(0 ${radius / 10}px ${radius / 2}px rgba(0,0,0,0.25))` }}
      />
      <image href={moveIconSvg} x={at.x - icon / 2} y={at.y - icon / 2} width={icon} height={icon} pointerEvents="none" />
    </g>
  );
}

/**
 * The rotate handle of a selection frame, with the Move grip beside it for a
 * finger. Drawn inside the frame's turned group: `top` and `bottom` are the
 * middles of its edges, `centre` its turning point, `turn` its turn on screen.
 */
export function RotateMoveHandles({
  top,
  bottom,
  offset,
  centre,
  turn = 0,
  metrics,
  inverseScale = 1,
  handleScale = inverseScale,
  onRotatePress,
  renderHitPad,
}) {
  const pressMove = usePairedGrip();
  const [node, setNode] = useState(null);
  const gap = handlePairGap({ inverseScale, handleScale });
  const place = useHandlePairPlace(
    node,
    handlePairPlaces({ top, bottom, offset, gap, move: Boolean(pressMove) }),
    metrics.rotationR,
    `${top.x},${top.y},${bottom.x},${bottom.y},${offset},${turn},${inverseScale},${Boolean(pressMove)}`,
  );
  const { rotate, move } = place;
  const icon = metrics.rotationIconSize;
  return (
    <PairGroup nodeRef={setNode} origin={place.edge}>
      <g
        className="rotation-handle"
        data-rotation-handle="mtr"
        data-rotate-side={place.above ? 'above' : 'below'}
        // The turning point, so the selection quick bar can tell which side
        // the handle (and its degree box) is on.
        data-turn-cx={centre.x}
        data-turn-cy={centre.y}
      >
        {/* Invisible hit pad, the same grab area rule as the resize grabbers. */}
        {renderHitPad('mtr', rotate, ROTATE_HANDLE_CURSOR)}
        <circle
          cx={rotate.x}
          cy={rotate.y}
          r={metrics.rotationR}
          fill={HANDLE_FILL}
          stroke={HANDLE_EDGE}
          strokeWidth={1 * handleScale}
          style={{
            filter: `drop-shadow(0 ${1 * handleScale}px ${5 * handleScale}px rgba(0,0,0,0.25))`,
            cursor: ROTATE_HANDLE_CURSOR,
            pointerEvents: 'auto',
          }}
          onPointerDown={onRotatePress}
        />
        <image href={rotateIconSvg} x={rotate.x - icon / 2} y={rotate.y - icon / 2} width={icon} height={icon} style={{ pointerEvents: 'none' }} />
      </g>
      {move && (
        <MoveGrip at={move} radius={metrics.rotationR} icon={icon} inverseScale={inverseScale} turn={turn} onPointerDown={pressMove} />
      )}
    </PairGroup>
  );
}

/** A counter pin's grip, beside the rotate handle at `rotate` past the pin's point. */
export function CounterMoveGrip({ centre, rotate, pinRadius, radius, icon, hidden = false, inverseScale = 1, handleScale = inverseScale }) {
  const pressMove = usePairedGrip();
  const [node, setNode] = useState(null);
  const gap = handlePairGap({ inverseScale, handleScale });
  const { move } = useHandlePairPlace(
    node,
    counterGripPlaces({ centre, rotate, gap, clearance: pinRadius + radius + 4 * handleScale }),
    radius,
    `${rotate.x},${rotate.y},${inverseScale}`,
  );
  if (!pressMove || hidden) return null;
  return (
    <PairGroup nodeRef={setNode} origin={rotate}>
      <MoveGrip at={move} radius={radius} icon={icon} inverseScale={inverseScale} onPointerDown={pressMove} />
    </PairGroup>
  );
}

/**
 * The grip for a pick with no rotate handle. `above` and `below` are
 * boxMoveGripPlacement's results for the two sides of the pick.
 */
export function LoneMoveGrip({ above, below, inverseScale = 1, handleScale = inverseScale }) {
  const { press, store } = useContext(MoveGripContext);
  const paired = useSyncExternalStore(store.subscribe, store.count) > 0;
  const [node, setNode] = useState(null);
  const gap = handlePairGap({ inverseScale, handleScale });
  const place = useHandlePairPlace(
    node,
    handlePairPlaces({
      top: { x: above.cx, y: above.anchorY },
      bottom: { x: below.cx, y: below.anchorY },
      offset: below.cy - below.anchorY,
      gap,
      rotate: false,
    }),
    below.r,
    `${above.cx},${above.cy},${below.cy},${inverseScale}`,
  );
  if (paired || !press) return null;
  return (
    <PairGroup nodeRef={setNode} origin={place.edge}>
      <MoveGrip at={place.move} radius={below.r} icon={below.icon} inverseScale={inverseScale} onPointerDown={press} />
    </PairGroup>
  );
}
