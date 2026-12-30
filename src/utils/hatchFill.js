// Nightly 'hatch-fill' (Drawboard PDF: shape fill > Hatch): a rectangle,
// ellipse, polygon or cloud can carry a line pattern inside it, over its fill
// colour. The pattern is stored as data.hatch = { pattern } and drawn in the
// shape's border colour.
//
// The lines are worked out here once, in page space, already cut to the
// shape's outline, so the page (SVG), the print and the PDF export all draw
// the very same segments. They turn with the shape and stay put as it moves:
// they are laid out from the shape itself (hatchLines.js), a cloud's from its
// bumps.
import { resolveCloudAnnotationGeometry, sampleCloudCommands } from './cloudAnnotationGeometry.js';
import { HATCH_ANGLES, hatchLines } from './hatchLines.js';

export const HATCH_PATTERNS = Object.freeze([
  { id: 'diagonal', label: 'Diagonal lines', icon: 'hatchDiagonal' },
  { id: 'back-diagonal', label: 'Back diagonal lines', icon: 'hatchBackDiagonal' },
  { id: 'crosshatch', label: 'Crosshatch', icon: 'hatchCross' },
  { id: 'horizontal', label: 'Horizontal lines', icon: 'hatchHorizontal' },
  { id: 'vertical', label: 'Vertical lines', icon: 'hatchVertical' },
  { id: 'grid', label: 'Grid', icon: 'hatchGrid' },
]);
export const HATCH_SPACING = 6; // page units (pt) between lines, near enough: see hatchLines.js
export const HATCH_LINE_WIDTH = 0.75;

const BY_ID = new Map(HATCH_PATTERNS.map((p) => [p.id, p]));
const n = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

/** 'rect' | 'ellipse' | 'polygon' when this mark can hold a hatch, else null. */
export function hatchShapeKind(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const data = obj.data || {};
  if (data.type === 'note' || data.type === 'counter' || data.type === 'text-markup' || data.measure?.kind) return null;
  if (data.link || data.type === 'link') return null;
  if (obj.globalCompositeOperation === 'multiply') return null; // highlight boxes
  const type = String(obj.type || '').toLowerCase();
  if (type === 'rect') return 'rect';
  if (type === 'ellipse' || type === 'circle') return 'ellipse';
  if (type === 'polygon') return 'polygon';
  return null;
}

/** The mark's pattern id, or null. */
export function hatchPatternOf(obj) {
  const id = obj?.data?.hatch?.pattern;
  return hatchShapeKind(obj) && BY_ID.has(id) ? id : null;
}

/** The mark with this pattern (null / unknown clears it). A new object. */
export function applyHatch(obj, pattern) {
  if (!hatchShapeKind(obj)) return obj;
  const data = { ...(obj.data || {}) };
  if (BY_ID.has(pattern)) data.hatch = { pattern };
  else delete data.hatch;
  return { ...obj, data };
}

const rotateAbout = (point, center, deg) => {
  if (!deg) return point;
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return { x: center.x + dx * c - dy * s, y: center.y + dx * s + dy * c };
};

/** The shape's outline in page space (a closed point list), as the page draws it. */
export function hatchOutline(obj) {
  const kind = hatchShapeKind(obj);
  const angle = n(obj?.angle);
  if (kind === 'rect') {
    const w = Math.abs(n(obj.width) * n(obj.scaleX, 1));
    const h = Math.abs(n(obj.height) * n(obj.scaleY, 1));
    const left = n(obj.left);
    const top = n(obj.top);
    const center = { x: left + w / 2, y: top + h / 2 };
    return [
      { x: left, y: top }, { x: left + w, y: top }, { x: left + w, y: top + h }, { x: left, y: top + h },
    ].map((p) => rotateAbout(p, center, angle));
  }
  if (kind === 'ellipse') {
    const round = obj.type === 'circle' || obj.radius != null;
    const rx = Math.abs(n(round ? obj.radius : obj.rx) * n(obj.scaleX, 1));
    const ry = Math.abs(n(round ? obj.radius : obj.ry) * n(obj.scaleY, 1));
    const center = { x: n(obj.left) + rx, y: n(obj.top) + ry };
    return Array.from({ length: 72 }, (_, i) => {
      const t = (i / 72) * Math.PI * 2;
      return rotateAbout({ x: center.x + Math.cos(t) * rx, y: center.y + Math.sin(t) * ry }, center, angle);
    });
  }
  if (kind === 'polygon') {
    const points = Array.isArray(obj.points) ? obj.points : [];
    if (points.length < 3) return [];
    const sx = n(obj.scaleX, 1);
    const sy = n(obj.scaleY, 1);
    const ox = n(obj.pathOffset?.x);
    const oy = n(obj.pathOffset?.y);
    const xs = points.map((p) => n(p?.x));
    const ys = points.map((p) => n(p?.y));
    const rc = {
      x: sx * ((Math.min(...xs) + Math.max(...xs)) / 2 - ox),
      y: sy * ((Math.min(...ys) + Math.max(...ys)) / 2 - oy),
    };
    const left = n(obj.left);
    const top = n(obj.top);
    return points.map((p) => {
      const local = rotateAbout({ x: sx * (n(p?.x) - ox), y: sy * (n(p?.y) - oy) }, rc, angle);
      return { x: local.x + left, y: local.y + top };
    });
  }
  return [];
}

