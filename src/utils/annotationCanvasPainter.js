/**
 * Canvas2D annotation painter.
 *
 * PIXEL-FIDELITY CONTRACT (2026-07-14, unified-renderer phase 2): this painter
 * serves ONLY the transient windows where the SVG layer is not the visible
 * truth — the eraser-mode raster base that FabricEraserCanvas snapshots and
 * carves, and the zoom/scroll interaction proxy. Its output must be visually
 * indistinguishable from the SVG renderers or the moment those windows
 * open/close reads as a glitch. Every drawing routine here mirrors its
 * svgAnnotationRenderers.jsx counterpart formula-for-formula and, wherever
 * possible, calls the SAME pure spec builders the SVG side uses
 * (buildLineRenderSpec / buildArrowheadRenderSpec / renderPathToSvgD /
 * buildCloudPathCommands / calculateCalloutConnection). If you change a
 * renderer in svgAnnotationRenderers.jsx, change the twin here.
 *
 * Known, accepted divergence: `mix-blend-mode: multiply` (highlighter) blends
 * with the PDF page in SVG; a transparent canvas can only multiply against its
 * own backdrop. Visible only inside the transient windows.
 *
 * Worker-safe: imported by annotationCanvasWorker.js — keep every import here
 * free of React/fabric/DOM side effects.
 */
import { hatchPaint } from './hatchFill.js';
import { calculateCalloutConnection } from './calloutGeometry.js';
import { isLinkMark, linkMarkPaint } from './linkMarkPaint.js';
import { dashCap, drawnDashArray, growDash } from './lineStyleOptions.js';
import { calloutWrapsWords, textWrapsWords, wrapParagraph } from './textWrapMode.js';
import { renderPathToSvgAttrs, renderPathToSvgD } from './svgPathAttrs.js';
import {
  ARROWHEAD_STYLES,
  buildArrowheadRenderSpec,
  buildLineRenderSpec,
  calloutLineDashArray,
  groupArrowHeadSize,
} from './lineRenderHelpers.js';
import { countWrappedLines, getLineEndpoints } from './svgBoundingBox.js';
import { DIMENSION_CAPTION_BG_PAD_PT, DIMENSION_EXTENSION_PT, isDimensionMeasure } from './measure/dimensionLine.js';
import { dimensionMarkLayout } from './measure/dimensionLayout.js';
import { resolveAnnotationCloudSpec } from './pdfAnnotationAppearance.js';
// UX 2026-09-09: clouds paint from the shared resolver (engine vertices with
// scale baked in, translate + rotate frame, crown outline, scalloped fill) so
// the bitmap twin is the SVG layer's output, not a re-derivation of it.
import { resolveCloudAnnotationGeometry } from './cloudAnnotationGeometry.js';
// w52 (2026-09-28): image marks (imported stamps) and text markup paint here
// too, from the same geometry the SVG layer uses, so thumbnails, the zoom
// proxy and the eraser base show every mark type the screen shows.
import { getPdfStampProxySvgProps, isPdfStampProxy } from './pdfStampProxy.js';
import { getAnnotationImage } from './annotationImageCache.js';
import {
  getSymbol, isSymbolStamp, symbolStampBox, symbolStampStrokeWidth, transformSymbolPath,
} from './symbolLibrary.js';
import {
  buildTextMarkupRenderSpec,
  groupUniformTextMarkupHighlights,
  isUniformTextMarkupHighlight,
} from './textMarkupRenderSpec.js';
import { calloutBoxCloudStandIn, colorWithAlpha, textboxCloudStandIn } from './textCloudBorder.js';
import { DRAWN_CENTERED_STROKE_CONTRACT } from './shapeCommitGeometry.js';
import { insetRectForFill, shouldKnockOutShapeFill } from './shapeFillKnockout.js';
import { createInkPathAffine } from './inkGeometryTransform.js';
import { normalizeOperationalInkPath } from './inkPathNormalization.js';
import { getCounterLabelLayout } from './counterGeometry.js';
import { polySplineSpans } from './polySpline.js';

const MAX_RASTER_SCALE = 2.5;
const MAX_BACKING_DIMENSION = 8192;
const MAX_BACKING_PIXELS = 4 * 1024 * 1024;
// Mirrors renderCallout defaults (svgAnnotationRenderers.jsx:1234-1236):
// line '#1e293b' (matches defaultCalloutStyle), fill transparent.
const DEFAULT_CALLOUT_COLOR = '#1e293b';
// Mirrors renderText's TEXT_PADDING gutter.
const TEXT_PADDING = 6;

