/**
 * Line/arrow render-spec helpers.
 *
 * Pure-JS (no React, no JSX) — Node test runner can import directly.
 * The .jsx renderer (svgAnnotationRenderers.jsx) wraps these specs 1:1
 * via React.createElement, so visual output is locked here.
 *
 * Phase 15 contract:
 *   - LINE-01 / LINE-02: curved path branch + 1px render hysteresis.
 *   - ARROW-01 / ARROW-02: curved-arrow tangent via getCurveEndAngle at t=1.
 *   - ARROW-04: 6-style arrowhead dispatch with fallback + style override.
 *
 * Public API (consumed by tests/svgLineRenderer.test.mjs +
 * tests/renderArrowhead.test.mjs + src/utils/svgAnnotationRenderers.jsx):
 *   export function buildLineRenderSpec(obj): Spec
 *   export function buildArrowheadRenderSpec(style, tipX, tipY, angleDeg, color, sw): ArrowheadSpec
 *   export { ARROWHEAD_STYLES }  // re-exported from the Callout types module
 */

import {
  getCurvedPath,
  getCurveEndAngle,
  distanceToLineSegment,
} from './lineGeometry.js';
import {
  ARROWHEAD_STYLES,
  CALLOUT_LINE_STYLES,
  calloutLineDashArray,
  calloutLineStyleFromDash,
} from '../components/Callout/types.js';
import { isFeatureOn } from '../featureFlags.js';

// Re-exported (same pattern as ARROWHEAD_STYLES) so every render surface —
// SVG renderer, canvas painter, pdf-lib export/flatten, edit adapter — pulls
// the callout leader line-style vocabulary from one import site.
export {
  ARROWHEAD_STYLES,
  CALLOUT_LINE_STYLES,
  calloutLineDashArray,
  calloutLineStyleFromDash,
};

/**
 * Map a PDF /LE name onto the app's arrowhead styles, exactly as the spec and
 * Acrobat draw them (owner ruling 2026-09-04: the mark on screen must be what
 * the author drew):
 *   OpenArrow   → V-shape ("two short lines meeting at an acute angle", no base)
 *   ClosedArrow → solid triangle when the line has an interior colour (/IC),
 *                 hollow triangle when it has none
 *   Circle / Butt / Square / Diamond / Slash → themselves.
 * `hasInteriorColor` defaults to true so app-authored lines (which never carry
 * /IC) keep their classic filled head.
 */
