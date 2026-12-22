/**
 * annotationCreationCommit.js — commit-JSON builders for SVG-native creation.
 *
 * The unified renderer draws creation previews inside SVGAnnotationLayer and
 * commits page JSON directly (no Fabric canvas in the loop). These builders
 * replicate what `new fabric.Rect/Ellipse/Line(...).toObject(CUSTOM_PROPS)`
 * plus FabricDrawingCanvas.commitShape() used to emit, field for field, so
 * downstream consumers (SVG renderers, serializers, sync fingerprints, PDF
 * export, undo deltas) see byte-stable shapes across the migration.
 *
 * Pure JS — Node test runner imports this directly.
 */
import { penWidthFactors, smoothPenInputPoints } from './penTypes.js';
import { smoothInkCenterline } from './inkSmoothing.js';
import {
  computeDrawnBoundaryShapePreviewGeometry,
  tagDrawnCenteredStrokeGeometry,
} from './shapeCommitGeometry.js';
import { createProductionPaperInk } from './productionPaperInk.js';
import { dashForLineStyle } from './lineStyleOptions.js';
import { toolSupportsCloudBorderStyle } from './pdfAnnotationAppearance.js';
import { normalizePolyPointsToLocal } from './polyDraft.js';
import { round2 } from './annotationCommitRounding.js';
import { SPLINE_STEP, sampleSpline } from './polySpline.js';

// fabric 7 base-object serialization envelope (Object.mjs toObject defaults,
// NUM_FRACTION_DIGITS rounding upstream of these constants). Deliberately
// frozen: if the fabric dependency is upgraded, new envelope fields should be
// added here CONSCIOUSLY, not silently.
export const FABRIC_BASE_ENVELOPE = Object.freeze({
  version: '7.4.0',
  originX: 'left',
  originY: 'top',
  strokeDashOffset: 0,
  strokeMiterLimit: 4,
  scaleX: 1,
  scaleY: 1,
  angle: 0,
  flipX: false,
  flipY: false,
  opacity: 1,
  shadow: null,
  visible: true,
  backgroundColor: '',
  fillRule: 'nonzero',
  paintFirst: 'fill',
  globalCompositeOperation: 'source-over',
  skewX: 0,
  skewY: 0,
  strokeLineCap: 'butt',
  strokeLineJoin: 'miter',
});

// Residue the old pen path carried through `e.path.toObject(CUSTOM_PROPS)` —
// mostly inert residue kept so pen-commit JSON stays diff-stable. The
// production paper-ink builder strips originX/originY because its commands
// already live in page space; retaining those fields makes SVG apply Fabric's
// center-offset transform a second time.
// (PencilBrush paths serialize strokeMiterLimit 10; createProductionPaperInk
// overrides cap/join to round and owns all geometry/paint fields.)
export const PEN_FABRIC_RESIDUE = Object.freeze({
  version: '7.4.0',
  originX: 'left',
  originY: 'top',
  strokeDashArray: null,
  strokeDashOffset: 0,
  strokeMiterLimit: 10,
  strokeUniform: false,
  opacity: 1,
  shadow: null,
  visible: true,
  backgroundColor: '',
  paintFirst: 'fill',
  flipX: false,
  flipY: false,
  skewX: 0,
  skewY: 0,
});

/**
 * hex + opacity% → rgba() string. Ported verbatim from
 * FabricDrawingCanvas.composeColor: 'transparent' and non-6-digit-hex values
 * pass through untouched.
 */
