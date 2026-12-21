/**
 * Smooth freehand ink (pen, highlighter, tape) the way Drawboard's phone app
 * draws it: a curve through every sample, not straight runs between them.
 *
 * A finger on a phone reports about 60 samples a second, so a quick circle
 * is only 20 or so points and drew as a visible polygon (16° corners at each
 * sample). The curve here is a centripetal Catmull-Rom spline: it passes
 * through every sample (a hand-drawn corner keeps its tip), never loops or
 * overshoots inside a segment, and is cut into short pieces only where the
 * line bends, so a straight run stays two points.
 *
 * The live preview and the saved ink use the same call, so a stroke does not
 * change shape when the finger lifts.
 */

const ALPHA = 0.5; // centripetal
const MAX_BEND_DEG = 4; // a bend under this reads as a curve at any zoom
const MAX_PIECES = 8;
const MIN_SEGMENT = 0.75; // page units; shorter runs need no curve
// A sample where the line turns this much is a corner the hand meant (the
// tips of a W, a tick): the curve stops there, so the tip stays sharp and the
// straight legs beside it stay straight.
const CORNER_DEG = 75;

function turnDeg(a, b, c) {
  const a1 = Math.atan2(b.y - a.y, b.x - a.x);
  const a2 = Math.atan2(c.y - b.y, c.x - b.x);
  let t = Math.abs(a2 - a1) * (180 / Math.PI);
  if (t > 180) t = 360 - t;
  return t;
}

function knot(t, p, q) {
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  return t + Math.max(1e-6, d ** ALPHA);
}

function lerp(p, q, s) {
  return { x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s };
}

// Point on the centripetal Catmull-Rom segment p1→p2 at fraction u (0..1).
function catmullRom(p0, p1, p2, p3, u) {
  const t0 = 0;
  const t1 = knot(t0, p0, p1);
  const t2 = knot(t1, p1, p2);
  const t3 = knot(t2, p2, p3);
  const t = t1 + (t2 - t1) * u;
  const a1 = lerp(p0, p1, (t - t0) / (t1 - t0));
  const a2 = lerp(p1, p2, (t - t1) / (t2 - t1));
  const a3 = lerp(p2, p3, (t - t2) / (t3 - t2));
  const b1 = lerp(a1, a2, (t - t0) / (t2 - t0));
  const b2 = lerp(a2, a3, (t - t1) / (t3 - t1));
  return lerp(b1, b2, (t - t1) / (t2 - t1));
}

/**
 * Points of the smoothed line, in the same units as `points`. Every input
 * point is kept, in order; only plain {x, y} come back. Fewer than three
 * points come back as they are.
 */
export function smoothInkCenterline(points) {
  if (!Array.isArray(points)) return points;
  const pts = points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 3) return pts.map((p) => ({ x: p.x, y: p.y }));
  const n = pts.length;
  const corner = pts.map((p, i) => i === 0 || i === n - 1 || turnDeg(pts[i - 1], p, pts[i + 1]) >= CORNER_DEG);
  const out = [{ x: pts[0].x, y: pts[0].y }];
  for (let i = 0; i < n - 1; i += 1) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    // At an end or a corner the neighbour is mirrored, so the run leaves it
    // in a straight line instead of curving round the tip.
    const p0 = corner[i] ? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y } : pts[i - 1];
    const p3 = corner[i + 1] ? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y } : pts[i + 2];
    const length = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const bend = Math.max(
      corner[i] ? 0 : turnDeg(p0, p1, p2),
      corner[i + 1] ? 0 : turnDeg(p1, p2, p3),
    );
    const pieces = length < MIN_SEGMENT
      ? 1
      : Math.min(MAX_PIECES, Math.max(1, Math.ceil(bend / MAX_BEND_DEG)));
    for (let k = 1; k < pieces; k += 1) {
      const q = catmullRom(p0, p1, p2, p3, k / pieces);
      if (Number.isFinite(q.x) && Number.isFinite(q.y)) out.push(q);
    }
    out.push({ x: p2.x, y: p2.y });
  }
  return out;
}