export function pdfLineEndingToArrowheadStyle(value, { hasInteriorColor = true } = {}) {
  const ending = String(value || '').replace(/^\//, '');
  // Nightly 'line-endings': the reverse heads are drawn as themselves.
  if (ending === 'ROpenArrow' && isFeatureOn('line-endings')) return ARROWHEAD_STYLES.R_OPEN_ARROW;
  if (ending === 'RClosedArrow' && hasInteriorColor && isFeatureOn('line-endings')) return ARROWHEAD_STYLES.R_CLOSED_ARROW;
  if (ending === 'OpenArrow' || ending === 'ROpenArrow') return ARROWHEAD_STYLES.V_SHAPE;
  if (ending === 'ClosedArrow' || ending === 'RClosedArrow') {
    return hasInteriorColor ? ARROWHEAD_STYLES.SOLID_TRIANGLE : ARROWHEAD_STYLES.OPEN_TRIANGLE;
  }
  if (ending === 'Circle') return ARROWHEAD_STYLES.OPEN_CIRCLE;
  if (ending === 'Butt') return ARROWHEAD_STYLES.HORIZONTAL_LINE;
  if (ending === 'Square') return ARROWHEAD_STYLES.SQUARE;
  if (ending === 'Diamond') return ARROWHEAD_STYLES.DIAMOND;
  if (ending === 'Slash') return ARROWHEAD_STYLES.SLASH;
  return ARROWHEAD_STYLES.NONE;
}

/**
 * Resolve absolute endpoint coords from a Fabric.Line toJSON shape.
 * Fabric stores x1/y1/x2/y2 as offsets from the bounding box CENTER, and
 * left/top as the bounding box TOP-LEFT. This matches renderLine's existing
 * coordinate derivation (svgAnnotationRenderers.jsx:145-150) exactly so the
 * straight branch remains byte-identical pre-vs-post Phase 15.
 *
 * @param {object} obj - Fabric.Line toJSON output
 * @returns {{ start: {x:number, y:number}, end: {x:number, y:number} }}
 */
function getAbsoluteEndpoints(obj) {
  const centerX = (obj.left || 0) + (obj.width || 0) / 2;
  const centerY = (obj.top || 0) + (obj.height || 0) / 2;
  return {
    start: { x: centerX + (obj.x1 || 0), y: centerY + (obj.y1 || 0) },
    end: { x: centerX + (obj.x2 || 0), y: centerY + (obj.y2 || 0) },
  };
}

/**
 * Nightly 'line-endings': the mark carries data.lineEndingSet = 'drawboard'
 * when it was drawn (or its ends were picked) with Drawboard's Endings grid.
 * Its heads then use Drawboard's measured sizes, all in units of the line
 * width w (endings-and-pens.md, measured on pdf.drawboard.com 2026-11-10):
 *   Slash 11.4w long, about 51 deg off the line, centred on the end
 *   Square 4w side, far side on the end          Circle 4.4w across, touching the end
 *   Open arrow arms 8w at +-30 deg, tip on the end, the line runs to the tip
 *   Reverse open arrow arms 5.6w, its point back inside the line
 *   Closed arrow 6.2w long x 7.2w wide, filled    Reverse closed 4.85w x 5.6w, filled
 *   Diamond 5.3w across, far tip on the end       Butt 8w bar across the end
 * Mitre joins and butt caps; each head is stroked with the line's own width.
 * Marks without the marker keep the classic sizes below.
 */
export const LINE_ENDING_SET_DRAWBOARD = 'drawboard';

export function lineEndingGeometryOf(obj) {
  return obj?.data?.lineEndingSet === LINE_ENDING_SET_DRAWBOARD ? LINE_ENDING_SET_DRAWBOARD : null;
}

const SLASH_TILT_RAD = (129 * Math.PI) / 180; // 51 deg off the line, same turn as the classic slash
const ARM_SPREAD_RAD = Math.PI / 6;

// Local frame: +x runs along the line out through the end, the end at (0, 0).
// Returns shapes in local units of `u`; the caller turns and places them.
function drawboardHeadShapes(style) {
  const c30 = Math.cos(ARM_SPREAD_RAD);
  const s30 = Math.sin(ARM_SPREAD_RAD);
  switch (style) {
    case ARROWHEAD_STYLES.SLASH: {
      const h = 5.7;
      const dx = Math.cos(SLASH_TILT_RAD) * h;
      const dy = Math.sin(SLASH_TILT_RAD) * h;
      return [{ type: 'path', points: [[dx, dy], [-dx, -dy]], closed: false, paint: 'stroke' }];
    }
    case ARROWHEAD_STYLES.SQUARE:
      return [{ type: 'path', points: [[0, -2], [0, 2], [-4, 2], [-4, -2]], closed: true, paint: 'interior' }];
    case ARROWHEAD_STYLES.V_SHAPE:
      return [{ type: 'path', points: [[-8 * c30, -8 * s30], [0, 0], [-8 * c30, 8 * s30]], closed: false, paint: 'stroke' }];
    case ARROWHEAD_STYLES.R_OPEN_ARROW:
      return [{ type: 'path', points: [[0, -5.6 * s30], [-5.6 * c30, 0], [0, 5.6 * s30]], closed: false, paint: 'stroke' }];
    case ARROWHEAD_STYLES.OPEN_CIRCLE:
      return [{ type: 'circle', cx: -2.2, cy: 0, r: 2.2, paint: 'interior' }];
    case ARROWHEAD_STYLES.SOLID_TRIANGLE:
      return [{ type: 'path', points: [[0, 0], [-6.2, -3.6], [-6.2, 3.6]], closed: true, paint: 'fill' }];
    case ARROWHEAD_STYLES.OPEN_TRIANGLE:
      return [{ type: 'path', points: [[0, 0], [-6.2, -3.6], [-6.2, 3.6]], closed: true, paint: 'interior' }];
    case ARROWHEAD_STYLES.R_CLOSED_ARROW:
      return [{ type: 'path', points: [[0, -2.8], [-4.85, 0], [0, 2.8]], closed: true, paint: 'fill' }];
    case ARROWHEAD_STYLES.DIAMOND:
      return [{ type: 'path', points: [[0, 0], [-2.65, -2.65], [-5.3, 0], [-2.65, 2.65]], closed: true, paint: 'interior' }];
    case ARROWHEAD_STYLES.HORIZONTAL_LINE:
      return [{ type: 'path', points: [[0, -4], [0, 4]], closed: false, paint: 'stroke' }];
    default:
      return null;
  }
}

// How far back from the end the line stops under each Drawboard head, in
// units of w (the far edge of a hollow head plus half the line's round cap;
// a filled head's back edge). Open arrow, reverse open, slash and butt meet
// the line at the end.
const DRAWBOARD_BODY_INSET = {
  [ARROWHEAD_STYLES.SQUARE]: 4.5,
  [ARROWHEAD_STYLES.OPEN_CIRCLE]: 4.9,
  [ARROWHEAD_STYLES.SOLID_TRIANGLE]: 6.2,
  [ARROWHEAD_STYLES.OPEN_TRIANGLE]: 6.7,
  [ARROWHEAD_STYLES.R_CLOSED_ARROW]: 4.85,
  [ARROWHEAD_STYLES.DIAMOND]: 5.8,
};
const FILLED_DRAWBOARD_HEADS = new Set([ARROWHEAD_STYLES.SOLID_TRIANGLE, ARROWHEAD_STYLES.R_CLOSED_ARROW]);

/**
 * A head never takes more than this share of its line (owner, 2026-12-30,
 * KAL-1060: "the arrow head is proportional to the arrow line as it gets
 * resized"). Its size still comes from the line's width, so a normal arrow
 * looks as it always did; on a line too short to carry that size the head
 * shrinks with the line. Two heads still leave a quarter of the line between
 * them. Every surface passes the line's length: the straight length, the
 * length along a bend, or the whole run of a polyline (a callout uses the leg
 * its head sits on). No length (a picker's sample) means no cap.
 */
export const HEAD_LENGTH_SHARE = 0.375;
// The longest Drawboard head, the open arrow: arms 8w at 30 deg.
const DRAWBOARD_LONGEST_HEAD = 8 * Math.cos(ARM_SPREAD_RAD);

const isLength = (length) => typeof length === 'number' && Number.isFinite(length) && length >= 0;

/** Size of a classic head: max(8, 3 x width), held to its share of the line. */
export function classicHeadSize(sw, length) {
  const size = Math.max(8, sw * 3);
  return isLength(length) ? Math.min(size, HEAD_LENGTH_SHARE * length) : size;
}

/** Outline width of a classic head: at least 2, thinner on a head that shrank. */
export function classicHeadStroke(sw, headSize) {
  return Math.max(sw, Math.min(2, headSize / 4));
}

/** Head size of the oldest arrows, saved as a line and a triangle in a group. */
export function groupArrowHeadSize(sw, length) {
  return Math.min(Math.max(6, sw * 3), HEAD_LENGTH_SHARE * length);
}

/** Drawboard's unit (the line width), held so the head keeps to its share. */
function drawboardUnit(w, length) {
  return isLength(length) ? Math.min(w, (HEAD_LENGTH_SHARE * length) / DRAWBOARD_LONGEST_HEAD) : w;
}

/** Length of a run of points, for the head's share of a polyline. */
export function pathLength(points) {
  if (!Array.isArray(points)) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

/** Outward reach of any Drawboard head past its end point, in units of w. */
export const DRAWBOARD_HEAD_REACH = 6.5;

function buildShapesSpec(style, tipX, tipY, angleDeg, color, unit, strokeWidth, interiorFill, shared) {
  const local = drawboardHeadShapes(style);
  if (!local) return { kind: 'none' };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const place = (lx, ly) => ({ x: tipX + (lx * cos - ly * sin) * unit, y: tipY + (lx * sin + ly * cos) * unit });
  const shapes = local.map((shape) => {
    const fill = shape.paint === 'fill' ? color : shape.paint === 'interior' ? interiorFill : 'none';
    // A filled head is painted, not outlined, so it keeps its measured size.
    const stroke = shape.paint === 'fill' ? 'none' : color;
    const paint = { fill, stroke, strokeWidth: shape.paint === 'fill' ? 0 : strokeWidth, strokeLinejoin: 'miter', strokeLinecap: 'butt' };
    if (shape.type === 'circle') {
      const centre = place(shape.cx, shape.cy);
      return { type: 'circle', cx: centre.x, cy: centre.y, r: shape.r * unit, ...paint };
    }
    return { type: 'path', points: shape.points.map(([lx, ly]) => place(lx, ly)), closed: shape.closed, ...paint };
  });
  return { kind: 'shapes', style, ...shared, unit, shapes };
}

/** SVG path data for one 'path' shape of a 'shapes' arrowhead spec. */
export function arrowheadShapePathD(shape) {
  const pts = Array.isArray(shape?.points) ? shape.points : [];
  if (pts.length === 0) return '';
  return `M ${pts.map((p) => `${p.x} ${p.y}`).join(' L ')}${shape.closed ? ' Z' : ''}`;
}

/**
 * Build an arrowhead render spec for one of 6 styles.
 *
 * Geometry locked per 15-UI-SPEC §"Section C.1-C.6". Head-size formula
 * max(8, sw*3), held to HEAD_LENGTH_SHARE of options.length, per UI-SPEC §"Section D" — preserves pre-Phase-15 arrow visuals
 * (legacy PAL createArrowhead used max(12, sw*3); we intentionally DO NOT
 * inherit that 12-floor — Phase 15 standardizes on the 8-floor used at
 * svgAnnotationRenderers.jsx:163 pre-Phase-15).
 *
 * Stroke-width floor of 2 on the 5 non-SOLID_TRIANGLE styles ensures visibility
 * on 1px base lines (lifted from legacy PAL createArrowhead). SOLID_TRIANGLE
 * is a filled polygon so it needs no stroke floor.
 *
 * @param {string} style - One of ARROWHEAD_STYLES values (or null/NONE)
 * @param {number} tipX - Absolute X of the arrowhead tip (line endpoint 2)
 * @param {number} tipY - Absolute Y of the arrowhead tip
 * @param {number} angleDeg - Rotation angle in degrees (tangent at t=1 for curved)
 * @param {string} color - Stroke/fill color
 * @param {number} sw - Base line strokeWidth
 * @param {object} [options] - { fill, geometry, length }: length is the line's
 *                     own length, so a short line gets a smaller head
 * @returns {object} - Spec with `.kind` ∈ {none, solidTriangle, openTriangle,
 *                     openCircle, vShape, horizontalLine, diamond, slash} + primitive attrs
 */
export function buildArrowheadRenderSpec(style, tipX, tipY, angleDeg, color, sw, options = {}) {
  if (style === ARROWHEAD_STYLES.NONE || style == null) {
    return { kind: 'none' };
  }
  // Interior colour (PDF /IC, ruled 2026-09-04): Circle, Diamond and Square
  // endings are FILLED with it when the file carries one, hollow otherwise.
  const interiorFill = typeof options?.fill === 'string' && options.fill && options.fill !== 'transparent'
    ? options.fill : 'none';
  // UX: Head-size formula floors at 8 (not 12) to preserve pre-Phase-15 arrow
  // visuals per UI-SPEC §D. Stroke-width floor of 2 on the 5 non-SOLID_TRIANGLE
  // styles ensures visibility on 1px lines (lifted from legacy PAL createArrowhead).
  const headSize = classicHeadSize(sw, options?.length);
  const strokeWidth = classicHeadStroke(sw, headSize);
  const angleRad = (angleDeg * Math.PI) / 180;
  const transform = `translate(${tipX},${tipY}) rotate(${angleDeg})`;

  // Shared imperative args embedded on every spec — useful for tests that want
  // to re-derive geometry without duplicating the inputs.
  const shared = { tipX, tipY, angleDeg, color, sw, headSize };

  // Nightly 'line-endings': Drawboard's sizes, in units of the line width.
  if (options?.geometry === LINE_ENDING_SET_DRAWBOARD) {
    const w = Math.max(0.25, Number(sw) || 1);
    return buildShapesSpec(style, tipX, tipY, angleDeg, color, drawboardUnit(w, options.length), w, interiorFill, shared);
  }
  // The two reverse heads only exist in that grid; on a classic mark they take
  // the classic size (an 8-unit open arrow arm is one headSize).
  if (style === ARROWHEAD_STYLES.R_OPEN_ARROW || style === ARROWHEAD_STYLES.R_CLOSED_ARROW) {
    return buildShapesSpec(style, tipX, tipY, angleDeg, color, headSize / 8, strokeWidth, interiorFill, shared);
  }

  switch (style) {
    case ARROWHEAD_STYLES.SOLID_TRIANGLE:
      return {
        kind: 'solidTriangle',
        ...shared,
        polygon: {
          points: `${-headSize / 3},${-headSize / 2} ${headSize * 2 / 3},0 ${-headSize / 3},${headSize / 2}`,
          fill: color,
          transform,
        },
      };
    case ARROWHEAD_STYLES.OPEN_TRIANGLE:
      return {
        kind: 'openTriangle',
        ...shared,
        polygon: {
          points: `${-headSize / 3},${-headSize / 2} ${headSize * 2 / 3},0 ${-headSize / 3},${headSize / 2}`,
          fill: 'none',
          stroke: color,
          strokeWidth,
          strokeLinejoin: 'round',
          transform,
        },
      };
    case ARROWHEAD_STYLES.OPEN_CIRCLE:
      return {
        kind: 'openCircle',
        ...shared,
        circle: {
          cx: tipX,
          cy: tipY,
          r: headSize / 2,
          fill: interiorFill,
          stroke: color,
          strokeWidth,
        },
      };
    case ARROWHEAD_STYLES.V_SHAPE: {
      // UX: V-shape has 30° half-spread off the line axis — reads as a lighter,
      // sharper arrowhead. Lifted from legacy PAL createArrowhead V_SHAPE branch.
      const armLength = headSize;
      const armSpread = Math.PI / 6; // 30°
      const arm1X = tipX - armLength * Math.cos(angleRad - armSpread);
      const arm1Y = tipY - armLength * Math.sin(angleRad - armSpread);
      const arm2X = tipX - armLength * Math.cos(angleRad + armSpread);
      const arm2Y = tipY - armLength * Math.sin(angleRad + armSpread);
      return {
        kind: 'vShape',
        ...shared,
        polyline: {
          points: `${arm1X},${arm1Y} ${tipX},${tipY} ${arm2X},${arm2Y}`,
          fill: 'none',
          stroke: color,
          strokeWidth,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      };
    }
    case ARROWHEAD_STYLES.HORIZONTAL_LINE: {
      // UX: Perpendicular tick at the tip — reads as a "stop" or
      // "measurement end" marker. Half-length = headSize/2 on each side of the
      // tip along the +90° perpendicular direction.
      const halfL = headSize / 2;
      const perp = angleRad + Math.PI / 2;
      return {
        kind: 'horizontalLine',
        ...shared,
        line: {
          x1: tipX + halfL * Math.cos(perp),
          y1: tipY + halfL * Math.sin(perp),
          x2: tipX - halfL * Math.cos(perp),
          y2: tipY - halfL * Math.sin(perp),
          stroke: color,
          strokeWidth,
          strokeLinecap: 'round',
        },
      };
    }
    case ARROWHEAD_STYLES.DIAMOND: {
      // PDF /LE Diamond: a rhombus centred on the endpoint, oriented along the
      // line, spanning headSize tip-to-tip (same footprint as the open circle).
      // Drawn hollow in the stroke colour; the shaft stops at its near vertex.
      const half = headSize / 2;
      return {
        kind: 'diamond',
        ...shared,
        polygon: {
          points: `${half},0 0,${half} ${-half},0 0,${-half}`,
          fill: interiorFill,
          stroke: color,
          strokeWidth,
          strokeLinejoin: 'round',
          transform,
        },
      };
    }
    case ARROWHEAD_STYLES.SQUARE: {
      // PDF /LE Square: a square centred on the endpoint, sides along and
      // across the line, headSize wide; filled with the interior colour if any.
      const half = headSize / 2;
      return {
        kind: 'square',
        ...shared,
        polygon: {
          points: `${-half},${-half} ${half},${-half} ${half},${half} ${-half},${half}`,
          fill: interiorFill,
          stroke: color,
          strokeWidth,
          strokeLinejoin: 'round',
          transform,
        },
      };
    }
    case ARROWHEAD_STYLES.SLASH: {
      // PDF /LE Slash: a short stroke crossing the endpoint, 30° clockwise
      // from the perpendicular (PDF 32000 §12.5.6.7), headSize long.
      const halfL = headSize / 2;
      const dir = angleRad + Math.PI / 2 + Math.PI / 6;
      return {
        kind: 'slash',
        ...shared,
        line: {
          x1: tipX + halfL * Math.cos(dir),
          y1: tipY + halfL * Math.sin(dir),
          x2: tipX - halfL * Math.cos(dir),
          y2: tipY - halfL * Math.sin(dir),
          stroke: color,
          strokeWidth,
          strokeLinecap: 'round',
        },
      };
    }
    default:
      return { kind: 'none' };
  }
}

/**
 * Build a full line/arrow render spec from a Fabric.Line toJSON shape.
 *
 * Branches:
 *   - 'straight': obj.data.midpoint absent OR midpoint distance ≤ 1px from
 *     the straight baseline (render hysteresis — prevents visible "1-pixel
 *     curve" artifacts from floating-point noise in the midpoint handle).
 *   - 'curved': obj.data.midpoint present AND distance > 1px from baseline.
 *     Emits <path d="M sx,sy Q cx,cy ex,ey"> per getCurvedPath.
 *
 * Arrowhead style resolution priority:
 *   1. obj.data.arrowheadStyle (explicit override, including 'none')
 *   2. Fallback: tool === 'arrow' ? SOLID_TRIANGLE : NONE
 *
 * Straight-branch output is byte-identical to the pre-Phase-15 renderLine
 * (svgAnnotationRenderers.jsx:141-199) when no data.midpoint is set.
 *
 * @param {object} obj - Fabric.Line toJSON output with optional
 *   `data: { midpoint, arrowheadStyle }` (Fabric CUSTOM_PROPS-persisted).
 * @returns {object} - Spec with `.kind` ∈ {straight, curved}, `.line` or
 *   `.path`, and `.arrowhead` (always present, may be { kind: 'none' }).
 */
/**
 * Single source of truth for which ending sits on each end of a line (screen,
 * print and export all call this). Precedence per end:
 *   1. an explicit app choice — data.arrowheadStyle (end) /
 *      data.startArrowheadStyle (start): the user picked it, so it wins even on
 *      an imported line (that is how the "both ends" toggle and the picker edit
 *      one end of an imported line without touching the other);
 *   2. the file's own /LE names in data.pdfLineEndings (imported lines);
 *   3. legacy lineEnding1/lineEnding2 fields;
 *   4. the arrow tool's default solid triangle at the end, nothing at the start.
 */
export function resolveLineEndingStyles(obj) {
  const pdfLineEndings = Array.isArray(obj?.data?.pdfLineEndings) ? obj.data.pdfLineEndings : null;
  const isArrow = obj?.tool === 'arrow' || obj?.data?.type === 'arrow' || obj?.data?.annotationType === 'arrow';
  const explicitEnd = obj?.data?.arrowheadStyle;
  const explicitStart = obj?.data?.startArrowheadStyle;
  // Imported lines: a ClosedArrow is filled only when the file gives an
  // interior colour (/IC → data.pdfInteriorColor). App-drawn lines never
  // carry /IC and keep the classic filled head.
  const isImported = Boolean(obj?.isPdfImported || obj?.pdfAnnotationId);
  const leOptions = { hasInteriorColor: isImported ? Boolean(obj?.data?.pdfInteriorColor) : true };
  const endStyle = explicitEnd
    ?? (pdfLineEndings ? pdfLineEndingToArrowheadStyle(pdfLineEndings[1], leOptions) : null)
    ?? (obj?.lineEnding2 ? pdfLineEndingToArrowheadStyle(obj.lineEnding2, leOptions) : null)
    ?? (isArrow ? ARROWHEAD_STYLES.SOLID_TRIANGLE : ARROWHEAD_STYLES.NONE);
  const startStyle = explicitStart
    ?? (pdfLineEndings ? pdfLineEndingToArrowheadStyle(pdfLineEndings[0], leOptions) : null)
    ?? (obj?.lineEnding1 ? pdfLineEndingToArrowheadStyle(obj.lineEnding1, leOptions) : null)
    ?? ARROWHEAD_STYLES.NONE;
  // Interior colour for Circle / Diamond / Square endings (imported /IC).
  const interiorColor = typeof obj?.data?.pdfInteriorColor === 'string' ? obj.data.pdfInteriorColor : null;
  // Nightly 'line-endings': Drawboard-sized heads; the key is only present on
  // marks that carry the marker, so every older mark resolves exactly as before.
  const geometry = lineEndingGeometryOf(obj);
  return geometry ? { startStyle, endStyle, interiorColor, geometry } : { startStyle, endStyle, interiorColor };
}

// ---- Geometry shared by the screen renderer and the print flattener --------
// Both must agree exactly on where the shaft stops, on straight, bent and
// multi-segment lines, or the printed sheet will not match the screen.

const quadControlPoint = (start, end, midpoint) => ({
  x: 2 * midpoint.x - 0.5 * start.x - 0.5 * end.x,
  y: 2 * midpoint.y - 0.5 * start.y - 0.5 * end.y,
});
/** Length of a bent (quadratic) line, along the bend. */
export function curvedLineLength(start, end, midpoint) {
  const c = quadControlPoint(start, end, midpoint);
  const steps = 64;
  return pathLength(Array.from({ length: steps + 1 }, (_, i) => quadPointAt(start, c, end, i / steps)));
}
const quadPointAt = (p0, c, p2, t) => {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p2.y,
  };
};
// Parameter at which the arc length measured from t=0 reaches `distance`
// (numeric march; 256 samples is well under 0.05px on any on-page curve).
const quadParamAtArcLength = (p0, c, p2, distance) => {
  if (!(distance > 0)) return 0;
  const steps = 256;
  let prev = p0;
  let travelled = 0;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const pt = quadPointAt(p0, c, p2, t);
    const seg = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (travelled + seg >= distance) {
      const frac = seg > 0 ? (distance - travelled) / seg : 0;
      return (i - 1 + frac) / steps;
    }
    travelled += seg;
    prev = pt;
  }
  return 1;
};

/**
 * Body of a bent (quadratic) line with each end pulled back along the curve by
 * an inset so it stops at the edge of a hollow ending. Returns the sub-curve
 * path plus the OUTWARD tangent angle at each true endpoint (start angle
 * already reversed for a start arrowhead).
 */
export function buildCurvedLineBody(start, end, midpoint, startInset = 0, endInset = 0) {
  const c = quadControlPoint(start, end, midpoint);
  let t0 = quadParamAtArcLength(start, c, end, startInset);
  let t1 = 1 - quadParamAtArcLength(end, c, start, endInset);
  if (t0 > t1) { const mid = (t0 + t1) / 2; t0 = mid; t1 = mid; }
  // de Casteljau blossom: control point of the sub-curve [t0, t1].
  const subC = {
    x: (1 - t0) * (1 - t1) * start.x + ((1 - t0) * t1 + t0 * (1 - t1)) * c.x + t0 * t1 * end.x,
    y: (1 - t0) * (1 - t1) * start.y + ((1 - t0) * t1 + t0 * (1 - t1)) * c.y + t0 * t1 * end.y,
  };
  const p0 = quadPointAt(start, c, end, t0);
  const p2 = quadPointAt(start, c, end, t1);
  return {
    d: `M ${p0.x},${p0.y} Q ${subC.x},${subC.y} ${p2.x},${p2.y}`,
    bodyStart: p0,
    bodyEnd: p2,
    startAngleDeg: (Math.atan2(start.y - c.y, start.x - c.x) * 180) / Math.PI,
    endAngleDeg: (Math.atan2(end.y - c.y, end.x - c.x) * 180) / Math.PI,
  };
}

/**
 * Open polyline body with its first / last point pulled back along the first /
 * last segment by an inset (never past that segment's other end).
 */
export function insetOpenPolylinePoints(points, startInset = 0, endInset = 0) {
  if (!Array.isArray(points) || points.length < 2) return Array.isArray(points) ? points.slice() : [];
  const out = points.map((p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 }));
  const pull = (from, towards, inset) => {
    const dx = towards.x - from.x;
    const dy = towards.y - from.y;
    const len = Math.hypot(dx, dy);
    if (!(inset > 0) || len === 0) return from;
    const k = Math.min(inset, len) / len;
    return { x: from.x + dx * k, y: from.y + dy * k };
  };
  out[0] = pull(out[0], out[1], startInset);
  out[out.length - 1] = pull(out[out.length - 1], out[out.length - 2], endInset);
  return out;
}