export function composeAnnotationColor(hex, opacityPct) {
  if (!hex || hex === 'transparent') return 'transparent';
  const alpha = Math.max(0, Math.min(1, (opacityPct ?? 100) / 100));
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

// UX 2026-09-09: the Cloud border style is available on every closed/open
// SHAPE tool - rectangle, ellipse/circle, polygon and polyline - because a
// revision cloud marks out a REGION. It is never available on arrow, counter or
// a single straight line, so those tools can never stamp the cloud field even
// if the picker were left on 'cloud' when switching tools.
// toolSupportsCloudBorderStyle is the same predicate the toolbar menu uses, so
// what the user can pick and what a new shape stores can never drift apart.
const applyBorderStyle = (json, { tool, lineBorderStyle, cloudIntensity }) => {
  if (lineBorderStyle === 'cloud' && toolSupportsCloudBorderStyle(tool)) {
    json.strokeDashArray = null;
    json.data = {
      ...(json.data || {}),
      pdfCloudIntensity: Math.max(1, Number(cloudIntensity) || 2),
    };
  } else {
    // Dashed, Dotted, and (Nightly 'line-dashes') Long dash and Dash-dot.
    json.strokeDashArray = dashForLineStyle(lineBorderStyle);
  }
  return json;
};

// Decision 11 companion — the ONE place creation commits stamp survey/region
// scope. Exported so every creation surface (shape/line/freehand builders
// below, buildNewTextCommitJSON in textEditCommit.js, and the PDFViewer
// counter drop) stamps identically; the stampRegionId decision itself comes
// from shouldStampActiveRegionId in annotationVisibilityRules.js.
export const applyScope = (json, { selectedModuleId, stampRegionId, activeRegionId }) => {
  if (selectedModuleId) json.moduleId = selectedModuleId;
  if (stampRegionId) json.regionId = activeRegionId;
  return json;
};

// w52 (2026-09-28): a pasted mark lands where it is pasted, like a new mark —
// it takes the active Survey module / region scope (or none on the plain
// canvas), not the scope of the place it was copied from. Before, a mark
// copied on the canvas and pasted inside a Survey module kept no module and
// was hidden the moment it landed (clean-slate rule).
// The Survey module always follows the landing place. The region changes
// only when the landing place stamps one (active region on a page that has
// it); otherwise the mark keeps its own region — a region mark pasted onto
// another page of the same space stays editable there (review 2026-09-28).
export const applyPasteScope = (json, scope) => {
  if (!json || typeof json !== 'object') return json;
  delete json.moduleId;
  return applyScope(json, scope);
};

/**
 * Rect / ellipse drag-out commit JSON. Geometry comes from the SAME
 * computeDrawnBoundaryShapePreviewGeometry the preview renders, tagged with
 * the drawn-centered-stroke contract exactly like the fabric path did.
 * Returns null when the drag is below the 2pt size gate.
 */
export function buildBoundaryShapeCommitJSON({
  tool, // 'rect' | 'ellipse'
  id,
  start,
  end,
  strokeColor,
  strokeOpacity,
  fillColor,
  fillOpacity,
  strokeWidth,
  lineBorderStyle,
  cloudIntensity,
  minimumSize = 2,
  selectedModuleId,
  stampRegionId,
  activeRegionId,
}) {
  // UX 2026-09-09: a CLOUD keeps the exact drag box as its vertices (no
  // half-stroke inset) - the approved studio puts the corner crowns on the raw
  // pointer positions, and the crowns bulge past the box regardless, so the
  // inset that keeps a plain outline's outer edge on the drag frame would only
  // move every crown a half stroke inward from where the studio draws it.
  const isCloud = lineBorderStyle === 'cloud' && toolSupportsCloudBorderStyle(tool);
  const geometry = computeDrawnBoundaryShapePreviewGeometry({
    tool,
    startX: start.x,
    startY: start.y,
    pointerX: end.x,
    pointerY: end.y,
    strokeWidth: isCloud ? 0 : strokeWidth,
  });
  if (!(geometry.outerBounds.width > minimumSize && geometry.outerBounds.height > minimumSize)) return null;

  let json;
  if (tool === 'ellipse') {
    const rx = round2(geometry.fabricProps.rx);
    const ry = round2(geometry.fabricProps.ry);
    json = {
      ...FABRIC_BASE_ENVELOPE,
      type: 'Ellipse',
      left: round2(geometry.fabricProps.left),
      top: round2(geometry.fabricProps.top),
      width: round2(rx * 2),
      height: round2(ry * 2),
      rx,
      ry,
      fill: composeAnnotationColor(fillColor, fillOpacity),
      stroke: composeAnnotationColor(strokeColor, strokeOpacity),
      strokeWidth,
      strokeUniform: true,
      id,
      data: { id },
    };
  } else {
    json = {
      ...FABRIC_BASE_ENVELOPE,
      type: 'Rect',
      left: round2(geometry.fabricProps.left),
      top: round2(geometry.fabricProps.top),
      width: round2(geometry.fabricProps.width),
      height: round2(geometry.fabricProps.height),
      rx: 0,
      ry: 0,
      fill: composeAnnotationColor(fillColor, fillOpacity),
      stroke: composeAnnotationColor(strokeColor, strokeOpacity),
      strokeWidth,
      strokeUniform: true,
      id,
      data: { id },
    };
  }
  json = tagDrawnCenteredStrokeGeometry(json);
  applyScope(json, { selectedModuleId, stampRegionId, activeRegionId });
  applyBorderStyle(json, { tool, lineBorderStyle, cloudIntensity });
  return json;
}

/**
 * Polygon / polyline click-to-place commit JSON.
 *
 * `points` arrive in PAGE space (one per click). They are stored the way the
 * PDF importer stores an imported /Polygon or /PolyLine: `left`/`top` is the
 * point cloud's top-left and `points` are offsets from it, with pathOffset
 * left at 0. renderPolygon / renderPolyline, the vertex-drag math, the bbox
 * resize path and the pdf-lib exporter all read that convention, so a drawn
 * polygon and an imported one are indistinguishable downstream.
 *
 * The `type` is deliberately LOWERCASE (unlike the 'Rect'/'Ellipse' the
 * boundary-shape builder emits). Every polygon/polyline consumer in the app
 * was written against the importer's lowercase objects; emitting lowercase
 * keeps drawn and imported shapes on one code path. See the fabric-7 type
 * casing gotcha in CLAUDE.md — nothing compares these against 'Polygon'.
 *
 * Returns null when there are too few points to make the requested shape
 * (3 for a polygon, 2 for a polyline).
 */
export function buildPolyShapeCommitJSON({
  tool, // 'polygon' | 'polyline'
  id,
  points,
  strokeColor,
  strokeOpacity,
  fillColor,
  fillOpacity,
  strokeWidth,
  lineBorderStyle,
  cloudIntensity,
  selectedModuleId,
  stampRegionId,
  activeRegionId,
  curve = false, // polyline only: bend smoothly through the clicked corners
}) {
  if (tool !== 'polygon' && tool !== 'polyline') return null;
  const minimum = tool === 'polygon' ? 3 : 2;
  if (!Array.isArray(points) || points.length < minimum) return null;

  // A cloud's scallops follow corners, so a cloud polyline stays straight.
  const curved = curve && tool === 'polyline' && !(lineBorderStyle === 'cloud' && toolSupportsCloudBorderStyle(tool));
  const { left, top, points: localPoints } = normalizePolyPointsToLocal(curved ? sampleSpline(points, SPLINE_STEP) : points);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of localPoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const json = {
    ...FABRIC_BASE_ENVELOPE,
    type: tool,
    left: round2(left),
    top: round2(top),
    width: round2(maxX - minX),
    height: round2(maxY - minY),
    points: localPoints.map((p) => ({ x: round2(p.x), y: round2(p.y) })),
    pathOffset: { x: 0, y: 0 },
    // UX: an open polyline is never filled — a fill on an unclosed run paints
    // a phantom chord between the last and first point. A polygon takes the
    // toolbar's fill exactly like Rectangle does.
    fill: tool === 'polygon' ? composeAnnotationColor(fillColor, fillOpacity) : 'transparent',
    stroke: composeAnnotationColor(strokeColor, strokeOpacity),
    strokeWidth,
    strokeUniform: true,
    // Round caps/joins so a sharp corner or a dotted run reads as one
    // continuous drawn line, matching the imported-polyline defaults.
    strokeLineCap: 'round',
    strokeLineJoin: 'round',
    id,
    data: { id },
  };
  if (curved) json.data.spline = { step: SPLINE_STEP };
  applyScope(json, { selectedModuleId, stampRegionId, activeRegionId });
  applyBorderStyle(json, { tool, lineBorderStyle, cloudIntensity });
  return json;
}

/**
 * Line / arrow drag commit JSON. fabric Line stores x1..y2 CENTER-relative
 * (calcLinePoints contract) — getting this wrong mis-places every new line
 * for renderLine, endpoint editing, and bbox edit. Returns null below the
 * 3pt length gate.
 */
export function buildLineCommitJSON({
  tool, // 'line' | 'arrow'
  id,
  start,
  end,
  strokeColor,
  strokeOpacity,
  strokeWidth,
  minimumLength = 3,
  arrowheadStyle,
  arrowStartStyle = null,
  // Nightly 'line-endings': 'drawboard' stamps both ends (Line and Arrow
  // alike) and the marker that gives them Drawboard's sizes.
  endingSet = null,
  lineBorderStyle,
  cloudIntensity,
  selectedModuleId,
  stampRegionId,
  activeRegionId,
}) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (!(Math.hypot(dx, dy) > minimumLength)) return null;
  const width = Math.abs(dx);
  const height = Math.abs(dy);
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const centerX = left + width / 2;
  const centerY = top + height / 2;

  const json = {
    ...FABRIC_BASE_ENVELOPE,
    type: 'Line',
    left: round2(left),
    top: round2(top),
    width: round2(width),
    height: round2(height),
    // fabric's default Line fill — inert but present in today's saves.
    fill: 'rgb(0,0,0)',
    stroke: composeAnnotationColor(strokeColor, strokeOpacity),
    strokeWidth,
    strokeUniform: true,
    x1: start.x - centerX,
    y1: start.y - centerY,
    x2: end.x - centerX,
    y2: end.y - centerY,
    id,
    tool,
    // UX (Bug fix 2026-07-17): only the ARROW tool stamps the toolbar's
    // arrowheadStyle at creation. The renderer's fallback is tool-based
    // (buildLineRenderSpec: 'arrow' → SOLID_TRIANGLE, 'line' → NONE), so a
    // plain line must NOT inherit the shared toolbar default (SOLID_TRIANGLE)
    // or every new line draws an arrowhead. Bluebeam model (owner-endorsed):
    // Line and Arrow are separate tools — line starts with plain ends, arrow
    // starts with the picked head; both stay editable via the ending picker,
    // which writes data.arrowheadStyle explicitly on the committed object.
    data: endingSet
      ? { id, arrowheadStyle: arrowheadStyle || 'none', startArrowheadStyle: arrowStartStyle || 'none', lineEndingSet: endingSet }
      : (tool === 'arrow' && arrowheadStyle)
      ? { id, arrowheadStyle, ...(arrowStartStyle && arrowStartStyle !== 'none' ? { startArrowheadStyle: arrowStartStyle } : {}) }
      : { id },
  };
  applyScope(json, { selectedModuleId, stampRegionId, activeRegionId });
  applyBorderStyle(json, { tool, lineBorderStyle, cloudIntensity });
  return json;
}

