import { turnHeldShapeOutline } from './heldShapeAdjust.js';
import { readShape } from './shapeReader.js';

/** How long the pen must rest at the end of a stroke. */
export const SMART_INK_HOLD_MS = 450;
/** How far (screen px) the pen may drift while resting. */
export const SMART_INK_STILL_PX = 6;
/** The rest is looked at this often, so a busy phone shows. */
const LOOK_MS = 75;
/** A look that comes this late means the app was too busy to see the pen. */
const LATE_MS = 50;

/**
 * Watches one pen stroke for a rest. Call `move` with each screen point and
 * `stop` when the stroke ends. After SMART_INK_HOLD_MS of rest it calls
 * `onRest`, which returns whether the stroke read as a shape; if not, the
 * pen has to move on and rest again.
 *
 * The pen rests while it stays within SMART_INK_STILL_PX of where it is now,
 * so a hand's shake does not start the wait again.
 *
 * Time in which the app was too busy to look does not count as rest: the pen
 * may have moved on or lifted, with that news still waiting its turn. A quick
 * line on a slow phone turned into a Line shape that way.
 */
export function createHoldWatch(onRest) {
  let trail = []; // where the pen has been, newest last, as far back as a rest looks
  let timer = 0;
  let due = 0; // when the next look should come
  let spent = null; // the rest that made no shape
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < SMART_INK_STILL_PX;
  const look = (wait) => {
    due = Date.now() + Math.min(wait, LOOK_MS);
    timer = setTimeout(check, Math.min(wait, LOOK_MS));
  };
  const check = () => {
    timer = 0;
    const late = Date.now() - due;
    if (late > LATE_MS) for (const at of trail) at.t += late;
    const last = trail[trail.length - 1];
    let since = last.t;
    for (let i = trail.length - 1; i >= 0 && near(trail[i], last); i -= 1) since = trail[i].t;
    const left = SMART_INK_HOLD_MS - (Date.now() - since);
    if (left > 0) look(left);
    else if (!onRest()) { spent = last; trail = []; }
  };
  return {
    move(x, y) {
      const at = { x, y, t: Date.now() };
      if (spent && near(spent, at)) return;
      spent = null;
      trail.push(at);
      let old = 0;
      while (old < trail.length - 1 && trail[old + 1].t <= at.t - SMART_INK_HOLD_MS) old += 1;
      if (old) trail.splice(0, old);
      if (!timer) look(SMART_INK_HOLD_MS);
    },
    stop() {
      clearTimeout(timer);
      timer = 0;
      trail = [];
      spent = null;
    },
  };
}

const ELLIPSE_STEPS = 64;

/**
 * The shape a stroke looks like, or null to keep it as ink (shapeReader.js
 * does the reading, and lists what each kind carries). `scale` is screen px
 * per page unit: how big a shape must be is judged by what the hand drew.
 */
export function fitStroke(points, { lineOnly = false, scale = 1 } = {}) {
  return readShape(points, { lineOnly, scale });
}

/** The fit moved onto the page: tidying a shape by the edge can push it a little over. */
export function keepFitOnPage(fit, width, height) {
  const outline = fittedPreviewPoints(fit);
  if (!outline || !(width > 0) || !(height > 0)) return fit;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const inside = (low, high, size) => (low < 0 ? -low : high > size ? size - high : 0);
  const dx = inside(Math.min(...xs), Math.max(...xs), width);
  const dy = inside(Math.min(...ys), Math.max(...ys), height);
  if (!dx && !dy) return fit;
  const move = (p) => ({ x: p.x + dx, y: p.y + dy });
  const next = { ...fit };
  for (const end of ['start', 'end']) if (fit[end]) next[end] = move(fit[end]);
  for (const list of ['wings', 'vertices']) if (fit[list]) next[list] = fit[list].map(move);
  return next;
}

/** Outline points for the snapped preview, drawn by the live stroke's polyline. */
export function fittedPreviewPoints(fit) {
  if (!fit) return null;
  const { start: s, end: e } = fit;
  if (fit.kind === 'line') return [s, e];
  if (fit.kind === 'arrow') return [s, e, fit.wings[0], e, fit.wings[1]];
  if (fit.vertices) return [...fit.vertices, fit.vertices[0]];
  if (fit.kind === 'rect') return turnHeldShapeOutline([s, { x: e.x, y: s.y }, e, { x: s.x, y: e.y }, s], fit);
  const cx = (s.x + e.x) / 2;
  const cy = (s.y + e.y) / 2;
  const a = Math.abs(e.x - s.x) / 2;
  const c = Math.abs(e.y - s.y) / 2;
  const out = [];
  for (let i = 0; i <= ELLIPSE_STEPS; i += 1) {
    const t = (i / ELLIPSE_STEPS) * Math.PI * 2;
    out.push({ x: cx + a * Math.cos(t), y: cy + c * Math.sin(t) });
  }
  return turnHeldShapeOutline(out, fit);
}