/**
 * How far the line body stops short of the tip so it does not run into a
 * hollow ending (owner, 2026-09-02: "the circle should read as a clean ring on
 * the end of the line, not a circle with a line stabbed through it"). Solid
 * heads hide the shaft, so they keep the classic headSize/3 tuck; the open
 * triangle stops at its base plus the round cap; the open circle stops at its
 * near edge plus the round cap. V and bar endings meet the shaft at the tip by
 * design (an open "->" or a "-|" terminator).
 */
export function lineEndingBodyInset(style, sw, geometry = null, length = undefined) {
  const inset = fullBodyInset(style, Number(sw) || 2, geometry, length);
  // Two hollow heads on a stub of a line: their round caps must not cross.
  return isLength(length) ? Math.min(inset, length / 2) : inset;
}

function fullBodyInset(style, width, geometry, length) {
  if (geometry === LINE_ENDING_SET_DRAWBOARD) {
    const reach = DRAWBOARD_BODY_INSET[style] || 0;
    if (!reach) return 0;
    const w = Math.max(0.25, width);
    const unit = drawboardUnit(w, length);
    // A hollow head's half cap keeps the line's width when the head shrinks.
    return reach * unit + (FILLED_DRAWBOARD_HEADS.has(style) ? 0 : (w - unit) / 2);
  }
  const headSize = classicHeadSize(width, length);
  if (style === ARROWHEAD_STYLES.R_CLOSED_ARROW) return 4.85 * (headSize / 8);
  if (style === ARROWHEAD_STYLES.SOLID_TRIANGLE) return headSize / 3;
  if (style === ARROWHEAD_STYLES.OPEN_TRIANGLE) return headSize / 3 + width / 2;
  if (style === ARROWHEAD_STYLES.OPEN_CIRCLE) return headSize / 2 + width / 2;
  if (style === ARROWHEAD_STYLES.DIAMOND) return headSize / 2 + width / 2;
  if (style === ARROWHEAD_STYLES.SQUARE) return headSize / 2 + width / 2;
  return 0;
}