/**
 * Pen / highlighter commit JSON via the production paper-ink pipeline (the
 * same createProductionPaperInk call the fabric path handler used — it owns
 * all geometry/paint fields and only reads points/color/width/tool from us).
 * Returns null when the sampled points compact to nothing (sub-0.01pt click).
 */
export function buildFreehandCommitJSON({
  tool, // 'pen' | 'highlighter' | 'tape'
  id,
  authorId,
  points,
  strokeColor,
  strokeOpacity = 100,
  highlightColor,
  strokeWidth,
  selectedModuleId,
  stampRegionId,
  activeRegionId,
  // Nightly 'pen-types': 'pro' or 'calligraphy' varies the Pen's width.
  penType = 'basic',
}) {
  const variablePen = tool === 'pen' && (penType === 'pro' || penType === 'calligraphy');
  const stylusHighlight = tool === 'highlighter' && penType === 'pro';
  const width = tool === 'highlighter' ? Math.max(strokeWidth, 8) : strokeWidth;
  // #1620: a variable pen reads the pixel staircase of a slow mouse curve as
  // direction changes; smooth it first (the live preview does the same).
  const penPoints = variablePen || stylusHighlight ? smoothPenInputPoints(points) : points;
  const factors = variablePen || stylusHighlight ? penWidthFactors(penPoints, penType, width) : null;
  // A fixed-width stroke is saved as the same curve the live preview drew
  // (inkSmoothing.js), not as straight runs between finger samples.
  const inkPoints = factors
    ? penPoints.map((p, i) => ({ x: p.x, y: p.y, f: factors[i] }))
    : smoothInkCenterline(points);
  // Tape (beta 'tape-tool') is pen ink in an opaque pastel at its own width,
  // marked data.tape so it draws with a shadow, a Pan tap reveals what is
  // under it, and the partial eraser leaves it whole (Drawboard).
  const tape = tool === 'tape';
  const json = createProductionPaperInk({
    ...PEN_FABRIC_RESIDUE,
    id,
    tool: tape ? 'pen' : tool,
    // KAL-417: highlighters are permission-gated at partial-erase time.
    // Stamp their creator before the first collaborative publish so an editor
    // can modify their own stroke. Keep this narrow: KAL-435 owns the general
    // text/shape identity boundary. Its time goes with it: the save path
    // stamps a time only on a mark that has no author yet.
    ...(tool === 'highlighter' && typeof authorId === 'string' && authorId
      ? { meta: { authorId, createdAt: new Date().toISOString() } }
      : {}),
    points: inkPoints,
    // The pen honours the picked opacity (Drawboard PDF Pro trial audit
    // 2026-11-09: Survey drew new ink at 100% whatever opacity was set). The
    // highlighter keeps its own fixed highlightColor.
    // At 100% the plain hex is kept so full-strength ink saves as before.
    color: tool === 'highlighter' ? highlightColor
      : ((strokeOpacity ?? 100) >= 100 ? strokeColor : composeAnnotationColor(strokeColor, strokeOpacity)),
    width,
    data: tape ? { id, tape: true } : (variablePen ? { id, penType } : { id }),
  });
  if (!json) return null;
  applyScope(json, { selectedModuleId, stampRegionId, activeRegionId });
  return json;
}

/** A Tape mark (beta 'tape-tool'). */
export const isTapeMark = (obj) => obj?.data?.tape === true;

/**
 * The page with the tape at `index` revealed (or covered again). The state
 * rides on the mark (data.tapeRevealed), so the toggle saves like any edit:
 * one Undo step, kept after a reload, seen by others (Drawboard does the
 * same). Anything that is not a tape leaves the page as it was.
 */
export function toggleTapeRevealed(page, index) {
  const objects = Array.isArray(page?.objects) ? page.objects : null;
  const tape = objects?.[index];
  if (!isTapeMark(tape)) return page;
  const data = { ...tape.data };
  if (data.tapeRevealed === true) delete data.tapeRevealed;
  else data.tapeRevealed = true;
  const next = objects.slice();
  next[index] = { ...tape, data };
  return { ...page, objects: next };
}
