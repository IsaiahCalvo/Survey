// Hold to shape, then keep holding and drag (Drawboard PDF, "Advanced ink"):
// once a stroke has snapped to a shape, moving the same finger or pen
// reshapes it instead of turning it back into ink. A line or arrow pivots on
// its start and stretches to the finger; a closed shape grows, shrinks and
// turns about its centre, so the spot the finger held follows the finger.
//
// Shared by Survey (src/utils/heldShapeAdjust.js) and Walkthru (a byte copy
// at apps/web/src/vendor/survey-geometry/heldShapeAdjust.js). Change both.

/** A turn this close (degrees) to a right angle (for a line, to 45) lands on it. */
export const HELD_SHAPE_SNAP_DEG = 4;
const MIN_SCALE = 0.1;
const MIN_REACH = 4;

const isPoint = (p) => Boolean(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
const turnDegrees = (deg) => ((deg % 360) + 360) % 360;

function pivotOf(fit) {
  if (fit.kind === 'line' || fit.kind === 'arrow') return fit.start;
  if (fit.vertices) {
    const n = fit.vertices.length;
    return { x: fit.vertices.reduce((sum, p) => sum + p.x, 0) / n, y: fit.vertices.reduce((sum, p) => sum + p.y, 0) / n };
  }
  return { x: (fit.start.x + fit.end.x) / 2, y: (fit.start.y + fit.end.y) / 2 };
}

function snapTurn(direction, turn, step = 90) {
  const after = direction + turn;
  const right = Math.round(after / step) * step;
  return Math.abs(after - right) <= HELD_SHAPE_SNAP_DEG ? turn + (right - after) : turn;
}

/**
 * The snapped shape `fit` reshaped so the point the finger held when it
 * snapped (`grab`) moves to the finger now (`point`). Page units throughout.
 * Returns `fit` itself when the move cannot be read (no shape, finger on the
 * pivot). A rect or ellipse keeps its own box and carries its turn as
 * `angle` (degrees, about the box centre, 0 dropped).
 */
export function adjustHeldShape(fit, grab, point) {
  if (!fit || !isPoint(grab) || !isPoint(point)) return fit;
  const pivot = pivotOf(fit);
  const from = { x: grab.x - pivot.x, y: grab.y - pivot.y };
  const to = { x: point.x - pivot.x, y: point.y - pivot.y };
  const reach = Math.hypot(from.x, from.y);
  if (reach < MIN_REACH || Math.hypot(to.x, to.y) < MIN_REACH) return fit;
  const scale = Math.max(MIN_SCALE, Math.hypot(to.x, to.y) / reach);
  let turn = (Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x)) * 180 / Math.PI;
  const box = fit.kind === 'rect' || fit.kind === 'ellipse';
  if (fit.kind === 'line' || fit.kind === 'arrow') {
    const direction = Math.atan2(fit.end.y - fit.start.y, fit.end.x - fit.start.x) * 180 / Math.PI;
    turn = snapTurn(direction, turn, 45);
  } else if (box) {
    turn = snapTurn(fit.angle || 0, turn);
  } else {
    // A triangle or polygon keeps the way it was drawn while it grows.
    turn = snapTurn(0, turn);
  }
  const radians = turn * Math.PI / 180;
  const cos = Math.cos(radians) * scale;
  const sin = Math.sin(radians) * scale;
  const move = (p) => {
    const x = p.x - pivot.x;
    const y = p.y - pivot.y;
    return { x: pivot.x + x * cos - y * sin, y: pivot.y + x * sin + y * cos };
  };
  const grow = (p) => ({ x: pivot.x + (p.x - pivot.x) * scale, y: pivot.y + (p.y - pivot.y) * scale });

  if (fit.vertices) return { ...fit, vertices: fit.vertices.map(move) };
  if (box) {
    const angle = Math.round(turnDegrees((fit.angle || 0) + turn) * 100) / 100;
    const next = { ...fit, start: grow(fit.start), end: grow(fit.end) };
    if (angle && angle !== 360) next.angle = angle;
    else delete next.angle;
    return next;
  }
  const next = { ...fit, start: { ...fit.start }, end: move(fit.end) };
  if (Array.isArray(fit.wings)) next.wings = fit.wings.map(move);
  return next;
}

/** A rect or ellipse outline turned by its fit's `angle`; other outlines as they are. */
export function turnHeldShapeOutline(points, fit) {
  if (!Array.isArray(points) || !fit?.angle || (fit.kind !== 'rect' && fit.kind !== 'ellipse')) return points;
  const cx = (fit.start.x + fit.end.x) / 2;
  const cy = (fit.start.y + fit.end.y) / 2;
  const radians = fit.angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return points.map((p) => ({
    x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
    y: cy + (p.x - cx) * sin + (p.y - cy) * cos,
  }));
}