/**
 * A cloud's edge as one closed ring, bump after bump, in the frame its
 * geometry is built in (the shape's own corner, not turned).
 */
export const hatchCloudOutline = (geometry) => (geometry?.outlineRuns || [])
  .flatMap((run) => sampleCloudCommands(run, 4).flat());

/**
 * Lines of `pattern` inside the closed outline: [{ x1, y1, x2, y2 }] in page
 * space. `turn` (degrees) turns the pattern with the shape, `border` is how
 * thick its outline is drawn, `cloud` says the outline is a cloud's bumps.
 */
export function hatchSegments(outline, pattern, { turn = 0, spacing = HATCH_SPACING, border = 0, cloud = false } = {}) {
  if (!BY_ID.has(pattern)) return [];
  return hatchLines(outline, HATCH_ANGLES[pattern], { turn, spacing, border, line: HATCH_LINE_WIDTH, solid: cloud });
}

const isClear = (stroke) => !stroke || stroke === 'transparent' || stroke === 'none' || /^rgba\([^)]*,\s*0(\.0+)?\s*\)$/i.test(stroke);

/** How thick the shape's border shows, 0 when it has none. */
export const hatchBorder = (obj) => (isClear(typeof obj?.stroke === 'string' ? obj.stroke.trim() : '') ? 0 : Math.max(0, n(obj.strokeWidth)));

/** The colour the lines are drawn in: the border's, or black when it has none. */
// '#f00', '#ff0000', 'rgb(…)', 'rgba(…)' → { r, g, b, a } (0-255, alpha 0-1), else null.
function parseColor(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  let m = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (m) {
    const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: 1 };
  }
  m = raw.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] == null ? 1 : Number(m[4]) };
  return null;
}

export function hatchColor(obj) {
  const raw = typeof obj?.stroke === 'string' ? obj.stroke.trim() : '';
  const line = isClear(raw) ? '#000000' : raw;
  // #1662: a shape filled in its own border colour (a red rectangle with a
  // solid red fill) drew red lines on red: the pattern was there but could
  // not be seen. Then the lines take black or white, whichever stands off
  // the fill.
  const fill = parseColor(obj?.fill);
  const ink = parseColor(line);
  if (fill && ink && fill.a >= 0.5) {
    const close = Math.abs(fill.r - ink.r) + Math.abs(fill.g - ink.g) + Math.abs(fill.b - ink.b) < 60;
    if (close) {
      const luminance = (0.2126 * fill.r + 0.7152 * fill.g + 0.0722 * fill.b) / 255;
      return luminance > 0.5 ? '#000000' : '#ffffff';
    }
  }
  return line;
}

/** Everything a renderer needs: { segments, color, width, opacity } or null. */
export function hatchPaint(obj) {
  const pattern = hatchPatternOf(obj);
  if (!pattern) return null;
  const cloud = resolveCloudAnnotationGeometry(obj);
  let segments;
  if (cloud) {
    // The bumps are built unturned at the shape's corner: lay the lines there,
    // then put them where the cloud is drawn.
    const place = (x, y) => {
      const p = rotateAbout({ x, y }, cloud.pivot, cloud.angle);
      return { x: p.x + cloud.origin.x, y: p.y + cloud.origin.y };
    };
    segments = hatchSegments(hatchCloudOutline(cloud), pattern, { border: hatchBorder(obj), cloud: true }).map((s) => {
      const a = place(s.x1, s.y1);
      const b = place(s.x2, s.y2);
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    });
  } else {
    segments = hatchSegments(hatchOutline(obj), pattern, { turn: n(obj.angle), border: hatchBorder(obj) });
  }
  if (segments.length === 0) return null;
  return {
    segments,
    color: hatchColor(obj),
    width: HATCH_LINE_WIDTH,
    opacity: Math.max(0, Math.min(1, n(obj.opacity, 1))),
  };
}

/** SVG path data for the segments. */
export const hatchPathData = (segments) => segments
  .map((s) => `M${s.x1.toFixed(2)} ${s.y1.toFixed(2)}L${s.x2.toFixed(2)} ${s.y2.toFixed(2)}`)
  .join('');