const toNumber = (value, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const clampOpacity = (value) => Math.max(0, Math.min(1, toNumber(value, 1)));

const isVisiblePaint = (value) => {
  if (value == null) return false;
  const normalized = String(value).trim().toLowerCase();
  return normalized !== ''
    && normalized !== 'none'
    && normalized !== 'transparent'
    && normalized !== 'rgba(0,0,0,0)'
    && normalized !== 'rgba(0, 0, 0, 0)';
};

export function calculateAnnotationCanvasBackingStore({
  pageWidth,
  pageHeight,
  displayScale,
  devicePixelRatio = 1,
}) {
  const safeWidth = Math.max(1, toNumber(pageWidth, 1));
  const safeHeight = Math.max(1, toNumber(pageHeight, 1));
  const safeDisplayScale = Math.max(0.01, toNumber(displayScale, 1));
  const safeDpr = Math.max(1, Math.min(2, toNumber(devicePixelRatio, 1)));
  const requestedScale = Math.min(safeDisplayScale, MAX_RASTER_SCALE) * safeDpr;
  const requestedWidth = safeWidth * requestedScale;
  const requestedHeight = safeHeight * requestedScale;
  const dimensionFactor = Math.min(
    1,
    MAX_BACKING_DIMENSION / requestedWidth,
    MAX_BACKING_DIMENSION / requestedHeight,
  );
  const areaFactor = Math.min(
    1,
    Math.sqrt(MAX_BACKING_PIXELS / (requestedWidth * requestedHeight)),
  );
  const budgetFactor = Math.min(dimensionFactor, areaFactor);
  const idealScale = requestedScale * budgetFactor;

  // Canvas backing dims must be integers, so the returned scales are
  // RE-DERIVED from the rounded dims (independently per axis — the fractional
  // parts differ). Returning the unrounded scale painted a page extent that
  // missed the backing size by <1px; the CSS stretch back to the host then
  // scaled ALL geometry by extent/backing from the top-left origin — a
  // 1-2px linear drift vs the SVG layer (renderer-parity harness, 2026-07-14).
  const width = Math.max(1, Math.min(
    Math.round(safeWidth * idealScale), MAX_BACKING_DIMENSION,
  ));
  const height = Math.max(1, Math.min(
    Math.round(safeHeight * idealScale), MAX_BACKING_DIMENSION,
  ));

  return {
    width,
    height,
    drawScale: width / safeWidth,
    drawScaleY: height / safeHeight,
    // CSS box for an UNclamped presentation canvas. Stretching the bitmap to
    // the host's fractional CSS box (width:100% of e.g. 605.03125px) makes the
    // compositor's device-pixel snapping rescale the raster by ~1/width — a
    // linear geometry drift vs SVG plus a full-canvas resample (soft text).
    // An integer device extent (backing/dpr CSS px; both box edges share the
    // host's fractional offset) snaps 1:1 — ≤0.5px uniform shift, no stretch.
    // Meaningless when clamped: a clamped backing must stretch to fill 100%.
    cssWidth: width / safeDpr,
    cssHeight: height / safeDpr,
    clamped: safeDisplayScale > MAX_RASTER_SCALE || budgetFactor < 0.9999,
  };
}

export function traceFabricPath(context, commands) {
  context.beginPath();
  traceCommandsInto(context, commands);
}

// Traces an array of absolute [op, ...coords] commands into an ALREADY-begun
// path (callers own beginPath so multi-part geometry can share one path).
function traceCommandsInto(context, commands) {
  let currentX = 0;
  let currentY = 0;
  let startX = 0;
  let startY = 0;
  for (const segment of commands || []) {
    if (!Array.isArray(segment) || segment.length === 0) continue;
    const op = String(segment[0]).toUpperCase();
    if (op === 'M') {
      currentX = toNumber(segment[1]);
      currentY = toNumber(segment[2]);
      startX = currentX;
      startY = currentY;
      context.moveTo(currentX, currentY);
    } else if (op === 'L') {
      currentX = toNumber(segment[1]);
      currentY = toNumber(segment[2]);
      context.lineTo(currentX, currentY);
    } else if (op === 'Q') {
      context.quadraticCurveTo(
        toNumber(segment[1]),
        toNumber(segment[2]),
        toNumber(segment[3]),
        toNumber(segment[4]),
      );
      currentX = toNumber(segment[3]);
      currentY = toNumber(segment[4]);
    } else if (op === 'C') {
      context.bezierCurveTo(
        toNumber(segment[1]),
        toNumber(segment[2]),
        toNumber(segment[3]),
        toNumber(segment[4]),
        toNumber(segment[5]),
        toNumber(segment[6]),
      );
      currentX = toNumber(segment[5]);
      currentY = toNumber(segment[6]);
    } else if (op === 'H') {
      currentX = toNumber(segment[1]);
      context.lineTo(currentX, currentY);
    } else if (op === 'V') {
      currentY = toNumber(segment[1]);
      context.lineTo(currentX, currentY);
    } else if (op === 'A' && segment.length >= 3) {
      currentX = toNumber(segment[segment.length - 2]);
      currentY = toNumber(segment[segment.length - 1]);
      context.lineTo(currentX, currentY);
    } else if (op === 'Z') {
      context.closePath();
      currentX = startX;
      currentY = startY;
    }
  }
}

// Parse an SVG path d-string (as emitted by renderPathToSvgD /
// buildCloudPathCommands joins: absolute M/L/Q/C/H/V/A/Z, space/comma
// separated) into [op, ...number] command arrays for traceCommandsInto.
// Keeping the parser here means Canvas follows the exact authored geometry
// emitted by the SVG lane, including legacy shorthand normalized upstream.
const ARG_COUNT = { M: 2, L: 2, Q: 4, C: 6, H: 1, V: 1, A: 7, Z: 0 };
export function parseSvgPathD(d) {
  const out = [];
  if (typeof d !== 'string' || !d) return out;
  const tokens = d.match(/[MLQCHVAZmlqchvaz]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [];
  let index = 0;
  while (index < tokens.length) {
    const opToken = tokens[index];
    if (!/^[a-z]$/i.test(opToken)) { index += 1; continue; }
    const op = opToken.toUpperCase();
    index += 1;
    const argCount = ARG_COUNT[op];
    if (argCount == null) continue;
    if (argCount === 0) { out.push([op]); continue; }
    // repeat implicit commands (e.g. "L x y x y")
    while (index + argCount <= tokens.length && !/^[a-z]$/i.test(tokens[index])) {
      const args = tokens.slice(index, index + argCount).map(Number);
      if (args.some((value) => !Number.isFinite(value))) break;
      out.push([op, ...args]);
      index += argCount;
    }
  }
  return out;
}

function pathBounds(commands) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segment of commands || []) {
    for (let index = 1; index + 1 < segment.length; index += 2) {
      const x = Number(segment[index]);
      const y = Number(segment[index + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

// A ring counts only with at least three points besides a repeated closing
// point — exactly the SVG layer's rule (svgAnnotationRenderers
// paperCutsToSvgD). A closed 3-point ring [a, b, a] is a line: the SVG layer
// dropped it and the canvas traced it, so a survivor made only of such rings
// rendered differently on the two (w38 review).
function isClipRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  const closed = ring.length > 1
    && ring[0]?.[0] === ring.at(-1)?.[0]
    && ring[0]?.[1] === ring.at(-1)?.[1];
  return (closed ? ring.length - 1 : ring.length) >= 3;
}

function tracePolygonSetInto(context, polygons) {
  for (const polygon of polygons || []) {
    for (const ring of polygon || []) {
      if (!isClipRing(ring)) continue;
      context.moveTo(toNumber(ring[0]?.[0]), toNumber(ring[0]?.[1]));
      for (let index = 1; index < ring.length; index += 1) {
        context.lineTo(toNumber(ring[index]?.[0]), toNumber(ring[index]?.[1]));
      }
      context.closePath();
    }
  }
}

function applyBlendAndOpacity(context, object, opacityOverride = null) {
  context.globalAlpha = clampOpacity(opacityOverride ?? object?.opacity ?? 1);
  context.globalCompositeOperation = object?.globalCompositeOperation === 'multiply'
    ? 'multiply'
    : 'source-over';
}

function applyRotation(context, angle, centerX, centerY) {
  if (!angle) return;
  context.translate(centerX, centerY);
  context.rotate((angle * Math.PI) / 180);
  context.translate(-centerX, -centerY);
}

function paintCurrentPath(context, { fill, stroke, strokeWidth, fillRule = 'nonzero' }) {
  if (isVisiblePaint(fill)) {
    context.fillStyle = fill;
    context.fill(fillRule);
  }
  if (isVisiblePaint(stroke) && strokeWidth > 0) {
    context.strokeStyle = stroke;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
}

// Rasterize a buildArrowheadRenderSpec result — the shared spec is the
// contract; this is the 1:1 canvas twin of renderArrowheadFromSpec (SVG).
function paintArrowheadSpec(context, spec) {
  if (!spec || spec.kind === 'none') return;
  context.save();
  if (typeof context.setLineDash === 'function') context.setLineDash([]);
  if (spec.kind === 'shapes') {
    // Drawboard's heads (Nightly 'line-endings'): page-space paths and circles.
    for (const shape of spec.shapes || []) {
      context.beginPath();
      if (shape.type === 'circle') {
        context.arc(shape.cx, shape.cy, shape.r, 0, Math.PI * 2);
      } else {
        shape.points.forEach((p, i) => (i === 0 ? context.moveTo(p.x, p.y) : context.lineTo(p.x, p.y)));
        if (shape.closed) context.closePath();
      }
      if (shape.fill && shape.fill !== 'none') {
        context.fillStyle = shape.fill;
        context.fill();
      }
      if (shape.stroke && shape.stroke !== 'none' && shape.strokeWidth > 0) {
        context.strokeStyle = shape.stroke;
        context.lineWidth = shape.strokeWidth;
        context.lineJoin = 'miter';
        context.miterLimit = 4;
        context.lineCap = 'butt';
        context.stroke();
      }
    }
  } else if (spec.kind === 'solidTriangle' || spec.kind === 'openTriangle') {
    const { headSize } = spec;
    context.translate(spec.tipX, spec.tipY);
    context.rotate(((spec.angleDeg || 0) * Math.PI) / 180);
    context.beginPath();
    context.moveTo(-headSize / 3, -headSize / 2);
    context.lineTo((headSize * 2) / 3, 0);
    context.lineTo(-headSize / 3, headSize / 2);
    context.closePath();
    if (spec.kind === 'solidTriangle') {
      context.fillStyle = spec.polygon.fill;
      context.fill();
    } else {
      context.strokeStyle = spec.polygon.stroke;
      context.lineWidth = spec.polygon.strokeWidth;
      context.lineJoin = 'round';
      context.stroke();
    }
  } else if (spec.kind === 'openCircle') {
    context.beginPath();
    context.arc(spec.circle.cx, spec.circle.cy, spec.circle.r, 0, Math.PI * 2);
    if (spec.circle.fill && spec.circle.fill !== 'none') {
      context.fillStyle = spec.circle.fill;
      context.fill();
    }
    context.strokeStyle = spec.circle.stroke;
    context.lineWidth = spec.circle.strokeWidth;
    context.stroke();
  } else if (spec.kind === 'vShape') {
    const pts = String(spec.polyline.points).split(' ').map((pair) => pair.split(',').map(Number));
    context.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.strokeStyle = spec.polyline.stroke;
    context.lineWidth = spec.polyline.strokeWidth;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.stroke();
  } else if (spec.kind === 'diamond' || spec.kind === 'square') {
    const local = String(spec.polygon.points).split(' ').map((pair) => pair.split(',').map(Number));
    context.translate(spec.tipX, spec.tipY);
    context.rotate(((spec.angleDeg || 0) * Math.PI) / 180);
    context.beginPath();
    local.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.closePath();
    if (spec.polygon.fill && spec.polygon.fill !== 'none') {
      context.fillStyle = spec.polygon.fill;
      context.fill();
    }
    context.strokeStyle = spec.polygon.stroke;
    context.lineWidth = spec.polygon.strokeWidth;
    context.lineJoin = 'round';
    context.stroke();
  } else if (spec.kind === 'horizontalLine' || spec.kind === 'slash') {
    context.beginPath();
    context.moveTo(spec.line.x1, spec.line.y1);
    context.lineTo(spec.line.x2, spec.line.y2);
    context.strokeStyle = spec.line.stroke;
    context.lineWidth = spec.line.strokeWidth;
    context.lineCap = 'round';
    context.stroke();
  }
  context.restore();
}

function drawPath(context, object, displayScale) {
  if (!Array.isArray(object?.path) || object.path.length === 0) return;
  const attrs = renderPathToSvgAttrs(object);
  const isPdfHairline = attrs.vectorEffect === 'non-scaling-stroke';

  // SVG's non-scaling-stroke is defined after the complete object transform:
  // the centerline moves into page space, but its one-display-pixel outline
  // never inherits scale/skew. Applying a reciprocal geometric-mean width
  // inside Canvas's anisotropic CTM cannot reproduce that contract — a
  // scaleX=4/scaleY=1 object made horizontal and vertical hairlines 0.5px and
  // 2px respectively. Trace a read-only normalized copy through the same
  // affine used by SVG/hit-test/export, then stroke in page space instead.
  if (isPdfHairline) {
    const affine = createInkPathAffine(object, object.path);
    const pageCommands = normalizeOperationalInkPath(object.path).map((command) => {
      if (!Array.isArray(command) || command.length < 2) return command;
      const transformed = [command[0]];
      for (let index = 1; index + 1 < command.length; index += 2) {
        const point = affine.point(command[index], command[index + 1]);
        transformed.push(point.x, point.y);
      }
      return transformed;
    });

    context.save();
    applyBlendAndOpacity(context, object, attrs.opacity);
    context.lineCap = attrs.strokeLinecap || 'round';
    context.lineJoin = attrs.strokeLinejoin || 'round';
    context.miterLimit = toNumber(attrs.strokeMiterlimit, 10);
    if (typeof context.setLineDash === 'function') {
      context.setLineDash(Array.isArray(attrs.strokeDasharray) ? attrs.strokeDasharray : []);
    }
    context.lineDashOffset = toNumber(attrs.strokeDashoffset);
    context.beginPath();
    traceCommandsInto(context, pageCommands);
    paintCurrentPath(context, {
      fill: attrs.fill,
      stroke: attrs.stroke,
      strokeWidth: toNumber(attrs.strokeWidth, 1) / Math.max(0.01, toNumber(displayScale, 1)),
      fillRule: attrs.fillRule || 'nonzero',
    });
    context.restore();
    return;
  }

  const left = toNumber(object.left);
  const top = toNumber(object.top);
  const scaleX = toNumber(object.scaleX, 1) || 1;
  const scaleY = toNumber(object.scaleY, 1) || 1;
  const pathOffsetX = toNumber(object.pathOffset?.x);
  const pathOffsetY = toNumber(object.pathOffset?.y);
  const bounds = pathBounds(object.path);
  const rotationCenterX = bounds
    ? scaleX * ((bounds.minX + bounds.maxX) / 2 - pathOffsetX)
    : 0;
  const rotationCenterY = bounds
    ? scaleY * ((bounds.minY + bounds.maxY) / 2 - pathOffsetY)
    : 0;

  context.save();
  applyBlendAndOpacity(context, object, attrs.opacity);
  context.translate(left, top);
  applyRotation(context, toNumber(object.angle), rotationCenterX, rotationCenterY);
  context.scale(scaleX, scaleY);
  context.translate(-pathOffsetX, -pathOffsetY);
  context.lineCap = attrs.strokeLinecap || 'round';
  context.lineJoin = attrs.strokeLinejoin || 'round';
  context.miterLimit = toNumber(attrs.strokeMiterlimit, 10);
  if (typeof context.setLineDash === 'function') {
    context.setLineDash(Array.isArray(attrs.strokeDasharray) ? attrs.strokeDasharray : []);
  }
  context.lineDashOffset = toNumber(attrs.strokeDashoffset);

  // Partially erased authored curve: fill the SURVIVOR polygons (even-odd),
  // exactly like the SVG layer (svgAnnotationRenderers renderPath) and the PDF
  // export. w38 (2026-09-25): survivors, never (bounds minus paperEraserCuts):
  // the cuts come from a second polygon boolean whose operands share most of
  // their edges, which Martinez gets wrong (slivers in holes, notches).
  // 2026-10-06 (test plan 68): the survivors used to CLIP the authored source
  // stroke. That clip edge lies on the stroke's own edge, so each edge pixel
  // was anti-aliased twice and thin lines drew 10-30% lighter than the
  // untouched original; a filled outline has one anti-aliased edge.
  const paperSource = object?.paperSourceStroke;
  const paperSurvivors = paperSource ? object?.polygons : null;
  if (
    Array.isArray(paperSource?.path)
    && paperSource.path.length > 0
    && Array.isArray(paperSource.matrix)
    && paperSource.matrix.length === 6
    && Array.isArray(paperSurvivors)
    // Same test as the SVG layer: at least one real ring.
    && paperSurvivors.some((polygon) => Array.isArray(polygon) && polygon.some(isClipRing))
  ) {
    context.beginPath();
    tracePolygonSetInto(context, paperSurvivors);
    context.fillStyle = object.fill || attrs.fill || (
      paperSource.paintMode === 'fill' ? paperSource.fill : paperSource.stroke
    );
    context.fill('evenodd');
    context.restore();
    return;
  }

  // Same exact authored geometry the SVG paints.
  context.beginPath();
  traceCommandsInto(
    context,
    normalizeOperationalInkPath(parseSvgPathD(renderPathToSvgD(object, attrs))),
  );

  const strokeWidth = toNumber(attrs.strokeWidth, 1);
  // Erased-outline override (renderPath:233-236): strokeWidth 0 + visible fill
  // means paper-eraser outline geometry — fill with evenodd so carved holes
  // stay holes instead of filling back in under the nonzero rule.
  const isErasedOutline = toNumber(object.strokeWidth, 0) === 0 && isVisiblePaint(object.fill);
  paintCurrentPath(context, {
    fill: attrs.fill,
    stroke: isErasedOutline ? null : attrs.stroke,
    strokeWidth,
    fillRule: isErasedOutline ? 'evenodd' : (attrs.fillRule || 'nonzero'),
  });
  context.restore();
}

// Twin of renderLine (svgAnnotationRenderers.jsx:471-608): shared
// buildLineRenderSpec geometry (center-relative endpoints, curved branch,
// triangle shaft shortening), dash on the shaft only, rotation about the
// curve-inclusive bbox center.
// Nightly 'measure-plus': the canvas twin of svgAnnotationRenderers'
// renderDimensionLine (thumbnails, zoom proxy, eraser and the flattened
// print draw the same offset line, chevrons, extension lines and caption).
function paintDimensionLine(context, object, line, dash) {
  const { lines, fontPt, lineHeight, captionWidth, captionHeight, geo, style } = dimensionMarkLayout(object, line);
  if (!geo) return;
  const stroke = line.stroke;
  const sw = line.strokeWidth || 1;
  const strokePoints = (points, width, cap = 'round') => {
    context.beginPath();
    points.forEach((p, i) => (i === 0 ? context.moveTo(p.x, p.y) : context.lineTo(p.x, p.y)));
    context.strokeStyle = stroke;
    context.lineWidth = width;
    context.lineCap = cap;
    context.lineJoin = 'round';
    context.stroke();
  };
  const setDash = (d) => { if (typeof context.setLineDash === 'function') context.setLineDash(d); };
  setDash([]);
  geo.extensions.forEach((pair) => strokePoints(pair, DIMENSION_EXTENSION_PT, 'butt'));
  if (geo.elbow) strokePoints(geo.elbow, DIMENSION_EXTENSION_PT, 'butt');
  setDash(dash);
  geo.segments.forEach((pair) => strokePoints(pair, sw, dashCap(dash)));
  setDash([]);
  geo.chevrons.forEach((points) => strokePoints(points, sw));
  if (!lines.length) return;
  context.save();
  context.translate(geo.caption.x, geo.caption.y);
  context.rotate((geo.caption.angle * Math.PI) / 180);
  if (style.bg) {
    const prevAlpha = context.globalAlpha;
    context.globalAlpha = (prevAlpha ?? 1) * style.bgOpacity;
    context.fillStyle = style.bg;
    context.fillRect(
      -captionWidth / 2 - DIMENSION_CAPTION_BG_PAD_PT,
      -captionHeight / 2 - DIMENSION_CAPTION_BG_PAD_PT / 2,
      captionWidth + DIMENSION_CAPTION_BG_PAD_PT * 2,
      captionHeight + DIMENSION_CAPTION_BG_PAD_PT,
    );
    context.globalAlpha = prevAlpha;
  }
  context.font = `${fontPt}px Helvetica`;
  context.fillStyle = style.color || stroke;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  lines.forEach((text, i) => context.fillText(text, 0, (i - (lines.length - 1) / 2) * lineHeight));
  context.restore();
}

function drawLine(context, object) {
  const spec = buildLineRenderSpec(object);
  context.save();
  applyBlendAndOpacity(context, object);

  const angle = toNumber(object?.angle, 0);
  if (angle !== 0) {
    const rawEp = getLineEndpoints(object);
    const midPt = object?.data?.midpoint;
    const bxs = [rawEp.x1, rawEp.x2];
    const bys = [rawEp.y1, rawEp.y2];
    if (midPt) {
      const Cx = 2 * midPt.x - 0.5 * rawEp.x1 - 0.5 * rawEp.x2;
      const Cy = 2 * midPt.y - 0.5 * rawEp.y1 - 0.5 * rawEp.y2;
      const denomX = rawEp.x1 - 2 * Cx + rawEp.x2;
      const denomY = rawEp.y1 - 2 * Cy + rawEp.y2;
      if (Math.abs(denomX) > 1e-9) {
        const tx = (rawEp.x1 - Cx) / denomX;
        if (tx > 0 && tx < 1) {
          const o = 1 - tx;
          bxs.push(o * o * rawEp.x1 + 2 * o * tx * Cx + tx * tx * rawEp.x2);
        }
      }
      if (Math.abs(denomY) > 1e-9) {
        const ty = (rawEp.y1 - Cy) / denomY;
        if (ty > 0 && ty < 1) {
          const o = 1 - ty;
          bys.push(o * o * rawEp.y1 + 2 * o * ty * Cy + ty * ty * rawEp.y2);
        }
      }
    }
    const cx = (Math.min(...bxs) + Math.max(...bxs)) / 2;
    const cy = (Math.min(...bys) + Math.max(...bys)) / 2;
    applyRotation(context, angle, cx, cy);
  }

  const dash = drawnDashArray(object) || [];
  if (typeof context.setLineDash === 'function') context.setLineDash(dash);

  if (spec.kind !== 'curved' && isDimensionMeasure(object)) {
    paintDimensionLine(context, object, spec.line, dash);
    context.restore();
    return;
  }
  if (spec.kind === 'curved') {
    context.beginPath();
    traceCommandsInto(context, parseSvgPathD(spec.path.d));
    context.strokeStyle = spec.path.stroke;
    context.lineWidth = spec.path.strokeWidth;
    context.lineCap = 'round';
    context.stroke();
  } else {
    context.beginPath();
    context.moveTo(spec.line.x1, spec.line.y1);
    context.lineTo(spec.line.x2, spec.line.y2);
    context.strokeStyle = spec.line.stroke;
    context.lineWidth = spec.line.strokeWidth;
    context.lineCap = 'round';
    context.stroke();
  }
  paintArrowheadSpec(context, spec.arrowhead);
  context.restore();
}

// UX 2026-09-09 (Drawboard/studio parity, twin of CloudOutline in
// svgAnnotationRenderers.jsx / cloudSvgPaint.js):
//  * the scalloped fill region (one nonzero path, only when the fill paint is
//    visible) is KNOCKED OUT under the whole stroke band before the crowns are
//    painted, so a translucent stroke composites over the page and never over
//    its own fill. Canvas has no mask primitive, so the fill is painted on a
//    scratch layer, the stroke band is erased from it (destination-out with
//    the outline at the ink width, round caps/joins) and the layer is
//    composited back with the object's own opacity/blend — never a
//    destination-out on the shared canvas, which would punch holes in
//    annotations painted underneath.
//  * the crowns are stroked ONE RUN AT A TIME (the studio's per-run <path>s),
//    so overlapping run junctions composite per run like the SVG layer.
//  * the fill AND the runs are painted on that layer at FULL alpha and the
//    layer is composited once with the object's opacity — the SVG `<g opacity>`
//    group buffer, so a junction never double-counts the object's opacity.
// A context without a backing canvas (recording contexts, unsupported
// environments) falls back to painting inline, which keeps the geometry path
// identical; only the knockout and the group compositing are lost.
const scratchLayerByContext = typeof WeakMap === 'function' ? new WeakMap() : null;

const createScratchCanvas = (width, height, base) => {
  try {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  } catch { /* fall through */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas;
    }
  } catch { /* fall through */ }
  try {
    // node-canvas exposes a constructible Canvas class on the element.
    if (base && typeof base.constructor === 'function') {
      const canvas = new base.constructor(width, height);
      if (canvas && typeof canvas.getContext === 'function') return canvas;
    }
  } catch { /* fall through */ }
  return null;
};

const acquireScratchLayer = (context) => {
  const base = context?.canvas;
  const width = Number(base?.width);
  const height = Number(base?.height);
  if (!(width > 0) || !(height > 0) || typeof context.getTransform !== 'function') return null;
  let layer = scratchLayerByContext?.get(context) || null;
  if (!layer || layer.canvas.width !== width || layer.canvas.height !== height) {
    const canvas = createScratchCanvas(width, height, base);
    const scratch = canvas?.getContext?.('2d') || null;
    if (!scratch) return null;
    layer = { canvas, context: scratch };
    scratchLayerByContext?.set(context, layer);
  }
  return layer;
};

const strokeCloudRuns = (context, geometry, stroke, strokeWidth) => {
  const runs = Array.isArray(geometry.outlineRuns) && geometry.outlineRuns.length > 0
    ? geometry.outlineRuns
    : [geometry.outline];
  if (typeof context.setLineDash === 'function') context.setLineDash([]);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = stroke;
  context.lineWidth = strokeWidth;
  for (const run of runs) {
    context.beginPath();
    traceCommandsInto(context, run);
    context.stroke();
  }
};

// Paint the WHOLE cloud (knocked-out fill + every run) on the scratch layer at
// full alpha, then composite the layer ONCE with the object's opacity / blend
// mode — the canvas twin of the SVG `<g opacity>` the screen renders.
//
// UX 2026-09-09 (run-junction opacity parity): the runs must composite with
// each other BEFORE the object's opacity is applied, exactly as they do inside
// an SVG group buffer. Multiplying the opacity into every run stroke instead
// (globalAlpha per `stroke()`) makes a junction covered by two runs land at
// 1-(1-strokeAlpha*objectOpacity)^2 rather than (1-(1-strokeAlpha)^2)*objectOpacity
// — for rgba(...,.5) at opacity .5 that is .4375 vs .375, ~13/255 of visible
// double-darkening at every junction that the screen, the studio and Drawboard
// do not have.
//
// The same layer carries the fill knockout (canvas has no mask primitive): the
// fill is painted, the stroke band is erased from it (destination-out at the
// ink width) and the crowns are stroked over it — never a destination-out on
// the shared canvas, which would punch holes in annotations painted underneath.
//
// Returns false when no scratch layer is available (recording contexts,
// canvases without getTransform) so the caller paints inline instead; only the
// knockout and the group compositing are lost, never the geometry.
const paintCloudThroughLayer = (context, object, geometry, paint) => {
  const layer = acquireScratchLayer(context);
  if (!layer) return false;
  const scratch = layer.context;
  scratch.save();
  scratch.setTransform(1, 0, 0, 1, 0, 0);
  scratch.globalAlpha = 1;
  scratch.globalCompositeOperation = 'source-over';
  scratch.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
  scratch.setTransform(context.getTransform());
  if (paint.hasFill) {
    scratch.beginPath();
    traceCommandsInto(scratch, geometry.fill);
    scratch.fillStyle = object.fill;
    scratch.fill('nonzero');
    if (paint.hasStroke) {
      scratch.globalCompositeOperation = 'destination-out';
      strokeCloudRuns(scratch, geometry, '#000', geometry.strokeWidth);
      scratch.globalCompositeOperation = 'source-over';
    }
  }
  if (paint.hasStroke) strokeCloudRuns(scratch, geometry, paint.stroke, geometry.strokeWidth);
  scratch.restore();
  // One composite with the object's opacity / blend mode, which
  // applyBlendAndOpacity already put on `context`.
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(layer.canvas, 0, 0);
  context.restore();
  return true;
};

function drawCloud(context, object, geometry, strokeFallback = null) {
  const strokePaint = isVisiblePaint(object.stroke) ? object.stroke : strokeFallback;
  const hasStroke = isVisiblePaint(strokePaint) && geometry.strokeWidth > 0;
  const hasFill = Boolean(geometry.fill) && isVisiblePaint(object.fill);
  context.save();
  applyBlendAndOpacity(context, object);
  context.translate(geometry.origin.x, geometry.origin.y);
  applyRotation(context, geometry.angle, geometry.pivot.x, geometry.pivot.y);
  // The group buffer is what makes the knockout possible AND what keeps run
  // junctions off the object's opacity; either need is enough to want it.
  const wantsLayer = (hasFill && hasStroke) || (hasStroke && context.globalAlpha < 1);
  const painted = wantsLayer
    && paintCloudThroughLayer(context, object, geometry, { hasFill, hasStroke, stroke: strokePaint });
  if (!painted) {
    if (hasFill) {
      context.beginPath();
      traceCommandsInto(context, geometry.fill);
      paintCurrentPath(context, { fill: object.fill, stroke: null, strokeWidth: 0, fillRule: 'nonzero' });
    }
    if (hasStroke) strokeCloudRuns(context, geometry, strokePaint, geometry.strokeWidth);
  }
  context.restore();
}

// Owner Test 15 (2026-10-02), twin of KnockoutMaskedShape (SVG): a shape
// whose see-through border would show its fill under the inner half of the
// stroke gets its fill painted on the scratch layer, the stroke band erased
// from it (destination-out at the ink width, solid, the stroke's join) and
// the layer composited back with the context's own alpha / blend - the cloud
// knockout above, for any traced outline. `trace(ctx)` issues the outline
// path. Returns false when there is no scratch layer, so the caller paints
// the fill inline as it always did.
const paintKnockedOutFill = (context, trace, { fill, strokeWidth, lineJoin = 'miter' }) => {
  const layer = acquireScratchLayer(context);
  if (!layer) return false;
  const scratch = layer.context;
  scratch.save();
  scratch.setTransform(1, 0, 0, 1, 0, 0);
  scratch.globalAlpha = 1;
  scratch.globalCompositeOperation = 'source-over';
  scratch.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
  scratch.setTransform(context.getTransform());
  scratch.beginPath();
  trace(scratch);
  scratch.fillStyle = fill;
  scratch.fill('nonzero');
  scratch.globalCompositeOperation = 'destination-out';
  if (typeof scratch.setLineDash === 'function') scratch.setLineDash([]);
  scratch.lineJoin = lineJoin;
  scratch.lineCap = 'round';
  scratch.lineWidth = strokeWidth;
  scratch.strokeStyle = '#000';
  scratch.stroke();
  scratch.restore();
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(layer.canvas, 0, 0);
  context.restore();
  return true;
};

// Twin of renderPolygon / renderPolyline: the exact SVG transform chain
// (translate → rotate about the pathOffset-corrected center → scale →
// translate(−pathOffset)) so points land where the SVG puts them.
function drawPoints(context, object, close) {
  const points = Array.isArray(object?.points) ? object.points : [];
  if (points.length === 0) return;
  // UX 2026-09-09: closed polygons AND open polylines both take the Cloud
  // style; resolveAnnotationCloudSpec decides, and the shared geometry
  // resolver hands back the studio's crowns with any scale already baked into
  // the vertices. An open polyline has no interior, so it never paints a fill.
  const cloudGeometry = resolveAnnotationCloudSpec(object)
    ? resolveCloudAnnotationGeometry(object)
    : null;
  if (cloudGeometry) {
    drawCloud(context, object, cloudGeometry, close ? null : '#000');
    return;
  }
  const scaleX = toNumber(object.scaleX, 1) || 1;
  const scaleY = toNumber(object.scaleY, 1) || 1;
  const pathOffsetX = toNumber(object.pathOffset?.x);
  const pathOffsetY = toNumber(object.pathOffset?.y);
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const point of points) {
    const x = toNumber(point?.x);
    const y = toNumber(point?.y);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }

  context.save();
  applyBlendAndOpacity(context, object);
  context.translate(toNumber(object.left), toNumber(object.top));
  applyRotation(
    context,
    toNumber(object.angle),
    scaleX * ((minX + maxX) / 2 - pathOffsetX),
    scaleY * ((minY + maxY) / 2 - pathOffsetY),
  );
  context.scale(scaleX, scaleY);
  context.translate(-pathOffsetX, -pathOffsetY);

  const strokeWidth = toNumber(object.strokeWidth, 1);
  // A curved polyline draws its spans as true cubics, like the SVG layer.
  const spans = close ? [] : polySplineSpans(object);
  const tracePoints = (target) => {
    if (spans.length) {
      target.moveTo(spans[0].from.x, spans[0].from.y);
      for (const s of spans) target.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y);
      return;
    }
    points.forEach((point, index) => {
      const x = toNumber(point?.x);
      const y = toNumber(point?.y);
      if (index === 0) target.moveTo(x, y);
      else target.lineTo(x, y);
    });
    if (close) target.closePath();
  };
  // Owner Test 15: a see-through border never shows the fill under it.
  const knockedOut = close
    && shouldKnockOutShapeFill({
      fill: object.fill,
      stroke: object.stroke,
      strokeWidth,
      opacity: context.globalAlpha,
    })
    && paintKnockedOutFill(context, tracePoints, { fill: object.fill, strokeWidth, lineJoin: 'round' });
  context.beginPath();
  tracePoints(context);

  const outlineDash = drawnDashArray(object) || [];
  if (typeof context.setLineDash === 'function') context.setLineDash(outlineDash);
  // A closed outline's dashes end square, as renderPolygon draws them.
  context.lineCap = close ? dashCap(outlineDash) : 'round';
  context.lineJoin = 'round';
  paintCurrentPath(context, {
    // Polygon: stroke defaults to invisible like SVG (renderPolygon:780);
    // polyline defaults to '#000' (renderPolyline:858). Both honor fill.
    fill: !knockedOut && isVisiblePaint(object.fill) ? object.fill : null,
    stroke: isVisiblePaint(object.stroke) ? object.stroke : (close ? null : '#000'),
    strokeWidth,
  });
  context.restore();
}

// --- CSS first-baseline resolution ------------------------------------------
// The SVG/CSS renderers place each line's glyph baseline by half-leading from
// the font's LAYOUT ascent/descent (CSS inline layout, and what SVG
// dominant-baseline='central' derives from), while canvas textBaseline='middle'
// anchors the em-square midpoint — Chromium lands 'middle'-anchored glyphs
// ~0.5-0.9px HIGHER than the same text in the SVG layer, so entering/leaving
// eraser mode visibly nudged text up/down. cssFirstBaseline resolves the CSS
// distance from a line box's TOP to its glyph baseline so the painter can
// anchor with textBaseline='alphabetic' at the exact SVG position.
//
// Worker-safety: this module must stay import-safe with no DOM (see header —
// annotationCanvasWorker.js imports it). The probe div is created lazily, only
// inside this call and only when `document` exists. Workers (OffscreenCanvas)
// and DOM-less Node tests use the measureText fallback:
// lineHeightPx/2 + (fontBoundingBoxAscent − fontBoundingBoxDescent)/2 — the
// dominant-baseline='central' formula. That fallback is exact for the metrics
// the canvas reports but APPROXIMATE for ascent-hacked fonts (e.g. macOS
// Helvetica) whose CSS layout metrics differ from the canvas bounding box.
// `context.font` must already be set to `cssFontShorthand` by the caller so
// the fallback measures the right font. Returns null when no baseline can be
// resolved — callers keep the legacy 'middle' anchoring in that case.
const cssFirstBaselineCache = new Map();
export function cssFirstBaseline(context, cssFontShorthand, lineHeightPx) {
  const key = `${cssFontShorthand}|${lineHeightPx}`;
  if (cssFirstBaselineCache.has(key)) return cssFirstBaselineCache.get(key);
  let offset = null;
  if (typeof document !== 'undefined' && document.body) {
    try {
      const probe = document.createElement('div');
      probe.style.position = 'fixed';
      probe.style.visibility = 'hidden';
      probe.style.left = '-9999px';
      // Order matters: the font shorthand RESETS line-height, so set it after.
      probe.style.font = cssFontShorthand;
      probe.style.lineHeight = `${lineHeightPx}px`;
      probe.textContent = 'Hg';
      // A zero-size inline-block sits ON the text baseline — its bottom edge
      // relative to the div top IS the first-line baseline offset.
      const marker = document.createElement('span');
      marker.style.display = 'inline-block';
      marker.style.width = '0';
      marker.style.height = '0';
      probe.appendChild(marker);
      document.body.appendChild(probe);
      const measured = marker.getBoundingClientRect().bottom
        - probe.getBoundingClientRect().top;
      probe.remove();
      if (Number.isFinite(measured) && measured > 0) offset = measured;
    } catch {
      offset = null;
    }
  }
  if (offset == null && context && typeof context.measureText === 'function') {
    const metrics = context.measureText('Hg');
    const ascent = metrics?.fontBoundingBoxAscent;
    const descent = metrics?.fontBoundingBoxDescent;
    if (Number.isFinite(ascent) && Number.isFinite(descent)) {
      offset = lineHeightPx / 2 + (ascent - descent) / 2;
    }
  }
  // Cache resolved offsets only — null (metrics unavailable) may be transient
  // (document.body not attached yet, stub contexts without font metrics) and
  // must not poison later lookups for the same font.
  if (offset != null) cssFirstBaselineCache.set(key, offset);
  return offset;
}

// break-all wrap, walked by GRAPHEME CLUSTER.
//
// 2026-09-15 (emoji changed shape mid-zoom): both wrappers here used to walk
// `for (const character of paragraph)`, which iterates CODE POINTS. A skin
// tone, a keycap, a flag or a ZWJ sequence is several code points, so the break
// could land INSIDE one emoji and paint the halves as separate glyphs on two
// lines. The SVG twin wraps with CSS `word-break: break-all`, and CSS breaks
// between typographic character units — it can never split a cluster. Since
// this painter IS the visible annotation surface for the zoom/scroll proxy
// window (LightweightAnnotationOverlay mounts with visible={suspendFullSvgForProxy}),
// the disagreement showed up as emoji mangling themselves the moment a zoom
// gesture started and healing again when the SVG came back. Same splitter as
// the PDF export wrapper (src/utils/textGraphemes.js).
function wrapByGraphemeBreakAll(context, paragraph, innerWidth, wrapWords = false) {
  // Word-wrap marks (beta 'word-wrap') break at spaces instead, with the same
  // rules as their CSS twin (textWrapMode.js).
  const lines = wrapParagraph(paragraph, innerWidth, (value) => context.measureText(value).width, { wrapWords });
  // The space a line wraps at hangs in CSS: it takes no room, so a centred or
  // right-aligned line does not move over for it (KAL-1044).
  return lines.map((line, index) => (index < lines.length - 1 ? line.trimEnd() : line));
}

// Twin of renderText (svgAnnotationRenderers.jsx:964-1168): break-all wrap at
// the padded inner width, Fabric's ×1.13 line step, half-leading vertical
// centering per line box, decorations, alignment, background + border rects,
// descender-buffered clip.
function drawText(context, object) {
  const scaleX = Math.abs(toNumber(object.scaleX, 1) || 1);
  const scaleY = Math.abs(toNumber(object.scaleY, 1) || 1);
  const fontSize = Math.max(1, toNumber(object.fontSize, 16));
  const fontFamily = String(object.fontFamily || 'sans-serif').split(',')[0].replace(/["']/g, '');
  const fontShorthand = `${object.fontStyle || 'normal'} ${object.fontWeight || 'normal'} ${fontSize}px ${fontFamily}`;
  const text = String(object.text || '');
  const objType = String(object.type || '').toLowerCase();

  // Sizing twin of renderText:980-991 — textboxes trust their stored dims;
  // i-text / text without stored bounds get a measure pass. The shared
  // measureTextBounds helper is DOM-bound (document.createElement), so this
  // worker-safe painter measures with its own live context instead: same
  // wrap-at-container-width walk, same +4px anti-clip padding, same 20px /
  // one-line floors. Without this fallback, dimensionless text annotations
  // silently vanished from eraser/proxy frames.
  let effectiveWidth;
  let effectiveHeight;
  if (objType === 'textbox' && object.width && object.height) {
    effectiveWidth = Math.abs(toNumber(object.width)) * scaleX;
    effectiveHeight = Math.abs(toNumber(object.height)) * scaleY;
  } else {
    const lineHeightRaw = toNumber(object.lineHeight, 1.16) || 1.16;
    const containerWidth = toNumber(object.width, 100) || 100;
    const singleLineH = fontSize * lineHeightRaw;
    if (!text.trim()) {
      effectiveWidth = 20 * scaleX;
      effectiveHeight = singleLineH * scaleY;
    } else {
      context.save();
      context.font = fontShorthand;
      let maxLineWidth = 0;
      let totalVisualLines = 0;
      for (const line of text.split('\n')) {
        if (line === '') {
          totalVisualLines += 1;
          continue;
        }
        const naturalWidth = context.measureText(line).width;
        if (naturalWidth <= containerWidth) {
          maxLineWidth = Math.max(maxLineWidth, naturalWidth);
          totalVisualLines += 1;
        } else {
          maxLineWidth = containerWidth;
          // Same word-boundary walk as measureTextBounds — a ceil(width /
          // container) approximation under-counts and the block jumps a line.
          totalVisualLines += countWrappedLines(context, line, containerWidth);
        }
      }
      context.restore();
      effectiveWidth = Math.max(maxLineWidth + 4, 20) * scaleX;
      effectiveHeight = Math.max(totalVisualLines * singleLineH + 4, singleLineH) * scaleY;
    }
  }
  if (effectiveWidth <= 0 || effectiveHeight <= 0) return;

  context.save();
  applyBlendAndOpacity(context, object);
  context.translate(toNumber(object.left), toNumber(object.top));
  applyRotation(context, toNumber(object.angle), effectiveWidth / 2, effectiveHeight / 2);

  // w43: twin of renderText's cloud border - a text box with line style Cloud
  // paints the house rectangle cloud (utils/textCloudBorder.js) in this local
  // frame, its background filling the scalloped region.
  const cloudBorder = textboxCloudStandIn(object, { left: 0, top: 0, width: effectiveWidth, height: effectiveHeight });
  const cloudBorderGeometry = cloudBorder && resolveAnnotationCloudSpec({ ...cloudBorder, angle: 0 })
    ? resolveCloudAnnotationGeometry({ ...cloudBorder, angle: 0 })
    : null;
  if (cloudBorderGeometry) {
    drawCloud(context, { ...cloudBorder, angle: 0, opacity: object.opacity ?? 1, globalCompositeOperation: object.globalCompositeOperation }, cloudBorderGeometry);
  }
  if (!cloudBorderGeometry && isVisiblePaint(object.backgroundColor)) {
    context.fillStyle = object.backgroundColor;
    // Owner Test 15: under a see-through border the background stops at the
    // border's inner edge (renderText twin).
    const backgroundBox = toNumber(object.strokeWidth) > 0 && isVisiblePaint(object.stroke)
      && shouldKnockOutShapeFill({
        fill: object.backgroundColor,
        stroke: object.stroke,
        strokeWidth: object.strokeWidth,
        opacity: context.globalAlpha,
      })
      ? insetRectForFill({ x: 0, y: 0, width: effectiveWidth, height: effectiveHeight }, toNumber(object.strokeWidth))
      : { x: 0, y: 0, width: effectiveWidth, height: effectiveHeight };
    context.fillRect(backgroundBox.x, backgroundBox.y, backgroundBox.width, backgroundBox.height);
  }
  if (!cloudBorderGeometry && toNumber(object.strokeWidth) > 0 && isVisiblePaint(object.stroke)) {
    context.strokeStyle = object.stroke;
    context.lineWidth = toNumber(object.strokeWidth);
    const borderDash = drawnDashArray(object) || [];
    if (typeof context.setLineDash === 'function') context.setLineDash(borderDash);
    context.lineCap = dashCap(borderDash);
    context.strokeRect(0, 0, effectiveWidth, effectiveHeight);
    if (typeof context.setLineDash === 'function') context.setLineDash([]);
  }

  const pad = TEXT_PADDING;
  const innerWidth = Math.max(0, effectiveWidth - 2 * pad);
  const innerHeight = Math.max(0, effectiveHeight - 2 * pad);
  const descenderBuffer = fontSize * 0.35;
  const innerDisplayHeight = innerHeight + descenderBuffer;
  context.font = fontShorthand;

  // break-all wrap — cluster-by-cluster breaks, mirroring the foreignObject CSS.
  const lines = [];
  text.split(/\r?\n/).forEach((paragraph) => {
    if (!paragraph) { lines.push(''); return; }
    lines.push(...wrapByGraphemeBreakAll(context, paragraph, innerWidth, textWrapsWords(object)));
  });

  const lineHeightPx = fontSize * (toNumber(object.lineHeight, 1.16) || 1.16) * 1.13;
  const blockHeight = lines.length * lineHeightPx;
  const verticalAlign = object.verticalAlign || 'top';
  // The descender strip is not free space (plainTextRowStyle).
  const freeSpace = Math.max(0, innerHeight - blockHeight);
  const blockTop = pad + (verticalAlign === 'middle' ? freeSpace / 2 : verticalAlign === 'bottom' ? freeSpace : 0);

  const textAlign = object.textAlign || 'left';
  context.textAlign = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'right' : 'left';
  const anchorX = textAlign === 'center' ? pad + innerWidth / 2
    : textAlign === 'right' ? pad + innerWidth
      : pad;
  // Glyph baseline correction (2026-07-14): anchoring 'middle' at the line-box
  // center sat glyphs ~0.5px above the SVG foreignObject (16px Helvetica) —
  // text nudged on every eraser-mode toggle. Anchor 'alphabetic' at the CSS
  // first baseline instead; keep the legacy 'middle' anchor only when no
  // baseline is resolvable (no DOM and no font metrics).
  const baselineInLine = cssFirstBaseline(context, fontShorthand, lineHeightPx);
  const anchorInLine = baselineInLine ?? lineHeightPx / 2;
  context.textBaseline = baselineInLine == null ? 'middle' : 'alphabetic';
  context.fillStyle = isVisiblePaint(object.fill) ? object.fill : '#000';
  // Blink paint-offset snap parity (2026-07-14, probe-verified): Chromium
  // PAINTS foreignObject text with the text block's paint offset snapped to
  // an integer in the fo's LOCAL px space — painted baseline_i =
  // round(foY + blockTop) + i*lineHeightPx + baselineInLine — while DOM
  // geometry APIs report the unrounded layout position. Anchoring at the
  // unrounded blockTop left canvas glyphs up to 0.5 page units off the SVG's
  // painted glyphs, a zoom-PROPORTIONAL drift (0.5 css px at fit-page, 1 css
  // px at 233%) on every eraser toggle. The SVG g translate(left, top) is a
  // raster transform OUTSIDE the snap — mirrored here by context.translate —
  // and painter blockTop = fo y (pad) + align offset, so rounding blockTop is
  // exactly Blink's snap. Only valid with the real baseline anchor; the
  // legacy 'middle' fallback keeps unsnapped placement.
  const paintBlockTop = baselineInLine == null ? blockTop : Math.round(blockTop);

  // Clip like the foreignObject (overflow hidden at padded box + descender).
  context.beginPath();
  context.rect(pad, pad, innerWidth, innerDisplayHeight);
  context.clip();

  const decorationWidth = Math.max(1, fontSize / 14);
  // Decorations keep the exact visual positions they were tuned to — offsets
  // from the old line-box center (centerY = lineTop + lineHeightPx/2) —
  // re-expressed relative to the baseline anchor. Only the glyphs move by the
  // baseline correction; the decorations must not shift to new absolute spots.
  const underlineOffset = (lineHeightPx / 2 - anchorInLine) + fontSize * 0.36;
  const linethroughOffset = (lineHeightPx / 2 - anchorInLine) - fontSize * 0.08;
  lines.forEach((line, index) => {
    const lineTop = paintBlockTop + index * lineHeightPx;
    if (lineTop > pad + innerDisplayHeight) return;
    const glyphY = lineTop + anchorInLine;
    context.fillText(line, anchorX, glyphY);
    if ((object.underline || object.linethrough) && line) {
      const lineWidthPx = context.measureText(line).width;
      const startX = textAlign === 'center' ? anchorX - lineWidthPx / 2
        : textAlign === 'right' ? anchorX - lineWidthPx
          : anchorX;
      context.save();
      context.strokeStyle = context.fillStyle;
      context.lineWidth = decorationWidth;
      if (typeof context.setLineDash === 'function') context.setLineDash([]);
      if (object.underline) {
        const y = glyphY + underlineOffset;
        context.beginPath();
        context.moveTo(startX, y);
        context.lineTo(startX + lineWidthPx, y);
        context.stroke();
      }
      if (object.linethrough) {
        const y = glyphY + linethroughOffset;
        context.beginPath();
        context.moveTo(startX, y);
        context.lineTo(startX + lineWidthPx, y);
        context.stroke();
      }
      context.restore();
    }
  });
  context.restore();
}

// Counter pins — already the exact twin of renderCounter
// (svgAnnotationRenderers.jsx:1562-1627): Shottr-style single filled path
// (bubble + tangent nubbin) with a centered number, built from `radius`
// (hand-built counter JSON has NO width/height).
function drawCounter(context, object) {
  const radius = Math.max(1, toNumber(object?.radius, 14) * Math.abs(toNumber(object?.scaleX, 1) || 1));
  const centerX = toNumber(object?.left) + radius;
  const centerY = toNumber(object?.top) + radius;
  const color = isVisiblePaint(object?.fill)
    ? object.fill
    : (isVisiblePaint(object?.data?.color) ? object.data.color : '#ef4444');
  const pointerAngleDeg = object?.data?.pointerAngle != null ? toNumber(object.data.pointerAngle, 225) : 225;

  const angleRad = (pointerAngleDeg * Math.PI) / 180;
  const tipExtension = radius * 0.5;
  const tipDistance = radius + tipExtension;
  const tipX = centerX + Math.cos(angleRad) * tipDistance;
  const tipY = centerY + Math.sin(angleRad) * tipDistance;
  const tangentHalfAngle = Math.acos(radius / tipDistance);
  const t1Angle = angleRad + tangentHalfAngle;
  const t2Angle = angleRad - tangentHalfAngle;

  context.save();
  applyBlendAndOpacity(context, object);
  context.beginPath();
  context.moveTo(tipX, tipY);
  context.lineTo(centerX + Math.cos(t1Angle) * radius, centerY + Math.sin(t1Angle) * radius);
  // Sweep the bubble the long way around (away from the nubbin) — the canvas
  // clockwise arc from t1 to t2 matches the SVG large-arc/sweep=1 path.
  context.arc(centerX, centerY, radius, t1Angle, t2Angle, false);
  context.closePath();
  context.fillStyle = color;
  context.fill();

  const label = String(object?.data?.displayNumber ?? 1);
  if (label) {
    const { fontSize, maxWidth } = getCounterLabelLayout(radius, label);
    context.font = `700 ${fontSize}px -apple-system, system-ui, sans-serif`;
    context.textAlign = 'center';
    context.fillStyle = isVisiblePaint(object?.data?.numberColor) ? object.data.numberColor : '#ffffff';
    // SVG centers the number with dominant-baseline='central', which Blink
    // resolves to the alphabetic baseline sitting (layoutAscent −
    // layoutDescent)/2 below the anchor. Canvas textBaseline='middle' anchors
    // the em-square midpoint instead — ~0.8px higher for this font stack — so
    // the number nudged whenever eraser mode swapped presentations. Reproduce
    // the SVG math from the measured font metrics (must measure AFTER
    // context.font is set); old runtimes without fontBoundingBox metrics keep
    // the legacy 'middle' anchor.
    const metrics = typeof context.measureText === 'function'
      ? context.measureText(label)
      : null;
    const ascent = metrics?.fontBoundingBoxAscent;
    const descent = metrics?.fontBoundingBoxDescent;
    if (Number.isFinite(ascent) && Number.isFinite(descent)) {
      context.textBaseline = 'alphabetic';
      context.fillText(label, centerX, centerY + (ascent - descent) / 2, maxWidth);
    } else {
      context.textBaseline = 'middle';
      context.fillText(label, centerX, centerY, maxWidth);
    }
  }
  context.restore();
}

// Legacy arrow groups — twin of renderArrow (svgAnnotationRenderers.jsx:618-675).
// SVG drops every other group kind from the unified loop, so the canvas must too.
function drawGroup(context, object) {
  const children = Array.isArray(object?.objects) ? object.objects : [];
  const lineChild = children.find((child) => {
    const type = String(child?.type || '').toLowerCase();
    return type === 'line' || type === 'polyline' || type === 'path';
  });
  if (!lineChild) return;
  const arrowHead = children.find(
    (child) => child && (child.name === 'arrowHead' || String(child.type || '').toLowerCase() === 'triangle'),
  );

  const x1 = toNumber(object.left) + toNumber(lineChild.x1);
  const y1 = toNumber(object.top) + toNumber(lineChild.y1);
  const x2 = toNumber(object.left) + toNumber(lineChild.x2);
  const y2 = toNumber(object.top) + toNumber(lineChild.y2);
  const angleRad = Math.atan2(y2 - y1, x2 - x1);
  const strokeWidth = toNumber(object.strokeWidth, 2) || 2;
  const headSize = groupArrowHeadSize(strokeWidth, Math.hypot(x2 - x1, y2 - y1));
  const lineEndX = arrowHead ? x2 - (headSize / 3) * Math.cos(angleRad) : x2;
  const lineEndY = arrowHead ? y2 - (headSize / 3) * Math.sin(angleRad) : y2;
  const stroke = isVisiblePaint(object.stroke) ? object.stroke : '#000';

  context.save();
  applyBlendAndOpacity(context, object);
  if (typeof context.setLineDash === 'function') {
    context.setLineDash(drawnDashArray(object) || []);
  }
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(lineEndX, lineEndY);
  context.strokeStyle = stroke;
  context.lineWidth = strokeWidth;
  context.lineCap = 'round';
  context.stroke();
  if (arrowHead) {
    if (typeof context.setLineDash === 'function') context.setLineDash([]);
    context.translate(x2, y2);
    context.rotate(angleRad);
    context.beginPath();
    context.moveTo(-headSize / 3, -headSize / 2);
    context.lineTo((headSize * 2) / 3, 0);
    context.lineTo(-headSize / 3, headSize / 2);
    context.closePath();
    context.fillStyle = stroke;
    context.fill();
  }
  context.restore();
}

// Twin of SVGAnnotationLayer's stamp-proxy branch (<image
// {...getPdfStampProxySvgProps(obj)}>): same box, opacity and rotation about
// the box centre. The image comes from annotationImageCache; one that is still
// decoding is counted as pending so the caller can repaint once it lands.
let pendingImageCount = 0;
function drawImageMark(context, object) {
  const props = getPdfStampProxySvgProps(object);
  if (!(props.width > 0 && props.height > 0)) return;
  const image = getAnnotationImage(props.href);
  if (!image) {
    pendingImageCount += 1;
    return;
  }
  context.save();
  context.globalAlpha = clampOpacity(props.opacity);
  context.globalCompositeOperation = 'source-over';
  const angle = object?.data?.pdfStampAppearanceRotationBaked === true ? 0 : toNumber(object.angle);
  applyRotation(context, angle, props.x + props.width / 2, props.y + props.height / 2);
  context.drawImage(image, props.x, props.y, props.width, props.height);
  context.restore();
}

// KAL-407: a library symbol paints from its own vector paths (Path2D), not
// by decoding its SVG picture — synchronous, crisp, and it works in the
// worker, where an SVG image cannot be decoded. Same box and rotation as the
// SVG layer's stamp <image> (transformSymbolPath).
function drawSymbolStamp(context, object) {
  const symbol = getSymbol(object?.data?.symbolStamp?.id);
  const box = symbolStampBox(object);
  if (!symbol || !(box.width > 0 && box.height > 0) || typeof Path2D !== 'function') return false;
  const color = object.data.symbolStamp.color || '#000000';
  context.save();
  context.globalAlpha = clampOpacity(Number.isFinite(Number(object.opacity)) ? Number(object.opacity) : 1);
  context.globalCompositeOperation = 'source-over';
  context.lineWidth = symbolStampStrokeWidth(symbol, box);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = color;
  context.fillStyle = color;
  for (const path of symbol.paths) {
    const shape = new Path2D(transformSymbolPath(path.d, symbol.viewBox, box));
    if (path.fill) context.fill(shape);
    context.stroke(shape);
  }
  context.restore();
  return true;
}

function traceTextMarkupRuns(context, runs, closed) {
  context.beginPath();
  for (const points of runs) {
    points.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(toNumber(x), toNumber(y));
      else context.lineTo(toNumber(x), toNumber(y));
    });
    if (closed) context.closePath();
  }
}

// Twin of renderTextMarkup (svgAnnotationRenderers.jsx) via
// buildTextMarkupRenderSpec. A uniform-overlap highlight paints nothing here:
// its colour comes from the merged mask paintUniformTextMarkupMasks lays
// beneath every mark (the SVG layer renders it at opacity 0 the same way).
function drawTextMarkup(context, object) {
  if (isUniformTextMarkupHighlight(object)) return;
  const spec = buildTextMarkupRenderSpec(object);
  if (!spec) return;
  context.save();
  context.globalAlpha = clampOpacity(spec.opacity);
  context.globalCompositeOperation = spec.multiply ? 'multiply' : 'source-over';
  if (typeof context.setLineDash === 'function') context.setLineDash([]);
  traceTextMarkupRuns(context, spec.runs, spec.closed);
  if (spec.mode === 'stroke') {
    context.lineCap = 'round';
    context.lineJoin = 'round';
  }
  paintCurrentPath(context, {
    fill: spec.fill,
    stroke: spec.stroke,
    strokeWidth: spec.strokeWidth || 0,
  });
  context.restore();
}

// Twin of SVGAnnotationLayer's uniformTextMarkupElements: one merged fill per
// colour + opacity, painted first so it sits beneath every other mark.
function paintUniformTextMarkupMasks(context, objects) {
  for (const group of groupUniformTextMarkupHighlights(objects)) {
    context.save();
    context.globalAlpha = group.opacity;
    context.globalCompositeOperation = 'source-over';
    traceTextMarkupRuns(context, group.runs, true);
    paintCurrentPath(context, { fill: group.color });
    context.restore();
  }
}

// Owner 2026-10-13: a freehand / smart-fill Survey Marker — twin of
// SurveyMarkerShapePaint (src/survey/markerShapeSvg.jsx). `surveyMarkerShape`
// is the outline already mapped onto the marker's box (page units); the box's
// rotation turns about its centre like the rect branch below.
function drawSurveyMarkerShape(context, object) {
  const shape = object.surveyMarkerShape;
  context.save();
  applyBlendAndOpacity(context, object);
  const left = toNumber(object.left);
  const top = toNumber(object.top);
  applyRotation(context, toNumber(object.angle), left + toNumber(object.width) / 2, top + toNumber(object.height) / 2);
  if (typeof context.setLineDash === 'function') context.setLineDash([]);
  context.beginPath();
  if (shape.type === 'stroke') {
    shape.points.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.lineCap = 'round';
    context.lineJoin = 'round';
    paintCurrentPath(context, {
      stroke: object.needsEntity ? 'rgba(74, 144, 226, 0.35)' : object.fill,
      strokeWidth: shape.width,
    });
  } else {
    for (const polygon of shape.polygons) {
      for (const ring of polygon) {
        ring.forEach(([x, y], index) => {
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
      }
    }
    if (object.needsEntity && typeof context.setLineDash === 'function') context.setLineDash([5, 5]);
    paintCurrentPath(context, {
      fill: object.needsEntity ? 'transparent' : object.fill,
      stroke: object.needsEntity ? '#4A90E2' : 'transparent',
      strokeWidth: object.needsEntity ? 2 : 0,
      fillRule: 'evenodd',
    });
  }
  context.restore();
}

export function drawAnnotationObject(context, object, displayScale = 1) {
  drawAnnotationObjectInk(context, object, displayScale);
  // Nightly 'hatch-fill': the SVG renderers' twin (same hatchFill.js segments).
  if (context && object?.data?.hatch) {
    const paint = hatchPaint(object);
    if (paint) {
      context.save();
      context.globalAlpha *= paint.opacity;
      context.strokeStyle = paint.color;
      context.lineWidth = paint.width;
      context.lineCap = 'butt';
      context.setLineDash([]);
      context.beginPath();
      for (const seg of paint.segments) {
        context.moveTo(seg.x1, seg.y1);
        context.lineTo(seg.x2, seg.y2);
      }
      context.stroke();
      context.restore();
    }
  }
}

function drawAnnotationObjectInk(context, object, displayScale = 1) {
  if (!context || !object) return;
  if (object.surveyMarkerShape) {
    drawSurveyMarkerShape(context, object);
    return;
  }
  // Dual-rep callout projections live in the callouts[] pipeline — the SVG
  // dispatch skips them (SVGAnnotationLayer.jsx:1791-1802) and so must we, or
  // they double-paint over drawCallout.
  if (object?.data?.type === 'callout') return;
  if (object?.data?.type === 'counter') {
    drawCounter(context, object);
    return;
  }
  if (object?.data?.type === 'text-markup') {
    drawTextMarkup(context, object);
    return;
  }
  if (isSymbolStamp(object) && drawSymbolStamp(context, object)) return;
  if (isPdfStampProxy(object)) {
    drawImageMark(context, object);
    return;
  }
  const type = String(object.type || '').toLowerCase();
  if (type === 'path') {
    drawPath(context, object, displayScale);
    return;
  }
  if (type === 'line') {
    drawLine(context, object);
    return;
  }
  if (type === 'polygon') {
    drawPoints(context, object, true);
    return;
  }
  if (type === 'polyline') {
    drawPoints(context, object, false);
    return;
  }
  if (type === 'group') {
    drawGroup(context, object);
    return;
  }
  if (type === 'textbox' || type === 'i-text' || type === 'itext' || type === 'text') {
    drawText(context, object);
    return;
  }

  // Rect / ellipse / circle / triangle — twin of renderRect / renderEllipse:
  // draw at EFFECTIVE (pre-scaled) dims with the RAW strokeWidth so strokes do
  // not scale with the object (SVG never puts these under a scale transform),
  // honor the inset-stroke contract and the dash, and rebuild
  // cloud rects from live geometry.
  const scaleX = toNumber(object.scaleX, 1) || 1;
  const scaleY = toNumber(object.scaleY, 1) || 1;
  const effectiveWidth = Math.abs(toNumber(object.width)) * Math.abs(scaleX);
  const effectiveHeight = Math.abs(toNumber(object.height)) * Math.abs(scaleY);
  const isHighlight = object.globalCompositeOperation === 'multiply';
  const strokeWidth = Math.max(0, toNumber(object.strokeWidth, 0));

  // UX 2026-09-09: rect AND ellipse/circle clouds paint here (triangle has no
  // Cloud style, and resolveAnnotationCloudSpec is what says so - the painter
  // no longer keeps its own suppression list). The shared resolver sizes an
  // ellipse cloud off the LIVE rx/ry (radius for a circle) exactly as
  // renderEllipse does, so the two layers can never disagree.
  const cloudGeometry = type !== 'triangle' && resolveAnnotationCloudSpec(object)
    ? resolveCloudAnnotationGeometry(object)
    : null;
  if (cloudGeometry) {
    drawCloud(context, object, cloudGeometry);
    return;
  }

  context.save();
  applyBlendAndOpacity(context, object);
  context.translate(toNumber(object.left), toNumber(object.top));
  applyRotation(context, toNumber(object.angle), effectiveWidth / 2, effectiveHeight / 2);

  // Nightly 'link-tool', twin of renderRect's link branch: the see-through
  // fill, then the border its style asks for (linkMarkPaint.js).
  if (type === 'rect' && isLinkMark(object)) {
    const paint = linkMarkPaint(object, effectiveWidth, effectiveHeight);
    context.fillStyle = paint.fill;
    context.fillRect(0, 0, effectiveWidth, effectiveHeight);
    if (paint.strokeWidth > 0 && (paint.box || paint.underline)) {
      context.beginPath();
      if (paint.underline) {
        context.moveTo(paint.underline.x1, paint.underline.y1);
        context.lineTo(paint.underline.x2, paint.underline.y2);
      } else {
        context.rect(0, 0, effectiveWidth, effectiveHeight);
      }
      if (typeof context.setLineDash === 'function') context.setLineDash(paint.dash || []);
      context.strokeStyle = paint.stroke;
      context.lineWidth = paint.strokeWidth;
      context.stroke();
    }
    context.restore();
    return;
  }

  const isEllipse = type === 'circle' || type === 'ellipse';

  // Inset-stroke contract (renderRect:324-393 / renderEllipse:933-952): drawn
  // shapes tagged drawn-centered-stroke keep a centered stroke; everything
  // else shrinks by sw/2 so the stroke's OUTER edge lands on the stored box.
  const inset = !isHighlight
    && strokeWidth > 0
    && object?.data?.strokeRenderContract !== DRAWN_CENTERED_STROKE_CONTRACT;
  const half = inset ? strokeWidth / 2 : 0;
  const ellipseRx = object.radius != null
    ? Math.abs(toNumber(object.radius)) * Math.abs(scaleX)
    : Math.abs(toNumber(object.rx)) * Math.abs(scaleX);
  const ellipseRy = object.radius != null
    ? Math.abs(toNumber(object.radius)) * Math.abs(scaleY)
    : Math.abs(toNumber(object.ry)) * Math.abs(scaleY);
  const rectBox = {
    x: half,
    y: half,
    width: Math.max(0, effectiveWidth - 2 * half),
    height: Math.max(0, effectiveHeight - 2 * half),
  };
  const traceShape = (target) => {
    if (isEllipse) {
      target.ellipse(
        ellipseRx,
        ellipseRy,
        Math.max(0.5, ellipseRx - half),
        Math.max(0.5, ellipseRy - half),
        0,
        0,
        Math.PI * 2,
      );
    } else if (type === 'triangle') {
      target.moveTo(effectiveWidth / 2, 0);
      target.lineTo(effectiveWidth, effectiveHeight);
      target.lineTo(0, effectiveHeight);
      target.closePath();
    } else {
      target.rect(rectBox.x, rectBox.y, rectBox.width, rectBox.height);
    }
  };
  // Survey-marker pseudo-rects mimic SVG vectorEffect non-scaling-stroke.
  const lineWidth = object?.nonScalingStroke
    ? strokeWidth / Math.max(0.01, displayScale)
    : strokeWidth;
  const strokePaint = isVisiblePaint(object.stroke) ? object.stroke : null;

  // Owner Test 15 (2026-10-02), twin of renderRect / renderEllipse: a
  // see-through border never shows the fill under its inner half - the fill
  // stops at the stroke's inner edge (inset rect; knocked-out ellipse).
  let fillPaint = object.fill;
  if (type !== 'triangle' && strokePaint && shouldKnockOutShapeFill({
    fill: object.fill,
    stroke: strokePaint,
    strokeWidth: lineWidth,
    opacity: context.globalAlpha,
  })) {
    if (isEllipse) {
      if (paintKnockedOutFill(context, traceShape, { fill: object.fill, strokeWidth: lineWidth })) fillPaint = null;
    } else {
      const inner = insetRectForFill(rectBox, lineWidth);
      context.fillStyle = object.fill;
      context.fillRect(inner.x, inner.y, inner.width, inner.height);
      fillPaint = null;
    }
  }

  context.beginPath();
  traceShape(context);
  if (typeof context.setLineDash === 'function') {
    const dash = drawnDashArray(object);
    if (dash) {
      context.setLineDash(dash);
      context.lineCap = dashCap(dash);
    }
  }
  paintCurrentPath(context, {
    fill: fillPaint,
    stroke: strokePaint,
    strokeWidth: lineWidth,
  });
  context.restore();
}

// Twin of renderCallout (svgAnnotationRenderers.jsx:1197-1436).
function drawCallout(context, callout, pageWidth, pageHeight, displayScale = 1) {
  if (!callout || !callout.arrowTip || !callout.knee) return;
  const arrowTip = {
    x: toNumber(callout.arrowTip.x) * pageWidth,
    y: toNumber(callout.arrowTip.y) * pageHeight,
  };
  const knee = {
    x: toNumber(callout.knee.x) * pageWidth,
    y: toNumber(callout.knee.y) * pageHeight,
  };
  const textBox = {
    x: toNumber(callout.textBoxPosition?.x ?? callout.textBox?.x) * pageWidth,
    y: toNumber(callout.textBoxPosition?.y ?? callout.textBox?.y) * pageHeight,
    width: Math.max(18, toNumber(callout.textBoxWidth ?? callout.textBox?.width, 0.1) * pageWidth),
    height: Math.max(18, toNumber(callout.textBoxHeight ?? callout.textBox?.height, 0.05) * pageHeight),
  };
  const lineColor = callout.style?.borderColor || callout.style?.lineColor || DEFAULT_CALLOUT_COLOR;
  const lineThickness = Math.max(1, toNumber(callout.style?.lineThickness, 2));
  const fillColor = callout.style?.fillColor || 'transparent';
  const fillOpacity = Math.max(0.08, Math.min(1, toNumber(callout.style?.fillOpacity, 0.4)));
  const borderOpacity = Math.max(0.2, Math.min(1, toNumber(callout.style?.borderOpacity, 1)));
  const fontSize = Math.max(1, toNumber(callout.style?.fontSize, 12));
  const descenderBuffer = fontSize * 0.35;
  const boxHeightWithDescenders = textBox.height + descenderBuffer;

  // borderWidth 0 — stored box dims ARE the outer border rect (renderCallout:1282).
  const connection = calculateCalloutConnection(
    textBox.x,
    textBox.y,
    textBox.width,
    boxHeightWithDescenders,
    knee,
    arrowTip,
    0,
  );

  const arrowheadStyle = callout.style?.arrowheadStyle ?? ARROWHEAD_STYLES.SOLID_TRIANGLE;
  const arrowAngleDeg = (
    Math.atan2(arrowTip.y - connection.line2Start.y, arrowTip.x - connection.line2Start.x)
    * 180) / Math.PI;
  const arrowheadSpec = buildArrowheadRenderSpec(
    arrowheadStyle, arrowTip.x, arrowTip.y, arrowAngleDeg, lineColor, lineThickness,
    { length: Math.hypot(arrowTip.x - connection.line2Start.x, arrowTip.y - connection.line2Start.y) },
  );
  let line2EndX = arrowTip.x;
  let line2EndY = arrowTip.y;
  if (arrowheadStyle === ARROWHEAD_STYLES.SOLID_TRIANGLE
    || arrowheadStyle === ARROWHEAD_STYLES.OPEN_TRIANGLE) {
    const { headSize } = arrowheadSpec;
    const angleRad = (arrowAngleDeg * Math.PI) / 180;
    line2EndX = arrowTip.x - (headSize / 3) * Math.cos(angleRad);
    line2EndY = arrowTip.y - (headSize / 3) * Math.sin(angleRad);
  }

  // UX 2026-07-14 (zoom-scaling unification): connector lines + box border
  // are page-unit strokes in SVG now (no vector-effect pin), so the painter
  // uses the raw widths too — thickness scales with zoom on both surfaces.

  // UX (2026-07-17): leader line style twin of renderCallout — style.lineStyle
  // dashes line1/line2 AND the box border; the arrowhead stays solid
  // (paintArrowheadSpec resets the dash itself). Absent lineStyle → solid.
  const leaderDash = growDash(calloutLineDashArray(callout.style?.lineStyle), lineThickness) || [];

  context.save();
  // Group opacity (SVG <g opacity={borderOpacity}>) multiplies EVERYTHING.
  context.globalAlpha = borderOpacity;
  context.strokeStyle = lineColor;
  context.lineWidth = lineThickness;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (typeof context.setLineDash === 'function') context.setLineDash(leaderDash);
  context.beginPath();
  if (!connection.shouldHideLine1) {
    context.moveTo(connection.line1Start.x, connection.line1Start.y);
    context.lineTo(connection.effectiveKnee.x, connection.effectiveKnee.y);
  }
  context.moveTo(connection.line2Start.x, connection.line2Start.y);
  context.lineTo(line2EndX, line2EndY);
  context.stroke();
  // Real arrowhead via the shared spec (the old dot was the "arrow looks like
  // a circle" bug). Painted RAW, same as the connector lines and box border —
  // every callout stroke scales with zoom now.
  paintArrowheadSpec(context, arrowheadSpec);

  // w43: twin of renderCallout - line style Cloud clouds ONLY the text box
  // (the leaders above stay straight: calloutLineDashArray gives 'cloud' no
  // dash). Same visible box, border width and fill as the plain branch.
  const boxCloud = calloutBoxCloudStandIn(callout, {
    x: textBox.x, y: textBox.y, width: textBox.width, height: boxHeightWithDescenders,
  }, {
    stroke: lineColor,
    strokeWidth: Math.max(1, lineThickness * 0.7),
    fill: colorWithAlpha(fillColor, fillOpacity),
    opacity: borderOpacity,
  });
  const boxCloudGeometry = boxCloud && resolveAnnotationCloudSpec(boxCloud)
    ? resolveCloudAnnotationGeometry(boxCloud)
    : null;
  if (boxCloudGeometry) {
    drawCloud(context, boxCloud, boxCloudGeometry);
    context.globalAlpha = borderOpacity;
  }
  if (!boxCloudGeometry && isVisiblePaint(fillColor)) {
    context.save();
    context.globalAlpha = borderOpacity * fillOpacity;
    context.fillStyle = fillColor;
    context.fillRect(textBox.x, textBox.y, textBox.width, boxHeightWithDescenders);
    context.restore();
  }
  context.strokeStyle = lineColor;
  context.lineWidth = Math.max(1, lineThickness * 0.7);
  // The leader lines above set lineJoin 'round'; the SVG box rect is SQUARE
  // (rx=0, default miter joins). Without this reset every corner of the box
  // rounds off by lineWidth/2 the moment the eraser presentation opens.
  context.lineJoin = 'miter';
  // Box border shares the leader's line style (paintArrowheadSpec restored
  // its own dash state, so re-assert before the rect stroke).
  if (typeof context.setLineDash === 'function') context.setLineDash(leaderDash);
  context.lineCap = dashCap(leaderDash);
  if (!boxCloudGeometry) context.strokeRect(textBox.x, textBox.y, textBox.width, boxHeightWithDescenders);
  if (typeof context.setLineDash === 'function') context.setLineDash([]);

  const text = String(callout.text || '');
  if (text) {
    const fontFamily = String(callout.style?.fontFamily || 'Arial').split(',')[0].replace(/["']/g, '');
    // UX (2026-07-17): honor the callout's stored bold/italic flags so the
    // eraser presentation matches the SVG view, which now renders them
    // (buildCalloutTextContentStyle parity fix). Same shorthand order as
    // drawText: style weight size family.
    const calloutFontStyle = callout.style?.italic ? 'italic' : 'normal';
    const calloutFontWeight = callout.style?.bold ? 'bold' : 'normal';
    const fontShorthand = `${calloutFontStyle} ${calloutFontWeight} ${fontSize}px ${fontFamily}`;
    context.font = fontShorthand;
    // SVG callout text renders with text-rendering: geometricPrecision
    // (buildCalloutTextContentStyle) — ~13% less ink than Chromium's default
    // canvas rasterization, so without this the eraser view paints visibly
    // BOLDER callout glyphs. Set before the measure loop so wrap points use
    // the same metrics. Plain text boxes use the default on BOTH surfaces —
    // drawText must NOT get this.
    if ('textRendering' in context) context.textRendering = 'geometricPrecision';
    const maxTextWidth = Math.max(1, textBox.width - 2 * TEXT_PADDING);
    const lines = [];
    text.split(/\r?\n/).forEach((paragraph) => {
      if (!paragraph) {
        lines.push('');
        return;
      }
      lines.push(...wrapByGraphemeBreakAll(context, paragraph, maxTextWidth, calloutWrapsWords(callout)));
    });
    const lineHeightPx = fontSize * (toNumber(callout.style?.lineHeight, 1) || 1) * 1.13;
    const availableHeight = boxHeightWithDescenders;
    const maxLines = Math.max(1, Math.floor(availableHeight / lineHeightPx));
    const paintedLines = lines.slice(0, maxLines);
    const blockHeight = paintedLines.length * lineHeightPx;
    // Same places as calloutTextRowStyle; no value is the middle.
    const spare = Math.max(0, availableHeight - blockHeight);
    const edge = Math.min(TEXT_PADDING, spare / 2);
    const row = callout.style?.verticalAlign;
    const startY = textBox.y + (row === 'top' ? edge : row === 'bottom' ? spare - edge : spare / 2);
    const textAlign = callout.style?.textAlign || 'left';
    context.textAlign = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'right' : 'left';
    const anchorX = textAlign === 'center' ? textBox.x + textBox.width / 2
      : textAlign === 'right' ? textBox.x + textBox.width - TEXT_PADDING
        : textBox.x + TEXT_PADDING;
    // Same glyph-baseline correction as drawText: canvas 'middle' sits ~0.9px
    // above the CSS first baseline for 12px Arial, so callout text nudged on
    // every eraser-mode toggle. Anchor 'alphabetic' at the CSS baseline; keep
    // the legacy 'middle' anchor when no baseline is resolvable.
    const baselineInLine = cssFirstBaseline(context, fontShorthand, lineHeightPx);
    const anchorInLine = baselineInLine ?? lineHeightPx / 2;
    context.textBaseline = baselineInLine == null ? 'middle' : 'alphabetic';
    context.fillStyle = callout.style?.fontColor || callout.style?.textColor || '#000000';
    // Blink paint-offset snap parity (2026-07-14, probe-verified — see the
    // drawText twin comment): the SVG callout's foreignObject sits at
    // textBox.y with a flex-centered text block, and Chromium paints its
    // glyphs at round(textBox.y + flexTop) + i*lineHeightPx + baselineInLine,
    // NOT at the unrounded layout position. startY = textBox.y + flexTop, so
    // round(startY) is exactly Blink's snap (in-app: layout 263.328 →
    // painted 263.000; unsnapped canvas text sat 1 css px low at 233% zoom —
    // the "callout text jumps when I switch to the eraser" report).
    const paintStartY = baselineInLine == null ? startY : Math.round(startY);
    // UX (2026-07-17): underline/strikethrough decorations — same offsets as
    // drawText (tuned from the old line-box center, re-expressed against the
    // baseline anchor) so the eraser view matches the SVG's text-decoration
    // rendering, which now draws these stored callout flags.
    const calloutUnderline = !!callout.style?.underline;
    const calloutLinethrough = !!callout.style?.strikethrough;
    const decorationWidth = Math.max(1, fontSize / 14);
    const underlineOffset = (lineHeightPx / 2 - anchorInLine) + fontSize * 0.36;
    const linethroughOffset = (lineHeightPx / 2 - anchorInLine) - fontSize * 0.08;
    paintedLines.forEach((line, index) => {
      const glyphY = paintStartY + index * lineHeightPx + anchorInLine;
      context.fillText(line, anchorX, glyphY);
      if ((calloutUnderline || calloutLinethrough) && line) {
        const lineWidthPx = context.measureText(line).width;
        const startX = context.textAlign === 'center' ? anchorX - lineWidthPx / 2
          : context.textAlign === 'right' ? anchorX - lineWidthPx
            : anchorX;
        context.save();
        context.strokeStyle = context.fillStyle;
        context.lineWidth = decorationWidth;
        if (typeof context.setLineDash === 'function') context.setLineDash([]);
        if (calloutUnderline) {
          const y = glyphY + underlineOffset;
          context.beginPath();
          context.moveTo(startX, y);
          context.lineTo(startX + lineWidthPx, y);
          context.stroke();
        }
        if (calloutLinethrough) {
          const y = glyphY + linethroughOffset;
          context.beginPath();
          context.moveTo(startX, y);
          context.lineTo(startX + lineWidthPx, y);
          context.stroke();
        }
        context.restore();
      }
    });
  }
  context.restore();
}

// One step per painted object, so the background thumbnail paint can stop
// between marks (paintAnnotationCanvasInSlices); paintAnnotationCanvas runs
// it straight through.
function* paintAnnotationCanvasSteps(context, {
  canvasWidth,
  canvasHeight,
  drawScale,
  // Y scale re-derived from the integer backing height — defaults to the X
  // scale for callers without a rounded backing store (tests, ad-hoc paints).
  drawScaleY = drawScale,
  displayScale,
  pageWidth,
  pageHeight,
  offsetX = 0,
  offsetY = 0,
  objects = [],
  callouts = [],
}) {
  if (!context) return { objectCount: 0, calloutCount: 0 };
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvasWidth, canvasHeight);
  context.setTransform(
    drawScale,
    0,
    0,
    drawScaleY,
    -toNumber(offsetX) * drawScale,
    -toNumber(offsetY) * drawScaleY,
  );
  // w52 (2026-09-28): one stacking order per page. A callout is painted at
  // the slot of its projected group in `objects` (same order as the SVG layer,
  // export and print); a callout with no such slot paints on top, as before.
  const calloutsById = new Map();
  callouts.forEach((callout) => {
    if (callout?.id != null && !calloutsById.has(String(callout.id))) {
      calloutsById.set(String(callout.id), callout);
    }
  });
  const painted = new Set();
  pendingImageCount = 0;
  paintUniformTextMarkupMasks(context, objects);
  for (const object of objects) {
    if (object?.data?.type === 'callout') {
      const callout = object?.data?.id != null ? calloutsById.get(String(object.data.id)) : null;
      if (callout && !painted.has(callout)) {
        painted.add(callout);
        drawCallout(context, callout, pageWidth, pageHeight, displayScale);
        yield;
      }
      continue;
    }
    drawAnnotationObject(context, object, displayScale);
    yield;
  }
  for (const callout of callouts) {
    if (!painted.has(callout)) {
      drawCallout(context, callout, pageWidth, pageHeight, displayScale);
      yield;
    }
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  // pendingImageCount: image marks skipped because their image is still
  // decoding - repaint once preloadAnnotationImages(objects) resolves.
  return { objectCount: objects.length, calloutCount: callouts.length, pendingImageCount };
}

export function paintAnnotationCanvas(context, options) {
  const steps = paintAnnotationCanvasSteps(context, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

const yieldToMainThread = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * paintAnnotationCanvas for background work (the document thumbnail): the same
 * paint, in the same order, onto a canvas nobody else draws on, but it gives
 * the main thread back every `budgetMs` so a dense page (hundreds of marks,
 * ~80ms in one go) never becomes one long task. `isCancelled()` stops it
 * between marks; the result is then null.
 */
export async function paintAnnotationCanvasInSlices(context, options, {
  budgetMs = 12,
  yieldFn = yieldToMainThread,
  isCancelled = () => false,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
} = {}) {
  const steps = paintAnnotationCanvasSteps(context, options);
  let sliceStart = now();
  let step = steps.next();
  while (!step.done) {
    if (now() - sliceStart >= budgetMs) {
      // eslint-disable-next-line no-await-in-loop
      await yieldFn();
      if (isCancelled()) { steps.return(); return null; }
      sliceStart = now();
    }
    step = steps.next();
  }
  return step.value;
}