export function buildLineRenderSpec(obj) {
  const { start, end } = getAbsoluteEndpoints(obj);
  const { x: x1, y: y1 } = start;
  const { x: x2, y: y2 } = end;
  const strokeColor = obj.stroke || '#000';
  const sw = obj.strokeWidth || 2;
  const { startStyle, endStyle: effectiveStyle, interiorColor, geometry } = resolveLineEndingStyles(obj);
  const midpoint = obj.data?.midpoint;
  const isCurved = !!midpoint
    && distanceToLineSegment(midpoint, start, end) > 1;
  const length = isCurved ? curvedLineLength(start, end, midpoint) : Math.hypot(x2 - x1, y2 - y1);
  const headOptions = { fill: interiorColor, geometry, length };

  if (isCurved) {
    // UX: each arrowhead sits on the tangent of the curve at ITS OWN end (the
    // start head is not the end head rotated 180° — on a bent arrow those
    // differ), and the body is trimmed along the curve so it stops at the
    // edge of hollow endings exactly like the straight branch (owner,
    // 2026-09-04: "bend an arrow with an open circle and the line cuts into
    // the circle again").
    const body = buildCurvedLineBody(
      start, end, midpoint,
      lineEndingBodyInset(startStyle, sw, geometry, length), lineEndingBodyInset(effectiveStyle, sw, geometry, length),
    );
    const angleDeg = body.endAngleDeg;
    return {
      kind: 'curved',
      path: {
        d: body.d,
        stroke: strokeColor,
        strokeWidth: sw,
        strokeLinecap: 'round',
        // CRITICAL (Pitfall 5): <path> must have fill='none' or the quadratic
        // bezier fills solid black between the curve and the start-to-end
        // chord. Always emit this explicitly.
        fill: 'none',
      },
      arrowhead: buildArrowheadRenderSpec(
        effectiveStyle, x2, y2, angleDeg, strokeColor, sw, headOptions
      ),
      startArrowhead: buildArrowheadRenderSpec(
        startStyle, x1, y1, body.startAngleDeg, strokeColor, sw, headOptions
      ),
    };
  }

  // Straight branch — byte-identical to pre-Phase-15 renderLine when no
  // data.midpoint is set. Line-shortening when the arrowhead is a filled
  // triangle (polygon) prevents the line tail poking through the arrowhead —
  // see svgAnnotationRenderers.jsx:165-167 pre-Phase-15.
  const dx = x2 - x1;
  const dy = y2 - y1;
  const angleRad = Math.atan2(dy, dx);
  const angleDeg = angleRad * (180 / Math.PI);

  const startInset = lineEndingBodyInset(startStyle, sw, geometry, length);
  const endInset = lineEndingBodyInset(effectiveStyle, sw, geometry, length);
  const lineStartX = x1 + startInset * Math.cos(angleRad);
  const lineStartY = y1 + startInset * Math.sin(angleRad);
  const lineEndX = x2 - endInset * Math.cos(angleRad);
  const lineEndY = y2 - endInset * Math.sin(angleRad);

  return {
    kind: 'straight',
    line: {
      x1: lineStartX,
      y1: lineStartY,
      x2: lineEndX,
      y2: lineEndY,
      stroke: strokeColor,
      strokeWidth: sw,
      strokeLinecap: 'round',
    },
    arrowhead: buildArrowheadRenderSpec(
      effectiveStyle, x2, y2, angleDeg, strokeColor, sw, headOptions
    ),
    startArrowhead: buildArrowheadRenderSpec(
      startStyle, x1, y1, angleDeg + 180, strokeColor, sw, headOptions
    ),
  };
}
