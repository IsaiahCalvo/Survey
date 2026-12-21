/** How long the pen must rest at the end of a stroke. */
export const SMART_INK_HOLD_MS = 450;
/** How far (screen px) the pen may drift while resting. */
export const SMART_INK_STILL_PX = 6;

import { turnHeldShapeOutline } from './heldShapeAdjust.js';

const MIN_LINE_LENGTH = 20; // page units
const MIN_BOX_SIDE = 12;
const ELLIPSE_STEPS = 64;

function bounds(points) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function strokeLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}

// Mean distance from the points to the box outline.
function rectError(points, b) {
  let sum = 0;
  for (const p of points) {
    const inside = p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
    const toEdge = inside
      ? Math.min(p.x - b.minX, b.maxX - p.x, p.y - b.minY, b.maxY - p.y)
      : Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minY - p.y, 0, p.y - b.maxY));
    sum += toEdge;
  }
  return sum / points.length;
}

// Mean distance from the points to the ellipse inside the box (radial guess).
function ellipseError(points, b) {
  const a = b.width / 2;
  const c = b.height / 2;
  const cx = b.minX + a;
  const cy = b.minY + c;
  let sum = 0;
  for (const p of points) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const r = Math.hypot(dx / a, dy / c);
    if (!r) { sum += Math.min(a, c); continue; }
    // Where the ray through p meets the ellipse, and how far p is from it.
    sum += Math.hypot(dx, dy) * Math.abs(1 - 1 / r);
  }
  return sum / points.length;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function corners(points, tolerance) {
  const retained = new Set([0, points.length - 1]);
  const spans = [[0, points.length - 1]];
  while (spans.length) {
    const [start, end] = spans.pop();
    let furthest = tolerance;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const error = distanceToSegment(points[i], points[start], points[end]);
      if (error > furthest) {
        furthest = error;
        index = i;
      }
    }
    if (index !== -1) {
      retained.add(index);
      spans.push([start, index], [index, end]);
    }
  }
  return points.filter((_, index) => retained.has(index));
}

function fitTriangle(points, size, length) {
  const loop = [...points, points[0]];
  const vertices = corners(loop, size * 0.07).slice(0, -1);
  if (vertices.length === 4 && distanceToSegment(vertices[0], vertices[3], vertices[1]) < size * 0.07) {
    vertices.shift();
  }
  if (vertices.length !== 3) return null;
  const [a, b, c] = vertices;
  const perimeter = distance(a, b) + distance(b, c) + distance(c, a);
  const areaTwice = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  if (areaTwice < size ** 2 * 0.15 || length > perimeter * 1.25
    || points.some((p) => Math.min(distanceToSegment(p, a, b), distanceToSegment(p, b, c),
      distanceToSegment(p, c, a)) > size * 0.07)) return null;
  return { kind: 'triangle', vertices };
}

function fitArrow(points) {
  const start = points[0];
  const tip = points.reduce((furthest, p) => distance(start, p) > distance(start, furthest) ? p : furthest);
  const shaft = distance(start, tip);
  if (shaft < MIN_LINE_LENGTH) return null;
  const path = corners(points, Math.max(2, shaft * 0.035));
  if (path.length !== 5 || distance(path[1], path[3]) > shaft * 0.12) return null;
  const end = path[1];
  const axisX = (end.x - start.x) / shaft;
  const axisY = (end.y - start.y) / shaft;
  const wings = [path[2], path[4]].map((wing) => {
    const x = wing.x - end.x;
    const y = wing.y - end.y;
    return { back: -(x * axisX + y * axisY), side: x * axisY - y * axisX };
  });
  if (wings[0].side * wings[1].side >= 0 || wings.some(({ back, side }) =>
    back < shaft * 0.06 || back > shaft * 0.45 || Math.abs(side) < back * 0.25 || Math.abs(side) > back * 2)) return null;
  return { kind: 'arrow', start, end, wings: [path[2], path[4]] };
}

export const HOLD_TO_SHAPE_KEY = 'survey:hold-to-shape';

function readHoldToShapePreference() {
  try { return globalThis.localStorage?.getItem(HOLD_TO_SHAPE_KEY) !== 'false'; } catch { return true; }
}

export function setHoldToShapeEnabled(enabled) {
  try { globalThis.localStorage?.setItem(HOLD_TO_SHAPE_KEY, String(enabled)); } catch { /* keep the session preference */ }
  sessionPreference = enabled;
}

let sessionPreference = readHoldToShapePreference();
export function isHoldToShapeEnabled() {
  return sessionPreference;
}

/**
 * The shape a stroke looks like, or null to keep it as ink.
 * For straight and box fits, returns { kind: 'line' | 'rect' | 'ellipse', start, end } in page units:
 * a line's two ends, or the two corners of the shape's box.
 */
export function fitStroke(points, { lineOnly = false } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  const length = strokeLength(points);
  if (length < MIN_LINE_LENGTH) return null;

  // Straight: every point near the start-end chord, and the stroke not much
  // longer than the chord (a back-and-forth scribble is not a line).
  if (chord >= MIN_LINE_LENGTH && length <= chord * 1.25) {
    const tolerance = Math.max(4, chord * 0.06);
    if (points.every((p) => distanceToSegment(p, first, last) <= tolerance)) {
      return { kind: 'line', start: { x: first.x, y: first.y }, end: { x: last.x, y: last.y } };
    }
  }
  if (lineOnly) return null;
  const arrow = fitArrow(points);
  if (arrow) return arrow;

  // Closed: the stroke comes back near where it began and goes round.
  const b = bounds(points);
  const size = Math.max(b.width, b.height);
  if (Math.min(b.width, b.height) < MIN_BOX_SIDE) return null;
  if (chord > size * 0.3) return null;
  const triangle = fitTriangle(points, size, length);
  if (triangle) return triangle;
  const boxPerimeter = 2 * (b.width + b.height);
  if (length < boxPerimeter * 0.75 || length > boxPerimeter * 1.25) return null;
  const rectErr = rectError(points, b);
  const ellipseErr = ellipseError(points, b);
  const best = Math.min(rectErr, ellipseErr);
  // A messy loop that fits neither well stays ink.
  if (best > Math.min(b.width, b.height) * 0.12) return null;
  return {
    kind: rectErr <= ellipseErr ? 'rect' : 'ellipse',
    start: { x: b.minX, y: b.minY },
    end: { x: b.maxX, y: b.maxY },
  };
}

/** Outline points for the snapped preview, drawn by the live stroke's polyline. */
export function fittedPreviewPoints(fit) {
  if (!fit) return null;
  const { start: s, end: e } = fit;
  if (fit.kind === 'line') return [s, e];
  if (fit.kind === 'arrow') return [s, e, fit.wings[0], e, fit.wings[1]];
  if (fit.kind === 'triangle') return [...fit.vertices, fit.vertices[0]];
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
