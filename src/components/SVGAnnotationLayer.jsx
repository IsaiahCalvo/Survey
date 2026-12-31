/**
 * SVGAnnotationLayer
 *
 * SVG annotation layer that renders Fabric.js JSON annotations
 * as SVG elements using viewBox-based auto-scaling. Supports click-to-select,
 * hover feedback, and selection overlays (bounding box + handles).
 *
 * Key architecture:
 * - Single <svg viewBox="0 0 pageWidth pageHeight"> per page
 * - All coordinates in unscaled PDF page space
 * - Browser handles zoom scaling automatically via viewBox
 * - Annotation visuals scale with the viewBox; only selection chrome stays screen-constant
 * - mix-blend-mode: multiply for survey marker annotations
 * - pathOffset transform chain for correct pen stroke positioning
 * - Selection handles use inverseScale for constant visual pixel size
 *
 * Phase 8 Plan 01: Tier 1 types (paths, rects, lines, arrows) + stubs for tier 2
 * Phase 8 Plan 02: Tier 2 types (ellipse, text, callouts) + full three-layer filtering
 * Phase 9 Plan 01: Click-to-select, hover feedback, selection overlay with handles
 * Phase 9 Plan 02: Drag-to-move, resize-by-handle, rotation visual + pointer wiring
 * Phase 9 Plan 03: Multi-select group ops (group-move visual, group bbox, delete)
 */
import { isInTabBehind } from '../utils/tabBehind.js';
import { boxWorldBounds, markerIdsByGap } from '../utils/surveyMarkerFamily.js';
import { isOnHiddenLayer, stampNewObjectsOnLayer } from '../utils/layers.js';
import { cloneElement, memo, useId, useMemo, useEffect, useLayoutEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { POLYLINE_CURVE_SET_EVENT, polySplineStep, sampleSpline, setPolylineCurve, SPLINE_HIT_TOLERANCE, SPLINE_STEP, fineHitToStored, fineSplinePoints, smoothPolylinePoints, splineSpanMidpoint, splineSpans, splinePathD } from '../utils/polySpline.js';
import useShiftHeld from '../hooks/useShiftHeld.js';
import { usePolylineCurve } from '../hooks/usePolylineCurve.js';
import { canRemovePolyVertex, cloudPolyEdgeReach, insertPolyVertex, insertVertexOnNearestEdge, createPolyEdgePressGate, polyEdgeDebugEnabled, polyEdgeTouchStartMayArm, polyEdgeHitAtClient, polyVertexMenuLayout, removePolyVertex } from '../utils/polyVertices.js';
import { contextMenuInputOf, isTouchMenuInput } from '../utils/touchLongPress.js';
import { clonePage } from '../utils/clonePage.js';
import { deepClone } from '../utils/deepClone.js';
import { clampPointToPage, squareShapeEnd } from '../utils/pageEdgeRules.js';
import { keepDrawnArrowOnPage } from '../utils/arrowheadEdge.js';
import { isFeatureOn } from '../featureFlags.js';
import { startMarkDragAutoScroll } from '../utils/markDragAutoScroll.js';

// Shift draws a square or circle (Nightly, 'shift-square'); read only while
// Shift is held.
const shiftSquareOn = () => isFeatureOn('shift-square');
// Backspace / Undo steps back one vertex while placing (Nightly, 'poly-back-step').
const polyBackStepOn = () => isFeatureOn('poly-back-step');
// Snap to the PDF's own drawing (Nightly, 'snap-content'; snapContentIndex.js).
import { getPageSnapContentIndex } from '../survey/snapContentIndex.js';
import { readSnapContent } from '../utils/annotationPreferences.js';
// Drag inside a picked mark to move it; a finger gets a move grip (Nightly,
// 'box-drag-move', utils/boxDragMove.js).
const boxDragMoveOn = () => isFeatureOn(BOX_DRAG_MOVE_FLAG);
// Nightly 'poly-click-starts' (Drawboard PDF Pro trial, t2-tools-deep.md):
// with a mark picked, Polygon / Polyline's first click drops the pick AND
// places the first point, so a second shape after Enter keeps every click.
const polyClickStartsOn = () => isFeatureOn('poly-click-starts');
import { maxOf, minOf } from '../utils/arrayExtrema.js';
import { resolveEditEntryKind } from '../utils/annotationEditRoute.js';
import {
  renderPath,
  renderRect,
  renderLine,
  renderArrow,
  renderArrowhead,
  renderEllipse,
  renderText,
  renderCallout,
  renderCounter,
  renderPolygon,
  renderPolyline,
  renderTextMarkup,
  textMarkupLinePathD,
  dimensionMarkLayout,
} from '../utils/svgAnnotationRenderers';
// UX 2026-09-09: cloud hover/hit geometry comes from the same resolver that
// paints the cloud, so the grab surface is the scalloped outline itself.
import { resolveAnnotationCloudSpec } from '../utils/pdfAnnotationAppearance.js';
// UX 2026-09-10 (round 4, defect 4): the glow is a RING around the ink — the
// ink band is knocked out of it — so a translucent stroke keeps its own colour.
import { buildCloudGlowPaint, cloudGlowMaskIdFor } from '../utils/cloudSvgPaint.js';
import {
  CLOUD_HOVER_GLOW_OPACITY,
  cloudCommandsToPathData,
  cloudSelectionChrome,
  resolveCloudAnnotationGeometry,
} from '../utils/cloudAnnotationGeometry.js';
// Owner Test 45 (2026-10-06): a clouded text box / callout box halos and
// shows grabbers exactly like a clouded rectangle (one shared geometry).
import {
  calloutBoxCloudGeometry,
  calloutBoxHandleLayout,
  calloutVisibleBox,
  markBorderCloudChrome,
  markBorderCloudGeometry,
} from '../utils/markBorderOutline.js';
// UX 2026-09-09: Enter/Escape finish/cancel a click-to-place draft wherever
// focus sits; only a real typing surface keeps those keys for itself — and
// (2026-09-10) not even that when it is a numeric chrome field that opted out.
import { draftOwnsKeyboard, releaseFocusForDraftTool } from '../utils/draftKeyboardTarget.js';
import { calculateCalloutConnection, calloutKneeAfter, newCalloutKnee } from '../utils/calloutGeometry';
import { calloutBend } from '../utils/calloutBend.js';
import { historyTypeKey } from '../utils/historyFeed.js';
import { broadcastPageSelection } from '../utils/historyMarkFilter.js';
// Callout rendering is owned entirely by the dedicated `filteredCallouts` loop
// below (visible chrome + interaction + live preview), independent of the
// callout-unification keystone flag. The flag governs only persistence/sync:
// callout objects are projected into annotationsByPage for the shared Supabase
// push, but the shared dispatch SKIPS them (no double-render) — they are never
// rendered through the generic path. w52 (2026-09-28): the dedicated loop only
// BUILDS each callout; it is drawn in its slot of the page's one stacking order
// (stackedMarks), interleaved with every other mark.
import { HANDLE_FILL, HANDLE_RING, HANDLE_RING_INVALID, HANDLE_RADIUS, HANDLE_RADIUS_SECONDARY, HANDLE_EDGE } from '../utils/handleStyle';
import { screenLine } from '../utils/liveHandleZoom.js';
import { getMarkHitBandWidth, getSvgMatrixMaxScale, resolveHandleHitPadPageSize } from '../utils/handleHitPad.js';
import { clampResizeScale, signedLineResizeScale } from '../utils/resizeMinimum.js';
import { shouldAutoSelectAfterCommit } from '../utils/autoSelectAfterCommit.js';
import { canToolGrabSelection, isSelectFamilyTool, isSelectionGestureActive } from '../utils/selectModes.js';
import { liftedMoveIndices as liftedMoveIndicesFor, liftTranslate } from '../utils/dragLift.js';
import { createMarkWrapperCache, mapMarkWrappers, markWrapperIsLive } from '../utils/markWrapperCache.js';
import { classifySelectionGrabTarget, isPageCalloutSelected, pageSelectionMarkGroups, resolvePagePress, startsNextLine, textMarkUnderCalloutBand } from '../utils/toolPressRouting.js';
import {
  clearOtherPageSelections, dropStashedSelection, hasOtherPageSelection, onOtherPageClear, peekStashedSelection,
  stashPageSelection,
} from '../utils/pageSelectionPresence.js';
import { useSelectionGrabHandoff } from '../hooks/useSelectionGrabHandoff.js';
import { useRotateHandleClick } from '../hooks/useRotateHandleClick.js';
import { useSelectionMoveCursor } from '../hooks/useSelectionMoveCursor.js';
import { DRAWN_CENTERED_STROKE_CONTRACT } from '../utils/shapeCommitGeometry.js';
import usePinchKeepsPick from '../hooks/usePinchKeepsPick.js';
import { useSVGInteraction } from '../hooks/useSVGInteraction';
import useInputModality from '../hooks/useInputModality.js';
// Plan 14-03 Task 3 (CREATE-01 callout half): factory for constructing a
// new callout from the click-drag creation gesture. types.js is the
// PRESERVED Plan 14-01 shim (ARROWHEAD_STYLES + defaultCalloutStyle +
// createCallout) — do NOT replace with the null stub.
import { createCallout } from './Callout/types';
import { screenToSVG, normalizeAngle, clampInverseScale } from '../utils/svgTransformMath';
import { GRAB_HANDLE_CURSOR, ROTATE_HANDLE_CURSOR } from '../utils/handleCursors.js';
// Unified renderer phase 2 — SVG-native creation commit builders (byte-stable
// twins of the retired FabricDrawingCanvas serialization) + gesture diag.
import {
  applyScope,
  buildBoundaryShapeCommitJSON,
  buildFreehandCommitJSON,
  buildLineCommitJSON,
  buildPolyShapeCommitJSON,
  composeAnnotationColor,
} from '../utils/annotationCreationCommit.js';
import { createHoldWatch, fitStroke, fittedPreviewPoints, keepFitOnPage } from '../utils/holdToShape.js';
import { isHoldToShapeEnabled } from '../utils/holdToShapeSetting.js';
import { adjustHeldShape } from '../utils/heldShapeAdjust.js';
import { highlighterInkOpacity } from '../utils/suiteOpacity.js';
import { getRulerPlace, projectOntoEdge, rulerEdgeNear } from '../utils/ruler.js';
import {
  POLY_DRAFT_TOOLS,
  POLY_FINISH_CONTROL_SCREEN_RADIUS,
  addPolyDraftPoint,
  canClosePolyDraft,
  canFinishPolyDraft,
  createPolyDraft,
  isPointNearPolyDraftFirstPoint,
  polyDraftFinishControlPoints,
  polyDraftHitRadii,
  removeLastPolyDraftPoint,
  resolvePolyDraftFinish,
  setPolyDraftUndo,
  stepBackPolyDraftForUndo,
  touchPolyDraftUndo,
  markPolyDraftOpen,
  updatePolyDraftPreview,
} from '../utils/polyDraft.js';
import { collectEndpointCandidates, nearestEndpoint, resolveDrawSnap, drawSnapEventOptions, isCoarseSnapPointer } from '../utils/drawSnap.js';
import {
  getAnnotationRenderIdentity,
  stampAnnotationCreationIdentity,
} from '../utils/annotationStorageIdentity.js';
import {
  isBlockedFromAreaSelection,
} from '../utils/annotationSelectionEligibility.js';
import {
  beginAnnotationGesture,
  markAnnotationPointerRelease,
  markAnnotationPreviewFrame,
  recordAnnotationCommit,
  updateAnnotationGesture,
} from '../utils/annotationPreviewDiag';
import SVGSelectionOverlay, { SelectionLockBadge } from './SVGSelectionOverlay';
import { isUserLocked } from '../lib/collab/permissionScope.js';
import {
  buildTextMarkupLinkRegions,
  buildTextMarkupQuadPathD,
  findTextMarkupAtPoint,
  getTextMarkupRangeHandlePositions,
  getTextMarkupSelectionChrome,
  padTextHighlightQuad,
  textMarkupHitPath,
} from '../utils/pdfTextMarkup.js';
import { screenHighlightOpacity } from '../utils/textMarkupRenderSpec.js';
import RotationInputField from './RotationInputField';
import { TRANSFORM_SELECTION_EVENT, canTypeTurn, recolourObject, resizeObjectTo, scaleObjectBy, setLineEndingOn, turnScaleKeyStep, wrapDegrees } from '../utils/selectionProperties.js';
import { withMarkSubject } from '../utils/markSubject.js';
import { withMarkNote } from '../utils/markNote.js';
import { getAnnotationBBox, getAnnotationWorldAABB, getGroupBBox, isImportedPath, isAbsoluteCoordPath, getLineEndpoints, computeLineBboxCenter } from '../utils/svgBoundingBox';
import { resolveMidpointHandlePosition } from '../utils/lineDragMath.js';
import { buildArrowheadRenderSpec, curvedLineLength, groupArrowHeadSize, resolveLineEndingStyles, arrowheadShapePathD } from '../utils/lineRenderHelpers.js';
import { lineEndingCreateOptions, withLineEndingDefaults } from '../utils/lineEndingDefaults.js';
import { withToolHatch } from '../utils/toolHatch.js';
import { activePenType, penWidthFactors, smoothPenInputPoints } from '../utils/penTypes.js';
import { smoothInkCenterline } from '../utils/inkSmoothing.js';
import { variableWidthPreviewD } from '../utils/penWidthInk.js';
import { getCurvedPath, distanceToLineSegment, getCurveEndAngle } from '../utils/lineGeometry.js';
import { ARROWHEAD_STYLES } from './Callout/types';
import { renderPathToSvgAttrs, renderPathToSvgD, isFilledInkOutlineAttrs, getFilledInkHitTargetProps } from '../utils/svgPathAttrs.js';
import { LINK_BOX_DRAWN_EVENT, LINK_DEFAULT_WIDTH, LINK_MIN_SIZE, linkMarkPaint, readLinkLastLook } from '../utils/linkTool.js';
import {
  applyPageAffineToInkObject,
  createInkPathAffine,
} from '../utils/inkGeometryTransform.js';
import { rebuildResizedPaperInk } from '../utils/selectionRestyle.js';
import { pureTranslationOf, translatePathSegmentsToD } from '../utils/svgPathBake.js';
import {
  ANNOTATION_VISIBILITY_SCOPE,
  getAnnotationVisibilityScope,
  getSpaceIdForRegionFromSpaces,
  isAnnotationVisibleInContext,
  isAnnotationVisibleInSurveyMode,
  isAnnotationVisibleByPageControl,
  isSurveyVisibilityContext,
  shouldStampActiveRegionId
} from '../utils/annotationVisibilityRules';
// Diagnostic: record every SVG callout's source data + DOM rects so Save Log
// can dump a full geometry comparison against the Fabric edit-mode capture.
import { captureSvgCallout } from '../utils/calloutGeometryDiag.js';
// w52 (2026-09-28) — shared "one annotation family" rules (space
// interactivity, whole-selection z-order, nudge helpers).
import {
  isInteractiveForActiveSpace,
  isAnnotationInteractiveInActiveSpace,
  reorderSelectionInStack,
  zOrderDirectionForKey,
  nudgeDeltaForKey,
  isArrowKey,
  isTypingTarget,
  isArrowOwningPopoverOpen,
  isNudgeKeyStillHeld,
  registerPendingNudgeFlush,
  flushPendingNudges,
  clampNudgeDelta,
  NUDGE_IDLE_COMMIT_MS,
  canMoveAnnotation,
} from '../utils/annotationFamilyRules.js';
// w58: hold Cmd (Mac) / Ctrl (Windows) to move the selection from anywhere in its box.
import { useMoveModifierHeld, resolveModifierMoveZone, isPointInBoxes, isCopyDragEvent } from '../utils/moveModifier.js';
import rotateIconSvg from '../assets/rotate-icon.svg';
import { CounterMoveGrip, LoneMoveGrip, MoveGripProvider } from './HandlePair.jsx';
import { BOX_DRAG_MOVE_FLAG, BOX_MOVE_GRIP_ICON_PX, BOX_MOVE_GRIP_PHONE_ICON_PX, BOX_MOVE_GRIP_PHONE_PX, BOX_MOVE_GRIP_PX, boxDragMoveKind, boxMoveGripPlacement } from '../utils/boxDragMove.js';
import { getPdfStampProxySvgProps, isPdfStampProxy } from '../utils/pdfStampProxy.js';
import { isSymbolStamp } from '../utils/symbolLibrary.js';
import { useLightInkPictures } from '../utils/lightInkPictures.js';
import { isInsertedImage } from '../utils/insertedImage.js';
import { canGroupResizeMember } from '../utils/groupResize.js';
import {
  isClientPointNearRect,
  shouldArmTextSelectManipulation,
  TEXT_RANGE_HANDLE_POINTER_PADDING,
} from '../utils/selectionPointerOwnership.js';
import { forwardClickToFormWidget, liveFormWidgetAtPoint } from '../utils/formWidgetPointerTargets.js';
import { beginLiveStroke } from '../services/annotationLiveStrokes.js';
import LiveStrokeGhosts from './LiveStrokeGhosts.jsx';
import { inPageTint, PageTintBox, PageTinted } from './PageTint.jsx';
import { isSolidHighlight, liesOnCover, NO_PAGE_TINT, planPageTint, pointsBox, tintsPage } from '../utils/pageTint.js';
import { crossPageGhostFor, crossPageGhostKind, subscribeCrossPageGhost } from '../utils/crossPageMove.js';
// Owner 2026-10-13: Survey Marker draw modes — Rectangle / Freehand / Smart fill.
import {
  buildDotMarkerBounds,
  buildPolygonMarkerBounds,
  buildStrokeMarkerBounds,
  effectiveMarkerBoxRect,
  effectiveMarkerStrokeWidth,
  tapSurveyMarkerBox,
} from '../survey/markerShapes.js';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { findNearestSurveyMarkerAt } from '../utils/surveyMarkerHitTest.js';
import { getMarkerStrokeWidth, useMarkerStrokeWidth } from '../survey/markerStrokeWidth.js';
import '../survey/smartFillBeta.js';
import { prewarmSmartFillPage } from '../survey/smartFillProvider.js';
import { useEffectiveMarkerDrawMode } from '../survey/markerDrawMode.js';
import { getMarkerShapePdfDocument, isSmartFillPressLive, runMarkerShapeProvider } from '../survey/markerShapeProviders.js';
import {
  MARKER_FREEHAND_PREVIEW_COLOR,
  projectSurveyMarkerEntryShape,
  SurveyMarkerShapeGlow,
  SurveyMarkerShapePaint,
  surveyMarkerShapeHitProps,
} from '../survey/markerShapeSvg.jsx';
import { isStylusPalm } from '../utils/pencilMode.js';
import { pointerSamples, penSampleFields } from '../utils/stylusPalmRejection.js';
import { hasPassedShapeDragThreshold } from '../utils/dragThreshold.js';
import { hasPressTravelled, pressStartFacts } from '../utils/moveCommit.js';
import SnapGuidesLayer from './SnapGuidesLayer.jsx';
import { HoldSizeGroup, LiveSizeGroup, holdSizeAt } from './HoldSize.jsx';
import {
  isSnapFreeModifier, isAnnotationSnapFree, snapThreshold, snapMoveFrame, snapResizePoint, buildSnapGuides, snapRotationDegrees, withSquareGuide,
} from '../utils/snapGuides.js';
import { createSquareSnapGate, snapDrawToSquare, snapToSquare, squareGuide } from '../utils/squareSnap.js';

// Screen px between a selected counter's nub tip and the edge of its turn
// grabber, so the grabber's hit pad stays off the pin itself.
const COUNTER_GRABBER_GAP_PX = 6;

const svgAnnotationDebug = (...args) => {
  if (typeof window === 'undefined' || window.__SVG_ANNOTATION_DEBUG !== true) return;
  try { console.debug(...args); } catch { /* ignore debug logging failures */ }
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Refcount for the window.__onDeleteSelectedCallouts bridge (see the
// registration effect near the Delete-key handler). One SVGAnnotationLayer
// mounts per visible page and virtualized scrolling unmounts pages
// independently, so the bridge is only torn down when the LAST layer unmounts.
let calloutDeleteBridgeCount = 0;

// Module-scope Sets so the per-annotation render loop does O(1) membership
// checks with zero per-object allocation (was re-creating two arrays per object
// per render — the hottest loop in the app during zoom/scroll).
const EDIT_IN_PLACE_TYPES = new Set(['rect', 'circle', 'ellipse', 'triangle', 'textbox', 'i-text', 'text']);
const TEXT_EDIT_TYPES = new Set(['textbox', 'i-text', 'text']);

/* test-export:start buildFabricPathSvgTransform */
/**
 * Build the complete object-to-page matrix for a Fabric path.
 *
 * createInkPathAffine is the one transform truth shared by SVG rendering,
 * erasing, hit testing, and PDF export. This wrapper only serializes its
 * Fabric-format matrix for SVG; viewBox remains the sole zoom transform.
 */
export function buildFabricPathSvgTransform(obj, affine = null) {
  const { matrix } = affine || createInkPathAffine(obj, obj?.path);

  // Let JavaScript emit its shortest round-trippable number. Absolute
  // zeroing/rounding changes valid microscopic transforms and can make a
  // visible huge-coordinate path singular.
  const clean = (value) => (Object.is(value, -0) ? 0 : value);
  return `matrix(${matrix.map(clean).join(' ')})`;
}
/* test-export:end buildFabricPathSvgTransform */

// Owner 2026-10-06 (smooth zoom on heavily marked drawings): a path mark that
// is only MOVED (pure translation) is drawn with the move written into its
// path data and no transform of its own (utils/svgPathBake.js — each
// transformed element was its own paint chunk, the main per-frame cost of a
// zoomed-out set of drawings). { d } or null (keep the transform).
function resolveBakedFabricPath(obj, affine = null) {
  const translation = pureTranslationOf((affine || createInkPathAffine(obj, obj?.path)).matrix);
  if (!translation) return null;
  const d = translatePathSegmentsToD(obj.path, translation.tx, translation.ty);
  return d ? { d, path: obj.path, length: obj.path.length, last: obj.path[obj.path.length - 1] } : null;
}
// The cached result only while the path array is the one it was made from
// (same guard as svgPathAttrs' d cache: an in-place append re-derives it).
const isBakedPathCurrent = (baked, obj) => !baked || (
  baked.path === obj?.path
  && baked.length === obj.path.length
  && baked.last === obj.path[obj.path.length - 1]
);

// Per-mark geometry (bounds, path matrix, moved-only path data), keyed by the
// committed mark object (immutable state; a live preview builds new objects
// and is always computed fresh). Shared by every page's layer, so a page that
// leaves the mounted window and comes back reuses it, and warmMarkGeometry
// can work it out for pages about to scroll into view.
const sharedMarkGeometry = { bbox: new WeakMap(), pathTransform: new WeakMap(), bakedPath: new WeakMap() };
// The path matrix both of those are made from, worked out once per mark
// (it was computed twice: ~12% of a page's mount on a phone, 2026-11-10).
const sharedPathAffine = new WeakMap();
function pathAffineOf(obj) {
  const kept = sharedPathAffine.get(obj);
  const path = obj?.path;
  if (kept && kept.path === path && kept.length === path?.length && kept.last === path?.[path.length - 1]) return kept.value;
  const value = createInkPathAffine(obj, path);
  sharedPathAffine.set(obj, { path, length: path?.length, last: path?.[path.length - 1], value });
  return value;
}
function sharedGeometry(kind, target, compute) {
  const cache = sharedMarkGeometry[kind];
  if (cache.has(target)) return cache.get(target);
  const value = kind === 'bakedPath' || kind === 'pathTransform' ? compute(target, pathAffineOf(target)) : compute(target);
  cache.set(target, value);
  return value;
}

/**
 * Works out the geometry a page's layer needs for `objects` ahead of the page
 * mounting (36-sheet set, 2026-11-09: ~80 ms of the ~100 ms a page with 150
 * marks cost as it scrolled into view). Stops when `timeRemaining()` (an idle
 * deadline's) runs low; returns how many objects it finished, to resume from.
 */
export function warmMarkGeometry(objects, { from = 0, timeRemaining = () => Infinity, reserveMs = 2 } = {}) {
  const list = Array.isArray(objects) ? objects : [];
  let index = from;
  for (; index < list.length; index += 1) {
    if (timeRemaining() <= reserveMs) break;
    const obj = list[index];
    if (!obj || typeof obj !== 'object') continue;
    try {
      if (String(obj.type || '').toLowerCase() === 'path' && Array.isArray(obj.path) && obj.path.length > 0) {
        renderPathToSvgD(obj);
        // A moved-only path is drawn from its baked data: no transform needed.
        if (!sharedGeometry('bakedPath', obj, resolveBakedFabricPath)) sharedGeometry('pathTransform', obj, buildFabricPathSvgTransform);
      }
      sharedGeometry('bbox', obj, getAnnotationBBox);
    } catch { /* the page's own render reports a bad mark */ }
  }
  return index;
}

const hasVisiblePaint = (value) => {
  if (value == null) return false;
  const normalized = String(value).trim().toLowerCase();
  if (!normalized || normalized === 'none' || normalized === 'transparent') return false;
  if (/^rgba?\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(normalized)) return false;
  if (/^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(normalized)) {
    return normalized.length === 5
      ? normalized[4] !== '0'
      : normalized.slice(7, 9) !== '00';
  }
  return true;
};

const getShapeHitTargetProps = ({ fill, stroke, strokeWidth, hitStrokeWidth, isInteractive }) => {
  const hasFill = hasVisiblePaint(fill);
  const hasStroke = hasVisiblePaint(stroke) && Number(strokeWidth || 0) > 0;
  // UX 2026-07-17 — the geometry paints (invisible fill / stroke band) are
  // emitted even when the layer is NOT interactive (pan mode, creation
  // tools); only pointerEvents is gated. Pan-mode hover/right-click resolve
  // through resolveAnnotationAt's isPointInStroke/isPointInFill pass, which
  // needs the real stroke band width + fill flag on the DOM element to test
  // the SAME geometry the Select tool uses. pointerEvents 'none' keeps these
  // elements inert for direct pointer input outside Select mode.
  return {
    fill: hasFill ? 'rgba(0,0,0,0.001)' : 'none',
    stroke: hasStroke ? 'rgba(0,0,0,0.001)' : 'none',
    // Owner 2026-10-04: the ink plus a fixed screen tolerance (markHitBand).
    strokeWidth: hasStroke ? hitStrokeWidth : 0,
    pointerEvents: !isInteractive ? 'none' : hasFill ? 'all' : (hasStroke ? 'stroke' : 'none'),
  };
};

// 2026-05-03 — Per-page render caps deleted. Adobe / Drawboard PDF render
// every annotation; silently dropping a user's drawing past an arbitrary
// ceiling is unacceptable. If a dense page feels laggy, the right answer
// is viewport-only painting (skip drawings outside the visible scroll
// window) — tracked as a follow-up.


const formatDashArrayForDebug = (dashArray) => {
  if (!Array.isArray(dashArray) || dashArray.length === 0) return 'none';
  return dashArray
    .map((value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? Number(numeric.toFixed(2)) : value;
    })
    .join(',');
};

const formatPdfLineEndingsForDebug = (lineEndings) => {
  if (!Array.isArray(lineEndings) || lineEndings.length === 0) return 'none';
  return lineEndings
    .map((value) => (typeof value === 'string' ? value.replace(/^\//, '') : 'None'))
    .join('>');
};

const summarizeImportedSvgAnnotationForDebug = (obj, index) => ({
  id: obj?.pdfAnnotationId || `idx-${index}`,
  pdfType: obj?.pdfAnnotationType || 'unknown',
  renderType: obj?.type || 'unknown',
  renderPartType: obj?.data?.type || null,
  renderTool: obj?.tool || null,
  dash: formatDashArrayForDebug(obj?.strokeDashArray),
  lineEndings: formatPdfLineEndingsForDebug(obj?.data?.pdfLineEndings),
  isImportedPath: isImportedPath(obj),
  spaceId: obj?.spaceId || null,
  regionId: obj?.regionId || null,
});

const normalizeDegreesValue = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return ((numeric % 360) + 360) % 360;
};

const normalizeSurveyMarkerBoundsValue = (bounds) => {
  const x = Number(bounds?.x);
  const y = Number(bounds?.y);
  const widthValue = Number(bounds?.width);
  const heightValue = Number(bounds?.height);
  const widthSafe = Number.isFinite(widthValue) ? widthValue : 1;
  const heightSafe = Number.isFinite(heightValue) ? heightValue : 1;
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    width: Math.max(1, widthSafe),
    height: Math.max(1, heightSafe),
    angle: normalizeDegreesValue(bounds?.angle),
  };
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// Unified renderer phase 2 — the drawing tools whose creation gestures live
// on this layer (previews render through the SAME committed renderers below,
// so what you see while dragging IS what commits — no cross-renderer seam).
// 'hyperlink' (Nightly 'link-tool'): a dragged box that becomes a link.
const SHAPE_CREATION_TOOLS = ['rect', 'ellipse', 'line', 'arrow', 'survey-marker', 'hyperlink'];
// Nightly 'drag-auto-scroll': the tools whose drag scrolls the view at its edge.
const AUTO_SCROLL_TOOLS = new Set([...SHAPE_CREATION_TOOLS, 'select', 'callout', 'cloud', 'tape']);
// 'survey-marker-freehand' is the Survey Marker tool in its Freehand mode (owner
// 2026-10-13): drawn with the same freehand gesture, committed as a marker.
// 'tape' (beta 'tape-tool') is pen ink in an opaque pastel band.
const FREEHAND_CREATION_TOOLS = ['pen', 'highlighter', 'tape', 'survey-marker-freehand'];
// Click-to-place tools: each click drops a vertex instead of dragging out a
// box, so they get their own draft state and their own finish rules
// (src/utils/polyDraft.js) rather than riding the drag-out gesture above.
const POLY_CREATION_TOOLS = POLY_DRAFT_TOOLS;
// UX 2026-10-02 (owner): Line and Arrow take BOTH gestures — press-drag-release
// draws one in a go, and a click (a press that never passes the shape drag
// threshold, utils/dragThreshold.js) sets the start, the end follows the pointer
// with the button up, and a second click sets the end. Escape or a tool
// switch abandons the draft. Rect/ellipse stay drag-only: a plain click with
// them is how people click away from the mark they just drew.
// Drawboard audit C4 (2026-10-13): no shape exists until the press has moved
// more than 6 px (mouse / pen) or 10 px (finger) on screen; a shorter press is
// a click. Freehand ink has no threshold.
const CLICK_PLACE_SHAPE_TOOLS = ['line', 'arrow'];
// Owner 2026-10-02: the translucency of every hover / selection halo. A halo
// with more than one part (a line and its heads, a callout's box, leaders and
// head) paints its parts OPAQUE inside one group carrying this opacity, so
// overlapping parts never double up into darker seams.
const HOVER_HALO_OPACITY = 0.4;
// The halo of one arrowhead spec (buildArrowheadRenderSpec), as an opaque
// outline that inherits the halo group's stroke colour. null for no head.
const renderArrowheadHalo = (spec, strokeWidth) => {
  if (!spec) return null;
  switch (spec.kind) {
    case 'shapes':
      // Drawboard's heads (Nightly 'line-endings'): each shape's outline.
      return (
        <g>
          {(spec.shapes || []).map((shape, i) => (shape.type === 'circle'
            ? <circle key={i} cx={shape.cx} cy={shape.cy} r={shape.r} fill="none" strokeWidth={strokeWidth} />
            : <path key={i} d={arrowheadShapePathD(shape)} fill="none" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />))}
        </g>
      );
    case 'solidTriangle':
    case 'openTriangle':
    case 'diamond':
    case 'square':
      return (
        <polygon
          points={spec.polygon.points}
          transform={spec.polygon.transform}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'openCircle':
      return <circle cx={spec.circle.cx} cy={spec.circle.cy} r={spec.circle.r} fill="none" strokeWidth={strokeWidth} />;
    case 'vShape':
      return (
        <polyline
          points={spec.polyline.points}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'slash':
    case 'horizontalLine':
      return (
        <line
          x1={spec.line.x1} y1={spec.line.y1}
          x2={spec.line.x2} y2={spec.line.y2}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      );
    default:
      return null;
  }
};
// Owner Test 15 (2026-10-02): half the border width when renderRect /
// renderEllipse pull an inset-contract border in (their shouldInsetStroke), so
// the hover glow is centred on the border's own line; 0 for a centred border.
const hoverGlowStrokeInset = (obj) => {
  const sw = Number(obj?.strokeWidth);
  if (!(sw > 0) || obj?.globalCompositeOperation === 'multiply') return 0;
  return obj?.data?.strokeRenderContract === DRAWN_CENTERED_STROKE_CONTRACT ? 0 : sw / 2;
};
// UX 2026-09-16: every selection grabber carries an invisible hit pad — the
// drawn dot keeps its size, a transparent disc behind it catches the press.
// On a mouse: the grabber + 4 px, min 20 (w63); 44 pt on a finger. The
// polygon vertex grabber pioneered this in 2026-09-09 with a touch-only 44 pt
// disc; the mouse now gets one too. Sizes live in utils/handleHitPad.js.
// Touch audit 2026-10-13: sized from the input IN USE (useInputModality: last
// press / hover), not the primary pointer media — pen 32, finger 44.

// w53: shared empty selection (stable identity keeps memo deps quiet).
const EMPTY_SURVEY_MARKER_IDS = new Set();
// Delete presses one page has answered, so no other page answers them too.
const answeredDeletePresses = new WeakSet();

import {
  buildMeasureLabel,
  layoutMeasureLabel,
  measureLineEndpoints,
  measureScaleBar,
  pageScaleFromObjects,
  stampMeasure,
  isPolyMeasureFor,
  markMeasureScale,
  segmentCaptionPlace,
  ANGLE_MEASURE_POINTS,
} from '../utils/measure/measureScale.js';
import { drawReadout } from '../utils/measure/drawReadout.js';
import { dimensionCaptionPlace, dimensionLeader, dimensionLineGeometry, isDimensionMeasure } from '../utils/measure/dimensionLine.js';
import { measureSegmentCaptions, polylengthTotalPlace } from '../utils/measure/segmentCaptions.js';
import { useTooltip } from './Tooltip';

// Pages whose layer told this viewer (by its onSelectionChange) about a pick
// that it has not cleared yet. A layer with nothing picked only reports "no
// pick" for a page listed here: each layer that mounted while you scrolled
// used to report it, one PDFViewer render each, and a fast scroll through a
// big set chained enough of them for React's update-depth error (KAL-371).
// Kept per viewer, not per layer, so a layer that remounts with nothing picked
// still clears the pick an earlier copy of it reported.
const pagesWithReportedPick = new WeakMap();

// The run a measure being drawn reads, along the curve when it will be one.
function polyDraftMeasurePoints(draft, curve) {
  const points = draft.preview ? [...draft.points, draft.preview] : draft.points;
  return curve && points.length > 2 ? sampleSpline(points, SPLINE_STEP) : points;
}

function displayedMeasureLabel(obj, scale) {
  const label = buildMeasureLabel(obj, scale);
  const totalAt = label && isFeatureOn('measure-plus')
    ? polylengthTotalPlace(obj, markMeasureScale(obj, scale))
    : null;
  return totalAt ? { ...label, ...totalAt } : label;
}

// Measure label (Length / Area): a white pill at a fixed SCREEN size (12 px
// text). Sizes are page units multiplied by inverseScale, so the viewBox still
// owns zoom; the pill sits off the line's midpoint, never under its handles.
// `halo`: the measurement is hovered (or a member of a multi-selection), so its
// label is outlined with the line - the outline traces the whole mark.
function renderMeasureLabel(label, key, unitsPerPx, page = null, { halo = false } = {}) {
  const box = layoutMeasureLabel(label, unitsPerPx, page);
  if (!box) return null;
  return (
    <g key={key} {...holdSizeAt(label.x, label.y)}>
    <g
      className="measure-label"
      data-measure-kind={label.kind}
      data-measure-caption={label.lines ? label.text : undefined}
      data-measure-for={key}
      transform={box.angle ? `rotate(${box.angle} ${box.cx} ${box.cy})` : undefined}
      style={{ pointerEvents: 'none', userSelect: 'none' }}
    >
      {halo && (
        <rect
          data-hover-halo="measure-label"
          x={box.cx - box.width / 2}
          y={box.cy - box.height / 2}
          width={box.width}
          height={box.height}
          rx={box.radius}
          fill="none"
          stroke={HANDLE_RING}
          strokeOpacity={HOVER_HALO_OPACITY}
          strokeWidth={box.fontSize / 12 + 4 * unitsPerPx}
        />
      )}
      <rect
        x={box.cx - box.width / 2}
        y={box.cy - box.height / 2}
        width={box.width}
        height={box.height}
        rx={box.radius}
        fill="#ffffff"
        fillOpacity={0.95}
        stroke="#d1d5db"
        strokeWidth={box.fontSize / 12}
      />
      <text
        x={box.cx}
        y={box.cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={box.fontSize}
        fontFamily="Helvetica"
        fontWeight="600"
        fill="#1f2937"
      >
        {box.lines.length > 1
          // A caption of several lines (Nightly 'measure-edit'): label first.
          ? box.lines.map((line, i) => (
            <tspan key={i} x={box.cx} y={box.cy + (i - (box.lines.length - 1) / 2) * box.lineHeight}>{line}</tspan>
          ))
          : box.lines[0]}
      </text>
    </g>
    </g>
  );
}

// Live scale bar (Drawboard Projects): while a measure tool is armed on a page
// with a scale, a round real length drawn at the page's bottom-left corner at
// a fixed screen size, so the user can see the scale is right at a glance.
function renderMeasureScaleBar(scale, pageHeight, unitsPerPx) {
  const bar = measureScaleBar(scale, unitsPerPx);
  if (!bar) return null;
  const u = unitsPerPx;
  const x0 = 16 * u;
  const y = pageHeight - 16 * u;
  const x1 = x0 + bar.lengthPt;
  const tick = 5 * u;
  const pill = layoutMeasureLabel({ kind: 'area', text: bar.text, x: (x0 + x1) / 2, y: y - 16 * u, angle: 0 }, u);
  return (
    <g className="measure-scale-bar" data-measure-scale-bar={bar.text} style={{ pointerEvents: 'none', userSelect: 'none' }}>
      <path
        d={`M${x0} ${y - tick}V${y}H${x1}V${y - tick}`}
        fill="none"
        stroke="rgb(255, 255, 255)"
        strokeWidth={4 * u}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={`M${x0} ${y - tick}V${y}H${x1}V${y - tick}`}
        fill="none"
        stroke="rgb(31, 41, 55)"
        strokeWidth={1.5 * u}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {renderMeasureLabel({ kind: 'area', text: bar.text, x: pill.cx, y: pill.cy, angle: 0 }, 'scale-bar-text', u)}
    </g>
  );
}

const SVGAnnotationLayerBody = memo(({
  pageNumber,
  width,          // unscaled PDF page width (e.g., 612)
  height,         // unscaled PDF page height (e.g., 792)
  annotations,    // Fabric.js JSON { objects: [...] }
  callouts,       // array of callout objects
  // Survey markers for this page. Array of:
  //   { annotationId, x, y, width, height, color, moduleId, regionId, needsEntity }
  // Rendered as SVG rects with mix-blend-mode: multiply, passed through the
  // same three-layer visibility filter as annotation objects.
  surveyMarkers,
  onUpdateSurveyMarkerBounds,
  onDeleteSurveyMarker,
  onSurveyMarkerDoubleClick,
  pendingSurveyMarkerSelection,
  onPendingSurveyMarkerSelectionConsumed,
  // Filtering props
  selectedModuleId: rawSelectedModuleId,
  showSurveyPanel,
  selectedSpaceId,
  activeSpaceId,
  activeRegions,
  activeRegionId,
  spaces,
  getCanvasAnnotationVisibilityState,
  getSurveyAnnotationVisibilityState,
  isRegionOverlayEnabled,
  layerVisibility,
  // Layers panel ('layers' flag): Set of hidden layer ids (null = all show)
  // and the layer new marks go on (null / default = leave marks untagged).
  hiddenLayerIds = null,
  activeLayerId = null,
  // Tape (beta 'tape-tool'): ids of tape marks this viewer has revealed with
  // a Pan tap (drawn as outlines; per viewer, never saved).
  // Selection / interaction props (Phase 9)
  onSaveAnnotations: onSaveAnnotationsProp,   // (updatedJSON, saveContext) => void
  // Owner after Test 46: a picked mark dragged onto another page moves there
  // (utils/crossPageMove.js). ({ toPage, marks }) => true when saved.
  onMoveMarksToPage = null,
  onRequestEditMode,   // (annotationIndex, annotationType) => void
  activeTool,          // string — current tool (e.g., 'pan', 'pen', etc.)
  // w32: the open document's id — live ink (in-progress strokes) is sent on,
  // and shown from, this document's channel only.
  documentId = null,
  // The viewer's own token for Undo while placing (utils/polyDraft.js).
  polyDraftOwner = null,
  // False while this document's tab is behind another one (a pending Smart
  // fill press is then dropped).
  isTabActive = true,
  selectionMode = 'rectangle', // 'rectangle' | 'lasso'; text uses activeTool='text-select'
  // UX 2026-09-15 (Drawboard parity — Pan is a selection mode):
  // panEditEntryEnabled is set by PDFViewer when the PAN tool is armed. It does
  // NOT arm pointer events anywhere; the SVG root and every annotation hit
  // target stay pointer-inert in Pan exactly as before, so a drag that starts
  // on blank page — or on a text box / callout — still reaches the pdf.js
  // scroller and pans (Drawboard: "PAN drag on an UNSELECTED shape pans the
  // view; the shape is neither moved nor selected"). What it DOES do is mount
  // the edit-entry HIT LAYER: every editor-bearing carrier (text boxes,
  // counters, lines, polys, callouts) is stamped with `data-edit-entry-kind`
  // + `data-pan-edit-entry="true"` so a pan-mode double-click / double-tap can
  // resolve "which editor" straight off the DOM (resolveAnnotationAt returns it
  // as `editEntryKind`). No chrome, no hover, no cursor change — Drawboard
  // shows no hover affordance in any mode.
  //
  // NOTE the deliberate naming split: `data-pan-edit-entry` is a LABEL (safe on
  // anything). `data-pan-interactive` — read by PdfjsViewerContainer — means
  // "Pan must not preventDefault here", i.e. the element eats the gesture
  // instead of panning. Never put the latter on an annotation carrier: Drawboard
  // pans from an unselected annotation, so the drag has to reach the scroller.
  panEditEntryEnabled = false,
  // Drawboard rule 12 (owner 2026-10-02): the viewer asks this layer to leave
  // its pick behind when it unmounts and take it back when it mounts again.
  keepSelectionAcrossRemount = false,
  lassoTouchOperation = 'replace',
  lassoTouchMode = 'window',
  editingAnnotationIndex, // number | null — index of annotation currently being edited in FabricEditCanvas (hidden in SVG)
  // UX 2026-04-19: editType of the current edit session ('text' | 'callout' | 'bbox' | null).
  // 'bbox' means the user double-clicked a counter / line / arrow / polygon / polyline and
  // wants the uniform resize-and-rotate bounding box chrome instead of the type-specific
  // single-click handles. When set, the counter rotation-only branch and the line endpoint
  // branch are skipped so the default SVGSelectionOverlay path renders the uniform chrome.
  editingAnnotationEditType = null,
  // UX 2026-04-19: fires when the user dismisses bbox edit mode (clicks empty
  // space, clicks a different shape, presses escape). App.jsx wires this to
  // setEditingAnnotation(null) so the next click / double-click starts fresh.
  onRequestExitEdit = null,
  // Plan 14-02 Task 3 (KBD-01) — callout selection + delete wiring. Plan
  // 14-03 wires these two props at the mount sites in App.jsx; Task 3 only
  // READS them and defensively defaults both so the component stays
  // forward-compatible during the parallel wave-1 execution window. Shape:
  //   selectedCalloutIds:       Set<string> | string[] — empty iterable is
  //                             the safe default when Plan 14-03 has not
  //                             wired the state yet.
  //   onDeleteSelectedCallouts: (ids: string[]) => void — callback invoked
  //                             by the extended Delete handler when the
  //                             callout branch fires. App.jsx (Plan 14-03)
  //                             will call setCallouts + saveAnnotation-
  //                             Checkpoint to satisfy the per-action undo
  //                             pattern (Phase 9 decision).
  selectedCalloutIds,
  onDeleteSelectedCallouts,
  // UX 2026-04-21: called with (suppressCount) at the START of a multi-delete
  // (shape+callout) so App.jsx captures a single pre-mutation checkpoint and
  // suppresses the next N downstream checkpoints. Single undo covers both.
  onBeginBatchDelete,
  // Plan 14-03 Task 1: App.jsx state setter for callout selection. Called
  // by useSVGInteraction's 'callout-part' drag mode to update the selection
  // on pointerdown. Defensively defaulted to a no-op so the component stays
  // forward-compatible if any mount site hasn't wired it yet.
  onSelectedCalloutIdsChange,
  // Plan 14-03 Task 1: creation + drag-commit callbacks wired from App.jsx.
  // onCreateCallout fires from the CREATE-01 callout creation state machine
  // (Task 3); onUpdateCallout fires once at drag pointerup to capture the
  // undo checkpoint; onUpdateCalloutLive fires on every pointermove during
  // drag to repaint state without bloating the undo stack (Phase 12
  // optimistic-paint pattern).
  onCreateCallout,
  onUpdateCallout,
  onUpdateCalloutLive,
  // Fix 3 (2026-04-16): id of the callout currently being edited in
  // FabricEditCanvas, or null. When set, filteredCallouts below skips that
  // single callout so the live Fabric edit view isn't stacked on top of a
  // stale SVG copy. Replaces the previous layer-wide `visibility: hidden`
  // hack in App.jsx which blanked every other annotation on the page.
  // Mirrors the text-annotation hideForEdit pattern (:~1332).
  editingCalloutId,
  // UX: Phase 15 UAT-2 — live page-space bounds of the editing callout's
  // textbox, fed from FabricEditCanvas.onLiveTextGrow via App.jsx on every
  // Fabric Textbox 'changed' event. When present + editingCalloutId matches
  // the rendered callout's id, the renderer uses these bounds instead of the
  // stored normalized dims so line1 tracks the live edge as the box grows.
  // Shape: { left, top, width, height, text?, textLines?, fontSize?,
  // lineHeight? } in page space, or null. Plan 15-04 Step 3 added the text
  // payload so renderCallout also swaps in live-typed glyphs per keystroke.
  liveCalloutEditBounds,
  // UX: Plan 15-04 Step 3 — live page-space bounds + text for the editing
  // plain-text annotation (non-callout), same shape as liveCalloutEditBounds.
  // Keyed by editingAnnotationIndex; renderText receives it as its 3rd arg
  // so the visible SVG textbox renders the typed characters in real time
  // (Fabric's textbox is painted transparent during edit — this is the only
  // visible copy).
  liveTextEditBounds,
  // UX: pan-mode quick-click selection — App.jsx sets this to
  // { pageNumber, annotationIndex, tick } when a pan-mode single-click lands
  // on an annotation. Each instance checks whether the pageNumber matches its
  // own and, if so, calls selectAnnotation(annotationIndex). The `tick` field
  // is a monotonically increasing counter so that clicking the same
  // annotation twice in a row still re-fires the effect.
  pendingSelection,
  // Parent-driven UI-only deselect signal. App.jsx increments this when the
  // visible annotation context changes so stale selection chrome disappears
  // without saving or deleting any annotation data.
  selectionClearToken = 0,
  selectionOwnerPageNumber = null,
  pickOwnerPageNumber = null,
  onSelectionChange,
  onTextSelectManipulationChange,
  // UX: pan-mode hover glow — App.jsx runs a document-level mousemove
  // listener in pan mode and, via resolveAnnotationAt, broadcasts
  // { pageNumber, annotationIndex } (or null) whenever the cursor enters
  // or leaves an annotation. Each instance ignores messages for other
  // pages. Drives the same hoveredId state the Select-mode hover uses, so
  // the existing glow renders "for free" without duplicating styles.
  pendingHover,
  // UX: Cmd+C / Cmd+X hotkey handlers. The per-page keydown useEffect
  // below fires these when this page has exactly one shape selected (and
  // no text input is focused). App.jsx wraps them to stash clipboardAnnotation
  // + call handleSaveAnnotations, so keyboard Copy/Cut behave identically to
  // the right-click menu's Copy/Cut items. Callouts have their own Cut/Copy
  // path owned by the parallel callout session — this handler only runs for
  // `annotations.objects[i]` selections (selectedIds), never for callouts.
  onCopyAnnotation,
  // w52: Cmd+C / Cmd+X for a selected callout (PDFViewer handleCopyCallout /
  // handleCutCallout — the same handlers as the callout right-click menu).
  onCopyCallout,
  onCutCallout,
  onCutAnnotation,
  // UX: z-order reorder handler. Signature: (pageNumber, fromIndex, toIndex).
  // Fired from the keydown useEffect below on Cmd+]/Cmd+[ (with Shift for
  // full-front / full-back). App.jsx clamps toIndex and re-selects the shape
  // at the new slot so the user's selection follows the shape after reorder.
  // Same handler backs the right-click menu's Bring to Front / Forward /
  // Send Backward / to Back items.
  onReorderAnnotation,
  // UX: 2026-04-20 — Group / Ungroup handlers. Signature:
  //   onGroupSelected(pageNumber, annotationIndices[], calloutIds[])
  //   onUngroupSelected(pageNumber, annotationIndices[], calloutIds[])
  // Fired by Cmd+G / Cmd+Shift+G in the keydown useEffect below using the
  // current selectedIds + selectedCalloutIds. Right-click menu items in
  // App.jsx call the same App-level handlers directly. Defensively defaulted
  // so the layer stays mountable from older sites that haven't wired it.
  onGroupSelected,
  onUngroupSelected,
  // Phase 35 Plan 03 — per-user delete authority. Forwarded into
  // useSVGInteraction below so the marquee post-filter + click hit-test gate
  // resolve ownership against the same identity App.jsx uses for cloud sync.
  // Visible-but-locked rendering still rides the existing isInteractive prop
  // pattern (CONTEXT.md DO NOT CHANGE) — no render-logic touch in this layer.
  viewerId,
  documentOwnerId,
  // Phase 35 Plan 04 — bulk-delete interceptor. Optional callback forwarded
  // into useSVGInteraction so deleteSelected can route through App.jsx's
  // modal/toast layer. Single-line additive prop pass-through; no render-
  // logic touch (CONTEXT.md DO NOT CHANGE).
  onRequestBulkDelete,
  // 2026-05-03 — Viewport culling. App.jsx passes true for the visible page
  // and a small window above/below (currently ±2). Off-window pages skip
  // the heavy filteredAnnotations + filteredCallouts iteration so a 150-
  // page doc with thousands of strokes per page only pays render cost for
  // the pages on screen. Default true preserves pre-2026-05-03 behavior
  // for any caller that doesn't yet pass this prop. UX: matches Drawboard /
  // Adobe behavior where off-screen pages hold data only.
  isPageInRenderWindow = true,
  // ---------------------------------------------------------------------------
  // Unified renderer phase 2 (2026-07-14): SVG-NATIVE CREATION. The layer now
  // owns the live previews + commits for rect/ellipse/line/arrow/survey-marker
  // drag-out and pen/highlighter freehand — the FabricDrawingCanvas overlay is
  // gone, so the preview and the committed shape are the same renderer in the
  // same coordinate space (screenToSVG page coords). These props carry the
  // toolbar styling + scope the fabric canvas used to receive.
  // ---------------------------------------------------------------------------
  strokeColor = '#e11d48',
  strokeOpacity = 100,
  fillColor = 'transparent',
  fillOpacity = 100,
  highlightColor: fixedHighlightColor = 'rgba(255, 193, 7, 0.3)',
  strokeWidth = 3,
  arrowheadStyle = null,
  // 'Both ends' toggle: the ending mirrored onto the start of a new arrow.
  arrowStartStyle = null,
  lineBorderStyle = null,
  cloudIntensity = 2,
  // Zoom-start signal (CLAUDE.md invariant): commit in-flight freehand work
  // before the zoom re-lays-out the page — mirror of the fabric canvas flush.
  zoomGeneration = 0,
  zoomGenerationSignal = null,
  // Survey-marker drag-out routes through the marker store, not page objects.
  onSurveyMarkerCreated,
  // The next Survey Marker's entity colour: a freehand marker's stroke draws
  // in it while it is drawn (owner 2026-10-22). Null = the needs-entity blue.
  surveyMarkerDrawColor = null,
  // Measure tools: 'length' | 'area' | 'calibrate' | null. The armed tool is
  // still 'line' / 'polygon'; this only stamps data.measure on the commit
  // (or, for 'calibrate', hands the drawn line to onMeasureCalibrate).
  measureMode = null,
  measureScale = null,
  // Depth (page scale units) stamped on a Wall area / Volume measurement.
  measureDepth = null,
  onMeasureCalibrate,
  // w53 (2026-09-28) — Survey Markers in the one annotation family.
  // isSurveyMarkerFamilyMember(id): true for a SAVED marker (one still being
  // placed / named is not a family member and keeps its own single path).
  // onDeleteSurveyMarkers(ids): delete several markers as one step.
  // onReorderFamily(pageNumber, { indices, calloutIds, markerIds, direction }):
  // restack a selection that may hold markers (one save, one undo step).
  isSurveyMarkerFamilyMember = null,
  onDeleteSurveyMarkers = null,
  onReorderFamily = null,
  // w53: one clipboard for any selection + Duplicate
  // (pageNumber, { indices, calloutIds, markerIds }, 'copy' | 'cut').
  onCopyFamily = null,
  onDuplicateFamily = null,
  textDragModeActive = false,
}) => {
  // The app's one shared tooltip (components/Tooltip.jsx), never a native title=.
  const layerTip = useTooltip();
  // Never stamp a stale moduleId on newly drawn marks when Survey mode is off (#1858).
  const selectedModuleId = isSurveyVisibilityContext({ showSurveyPanel, selectedModuleId: rawSelectedModuleId })
    ? rawSelectedModuleId
    : null;
  // Highlighter ink: one fixed amber, unless per-tool quick colours are on
  // (Nightly 'tool-quick-colours'): then the highlighter draws its own picked
  // colour, see-through (R3-Z: its Yellow / Green / Pink discs did nothing).
  // Nightly 'suite-match': at the Opacity menu's value, without the 60% cap
  // (utils/suiteOpacity.js; strokes already drawn keep their saved colour).
  const highlightColor = (isFeatureOn('tool-quick-colours') && typeof strokeColor === 'string' && strokeColor)
    ? composeAnnotationColor(strokeColor, highlighterInkOpacity(strokeOpacity, isFeatureOn('suite-match')))
    : fixedHighlightColor;

  // Layers: a mark whose id was not on this page before a save is new, so it
  // goes on the active layer. One wrapper covers every save this layer makes.
  const layerSaveStateRef = useRef({ annotations, activeLayerId });
  layerSaveStateRef.current = { annotations, activeLayerId };
  const onSaveAnnotations = useCallback((updated, ...rest) => {
    const { annotations: before, activeLayerId: layerId } = layerSaveStateRef.current;
    if (!layerId || !updated || !Array.isArray(updated.objects)) return onSaveAnnotationsProp?.(updated, ...rest);
    const objects = stampNewObjectsOnLayer(before?.objects, updated.objects, layerId);
    return onSaveAnnotationsProp?.(objects === updated.objects ? updated : { ...updated, objects }, ...rest);
  }, [onSaveAnnotationsProp]);

  // ---------------------------------------------------------------------------
  // Refs
  // ---------------------------------------------------------------------------
  const svgRef = useRef(null);
  // Nightly 'drag-auto-scroll': stops the edge watcher of the current press.
  const autoScrollStopRef = useRef(null);
  useEffect(() => () => autoScrollStopRef.current?.(), []);
  // Page and marks in one frame (styles/pageReveal.css): the page's drawing
  // waits for this layer to be on the page.
  useLayoutEffect(() => {
    const pageDiv = svgRef.current?.closest?.('.survey-pdfjs-page-div');
    if (!pageDiv) return undefined;
    pageDiv.setAttribute('data-marks-layer', 'true');
    return () => {
      if (pageDiv.getAttribute('data-marks-layer') === 'true') pageDiv.removeAttribute('data-marks-layer');
    };
  }, []);
  const importedDebugRef = useRef(null);
  // Tracks an in-flight counter rotation drag so pointermove updates can carry
  // the counter center (in viewBox/page space) without recomputing it each frame.
  // Cleared on pointerup.
  const counterRotateDragRef = useRef(null);
  const [counterHandlePreview, setCounterHandlePreview] = useState(null);
  const counterHandlePreviewRef = useRef(null);
  const annotationsRef = useRef(annotations);
  // Page scale for measurements: the scale saved on this page's measurements
  // (so undo/redo of a re-scale follows the marks), else one set this session
  // on a page with no measurements yet. Labels always read the PAGE scale,
  // so re-calibrating relabels every measurement at once.
  const effectiveMeasureScale = useMemo(
    () => pageScaleFromObjects(annotations?.objects) || measureScale,
    [annotations, measureScale],
  );
  const measureLabels = useMemo(() => {
    const objects = Array.isArray(annotations?.objects) ? annotations.objects : [];
    const labels = [];
    objects.forEach((obj, index) => {
      if (!obj?.data?.measure || obj.visible === false || isOnHiddenLayer(obj, hiddenLayerIds)) return;
      // A dimension line ('measure-plus') draws its own inline caption.
      if (isDimensionMeasure(obj)) return;
      const label = displayedMeasureLabel(obj, effectiveMeasureScale);
      labels.push({ key: obj.id || obj.data?.id || `m${index}`, index, label, layerId: obj.layerId || 'default' });
    });
    return labels;
  }, [annotations, effectiveMeasureScale, hiddenLayerIds]);
  // Nightly 'measure-plus': a Polylength also shows each segment's length on
  // the segment, turned along it (Drawboard's segment captions).
  const segmentCaptionMarks = useMemo(() => {
    if (!isFeatureOn('measure-plus')) return [];
    const objects = Array.isArray(annotations?.objects) ? annotations.objects : [];
    const out = [];
    objects.forEach((obj, index) => {
      if (!obj?.data?.measure || obj.visible === false || isOnHiddenLayer(obj, hiddenLayerIds)) return;
      if (segmentCaptionPlace(obj) === 'off') return;
      out.push({
        key: obj.id || obj.data?.id || `m${index}`,
        index,
        layerId: obj.layerId || 'default',
        color: obj.stroke || 'black',
        captions: measureSegmentCaptions(obj, markMeasureScale(obj, effectiveMeasureScale)),
      });
    });
    return out;
  }, [annotations, effectiveMeasureScale, hiddenLayerIds]);
  const renderedAnnotationEntriesRef = useRef([]);
  // Every mark this page draws (hidden layers and scopes left out), for Smart
  // fill's cloud marks: a tap must never fill a cloud the user can't see.
  const visibleAnnotationObjectsRef = useRef([]);
  // w52: ids of the callouts this page shows AND lets the user pick (visible
  // in context + interactive for the active space). Null until the first
  // callout pass lands, which reads as "all pass" (boot parity).
  const selectableCalloutIdsRef = useRef(null);
  const isCalloutSelectable = useCallback((calloutId) => {
    const ids = selectableCalloutIdsRef.current;
    if (!ids) return true;
    return ids.has(String(calloutId));
  }, []);
  const surveyMarkerDragRef = useRef(null);
  // UX 2026-09-15 — a press that landed on blank SVG space with a LIVE PDF form
  // widget underneath. The widget layer paints under this overlay (markup is
  // always on top of document content — see PdfjsFormLayer's stacking
  // contract), so under a Select-family tool the overlay is what the browser
  // hit-tests and the control would never see the click.
  //
  // We do not bail on pointerdown, because the same press is also how a marquee
  // or lasso starts, and Drawboard lets you start a rubber band anywhere —
  // including inside a field's box. So: remember the press, let the normal
  // gesture run, and at pointerup decide. Never moved => it was a click on a
  // form control, so hand it down (focus a text field, toggle a checkbox).
  // Moved => it was a selection gesture and the widget is not involved.
  const formWidgetClickRef = useRef(null);
  // UX 2026-09-15 — and no native text selection may start under that press.
  //
  // Measured: a marquee begun inside a text field's box took the field's own
  // value as its selection anchor and then smeared blue highlight across every
  // annotation it swept past. The marquee itself worked — this was junk left
  // on top of it. The same marquee begun one pixel outside the box does
  // nothing of the sort, which is the tell: the browser anchors a selection at
  // the nearest selectable text, and inside the box that is the widget's value.
  //
  // Intended UX (reference: Drawboard PDF): a rubber band is a rubber band
  // wherever it starts, and nothing highlights as text. Selecting a widget's
  // text by dragging is not on offer here in any case — this overlay paints
  // above the widget layer, so the control never sees the press at all.
  //
  // Armed only while such a press is pending, released on up / cancel /
  // unmount, so ordinary text selection everywhere else is untouched.
  const formWidgetSelectionGuardRef = useRef(null);
  const releaseFormWidgetSelectionGuard = useCallback(() => {
    const block = formWidgetSelectionGuardRef.current;
    if (!block) return;
    formWidgetSelectionGuardRef.current = null;
    if (typeof document !== 'undefined') document.removeEventListener('selectstart', block, true);
  }, []);
  const armFormWidgetSelectionGuard = useCallback(() => {
    if (formWidgetSelectionGuardRef.current || typeof document === 'undefined') return;
    const block = (event) => { event.preventDefault(); };
    formWidgetSelectionGuardRef.current = block;
    document.addEventListener('selectstart', block, true);
  }, []);
  useEffect(() => releaseFormWidgetSelectionGuard, [releaseFormWidgetSelectionGuard]);
  const surveyMarkerClickRef = useRef({ annotationId: null, time: 0 });
  // w53: the Survey Markers in this page's selection (a Set of ids). With one
  // marker and nothing else selected it is the classic single-marker
  // selection (handles, resize / rotate, touch Delete chip); otherwise the
  // markers are members of a family selection with marks and callouts.
  const [selectedSurveyMarkerIds, setSelectedSurveyMarkerIds] = useState(EMPTY_SURVEY_MARKER_IDS);
  const setSelectedSurveyMarkerId = useCallback((annotationId) => {
    setSelectedSurveyMarkerIds((prev) => {
      if (!annotationId) return prev.size === 0 ? prev : EMPTY_SURVEY_MARKER_IDS;
      if (prev.size === 1 && prev.has(annotationId)) return prev;
      return new Set([annotationId]);
    });
  }, []);
  const surveyMarkerMembersRef = useRef([]);
  const selectedSurveyMarkerIdsRef = useRef(selectedSurveyMarkerIds);
  selectedSurveyMarkerIdsRef.current = selectedSurveyMarkerIds;
  const getSurveyMarkerMembers = useCallback(() => surveyMarkerMembersRef.current, []);
  const [hoveredSurveyMarkerId, setHoveredSurveyMarkerId] = useState(null);
  const [surveyMarkerPreviewBounds, setSurveyMarkerPreviewBounds] = useState(null);
  useEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);

  // ---------------------------------------------------------------------------
  // Interaction hook (Phase 9)
  // ---------------------------------------------------------------------------
  // Stable (reads a ref): a new function each render gave the hook's
  // handlePointerUp a new identity on every drag frame, which made every
  // mark's wrapper rebuild (utils/markWrapperCache.js keys on it).
  const getSelectableAnnotationIndices = useCallback(() => renderedAnnotationEntriesRef.current
    .filter((entry) => !isBlockedFromAreaSelection(entry.obj))
    .map((entry) => entry.index), []);
  const {
    selectedIds, hoveredId, inverseScale, interactionState, activeCalloutDrag, visualTransform,
    dragState,
    // Canvas audit chunk 2: alignment guides + the Survey Marker drag's snap.
    snapGuides, setSnapGuides, collectSnapTargets,
    hoveredCalloutId, handleCalloutPointerEnter, handleCalloutPointerLeave,
    handleAnnotationPointerDown, handleAnnotationPointerEnter,
    handleAnnotationPointerLeave, handleAnnotationDoubleClick,
    handleSvgPointerDown, handleHandlePointerDown,
    handlePointerMove, handlePointerUp, handlePointerCancel,
    isSelected, deleteSelected,
    // UX: 2026-04-20 — multi-index selection setter, used by the Ungroup
    // restore path so freed group members stay selected as a multi-set.
    selectAnnotations,
    // UX: 2026-04-21 — persisted group rotation. Renderer reads this so
    // the multi-select bbox stays tilted after group-rotate pointerup,
    // matching single-shape rotate behavior.
    persistedGroupTransform,
    // EDIT-12 Gap 1 fix (Plan 12-03): optimistic rotation paint
    applyOptimisticRotation, clearOptimisticRotation,
    // Pan-mode quick-click: App.jsx drives selection via pendingSelection.
    selectAnnotation,
    // UX: App.jsx can also drive a "clear selection on this page" command
    // through pendingSelection (annotationIndex: null). Used after right-click
    // Delete so the selection doesn't stick to the new shape that slides into
    // the deleted shape's index slot.
    deselectAll,
    // Pan-mode hover: App.jsx drives hover glow via pendingHover.
    setHoveredId,
    // UX: Phase 19 — AutoCAD marquee render state. Both null until the
    // drag crosses the 5 px min-drag threshold. Rendered as a single
    // <rect> on the root SVG with pointer-events: none so it never
    // steals events from annotations underneath.
    marqueeRect,
    marqueeDirection,
    lassoMode,
    lassoPoints,
    lassoPointerType,
    lassoOperation,
    cancelLasso,
    shouldHandoffLassoPointer,
    shouldIgnoreLassoPointer,
    // w53: a drag started on a selected Survey Marker moves the family.
    startFamilyGroupMove,
    // w58: Cmd / Ctrl + press inside the selection box moves the selection.
    startModifierMove,
  } = useSVGInteraction({
    svgRef, annotations, pageWidth: width, pageHeight: height,
    onSaveAnnotations, onRequestEditMode,
    lassoTouchOperation,
    lassoTouchMode,
    // UX: Phase 14 CALL-10 — wire the callout drag machinery. The hook
    // reads `callouts` to look up the original React callout by id at
    // drag-start (for whole-move delta math), dispatches selection changes
    // via onSelectedCalloutIdsChange, and repaints + commits drags via
    // onUpdateCalloutLive + onUpdateCallout (live + commit split to match
    // the Phase 12 optimistic-paint pattern).
    callouts,
    onSelectedCalloutIdsChange,
    // UX 2026-04-20: pass the current callout selection set so the hook
    // can implement Shift-click toggle for callouts symmetric with the
    // shape-side toggle. Without this, shift-clicking a callout always
    // replaced the selection — asymmetric with shape shift-click.
    selectedCalloutIds,
    onUpdateCalloutLive,
    onUpdateCallout,
    // UX: Phase 19 — marquee only activates when tool === 'select'.
    activeTool,
    selectionMode,
    // Phase 35 Plan 03 — forward per-user delete authority props to the
    // hook's marquee post-filter + click hit-test gate.
    viewerId,
    documentOwnerId,
    getSelectableAnnotationIndices,
    // Phase 35 Plan 04 — page number + bulk-delete interceptor for
    // deleteSelected snapshot capture and App.jsx modal routing.
    pageNumber,
    onRequestBulkDelete,
    // w52: callouts obey the same visibility + space-interactivity rules as
    // every other mark for click / marquee / lasso.
    isCalloutSelectable,
    // w52: arrow-key nudge stays off while an inline editor owns the keys.
    keyboardNudgeEnabled: editingAnnotationIndex == null && !editingCalloutId,
    // w53: saved Survey Markers join marquee / lasso / Shift-click / group
    // move / nudge with the rest of the selection.
    getSurveyMarkerMembers,
    selectedSurveyMarkerIds,
    onSelectedSurveyMarkerIdsChange: setSelectedSurveyMarkerIds,
    onMoveMarksToPage,
    documentId,
    // Copy-drag (Ctrl / Cmd + drag, Visio): the viewer's Duplicate, at the
    // dragged-to spot instead of the fixed nudge (`toPage` when it was let
    // go over another page).
    onCopyDragDrop: typeof onDuplicateFamily === 'function'
      ? (selection, dx, dy, toPage = null) => onDuplicateFamily(pageNumber, selection, { dx, dy, toPage })
      : null,
  });
  // The picture of a mark being carried over THIS page from another one.
  const crossPageGhost = useSyncExternalStore(
    subscribeCrossPageGhost,
    () => crossPageGhostFor(documentId, pageNumber),
    () => null,
  );
  // Canvas audit chunk 2: a Survey Marker drag's guides go when its preview
  // does (Escape, tool switch, delete all clear the preview).
  useEffect(() => {
    if (!surveyMarkerPreviewBounds && interactionState === 'idle') setSnapGuides(null);
  }, [surveyMarkerPreviewBounds, interactionState, setSnapGuides]);

  // UX: apply a pan-mode quick-click selection command from App.jsx. Matches
  // this layer's pageNumber, then calls the hook's selectAnnotation. The
  // `tick` field on pendingSelection forces re-run even if the same index is
  // clicked twice. No-op when pendingSelection is null or for a different
  // page (other layer instances ignore it). Special case: annotationIndex
  // === null is a "clear selection on this page" command (used by App.jsx
  // after right-click Delete so selectedIds doesn't stick to the shape that
  // slides into the deleted slot after the splice).
  //
  // useLayoutEffect (not useEffect) so the clear runs AFTER the commit that
  // brings in the new annotations but BEFORE the browser paints. Without
  // this, the select-tool user sees a one-frame flash where the neighbor
  // shape (now occupying the deleted index) appears selected — the save and
  // the deselect arrive in separate renders otherwise.
  // Drawboard rule 12 (owner 2026-10-02): a page change never drops the pick.
  // This layer unmounts when its page leaves the mounted window, so it leaves
  // its pick behind by id (utils/pageSelectionPresence) and takes it back on
  // its next mount. The selection commands replayed on mount are not clears.
  const mountPendingTickRef = useRef(pendingSelection?.tick);
  const mountClearTokenRef = useRef(selectionClearToken);
  const stashSourceRef = useRef(null);
  stashSourceRef.current = { selectedIds, objects: annotations?.objects, markerIds: selectedSurveyMarkerIds };
  useEffect(() => () => {
    const source = stashSourceRef.current;
    if (!source || !keepSelectionAcrossRemount) return;
    const markIds = [...(source.selectedIds || [])]
      .map((index) => getAnnotationRenderIdentity(source.objects?.[index]).annotationId)
      .filter(Boolean);
    stashPageSelection(pageNumber, { documentId, markIds, markerIds: [...(source.markerIds || [])] });
  }, [pageNumber, documentId, keepSelectionAcrossRemount]);
  useEffect(() => {
    const stash = keepSelectionAcrossRemount ? peekStashedSelection(pageNumber, documentId) : null;
    if (!stash) return;
    const objects = annotations?.objects || [];
    if (stash.markIds.size > 0 && objects.length === 0) return; // marks still loading
    dropStashedSelection();
    const indices = [];
    objects.forEach((object, index) => {
      if (stash.markIds.has(String(getAnnotationRenderIdentity(object).annotationId))) indices.push(index);
    });
    if (indices.length) selectAnnotations(indices);
    if (stash.markerIds.size) setSelectedSurveyMarkerIds(new Set(stash.markerIds));
  }, [annotations, pageNumber, documentId, selectAnnotations, keepSelectionAcrossRemount]);

  // Two fingers that zoom leave the pick as it was.
  usePinchKeepsPick([
    { value: selectedIds, set: selectAnnotations },
    { value: selectedCalloutIds, set: onSelectedCalloutIdsChange },
    { value: selectedSurveyMarkerIds, set: setSelectedSurveyMarkerIds },
  ]);

  useLayoutEffect(() => {
    if (!pendingSelection) return;
    if (pendingSelection.clearAll === true) {
      // Rule 12: a clear also drops a far page's kept pick (not the replay on mount).
      if (pendingSelection.tick !== mountPendingTickRef.current) dropStashedSelection();
      deselectAll();
      setSelectedSurveyMarkerId(null);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
      return;
    }
    if (pendingSelection.pageNumber !== pageNumber) {
      // w63: a paste's selection is the WHOLE selection — marks still picked
      // on another page (the page you copied from) drop out, so the next
      // arrow key moves only the copies.
      if (pendingSelection.exclusive === true) {
        deselectAll();
        setSelectedSurveyMarkerId(null);
        setSurveyMarkerPreviewBounds(null);
        surveyMarkerDragRef.current = null;
      }
      return;
    }
    // UX: 2026-04-20 — multi-index restore (Ungroup). When App broadcasts
    // an `annotationIndices` array (instead of the singular index), replace
    // the entire selection with that set so the freed group members stay
    // selected as a multi-selection. Single-index path below remains the
    // default for the older single-shape consumers (right-click delete /
    // pan-mode click).
    if (Array.isArray(pendingSelection.annotationIndices)) {
      // w53: a family restack re-broadcasts the shapes' new slots; the
      // Survey Markers in the selection stay selected (they are keyed by id).
      if (Array.isArray(pendingSelection.surveyMarkerIds)) {
        // w53: a paste / duplicate selects what it created, markers included.
        setSelectedSurveyMarkerIds(pendingSelection.surveyMarkerIds.length
          ? new Set(pendingSelection.surveyMarkerIds)
          : EMPTY_SURVEY_MARKER_IDS);
      } else if (pendingSelection.keepSurveyMarkers !== true) {
        setSelectedSurveyMarkerId(null);
      }
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
      selectAnnotations(pendingSelection.annotationIndices);
      return;
    }
    if (pendingSelection.annotationIndex === null) {
      deselectAll();
      setSelectedSurveyMarkerId(null);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
      return;
    }
    if (typeof pendingSelection.annotationIndex !== 'number') return;
    setSelectedSurveyMarkerId(null);
    setSurveyMarkerPreviewBounds(null);
    surveyMarkerDragRef.current = null;
    if (pendingSelection.subtractFromSelection
      || (pendingSelection.toggleSelection === true && selectedIds.has(pendingSelection.annotationIndex))) {
      selectAnnotations([...selectedIds].filter((index) => index !== pendingSelection.annotationIndex));
    } else {
      selectAnnotation(pendingSelection.annotationIndex, pendingSelection.addToSelection === true, { expandGroup: true });
    }
  }, [pendingSelection, pageNumber, selectAnnotation, selectAnnotations, deselectAll]);

  // Hiding a layer removes its handles. Drop those same picks before the
  // next key can edit or delete an invisible mark, keeping other layers picked.
  useLayoutEffect(() => {
    if (!hiddenLayerIds?.size || !selectedIds.size) return;
    const shown = [...selectedIds].filter(index => !isOnHiddenLayer(annotations?.objects?.[index], hiddenLayerIds));
    if (shown.length !== selectedIds.size) selectAnnotations(shown);
  }, [hiddenLayerIds, selectedIds, annotations?.objects, selectAnnotations]);

  useLayoutEffect(() => {
    if (!selectionClearToken) return;
    if (selectionClearToken !== mountClearTokenRef.current) dropStashedSelection();
    deselectAll();
    setSelectedSurveyMarkerId(null);
    setSurveyMarkerPreviewBounds(null);
    surveyMarkerDragRef.current = null;
  }, [selectionClearToken, deselectAll]);

  useLayoutEffect(() => {
    if (selectionOwnerPageNumber != null && selectionOwnerPageNumber !== pageNumber) {
      deselectAll();
      setSelectedSurveyMarkerId(null);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
    }
  }, [selectionOwnerPageNumber, pageNumber, deselectAll]);

  // w41: a pick (one mark or several) made on another page replaces this
  // page's marks pick, so the formatting bar never restyles marks on two
  // pages that the user no longer sees as one selection.
  useLayoutEffect(() => {
    if (pickOwnerPageNumber != null && pickOwnerPageNumber !== pageNumber) deselectAll();
  }, [pickOwnerPageNumber, pageNumber, deselectAll]);

  // UX: apply a pan-mode hover target from App.jsx. If pendingHover is null
  // OR targets a different page, clear this layer's hoveredId (a previously
  // hovered annotation should lose its glow when the cursor moves off).
  // Otherwise paint the glow by setting hoveredId to the matching index.
  // This deliberately mirrors the Select-mode onPointerEnter/Leave path so
  // one glow implementation serves both modes.
  // UX 2026-07-17 — pan-mode hover parity for callouts: pendingHover may
  // carry a calloutId instead of an annotationIndex. Route it through the
  // SAME enter/leave handlers the Select-mode pointer events use so the
  // callout hover glow is one implementation across both modes. The ref
  // remembers which callout THIS effect hovered so it only clears its own
  // pan-driven hover, never a Select-mode pointerenter hover.
  const panHoverCalloutIdRef = useRef(null);
  useEffect(() => {
    const onThisPage = !!pendingHover && pendingHover.pageNumber === pageNumber;
    const nextAnnotationIndex = onThisPage && typeof pendingHover.annotationIndex === 'number'
      ? pendingHover.annotationIndex
      : null;
    const nextCalloutId = onThisPage && pendingHover.calloutId != null
      ? pendingHover.calloutId
      : null;
    if (nextAnnotationIndex == null) {
      setHoveredId((prev) => (prev == null ? prev : null));
    } else {
      setHoveredId(nextAnnotationIndex);
    }
    if (panHoverCalloutIdRef.current !== nextCalloutId) {
      if (panHoverCalloutIdRef.current != null) {
        handleCalloutPointerLeave(panHoverCalloutIdRef.current);
      }
      if (nextCalloutId != null) {
        handleCalloutPointerEnter(nextCalloutId);
      }
      panHoverCalloutIdRef.current = nextCalloutId;
    }
  }, [pendingHover, pageNumber, setHoveredId, handleCalloutPointerEnter, handleCalloutPointerLeave]);

  // Determine pointer events mode: interactive when select tool active AND not in edit mode
  // When editingAnnotationIndex is set, FabricEditCanvas + MiniToolbar need to receive clicks
  //
  // UX: Plan 14-02 UX-01 — split the single `isInteractive` derivation into three
  // related booleans so the line/arrow/callout creation tools can get
  // pointerEvents=auto (so the crosshair cursor and creation drag register on
  // the SVG surface) WITHOUT re-enabling annotation click-to-select on those
  // tools. The three booleans have distinct jobs:
  //
  //   isSelectTool   — click-to-select / hover / double-click edit gate. All
  //                    selection modes may select annotations. Text Select
  //                    still leaves the SVG root inert below, so blank pixels
  //                    and PDF text keep reaching the PDF.js text layer; only
  //                    the annotation-shaped hit targets claim a pointer. Use
  //                    this for any guard that protects
  //                    select-mode-specific handlers (existing call sites at
  //                    988/1050/1084 KEEP isInteractive because they also
  //                    need creation-tool pointer routing — see Step 3 audit).
  //   isCreationTool — line/arrow/callout tool active. Drives the crosshair
  //                    class (Step 4 below) so downstream Phase 15/16
  //                    line/arrow work inherits it for free.
  //   isInteractive  — the OR of both. Drives SVG root pointerEvents and
  //                    handleSvgPointerDown routing. All creation tools need
  //                    pointerEvents=auto so the class shows through; all
  //                    select tools need it for click-to-select.
  //
  // See 14-UI-SPEC.md Interaction Contract 1 and 14-RESEARCH.md Pitfall 3
  // (pointerEvents:none blocks crosshair cursor).
  // UX 2026-04-19: bbox edit mode (counter / line / arrow / polygon / polyline
  // double-click) runs entirely on the SVG layer — no Fabric canvas takes
  // over. So the select tool must stay "on" during bbox mode so handle
  // clicks, shape drags, and click-to-dismiss all keep working.
  const isBboxEditMode = editingAnnotationIndex != null && editingAnnotationEditType === 'bbox';
  const isCalloutTextEditMode = !!editingCalloutId;
  // Drawboard rules 3 / 4 / 7 (owner 2026-10-02, utils/selectModes.js): under
  // ANY tool the selected mark and its handles still move / resize it, and a
  // double press on selected text edits it. While a press on this page's
  // selection is in hand the layer is "armed" and behaves exactly as under
  // Select (see hooks/useSelectionGrabHandoff.js); every other press stays
  // the tool's own.
  const pageHasSelection = (selectedIds?.size || 0) > 0 || selectedSurveyMarkerIds.size > 0
    || isPageCalloutSelected(callouts, selectedCalloutIds, pageNumber);
  // Owner 2026-10-04 (own tool group only): only a tool that may pick every
  // picked mark grabs it — never the Draw group, whose press always draws.
  const selectionGrabbableByTool = pageHasSelection && canToolGrabSelection(activeTool, pageSelectionMarkGroups({
    selectedIds,
    objects: annotations?.objects,
    calloutSelected: isPageCalloutSelected(callouts, selectedCalloutIds, pageNumber),
    surveyMarkerSelected: selectedSurveyMarkerIds.size > 0,
  }));
  const { armed: selectionGrabArmed, armedRef: selectionGrabArmedRef, notePick: noteSelectionPick } = useSelectionGrabHandoff({
    svgRef,
    enabled: selectionGrabbableByTool && !isSelectFamilyTool(activeTool)
      && !isCalloutTextEditMode && (editingAnnotationIndex == null || isBboxEditMode),
    // Ctrl / Cmd + drag under Pan copies a mark, picked or not, and boxes
    // marks on bare page, as under Select (owner 2026-11-14).
    copyPress: activeTool === 'pan' && typeof onDuplicateFamily === 'function'
      && !isCalloutTextEditMode && editingAnnotationIndex == null,
    isSelectionTarget: (el) => classifySelectionGrabTarget(el, svgRef.current, {
      selectedIds,
      selectedCalloutIds,
      selectedMarkerIds: selectedSurveyMarkerIds,
      objects: annotations?.objects,
    }),
    leavesToTool: (event, grip) => startsNextLine(event, grip, activeTool),
    onDoublePress: (info, event) => {
      const fake = {
        target: info.el,
        clientX: event.clientX,
        clientY: event.clientY,
        pointerType: event.pointerType,
        // Both presses were on the text while it was selected (or the first
        // was a tap that picked it): rule 7 says edit, skip the pick check.
        selectionDoublePress: true,
        stopPropagation: () => {},
        preventDefault: () => {},
      };
      handleAnnotationDoubleClick(fake, info.index);
    },
  });
  // Drawboard canvas audit 2026-10-13: the hover over a selected mark that a
  // drag would move shows `move`, not the tool's crosshair
  // (hooks/useSelectionMoveCursor.js).
  useSelectionMoveCursor({
    svgRef,
    enabled: selectionGrabbableByTool && !isSelectFamilyTool(activeTool) && !selectionGrabArmed
      && interactionState === 'idle'
      && !isCalloutTextEditMode && (editingAnnotationIndex == null || isBboxEditMode),
    isSelectedHit: (hit) => (hit.kind === 'callout'
      ? Boolean(hit.calloutId && selectedCalloutIds?.has?.(hit.calloutId))
      : Boolean(selectedIds?.has?.(hit.annotationIndex))),
  });
  // Rule-table answers a drawing tool's press needs (see resolvePagePress in
  // the root onPointerDown): drop this page's pick, add to it (Shift), or —
  // when a press turns out to be a click — pick what it landed on.
  const clearPageSelection = () => {
    deselectAll();
    setSelectedSurveyMarkerId(null);
    if (isPageCalloutSelected(callouts, selectedCalloutIds, pageNumber)) onSelectedCalloutIdsChange?.(new Set());
  };
  // A plain click on empty space on another page drops this page's pick
  // (pageSelectionPresence.clearOtherPageSelections).
  const clearForOtherPageRef = useRef(null);
  clearForOtherPageRef.current = () => {
    if (!pageHasSelection && !isPageCalloutSelected(callouts, selectedCalloutIds, pageNumber)) return;
    clearPageSelection();
  };
  useEffect(() => onOtherPageClear((fromPage, fromDocument) => {
    if (fromPage === pageNumber) return;
    // Same document only: ids must match, and a layer in a hidden tab (no
    // id to compare for a local file) is never another page of this one.
    if ((fromDocument || null) !== (documentId || null)) return;
    if (!svgRef.current?.isConnected || svgRef.current.getClientRects().length === 0) return;
    clearForOtherPageRef.current?.();
  }), [pageNumber, documentId]);
  const applyPressFallback = (press) => {
    if (!press) return;
    if (press.click === 'deselect') { clearPageSelection(); clearOtherPageSelections(pageNumber, documentId); return; }
    if (press.click !== 'select' && press.click !== 'add') return;
    const add = press.click === 'add';
    noteSelectionPick(press.calloutId != null ? `c:${press.calloutId}` : `a:${press.index}`, press);
    if (press.calloutId != null) {
      if (!add) { deselectAll(); setSelectedSurveyMarkerId(null); }
      const next = new Set(add && selectedCalloutIds ? selectedCalloutIds : []);
      next.add(press.calloutId);
      onSelectedCalloutIdsChange?.(next);
      return;
    }
    if (!Number.isInteger(press.index)) return;
    if (!add) {
      setSelectedSurveyMarkerId(null);
      if (isPageCalloutSelected(callouts, selectedCalloutIds, pageNumber)) onSelectedCalloutIdsChange?.(new Set());
    }
    selectAnnotation(press.index, add, { expandGroup: true });
  };
  const applyPressFallbackRef = useRef(applyPressFallback);
  applyPressFallbackRef.current = applyPressFallback;
  const isSelectTool = (activeTool === 'select' || activeTool === 'text-select' || selectionGrabArmed)
    && !isCalloutTextEditMode
    && (editingAnnotationIndex == null || isBboxEditMode);
  // Drawboard rule 10: Delete removes the selection under any tool.
  const selectionKeysLive = !isCalloutTextEditMode && (editingAnnotationIndex == null || isBboxEditMode);
  // UX: creation tools get pointerEvents=auto so the crosshair class shows
  // through and creation drags can start on the SVG surface. Gated on
  // editingAnnotationIndex == null so the creation surface disables during
  // edit mode (mirrors isSelectTool's edit-mode guard). Bbox mode does NOT
  // re-enable creation tools — the user's in "edit a shape" mode, not "draw
  // a new shape" mode.
  //
  // Unified renderer phase 2: every drawing tool creates ON the SVG layer —
  // drag-out shapes AND freehand ink — replacing the FabricDrawingCanvas
  // overlay (the callout tool pioneered this pattern).
  const isShapeCreationTool = SHAPE_CREATION_TOOLS.includes(activeTool)
    && editingAnnotationIndex == null
    && !isCalloutTextEditMode;
  const isFreehandCreationTool = FREEHAND_CREATION_TOOLS.includes(activeTool)
    && editingAnnotationIndex == null
    && !isCalloutTextEditMode;
  // UX: Polygon / Polyline are click-to-place, so they need the same crosshair
  // + pointerEvents:auto surface as the drag-out tools, but they must NOT join
  // SHAPE_CREATION_TOOLS — that list drives the drag-out gesture (start/current
  // box), which would fight the per-click vertex flow.
  const isPolyCreationTool = POLY_CREATION_TOOLS.includes(activeTool)
    && editingAnnotationIndex == null
    && !isCalloutTextEditMode;
  const isCreationTool = ((activeTool === 'callout')
    && editingAnnotationIndex == null
    && !isCalloutTextEditMode)
    || isShapeCreationTool
    || isFreehandCreationTool
    || isPolyCreationTool;
  const isInteractive = isSelectTool || isCreationTool;
  // Owner 2026-10-13: how the Survey Marker tool draws (the tool-bar marker
  // group; always 'rectangle' where no picker is on screen, e.g. the phone).
  const markerDrawMode = useEffectiveMarkerDrawMode();
  const markerStrokeWidth = useMarkerStrokeWidth();

  // ---------------------------------------------------------------------------
  // EDIT-12: RotationInputField visibility state machine (Phase 12 Plan 02)
  // ---------------------------------------------------------------------------
  // 3-state machine: hidden / visible / closing(grace).
  // - Visible after 150ms hover-intent on the mtr handle, OR immediately on
  //   active rotation drag.
  // - 500ms grace period after cursor leaves the handle so the user can
  //   travel to the input pill and click into it.
  // - Hidden when no shape is selected, or after grace expiry without re-entry.
  // Drag overrides everything (computed below as `showRotationInput`).
  // ---------------------------------------------------------------------------
  // Phase 14 CREATE-01 (callout half) — transient state for click-drag
  // callout creation
  // ---------------------------------------------------------------------------
  // UX: calloutCreation is null when not creating, otherwise holds
  // { arrowTip: {x, y}, currentPointer: {x, y} } in PAGE coordinates
  // (pre-normalization). Cleared on tool switch via the activeTool
  // useEffect below so a mid-drag V keystroke doesn't leave a stray
  // preview mounted. The preview JSX is rendered inside the SVG root
  // conditionally on this state.
  const [calloutCreation, setCalloutCreation] = useState(null);
  const calloutCreationRef = useRef(null);
  useEffect(() => { calloutCreationRef.current = calloutCreation; }, [calloutCreation]);

  // ---------------------------------------------------------------------------
  // Unified renderer phase 2 — SVG-native shape/freehand creation state.
  // null when idle, else (page coords):
  //   drag-out: { tool, gestureId, start:{x,y}, current:{x,y} }
  //   freehand: { tool, gestureId, pointerId, tick } — points live in a ref so
  //             120Hz coalesced samples don't re-render per sample; `tick`
  //             bumps once per pointermove batch to repaint the preview.
  // ---------------------------------------------------------------------------
  const [shapeCreation, setShapeCreation] = useState(null);
  // Page clip for the marks (the root <svg> no longer clips: grabbers draw
  // past the page edge). One id per mounted layer.
  const layerUid = useId();
  const pageClipId = `svg-page-clip-${pageNumber}-${layerUid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Where a picked Survey Marker's grabbers render, outside the page clip.
  const [selectionChromeHost, setSelectionChromeHost] = useState(null);
  // The finger's Move press, for the grip drawn beside the rotate handle
  // (HandlePair.jsx). One function for good, so a new render redraws nothing.
  const moveGripPressRef = useRef(null);
  const pressMoveGrip = useCallback((e) => moveGripPressRef.current?.(e), []);
  const shapeCreationRef = useRef(null);
  useEffect(() => { shapeCreationRef.current = shapeCreation; }, [shapeCreation]);
  // Line / arrow / polyline / polygon / measure drawing snaps (drawSnap.js):
  // Shift locks the new segment to the snap angle (15° / 45° / 90°); the point locks onto another
  // line end or corner on this page within 8 screen px (Alt or the snapping
  // preference off disables that pull). `drawSnapEndpoint` is the indicator.
  const [drawSnapEndpoint, setDrawSnapEndpoint] = useState(null);
  const drawSnapObjects = annotations?.objects;
  // Nightly 'snap-content': then onto the PDF's own line ends, midpoints and
  // lines (the Snapping menu's "Drawing" switch; Alt skips it too).
  const [snapContentFlag] = useState(() => isFeatureOn('snap-content'));
  const [measureDrawReadoutOn] = useState(() => isFeatureOn('measure-draw-readout'));
  const resolveCreationSnap = useCallback((anchor, point, e) => {
    if (!point) return point;
    const endpointSnap = !isAnnotationSnapFree(e);
    const contentIndex = snapContentFlag && !isSnapFreeModifier(e) && readSnapContent()
      ? getPageSnapContentIndex(getMarkerShapePdfDocument(), pageNumber)
      : null;
    const r = resolveDrawSnap(anchor, point, {
      ...drawSnapEventOptions(e, inverseScale),
      endpointSnap,
      candidates: endpointSnap
        ? collectEndpointCandidates(drawSnapObjects, { include: new Set(renderedAnnotationEntriesRef.current.map((entry) => entry.index)) })
        : [],
      contentSnap: contentIndex ? (p, tol, opts) => contentIndex.query(p.x, p.y, tol, opts) : null,
    });
    setDrawSnapEndpoint((prev) => {
      const next = r.endpoint;
      if (prev === next || (prev && next && prev.x === next.x && prev.y === next.y && !!prev.coarse === !!next.coarse)) return prev;
      return next;
    });
    return r.point;
  }, [drawSnapObjects, inverseScale, snapContentFlag, pageNumber]);
  // A measure tool's press on a mark's end starts there, it does not pick it.
  const measuresFromEnd = (e) => {
    if (!measureMode || isAnnotationSnapFree(e)) return false;
    const visible = new Set(renderedAnnotationEntriesRef.current.map((entry) => entry.index));
    return Boolean(nearestEndpoint(
      screenToSVG(svgRef.current, e.clientX, e.clientY),
      collectEndpointCandidates(drawSnapObjects, { include: visible }),
      drawSnapEventOptions(e, inverseScale).tolPage,
    ));
  };
  const freehandPointsRef = useRef([]);
  // w32: the in-progress stroke streamed to other screens (ghost ink there,
  // annotationLiveStrokes.js); ended on commit or cancel.
  const liveStrokeRef = useRef(null);
  const endLiveStroke = useCallback((committed, points = null) => {
    const live = liveStrokeRef.current;
    liveStrokeRef.current = null;
    live?.end(committed, points);
  }, []);
  useEffect(() => () => endLiveStroke(false), [endLiveStroke]);
  // Smart ink (Nightly, flag 'smart-ink'; src/utils/smartInk.js): a pen or
  // highlighter stroke that rests (createHoldWatch) snaps to the shape it
  // looks like. watch: tells when it rests. fit: the shape drawn now; base and
  // grab: the shape as it snapped and where the pen was then. Moving on after
  // the snap reshapes it (heldShapeAdjust.js, as Drawboard) instead of turning
  // it back into ink.
  const smartInkRef = useRef({ fit: null, watch: null, base: null, grab: null });
  // The Arrow tool's head and width, read by the drag preview (its effect does
  // not re-run on a toolbar change) to keep the head on the page.
  const arrowEndStyleRef = useRef(null);
  arrowEndStyleRef.current = { arrowheadStyle, strokeWidth };
  const resetSmartInk = useCallback(() => {
    const ink = smartInkRef.current;
    ink.watch?.stop();
    smartInkRef.current = { fit: null, watch: null, base: null, grab: null };
  }, []);
  useEffect(() => resetSmartInk, [resetSmartInk]);

  // ---------------------------------------------------------------------------
  // Polygon / polyline click-to-place draft (page coords).
  // null when idle, else { tool, points:[{x,y}], preview:{x,y}, snapToFirst,
  // gestureId }. One entry per click; `preview` is the rubber-band end that
  // follows the cursor. See src/utils/polyDraft.js for every finish rule.
  // ---------------------------------------------------------------------------
  const [polyDraft, setPolyDraft] = useState(null);
  const polyDraftRef = useRef(null);
  const { on: polylineCurve } = usePolylineCurve();
  const lightInkPicture = useLightInkPictures();
  useEffect(() => { polyDraftRef.current = polyDraft; }, [polyDraft]);

  // Coalesced page-space sampling with the fabric canvas's exact 0.2-page-px
  // dedupe (FabricDrawingCanvas.appendPointerSamples parity).
  const variablePenRef = useRef(null);
  const rulerEdgeRef = useRef(null);
  const appendCoalescedPagePoints = useCallback((nativeEvent) => {
    if (!svgRef.current) return;
    const events = pointerSamples(nativeEvent);
    // Nightly 'ruler-tool' (utils/ruler.js): a pen or highlighter line that
    // starts just outside the ruler's edge runs along that edge.
    if (freehandPointsRef.current.length === 0) {
      const ruler = (activeTool === 'pen' || activeTool === 'highlighter') ? getRulerPlace() : null;
      rulerEdgeRef.current = ruler ? rulerEdgeNear(ruler, nativeEvent.clientX, nativeEvent.clientY) : null;
    }
    const rulerEdge = rulerEdgeRef.current;
    for (const sample of events) {
      // Ink stops at the page edge (docs/page-edge rules, as shapes do): a
      // drag out past the edge runs along it instead of keeping points nobody
      // can see that stretch the mark's box into the gutter.
      const at = rulerEdge ? projectOntoEdge(rulerEdge, sample.clientX, sample.clientY) : { x: sample.clientX, y: sample.clientY };
      const raw = screenToSVG(svgRef.current, at.x, at.y);
      const point = raw && width > 0 && height > 0 ? clampPointToPage(raw, width, height) : raw;
      const previous = freehandPointsRef.current[freehandPointsRef.current.length - 1];
      if (point && (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 0.2)) {
        // Pen types (Nightly): Pro reads speed or pressure, so keep the time,
        // pressure and pointer kind with each point (never saved).
        freehandPointsRef.current.push(variablePenRef.current
          ? { ...point, ...penSampleFields(sample, nativeEvent.pointerType) }
          : point);
      }
    }
  }, [width, height, activeTool]);

  const [rotInputVisible, setRotInputVisible] = useState(false);
  const rotInputHoverTimerRef = useRef(null);
  const rotInputCloseTimerRef = useRef(null);
  // UX: rotInputHoveredRef tracks whether the cursor is currently over EITHER
  // the mtr handle OR the input pill. The 500ms close timer only fires when
  // both are false. This bridges the gap between the SVG handle (DOM-level
  // pointerenter listener) and the HTML input portal (React onPointerEnter).
  const rotInputHoveredRef = useRef(false);

  // Issue 4 visibility-flicker fix (Commit H): mirror rotInputVisible into a
  // ref so the DOM event handlers (onEnter/onLeave inside the visibility
  // effect) can read the current value via the ref WITHOUT having
  // rotInputVisible in their effect's dependency array. Reading rotInputVisible
  // directly inside the closures forced the effect to re-run on every
  // visibility change — which tore down and re-attached the pointerenter/
  // pointerleave listeners on the mtr handle. That tear-down/re-attach
  // ate pointer events and put the visibility into a flicker loop.
  // The ref lets the closures stay current without re-running the effect.
  const rotInputVisibleRef = useRef(false);
  useEffect(() => { rotInputVisibleRef.current = rotInputVisible; }, [rotInputVisible]);

  // Diagnostic helper: wrap setRotInputVisible so we can opt into visibility
  // traces without issuing no-op state updates on every render.
  const setRotInputVisibleDbg = useCallback((next, reason) => {
    const logVisibilityChange = (value, prev = undefined) => {
      if (typeof window === 'undefined' || window.__SVG_ROTATION_INPUT_DEBUG !== true) return;
      const suffix = prev === undefined ? '' : ` prev=${prev}`;
      console.debug(`[SVGAnnotationLayer] setRotInputVisible(${value}) reason=${reason}${suffix}`);
    };
    if (typeof next === 'function') {
      setRotInputVisible(prev => {
        const computed = next(prev);
        logVisibilityChange(computed, prev);
        return computed;
      });
    } else {
      if (rotInputVisibleRef.current === next) return;
      logVisibilityChange(next);
      rotInputVisibleRef.current = next;
      setRotInputVisible(next);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Delete key handler — delete selected annotations on Delete/Backspace
  // ---------------------------------------------------------------------------
  // Plan 14-02 Task 3 (KBD-01) — extended the existing Phase 9 handler to
  // cover the new selectedCalloutIds branch. The existing annotation branch
  // (selectedIds + deleteSelected) is unchanged; the new callout branch
  // fires onDeleteSelectedCallouts when Plan 14-03 wires the state.
  //
  // Defensive defaults: selectedCalloutIds / onDeleteSelectedCallouts are
  // optional during the parallel wave-1 execution window. Supports both
  // Set<string> and string[] for the callout ids (Plan 14-03 will pick one
  // shape; this effect accepts either).
  const effectiveSelectedCalloutIds = selectedCalloutIds || new Set();
  const effectiveDeleteCalloutsCallback = onDeleteSelectedCallouts || (() => {});
  const calloutSelectionSize =
    effectiveSelectedCalloutIds instanceof Set
      ? effectiveSelectedCalloutIds.size
      : Array.isArray(effectiveSelectedCalloutIds)
        ? effectiveSelectedCalloutIds.length
        : 0;
  // w53: the classic single-marker selection — exactly one Survey Marker and
  // nothing else. Any bigger selection holding markers is a family selection
  // (group frame, group move / nudge / restack / delete / copy).
  const surveyMarkerSelectionSize = selectedSurveyMarkerIds.size;
  const familySelectionSize = (selectedIds?.size || 0) + calloutSelectionSize + surveyMarkerSelectionSize;
  const selectedSurveyMarkerId = surveyMarkerSelectionSize === 1 && familySelectionSize === 1
    ? selectedSurveyMarkerIds.values().next().value
    : null;

  // UX w58 (owner 2026-09-28): while Cmd (Mac) / Ctrl (Windows) is held with
  // something selected, the resize grabbers (line ends, bend, corners, callout
  // knee / tip / text-box corners, polyline corners) hide at once, the rotate
  // grabber stays, and the whole selection box becomes a move handle (the
  // move zone at the end of the page svg). Why: on a small mark seen
  // zoomed out the grabbers cover the whole mark, so every press resized it.
  // Drawboard PDF adds a drag grip for this; we use the modifier so no chrome
  // is added. Rectangle / Lasso Select only (Text Select keeps the page for
  // native text drags), never while a text box or callout is being typed in,
  // and only when at least one selected member may move (a selection that is
  // all locked or all text markup keeps its normal chrome). Full rule:
  // src/utils/moveModifier.js.
  const moveModifierHeld = useMoveModifierHeld(familySelectionSize > 0 && activeTool === 'select');
  const modifierMoveActive = (() => {
    if (!moveModifierHeld || activeTool !== 'select' || !isSelectTool) return false;
    if (familySelectionSize === 0) return false;
    // A read-only document never moves anything (and its page ignores the
    // pointer; the zone must not bring it back).
    if (typeof document !== 'undefined' && document.body?.getAttribute('data-readonly') === 'true') return false;
    if (editingCalloutId || (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox')) return false;
    // Never pull a grabber out from under a resize / rotate / bend already in
    // progress (it holds the pointer); a move in progress is fine.
    const ds = dragState?.current;
    if (ds?.active && ds.mode !== 'move' && ds.mode !== 'group-move'
      && !(ds.mode === 'callout-part' && ds.partType === 'whole')) return false;
    if (surveyMarkerDragRef.current && surveyMarkerDragRef.current.mode !== 'move') return false;
    if (counterRotateDragRef.current) return false;
    for (const idx of selectedIds || []) {
      if (canMoveAnnotation(annotations?.objects?.[idx])) return true;
    }
    if (calloutSelectionSize > 0 && Array.isArray(callouts)) {
      for (const callout of callouts) {
        if (!callout || callout.pageNumber !== pageNumber) continue;
        if (!effectiveSelectedCalloutIds.has?.(callout.id)) continue;
        // w52: a hidden / space-inert callout is never picked or moved.
        const selectable = selectableCalloutIdsRef.current;
        if (selectable instanceof Set && !selectable.has(callout.id)) continue;
        if (!isUserLocked(callout)) return true;
      }
    }
    if (surveyMarkerSelectionSize > 0) {
      for (const member of surveyMarkerMembersRef.current || []) {
        if (member && !member.locked && selectedSurveyMarkerIds.has(String(member.id))) return true;
      }
    }
    return false;
  })();

  // Text Select must leave blank page pixels with PDF.js so native text drag
  // keeps working. Once an annotation is selected, though, its body and edit
  // handles must own the pointer just like Rectangle/Lasso Select. Arm the SVG
  // only while the pointer is near the current selection. This keeps the rest
  // of the page transparent to PDF text and avoids a second, fake handle tree.
  const [textSelectManipulationArmed, setTextSelectManipulationArmed] = useState(false);
  const annotationHitTargetsInteractive = isSelectTool && (
    activeTool !== 'text-select' || textSelectManipulationArmed
  );
  // UX 2026-09-15: the edit-entry hit layer is a pure DOM/attribute layer — it
  // is mounted in Pan AND in every Select mode (rectangle, lasso, Text Select),
  // independently of `annotationHitTargetsInteractive`, which stays the
  // pointer-events gate and stays select-only. Keeping these two flags separate
  // is the whole safety property: arming pointers in Pan would let an
  // annotation swallow a pan drag; arming attributes cannot.
  const editEntryTargetsMounted = isSelectTool || panEditEntryEnabled;
  const lastTextSelectPointerRef = useRef(null);
  const applyTextSelectPointerOwnership = useCallback((active) => {
    const ownsPointer = !!active;
    // Pointermove and pointerdown may arrive in the same browser task. Apply
    // the text-layer flip now, then let React state own the SVG root style.
    // Without this sync bridge, a fast mouse move or touch could start on the
    // stale owner for one frame and lose the whole drag.
    const root = svgRef.current;
    if (root) {
      const page = root.closest('[id*="_pageDiv_"]');
      const textLayer = page?.querySelector?.('.pdfjsTextLayer');
      if (textLayer) textLayer.style.pointerEvents = ownsPointer ? 'none' : 'auto';
    }
    setTextSelectManipulationArmed(ownsPointer);
  }, []);
  const isPointNearCurrentSelection = useCallback((clientX, clientY) => {
    const root = svgRef.current;
    if (!root) return false;
    // Check visual text-range pills with a tight margin instead of the 44 px
    // touch hit pad + 14 px margin (±36 px), which swallowed drags starting on
    // the adjacent word right beside an underline and stretched it into one
    // merged mark (#1732).
    const textRangeVisuals = root.querySelectorAll('[data-text-range-handle-visual]');
    for (const handle of textRangeVisuals) {
      const rect = handle.getBoundingClientRect?.();
      if (rect?.width > 0 && rect?.height > 0 && isClientPointNearRect(clientX, clientY, rect, TEXT_RANGE_HANDLE_POINTER_PADDING)) {
        return true;
      }
    }
    const nodes = new Set();
    for (const overlay of root.querySelectorAll('.svg-selection-overlay')) {
      if (!overlay.querySelector('[data-text-range-handle-hit-target]')) nodes.add(overlay);
    }
    for (const selectedIndex of selectedIds || []) {
      const annotationNode = root.querySelector(`[data-annotation-index="${selectedIndex}"]`);
      if (annotationNode && !annotationNode.querySelector('[data-shape-kind^="text-markup-"]')
        && !root.querySelector('[data-text-range-handle-hit-target]')) nodes.add(annotationNode);
    }
    const selectedCalloutIdList = effectiveSelectedCalloutIds instanceof Set
      ? Array.from(effectiveSelectedCalloutIds)
      : Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : [];
    if (selectedCalloutIdList.length > 0) {
      for (const calloutNode of root.querySelectorAll('[data-callout-id]')) {
        if (selectedCalloutIdList.includes(calloutNode.getAttribute('data-callout-id'))) {
          nodes.add(calloutNode);
        }
      }
    }
    if (selectedSurveyMarkerIds.size > 0) {
      const markerNodes = root.querySelectorAll('[data-survey-marker-id]');
      for (const markerNode of markerNodes) {
        if (selectedSurveyMarkerIds.has(markerNode.getAttribute('data-survey-marker-id'))) {
          nodes.add(markerNode);
        }
      }
    }
    for (const node of nodes) {
      const rect = node.getBoundingClientRect?.();
      if (rect?.width > 0 && rect?.height > 0 && isClientPointNearRect(clientX, clientY, rect, 14)) {
        return true;
      }
    }
    return false;
  }, [effectiveSelectedCalloutIds, selectedIds, selectedSurveyMarkerIds]);

  useEffect(() => {
    if (!shouldArmTextSelectManipulation({ activeTool, textDragModeActive })) {
      if (textSelectManipulationArmed) applyTextSelectPointerOwnership(false);
      return undefined;
    }
    const updatePointerOwnership = (event) => {
      // Touch must stay with the native text layer so long-press selection and
      // the OS copy menu keep working after a mark has been selected.
      if (event.pointerType === 'touch') return;
      // A layer in a tab behind keeps real rects under the pointer.
      if (isInTabBehind(svgRef.current)) return;
      // UX: a native text drag keeps ownership until release, even when
      // it passes near the prior selection's handles (Phase 19 preserves them).
      if (event.type === 'pointermove' && event.buttons !== 0
        && !textSelectManipulationArmed && interactionState === 'idle') return;
      if (event.type === 'pointerdown' && !textSelectManipulationArmed) return;
      lastTextSelectPointerRef.current = { x: event.clientX, y: event.clientY };
      if (interactionState !== 'idle') {
        applyTextSelectPointerOwnership(true);
        return;
      }
      applyTextSelectPointerOwnership(
        isPointNearCurrentSelection(event.clientX, event.clientY),
      );
    };
    const releaseTouchOwnership = () => {
      lastTextSelectPointerRef.current = null;
      window.requestAnimationFrame(() => applyTextSelectPointerOwnership(false));
    };
    window.addEventListener('pointermove', updatePointerOwnership, true);
    window.addEventListener('pointerdown', updatePointerOwnership, true);
    window.addEventListener('touchend', releaseTouchOwnership, true);
    window.addEventListener('touchcancel', releaseTouchOwnership, true);
    return () => {
      window.removeEventListener('pointermove', updatePointerOwnership, true);
      window.removeEventListener('pointerdown', updatePointerOwnership, true);
      window.removeEventListener('touchend', releaseTouchOwnership, true);
      window.removeEventListener('touchcancel', releaseTouchOwnership, true);
      const root = svgRef.current;
      if (root) {
        const page = root.closest('[id*="_pageDiv_"]');
        const textLayer = page?.querySelector?.('.pdfjsTextLayer');
        if (textLayer) textLayer.style.pointerEvents = '';
      }
    };
  }, [activeTool, applyTextSelectPointerOwnership, interactionState, isPointNearCurrentSelection, textDragModeActive, textSelectManipulationArmed]);

  useLayoutEffect(() => {
    if (activeTool !== 'text-select' || interactionState !== 'idle') return;
    // Showing handles must not take the next native click from a still
    // pointer. A move toward a handle arms manipulation synchronously above.
    applyTextSelectPointerOwnership(false);
  }, [activeTool, applyTextSelectPointerOwnership, interactionState, selectedIds, effectiveSelectedCalloutIds, selectedSurveyMarkerId]);

  // Passive text-markup hover in Text Select: .pdfjsTextLayer stays
  // pointerEvents:auto so native PDF text drag keeps working, which blocks SVG
  // pointerenter on unselected text markups. Hit-test this page's exact
  // text-markup quads/lines while idle so highlights, underlines, strikeouts,
  // squigglies, and redactions light up their existing data-hover-glow outline.
  const passiveTextSelectHoverRef = useRef(null);
  useEffect(() => {
    const clearPassiveHover = () => {
      const prev = passiveTextSelectHoverRef.current;
      if (prev == null) return;
      passiveTextSelectHoverRef.current = null;
      setHoveredId((current) => (current === prev ? null : current));
    };
    const setPassiveHover = (nextIndex) => {
      const prev = passiveTextSelectHoverRef.current;
      if (prev === nextIndex) return;
      passiveTextSelectHoverRef.current = nextIndex;
      if (nextIndex == null) {
        setHoveredId((current) => (current === prev ? null : current));
      } else {
        setHoveredId(nextIndex);
      }
    };
    if (
      activeTool !== 'text-select'
      || interactionState !== 'idle'
      || textSelectManipulationArmed
      || textDragModeActive
    ) {
      clearPassiveHover();
      return undefined;
    }
    const handlePointerMove = (event) => {
      if (event.pointerType === 'touch' || event.buttons !== 0) {
        clearPassiveHover();
        return;
      }
      const root = svgRef.current;
      if (!root || !root.isConnected || isInTabBehind(root)) {
        clearPassiveHover();
        return;
      }
      const entries = renderedAnnotationEntriesRef.current;
      if (!Array.isArray(entries) || entries.length === 0) {
        clearPassiveHover();
        return;
      }
      const pageDiv = root.closest('[id*="_pageDiv_"]') || root.closest('.survey-pdfjs-page-div');
      if (pageDiv && typeof Node !== 'undefined' && event.target instanceof Node && !pageDiv.contains(event.target)) {
        clearPassiveHover();
        return;
      }
      if (event.target?.closest?.('input, textarea, select, button, [contenteditable="true"]')) {
        clearPassiveHover();
        return;
      }
      const rect = root.getBoundingClientRect?.();
      if (
        !rect || rect.width <= 0 || rect.height <= 0
        || event.clientX < rect.left - 8 || event.clientX > rect.right + 8
        || event.clientY < rect.top - 8 || event.clientY > rect.bottom + 8
      ) {
        clearPassiveHover();
        return;
      }
      if (!root.getScreenCTM?.()) {
        clearPassiveHover();
        return;
      }
      const svgPoint = screenToSVG(root, event.clientX, event.clientY);
      const hitIndex = findTextMarkupAtPoint(entries, svgPoint);
      setPassiveHover(hitIndex);
    };
    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerdown', clearPassiveHover, true);
    window.addEventListener('blur', clearPassiveHover);
    document.addEventListener('pointerleave', clearPassiveHover);
    document.documentElement?.addEventListener('mouseleave', clearPassiveHover);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerdown', clearPassiveHover, true);
      window.removeEventListener('blur', clearPassiveHover);
      document.removeEventListener('pointerleave', clearPassiveHover);
      document.documentElement?.removeEventListener('mouseleave', clearPassiveHover);
      clearPassiveHover();
    };
  }, [activeTool, interactionState, setHoveredId, textDragModeActive, textSelectManipulationArmed]);

  const textSelectOwnsPointer = activeTool === 'text-select'
    && (textSelectManipulationArmed || interactionState !== 'idle');
  // Report only changes: every page layer that mounts or unmounts while you
  // scroll used to tell PDFViewer "false" (and History "nothing picked"), one
  // PDFViewer render each, and a fast scroll through a 120-page set chained
  // more than 50 of them: React's update-depth error took the viewer down.
  const reportedTextSelectOwnsRef = useRef(false);
  useEffect(() => {
    if (reportedTextSelectOwnsRef.current === textSelectOwnsPointer) return;
    reportedTextSelectOwnsRef.current = textSelectOwnsPointer;
    onTextSelectManipulationChange?.(pageNumber, textSelectOwnsPointer);
  }, [onTextSelectManipulationChange, pageNumber, textSelectOwnsPointer]);
  useEffect(() => () => {
    if (!reportedTextSelectOwnsRef.current) return;
    reportedTextSelectOwnsRef.current = false;
    onTextSelectManipulationChange?.(pageNumber, false);
  }, [onTextSelectManipulationChange, pageNumber]);

  // UX: right-click Delete parity — publish the gated callout delete callback
  // (PDFViewer's handleDeleteSelectedCallouts: canModify ownership check, undo
  // checkpoint, trash history) on a window bridge so the annotation context
  // menu's callout Delete item routes through the SAME path as the
  // Delete/Backspace handler below. Mirrors the window.__onAnnotationContextMenu
  // global-registration pattern in useAnnotationContextMenu.jsx; refcounted at
  // module scope (see calloutDeleteBridgeCount) because virtualized scrolling
  // unmounts page layers independently.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof onDeleteSelectedCallouts !== 'function') return undefined;
    calloutDeleteBridgeCount += 1;
    window.__onDeleteSelectedCallouts = onDeleteSelectedCallouts;
    return () => {
      calloutDeleteBridgeCount -= 1;
      if (calloutDeleteBridgeCount <= 0 && window.__onDeleteSelectedCallouts === onDeleteSelectedCallouts) {
        delete window.__onDeleteSelectedCallouts;
      }
    };
  }, [onDeleteSelectedCallouts]);

  // Vertex removal (Drawboard parity): a corner pressed on a selected polygon /
  // polyline becomes the focused corner; Delete/Backspace removes it, as do
  // Alt/Option-click, right-click > Delete point and a touch long-press menu.
  // One save per removal = one undo step; measure labels re-derive on render.
  const [focusedPolyVertex, setFocusedPolyVertex] = useState(null);
  const [polyVertexMenu, setPolyVertexMenu] = useState(null);
  const polyVertexLongPressRef = useRef(null);
  const polyEdgePointerTypeRef = useRef(null);
  // The selected poly's side band element; its __polyEdgeCtx (set each render)
  // carries the geometry and the long-press arm for the window-level claim.
  const polyEdgeBandElRef = useRef(null);
  // One press -> one long-press timer -> one menu -> one edit (createPolyEdgePressGate).
  const polyPressGateRef = useRef(null);
  if (!polyPressGateRef.current) polyPressGateRef.current = createPolyEdgePressGate();
  // Android stylus: the pen's pointerdown on a selected side was hit-tested
  // onto some other element (a bare <polyline>, the layer root) even though
  // elementFromPoint gave the side band, so no band or layer handler saw it.
  // A window capture listener claims any pen / touch press by POSITION alone,
  // and a touchstart arms it when no pointer event came first.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const describe = (t) => {
      const el = t && t.nodeType === 1 ? t : null;
      if (!el) return String(t?.nodeName || t);
      const data = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => a.name).join(',');
      return `${el.tagName.toLowerCase()}${el.getAttribute('class') ? `.${el.getAttribute('class')}` : ''}[${data}]`;
    };
    const log = (entry) => {
      if (!polyEdgeDebugEnabled(window)) return;
      if (!polyEdgeBandElRef.current?.isConnected) return;
      const row = { at: Math.round(performance.now()), ...entry };
      (window.__polyEdgeLog ||= []).push(row);
      // eslint-disable-next-line no-console
      console.info('[polyEdge]', JSON.stringify(row));
    };
    const ctxOf = () => {
      const band = polyEdgeBandElRef.current;
      // A tab behind keeps real sizes; its band must not claim the front tab's press.
      return band?.isConnected && !isInTabBehind(band) ? band.__polyEdgeCtx : null;
    };
    let lastPointerDownAt = NaN;
    const onPointerDown = (e) => {
      const ctx = ctxOf();
      if (!ctx) return;
      let claimed = false;
      if (e.pointerType === 'pen' || e.pointerType === 'touch') {
        lastPointerDownAt = performance.now();
        claimed = ctx.arm(e.clientX, e.clientY, e.target, e.pointerType, e.pointerId);
        // A claimed press belongs to the selected poly's side: another mark
        // under it must not take the selection away (the menu would then
        // edit a mark that is no longer selected).
        if (claimed && !ctx.ownsTarget(e.target)) e.stopPropagation();
      }
      log({ type: e.type, pointerType: e.pointerType, target: describe(e.target), x: Math.round(e.clientX), y: Math.round(e.clientY), buttons: e.buttons, claimed });
    };
    const onPointerOther = (e) => {
      if (e.pointerType === 'mouse') return;
      log({ type: e.type, pointerType: e.pointerType, target: describe(e.target), x: Math.round(e.clientX), y: Math.round(e.clientY), buttons: e.buttons });
    };
    const onTouchStart = (e) => {
      const ctx = ctxOf();
      if (!ctx) return;
      const t = e.touches?.[0];
      let claimed = false;
      if (e.touches.length === 1 && t && !polyVertexLongPressRef.current && polyEdgeTouchStartMayArm(lastPointerDownAt, performance.now())) {
        claimed = ctx.arm(t.clientX, t.clientY, e.target, t.touchType === 'stylus' ? 'pen' : 'touch', null);
      }
      log({ type: e.type, target: describe(e.target), x: Math.round(t?.clientX ?? -1), y: Math.round(t?.clientY ?? -1), touches: e.touches.length, claimed });
    };
    const onTouchOther = (e) => {
      const t = e.changedTouches?.[0];
      log({ type: e.type, target: describe(e.target), x: Math.round(t?.clientX ?? -1), y: Math.round(t?.clientY ?? -1), touches: e.touches.length });
    };
    window.__polyEdgeDebugLog = log;
    const opts = { capture: true, passive: true };
    window.addEventListener('pointerdown', onPointerDown, opts);
    ['pointermove', 'pointerup', 'pointercancel'].forEach((t) => window.addEventListener(t, onPointerOther, opts));
    window.addEventListener('touchstart', onTouchStart, opts);
    ['touchend', 'touchcancel'].forEach((t) => window.addEventListener(t, onTouchOther, opts));
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, opts);
      ['pointermove', 'pointerup', 'pointercancel'].forEach((t) => window.removeEventListener(t, onPointerOther, opts));
      window.removeEventListener('touchstart', onTouchStart, opts);
      ['touchend', 'touchcancel'].forEach((t) => window.removeEventListener(t, onTouchOther, opts));
      // Left on window, it held the whole closed viewer until the next open.
      if (window.__polyEdgeDebugLog === log) delete window.__polyEdgeDebugLog;
    };
  }, []);
  const removeFocusablePolyVertex = useCallback((annotationIndex, vertexIndex) => {
    if (typeof onSaveAnnotations !== 'function') return false;
    if (document.body.getAttribute('data-readonly') === 'true') return false;
    const obj = annotations?.objects?.[annotationIndex];
    if (!obj || isUserLocked(obj)) return false;
    const next = removePolyVertex(obj, vertexIndex);
    if (!next) return false;
    const updated = clonePage(annotations);
    updated.objects[annotationIndex] = next;
    onSaveAnnotations(updated, { source: 'object:modified', action: 'vertex-remove', checkpointPolicy: 'normal' });
    setFocusedPolyVertex(null);
    return true;
  }, [annotations, onSaveAnnotations]);
  // Edge insertion (OpenTakeoff / Drawboard): double-click or right-click >
  // Add point here on a side of the selected poly. One save = one undo step.
  const insertPolyVertexOnEdge = useCallback((annotationIndex, segmentIndex, t) => {
    if (typeof onSaveAnnotations !== 'function') return false;
    if (document.body.getAttribute('data-readonly') === 'true') return false;
    const obj = annotations?.objects?.[annotationIndex];
    if (!obj || isUserLocked(obj)) return false;
    const next = insertPolyVertex(obj, segmentIndex, t);
    if (!next) return false;
    const updated = clonePage(annotations);
    updated.objects[annotationIndex] = next;
    onSaveAnnotations(updated, { source: 'object:modified', action: 'vertex-insert', checkpointPolicy: 'normal' });
    const step = polySplineStep(obj);
    setFocusedPolyVertex({ annotationIndex, vertexIndex: step ? (Math.floor(segmentIndex / step) + 1) * step : segmentIndex + 1 });
    return true;
  }, [annotations, onSaveAnnotations]);
  const selectedPolyIndex = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;
  // Curve handles (owner 2026-11-09, as in Takeoff): with one curved
  // polyline picked, holding Shift shows each span's two handles to bend it.
  const curveHandlesShiftHeld = useShiftHeld(
    selectedPolyIndex != null && polySplineStep(annotations?.objects?.[selectedPolyIndex]) > 0,
  );
  // The toolbar's Curve switch on a picked polyline (Nightly). Every page
  // hears it; only the page holding the one picked polyline acts.
  useEffect(() => {
    if (selectedPolyIndex == null) return undefined;
    const onSet = (event) => {
      if (typeof onSaveAnnotations !== 'function') return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      const obj = annotations?.objects?.[selectedPolyIndex];
      if (!obj || isUserLocked(obj)) return;
      const next = setPolylineCurve(obj, !!event?.detail?.curved);
      if (!next) return;
      const updated = clonePage(annotations);
      updated.objects[selectedPolyIndex] = next;
      onSaveAnnotations(updated, { source: 'object:modified', action: 'polyline-curve', checkpointPolicy: 'normal' });
      setFocusedPolyVertex(null);
    };
    window.addEventListener(POLYLINE_CURVE_SET_EVENT, onSet);
    return () => window.removeEventListener(POLYLINE_CURVE_SET_EVENT, onSet);
  }, [annotations, onSaveAnnotations, selectedPolyIndex]);
  useEffect(() => {
    if (focusedPolyVertex && focusedPolyVertex.annotationIndex !== selectedPolyIndex) setFocusedPolyVertex(null);
    if (polyVertexMenu && polyVertexMenu.annotationIndex !== selectedPolyIndex) setPolyVertexMenu(null);
  }, [selectedPolyIndex, focusedPolyVertex, polyVertexMenu]);
  useEffect(() => {
    if (!focusedPolyVertex) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (isTypingTarget(document.activeElement)) return;
      // Capture phase on window runs before the whole-mark Delete handler.
      e.preventDefault();
      e.stopImmediatePropagation();
      // At the minimum the press only drops the corner focus, so pressing
      // again deletes the whole mark (OpenTakeoff does the same).
      if (!removeFocusablePolyVertex(focusedPolyVertex.annotationIndex, focusedPolyVertex.vertexIndex)) {
        setFocusedPolyVertex(null);
      }
    };
    // Any press that is not on a corner grabber drops the corner focus, so a
    // later Delete removes the whole mark as before.
    const handlePointerDown = (e) => {
      if (e.target?.closest?.('[data-poly-vertex-index], [data-poly-vertex-menu]')) return;
      setFocusedPolyVertex(null);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [focusedPolyVertex, removeFocusablePolyVertex]);
  useEffect(() => {
    if (!polyVertexMenu) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && e.target?.closest?.('[data-poly-vertex-menu]')) return;
      setPolyVertexMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [polyVertexMenu]);

  // w52: how many of the selected callouts sit on THIS page (the callout
  // selection set is shared by every page's layer).
  const countPageSelectedCallouts = useCallback(() => {
    const ids = effectiveSelectedCalloutIds instanceof Set
      ? effectiveSelectedCalloutIds
      : new Set(Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : []);
    if (ids.size === 0) return 0;
    const wanted = new Set(Array.from(ids).map(String));
    const objects = annotationsRef.current?.objects;
    if (!Array.isArray(objects)) return 0;
    let count = 0;
    for (const object of objects) {
      if (object?.data?.type === 'callout' && wanted.has(String(object?.data?.id))) count += 1;
    }
    return count;
  }, [effectiveSelectedCalloutIds]);

  const deleteKeyHandlerRef = useRef(null);
  useEffect(() => {
    // UX: KBD-01 — Delete/Backspace removes selected annotation OR callout.
    // Early-return when neither selection has entries. Matches combined-tools
    // focus-guard pattern (Index.tsx:31-49) and Phase 9 per-action undo via
    // existing deleteSelected() / Plan 14-03 setCallouts pipeline.
    // See 14-UI-SPEC.md Interaction Contract 2.
    if (selectedIds.size === 0 && calloutSelectionSize === 0) return undefined;

    deleteKeyHandlerRef.current = (e) => {
      // UX: only Delete/Backspace — anything else is a no-op so other
      // shortcuts (copy/paste/cmd+z) flow through normally.
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      // An open modal (shortcut sheet, dialog card) owns the key.
      if ([...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((d) => d.contains(document.activeElement) || d.contains(e.target))) return;

      // UX: focus guard — if the user is typing in a text input, textarea,
      // contentEditable element, or a Fabric.js hidden textarea (edit
      // mode), the Delete/Backspace belongs to that input, not to
      // annotation delete. Mirrors the existing pattern here and
      // combined-tools Index.tsx.
      const el = document.activeElement;
      if (el) {
        if (el.tagName === 'INPUT') return;
        if (el.tagName === 'TEXTAREA') return;
        if (el.isContentEditable === true) return;
        if (el.contentEditable === 'true') return;
        // UX: Fabric.js IText/Textbox edit mode wires a hidden textarea
        // into the document for IME compatibility. It's outside the
        // usual INPUT/TEXTAREA chain but still consumes Delete/Backspace
        // for text edits — skip annotation delete while it's focused.
        if (typeof el.closest === 'function' && el.closest('.fabric-hidden-textarea')) return;
      }

      e.preventDefault();

      // UX 2026-04-21: marquee multi-select can populate BOTH selections at
      // once (shape + callout). Delete both when both are populated so the
      // user's single Delete press clears the entire selection they just
      // boxed. When both sides are present we route through a single
      // batch-checkpoint opener so one Cmd+Z brings everything back in
      // one step (previously the two downstream saves produced two
      // separate undo entries).
      const hasShapes = selectedIds.size > 0;
      const hasCallouts = calloutSelectionSize > 0;
      const idsArray = hasCallouts
        ? effectiveSelectedCalloutIds instanceof Set
          ? Array.from(effectiveSelectedCalloutIds)
          : Array.isArray(effectiveSelectedCalloutIds)
            ? effectiveSelectedCalloutIds.slice()
            : []
        : [];

      // The picked callouts are shared by every page's layer, the shapes are
      // not. A page that holds none of them leaves the press to the page that
      // does: page 2 used to delete page 1's callout first, and the shapes
      // picked with it stayed. It steps in only when no page took the press
      // (the callout's page is scrolled away and not drawn).
      if (!hasShapes && countPageSelectedCallouts() === 0) {
        setTimeout(() => {
          if (answeredDeletePresses.has(e)) return;
          answeredDeletePresses.add(e);
          effectiveDeleteCalloutsCallback(idsArray);
        }, 0);
        return;
      }
      answeredDeletePresses.add(e);

      if (hasShapes && hasCallouts && typeof onBeginBatchDelete === 'function') {
        onBeginBatchDelete(2, idsArray);
      }

      if (hasShapes) {
        deleteSelected();
      }

      if (hasCallouts) {
        effectiveDeleteCalloutsCallback(idsArray);
      }
    };
    return () => { deleteKeyHandlerRef.current = null; };
  }, [
    selectedIds,
    effectiveSelectedCalloutIds,
    calloutSelectionSize,
    countPageSelectedCallouts,
    deleteSelected,
    effectiveDeleteCalloutsCallback,
    onBeginBatchDelete,
  ]);
  // One listener for as long as anything is picked: a listener swapped while
  // the press is still going round the pages would miss it.
  const listensForDelete = selectedIds.size > 0 || calloutSelectionSize > 0;
  useEffect(() => {
    if (!listensForDelete) return undefined;
    const onKeyDown = (e) => deleteKeyHandlerRef.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listensForDelete]);

  // UX: KBD-02 — single-shape annotation hotkeys: Cmd+C (copy), Cmd+X (cut),
  // and the Illustrator/Figma/Photoshop z-order block:
  //   Cmd+]          → Bring Forward
  //   Cmd+Shift+]    → Bring to Front
  //   Cmd+[          → Send Backward
  //   Cmd+Shift+[    → Send to Back
  // Mirrors the Delete/Backspace useEffect above: each SVGAnnotationLayer
  // instance attaches its own window-level keydown listener, and the
  // early-return guarantees only the page with a single-shape selection
  // does any work. Skips when:
  //   - No shape is selected, OR more than one is (the right-click menu
  //     is single-shape too — multi-select ops are out of scope).
  //   - Fabric edit mode is live (editingAnnotationIndex != null) —
  //     keyboard shortcuts belong to the text editor in that case.
  //   - Any text input / contentEditable / Fabric hidden textarea is
  //     focused (same focus-guard as Delete/Backspace).
  // Callouts have their own Cut/Copy/Paste + (future) z-order wired by the
  // parallel callout session; this handler only reads selectedIds, so
  // callout hotkeys are untouched. Uses e.code for the brackets so the
  // shortcuts are layout-independent (Shift+] → "}" via e.key, but
  // e.code stays "BracketRight").
  useEffect(() => {
    if (selectedIds.size !== 1) return;
    // UX 2026-04-19: bbox edit mode (counter / line / polygon / polyline
    // double-click) is still SVG-owned, so copy / cut / z-order hotkeys
    // should keep working. Only true Fabric-owned edit mode (text /
    // callout) needs to yield keyboard focus to the inline editor.
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') return;

    const handleKeyDown = (e) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (!isMeta || e.altKey) return;
      const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      const code = e.code;
      const isCopy = !e.shiftKey && k === 'c';
      const isCut = !e.shiftKey && k === 'x';
      const isBracketRight = code === 'BracketRight';
      const isBracketLeft = code === 'BracketLeft';
      if (!isCopy && !isCut && !isBracketRight && !isBracketLeft) return;

      // UX: focus guard — same shape as the Delete/Backspace handler above.
      const el = document.activeElement;
      if (el) {
        if (el.tagName === 'INPUT') return;
        if (el.tagName === 'TEXTAREA') return;
        if (el.isContentEditable === true) return;
        if (el.contentEditable === 'true') return;
        if (typeof el.closest === 'function' && el.closest('.fabric-hidden-textarea')) return;
      }

      const annotationIndex = Array.from(selectedIds)[0];
      if (typeof annotationIndex !== 'number') return;

      // w53: with a callout or a Survey Marker selected too, Copy / Cut take
      // the whole selection (the family clipboard handler below).
      if ((isCopy || isCut) && typeof onCopyFamily === 'function'
        && (countPageSelectedCallouts() > 0 || selectedSurveyMarkerIdsRef.current.size > 0)) return;

      // w52: one shape + a callout on this page is a MULTI-selection — the
      // whole-selection z-order handler below moves both together.
      if ((isBracketRight || isBracketLeft) && countPageSelectedCallouts() > 0) return;
      // w53: …and so is one shape + a Survey Marker.
      if ((isBracketRight || isBracketLeft) && selectedSurveyMarkerIdsRef.current.size > 0) return;

      // KAL-75 (G4): locked/read-only documents — Copy stays live (read
      // affordance), but Cut and z-order are mutations and must be inert.
      if (!isCopy && document.body.getAttribute('data-readonly') === 'true') return;

      if (isCopy && typeof onCopyAnnotation === 'function') {
        e.preventDefault();
        onCopyAnnotation(pageNumber, annotationIndex);
      } else if (isCut && typeof onCutAnnotation === 'function') {
        e.preventDefault();
        onCutAnnotation(pageNumber, annotationIndex);
      } else if (isBracketRight && typeof onReorderAnnotation === 'function') {
        // UX: direction strings ('front' / 'forward') route through the
        // handler's Figma-style overlap resolver so each press lands the
        // shape above the next spatially-overlapping neighbor, not just
        // the next slot in the array. Keeps the effect's dep array free
        // of `annotations`, which would make it re-run on every update.
        e.preventDefault();
        onReorderAnnotation(pageNumber, annotationIndex, e.shiftKey ? 'front' : 'forward');
      } else if (isBracketLeft && typeof onReorderAnnotation === 'function') {
        e.preventDefault();
        onReorderAnnotation(pageNumber, annotationIndex, e.shiftKey ? 'back' : 'backward');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, editingAnnotationIndex, pageNumber, onCopyAnnotation, onCutAnnotation, onReorderAnnotation, countPageSelectedCallouts]);

  // UX: w52 (2026-09-28) — the same four z-order hotkeys for ONE selected
  // callout (Cmd+] / Cmd+Shift+] / Cmd+[ / Cmd+Shift+[), routed through the
  // same onReorderAnnotation as shapes via the callout's slot in this page's
  // stacking order. Copy/Cut for callouts keep their own existing handlers.
  // Only the page that holds the callout acts (the selection set is shared by
  // every page's layer). Inert while the callout's text is being edited.
  useEffect(() => {
    if (selectedIds.size !== 0 || calloutSelectionSize !== 1) return;
    if (selectedSurveyMarkerIds.size > 0) return; // w53: family handler (see the ref check below)
    if (editingCalloutId) return;
    if (typeof onReorderAnnotation !== 'function') return;
    const [calloutId] = effectiveSelectedCalloutIds instanceof Set
      ? Array.from(effectiveSelectedCalloutIds)
      : effectiveSelectedCalloutIds;
    if (calloutId == null) return;
    const handleKeyDown = (e) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (!isMeta || e.altKey) return;
      const isBracketRight = e.code === 'BracketRight';
      const isBracketLeft = e.code === 'BracketLeft';
      // w53: a Survey Marker added to the selection since this listener was
      // armed makes it a family selection (the family handlers restack and
      // copy the whole selection).
      if (selectedSurveyMarkerIdsRef.current.size > 0) return;
      // w52: Cmd+C / Cmd+X for ONE selected callout — the same handlers the
      // callout right-click Copy / Cut use (before, callouts had no copy/cut
      // shortcut at all). Cut stays own-marks-only inside onCutCallout.
      const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      const isCopy = !e.shiftKey && key === 'c';
      const isCut = !e.shiftKey && key === 'x';
      if (!isBracketRight && !isBracketLeft && !isCopy && !isCut) return;
      const el = document.activeElement;
      if (el) {
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return;
        if (el.isContentEditable === true || el.contentEditable === 'true') return;
      }
      if (!isCopy && document.body.getAttribute('data-readonly') === 'true') return;
      const objects = annotationsRef.current?.objects;
      if (!Array.isArray(objects)) return;
      const index = objects.findIndex(
        (o) => o?.data?.type === 'callout' && String(o?.data?.id) === String(calloutId)
      );
      if (index < 0) return;
      if (isCopy || isCut) {
        const handler = isCopy ? onCopyCallout : onCutCallout;
        if (typeof handler !== 'function') return;
        e.preventDefault();
        handler(calloutId);
        return;
      }
      e.preventDefault();
      const direction = isBracketRight
        ? (e.shiftKey ? 'front' : 'forward')
        : (e.shiftKey ? 'back' : 'backward');
      onReorderAnnotation(pageNumber, index, direction);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, calloutSelectionSize, effectiveSelectedCalloutIds, editingCalloutId, pageNumber, onReorderAnnotation, onCopyCallout, onCutCallout]);

  // UX: w52 (2026-09-28) — z-order hotkeys for a MULTI-selection (two or
  // more marks on this page: shapes, callouts, or a mix). Cmd+] / Cmd+[ step
  // the whole selection up / down one slot past its unselected neighbours;
  // Cmd+Shift+] / Cmd+Shift+[ send it all the way to the front / back. The
  // selected marks keep their order among themselves (Figma / Illustrator
  // behaviour, and the same permutation as the right-click group menu —
  // reorderSelectionInStack). One save, one undo step. Shapes stay selected
  // at their new slots; callouts are selected by id and follow on their own.
  // Single-mark selections keep the handlers above (overlap-aware stepping).
  useEffect(() => {
    if ((selectedIds?.size || 0) + calloutSelectionSize < 2) return undefined;
    // w53: a selection holding Survey Markers restacks through the family
    // handler below (markers have their own place in the stack).
    if (selectedSurveyMarkerIds.size > 0) return undefined;
    if (typeof onSaveAnnotations !== 'function') return undefined;
    if (editingCalloutId) return undefined;
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') return undefined;
    const handleKeyDown = (e) => {
      const direction = zOrderDirectionForKey(e);
      if (!direction) return;
      if (isTypingTarget(document.activeElement)) return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      const page = annotationsRef.current;
      const objects = page?.objects;
      if (!Array.isArray(objects)) return;
      const calloutIds = new Set(
        (effectiveSelectedCalloutIds instanceof Set
          ? Array.from(effectiveSelectedCalloutIds)
          : (Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : [])
        ).map(String),
      );
      const picked = [];
      objects.forEach((object, index) => {
        if (object?.data?.type === 'callout') {
          if (calloutIds.has(String(object?.data?.id))) picked.push(index);
        } else if (selectedIds.has(index)) {
          picked.push(index);
        }
      });
      // One mark on this page (the rest of the selection lives elsewhere):
      // the single-mark handlers above own it.
      if (picked.length < 2) return;
      e.preventDefault();
      // w53: the family planner is the same permutation and also keeps the
      // page's Survey Markers in their places (one save, one undo step).
      if (typeof onReorderFamily === 'function') {
        onReorderFamily(pageNumber, {
          indices: Array.from(selectedIds || []),
          calloutIds: Array.from(calloutIds),
          direction,
        });
        return;
      }
      const result = reorderSelectionInStack(objects, picked, direction);
      if (!result.changed) return;
      onSaveAnnotations(deepClone({ ...page, objects: result.objects }), {
        source: 'object:modified',
        action: 'reorder-group',
        checkpointPolicy: 'normal',
      });
      selectAnnotations(
        result.selectedIndices.filter((index) => result.objects[index]?.data?.type !== 'callout'),
      );
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, calloutSelectionSize, effectiveSelectedCalloutIds, editingCalloutId, editingAnnotationIndex, editingAnnotationEditType, onSaveAnnotations, selectAnnotations, onReorderFamily, pageNumber, selectedSurveyMarkerIds]);

  // UX: w53 (2026-09-28) — the four z-order hotkeys for any selection that
  // holds Survey Markers (one marker alone, or markers with marks and
  // callouts): Cmd+] / Cmd+[ step it, Shift sends it all the way. The
  // markers take their place in the page's one stack (surveyMarkerFamily.js)
  // — one save, one undo step, same permutation as the right-click menu.
  useEffect(() => {
    if (selectedSurveyMarkerIds.size === 0) return undefined;
    if (typeof onReorderFamily !== 'function') return undefined;
    if (editingCalloutId) return undefined;
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') return undefined;
    const handleKeyDown = (e) => {
      const direction = zOrderDirectionForKey(e);
      if (!direction) return;
      if (isTypingTarget(document.activeElement)) return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      const calloutIds = (effectiveSelectedCalloutIds instanceof Set
        ? Array.from(effectiveSelectedCalloutIds)
        : (Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : []));
      e.preventDefault();
      onReorderFamily(pageNumber, {
        indices: Array.from(selectedIds || []),
        calloutIds,
        markerIds: Array.from(selectedSurveyMarkerIds),
        direction,
      });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedSurveyMarkerIds, selectedIds, effectiveSelectedCalloutIds, editingCalloutId, editingAnnotationIndex, editingAnnotationEditType, onReorderFamily, pageNumber]);

  // UX: w53 (2026-09-28) — one clipboard for any selection. Cmd+C / Cmd+X
  // copy / cut the WHOLE selection when it is more than one mark or holds a
  // Survey Marker (one shape or one callout alone keep their own handlers
  // above — same result); Cmd+D duplicates any selection (a copy 16 page
  // units down-right, selected, one Undo step; the clipboard untouched).
  // Cut stays own-marks-only (the locked Cut rule). Cmd+V pastes whatever
  // the clipboard holds (PDFViewer's global handler).
  useEffect(() => {
    if (familySelectionSize === 0) return undefined;
    if (typeof onCopyFamily !== 'function' && typeof onDuplicateFamily !== 'function') return undefined;
    if (editingCalloutId) return undefined;
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') return undefined;
    const handleKeyDown = (e) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (!isMeta || e.altKey || e.shiftKey) return;
      const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      if (key !== 'c' && key !== 'x' && key !== 'd') return;
      if (isTypingTarget(document.activeElement)) return;
      const calloutIds = (effectiveSelectedCalloutIds instanceof Set
        ? Array.from(effectiveSelectedCalloutIds)
        : (Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : []));
      const pageCalloutIds = calloutIds.filter((id) => (annotationsRef.current?.objects || [])
        .some((o) => o?.data?.type === 'callout' && String(o?.data?.id) === String(id)));
      const selection = {
        indices: Array.from(selectedIds || []),
        calloutIds: pageCalloutIds,
        markerIds: Array.from(selectedSurveyMarkerIds),
      };
      const onThisPage = selection.indices.length + selection.calloutIds.length + selection.markerIds.length;
      if (onThisPage === 0) return;
      if (key === 'd') {
        if (typeof onDuplicateFamily !== 'function') return;
        e.preventDefault(); // (the browser's own Cmd+D is "bookmark")
        if (document.body.getAttribute('data-readonly') === 'true') return;
        onDuplicateFamily(pageNumber, selection);
        return;
      }
      // One shape or one callout alone: their own Copy / Cut handlers.
      if (selection.markerIds.length === 0 && onThisPage < 2) return;
      if (typeof onCopyFamily !== 'function') return;
      if (key === 'x' && document.body.getAttribute('data-readonly') === 'true') return;
      e.preventDefault();
      onCopyFamily(pageNumber, selection, key === 'x' ? 'cut' : 'copy');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [familySelectionSize, onCopyFamily, onDuplicateFamily, editingCalloutId, editingAnnotationIndex, editingAnnotationEditType, effectiveSelectedCalloutIds, selectedIds, selectedSurveyMarkerIds, pageNumber]);

  // UX: 2026-04-21 — Group / Ungroup feature is HIDDEN app-wide. The
  // Cmd+G and Cmd+Shift+G shortcuts are short-circuited below. Wiring
  // and handlers are preserved so the matrix-per-shape rewrite can turn
  // them back on without re-plumbing. Do NOT re-enable without an explicit
  // user waiver — see handoff 2026-04-21.
  useEffect(() => {
    return;
    // eslint-disable-next-line no-unreachable
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') return;
    const totalSelected = (selectedIds?.size || 0) + calloutSelectionSize;
    if (totalSelected === 0) return;

    const handleKeyDown = (e) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (!isMeta || e.altKey) return;
      const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      if (k !== 'g') return;

      // UX: focus guard — same shape as the other hotkey handlers above.
      const el = document.activeElement;
      if (el) {
        if (el.tagName === 'INPUT') return;
        if (el.tagName === 'TEXTAREA') return;
        if (el.isContentEditable === true) return;
        if (el.contentEditable === 'true') return;
        if (typeof el.closest === 'function' && el.closest('.fabric-hidden-textarea')) return;
      }

      const annoIndices = Array.from(selectedIds || []);
      const calIds = effectiveSelectedCalloutIds instanceof Set
        ? Array.from(effectiveSelectedCalloutIds)
        : Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds.slice() : [];

      if (e.shiftKey) {
        // Cmd+Shift+G — Ungroup. Allowed for any selection size; the App
        // handler no-ops if no selected member actually has a groupId.
        if (typeof onUngroupSelected !== 'function') return;
        e.preventDefault();
        onUngroupSelected(pageNumber, annoIndices, calIds);
        return;
      }

      // Cmd+G — Group. Requires at least 2 items total (single-item group
      // is a UX no-op). App handler also re-checks defensively.
      if (annoIndices.length + calIds.length < 2) return;
      if (typeof onGroupSelected !== 'function') return;
      e.preventDefault();
      onGroupSelected(pageNumber, annoIndices, calIds);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedIds,
    effectiveSelectedCalloutIds,
    calloutSelectionSize,
    editingAnnotationIndex,
    editingAnnotationEditType,
    pageNumber,
    onGroupSelected,
    onUngroupSelected,
  ]);

  // UX 2026-04-19: bbox edit mode auto-exit. When the user deselects (empty
  // click, clicks another shape, presses Delete, etc.), the edit session
  // should end too — otherwise editType stays 'bbox' forever and subsequent
  // double-clicks on other shapes are ignored by the edit cooldown. Fires
  // onRequestExitEdit when (a) this page is the one editing, (b) edit type
  // is 'bbox', and (c) the edited index is no longer in selectedIds. Escape
  // key also routes through here for a consistent dismiss path.
  useEffect(() => {
    if (editingAnnotationIndex == null) return;
    if (editingAnnotationEditType !== 'bbox') return;
    if (selectedIds.has(editingAnnotationIndex)) return;
    if (typeof onRequestExitEdit === 'function') onRequestExitEdit();
  }, [editingAnnotationIndex, editingAnnotationEditType, selectedIds, onRequestExitEdit]);

  useEffect(() => {
    if (editingAnnotationIndex == null) return;
    if (editingAnnotationEditType !== 'bbox') return;
    const onKey = (e) => {
      if (e.key === 'Escape' && typeof onRequestExitEdit === 'function') {
        onRequestExitEdit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingAnnotationIndex, editingAnnotationEditType, onRequestExitEdit]);

  // ---------------------------------------------------------------------------
  // Phase 14 CREATE-01 (callout half) — window-level pointermove/up while
  // in-flight
  // ---------------------------------------------------------------------------
  // UX: Once a creation drag has started (pointerdown on empty SVG space
  // with activeTool === 'callout'), track the pointer via window-level
  // listeners so the drag survives leaving the SVG bounds. On pointerup,
  // either commit via onCreateCallout (if the drag has enough distance) or
  // cancel silently (short click). Listeners are attached only while
  // calloutCreation is non-null to avoid noise when the user isn't creating.
  useEffect(() => {
    if (!calloutCreation) return;
    const onMove = (e) => {
      if (!svgRef.current) return;
      const raw = screenToSVG(svgRef.current, e.clientX, e.clientY);
      setCalloutCreation((prev) => {
        if (!prev) return null;
        // Drawboard audit C4: no callout until the press passes the shape
        // drag threshold (screen px); below it the press stays a click.
        if (!prev.dragging && prev.startClient
          && !hasPassedShapeDragThreshold(prev.startClient, { x: e.clientX, y: e.clientY }, prev.pointerType)) return prev;
        // UX: 2026-05-18 — during creation the textbox can never be placed
        // over the arrow. The textbox (120x32, positioned by its top-left)
        // has a forbidden zone around the arrow tip; if the cursor enters it
        // the textbox is pushed back out to the nearest edge, so it can
        // approach the arrow and slide along that boundary but never cover it.
        const tbW = 120, tbH = 32, clearance = 10;
        const ax = prev.arrowTip.x, ay = prev.arrowTip.y;
        const fx0 = ax - tbW - clearance, fx1 = ax + clearance;
        const fy0 = ay - tbH - clearance, fy1 = ay + clearance;
        let { x, y } = raw;
        if (x > fx0 && x < fx1 && y > fy0 && y < fy1) {
          const dLeft = x - fx0, dRight = fx1 - x, dUp = y - fy0, dDown = fy1 - y;
          const least = Math.min(dLeft, dRight, dUp, dDown);
          if (least === dLeft) x = fx0;
          else if (least === dRight) x = fx1;
          else if (least === dUp) y = fy0;
          else y = fy1;
        }
        // Drawboard (PDF Pro trial, t2-tools-deep.md bug 8): the new box
        // stays on the page; past the edge only a sliver of it showed.
        if (width > tbW && height > tbH) {
          x = Math.max(0, Math.min(width - tbW, x));
          y = Math.max(0, Math.min(height - tbH, y));
        }
        return { ...prev, dragging: true, currentPointer: { x, y } };
      });
    };
    const onUp = () => {
      const state = calloutCreationRef.current;
      setCalloutCreation(null);
      if (!state) return;
      const W = width || 1;
      const H = height || 1;
      // UX: min-drag threshold — the screen-px shape threshold above (the
      // callout never moves off its tip below it) plus 4px in page space.
      const dx = state.currentPointer.x - state.arrowTip.x;
      const dy = state.currentPointer.y - state.arrowTip.y;
      if (dx * dx + dy * dy < 16) {
        // Drawboard rule 2: a click picks the mark under it (or drops the pick).
        applyPressFallbackRef.current?.(state.pressFallback);
        return;
      }

      const arrowTipNorm = { x: state.arrowTip.x / W, y: state.arrowTip.y / H };
      const textBoxNorm = { x: state.currentPointer.x / W, y: state.currentPointer.y / H };
      const newCallout = createCallout(
        pageNumber,
        arrowTipNorm,
        arrowTipNorm,
        textBoxNorm,
        120 / W, // default textbox width ~120px normalized
        32 / H   // default textbox height ~32px normalized
      );
      newCallout.knee = newCalloutKnee(newCallout, W, H);
      // Decision 11 companion — stamp the active survey/region scope at
      // creation, mirroring the pen-stroke stamping in FabricDrawingCanvas's
      // path:created handler (same sources of truth: selectedModuleId for
      // survey scope; shouldStampActiveRegionId for region scope). Without
      // these stamps a callout is always canvas-scoped and ignores the
      // survey/region mode filters that pen strokes obey.
      if (selectedModuleId) {
        newCallout.moduleId = selectedModuleId;
      }
      if (shouldStampActiveRegionId({
        regionId: activeRegionId,
        spaceId: selectedSpaceId,
        pageNumber,
        spaces,
        isRegionOverlayEnabled,
      })) {
        newCallout.regionId = activeRegionId;
      }
      if (onCreateCallout) onCreateCallout(newCallout);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [calloutCreation, width, height, pageNumber, onCreateCallout, svgRef,
    // Decision 11 companion — scope-stamping inputs. The listeners re-register
    // when these change so the commit closure stamps from current values.
    selectedModuleId, selectedSpaceId, activeRegionId, spaces, isRegionOverlayEnabled]);

  // UX: Phase 14 CREATE-01 — clear preview state on tool switch mid-drag.
  // Without this, switching from callout tool to select mid-drag would
  // leave a stray dashed preview mounted until the next pointerup.
  useEffect(() => {
    const clearSmartInkPreview = () => {
      const hadPreview = Boolean(smartInkRef.current.fit);
      resetSmartInk();
      if (hadPreview) {
        setShapeCreation((prev) => (prev ? { ...prev, tick: (prev.tick || 0) + 1 } : prev));
      }
    };
    clearSmartInkPreview();
    window.addEventListener('blur', clearSmartInkPreview);
    if (activeTool !== 'callout') {
      setCalloutCreation(null);
    }
    if (!SHAPE_CREATION_TOOLS.includes(activeTool) && !FREEHAND_CREATION_TOOLS.includes(activeTool)) {
      freehandPointsRef.current = [];
      endLiveStroke(false);
      setShapeCreation(null);
    } else if (shapeCreationRef.current
      && !FREEHAND_CREATION_TOOLS.includes(shapeCreationRef.current.tool)
      && shapeCreationRef.current.tool !== activeTool) {
      // Line -> Arrow (or any shape -> another shape) mid-draft: a click-placed
      // line waits with the button up, so the switch must drop it rather than
      // let the next click finish it as the old tool.
      shapeCreationRef.current = null;
      setShapeCreation(null);
    }
    return () => window.removeEventListener('blur', clearSmartInkPreview);
  }, [activeTool, endLiveStroke, resetSmartInk]);
  // UX: changing the tool finishes a polygon / polyline that has enough points,
  // as Enter does: one slip onto another tool used to lose every corner, and
  // Undo did not bring them back (KAL-1053, as Walkthru). One with too few is
  // dropped, for it has no meaning under another tool. The measure tools share
  // these two tools, so the kind of measure counts as the tool: a Perimeter's
  // points once became the corners of the next Angle. The ref still holds the
  // last render's finish, so the tool, the measure and the colours that drew
  // the shape are the ones that save it.
  const finishPolyDraftRef = useRef(null);
  useEffect(() => {
    if (polyDraftRef.current) finishPolyDraftRef.current?.('finish', { select: false });
    polyDraftRef.current = null;
    setPolyDraft(null);
    setDrawSnapEndpoint(null);
  }, [activeTool, measureMode]);

  // UX 2026-10-02 (owner Test 15): the mark just drawn and auto-selected (see
  // dispatchCommit) and the tool that drew it. Published with the selection
  // as `justDrawn`, so the colour picker restyles THIS mark while its tool is
  // still armed; a pick left behind under a drawing tool still never takes the
  // tool's changes. Forgotten the moment the tool changes.
  const justDrawnRef = useRef(null);
  useEffect(() => {
    if (justDrawnRef.current && justDrawnRef.current.tool !== activeTool) justDrawnRef.current = null;
  }, [activeTool]);

  // ---------------------------------------------------------------------------
  // Unified renderer phase 2 — SVG-native creation commit + gesture effects.
  // ---------------------------------------------------------------------------
  // KAL-1061 (squareSnap.js): a drawn Rectangle, Ellipse or Survey Marker
  // whose sides come close settles on a square or circle, and lets go as the
  // pull goes on. The preview and the commit both ask here.
  const settleDrawnSquare = (tool, start, point, e) => {
    if (!start || !point || !['rect', 'ellipse', 'survey-marker'].includes(tool) || e.shiftKey || isAnnotationSnapFree(e)) {
      return { point, square: false };
    }
    return snapDrawToSquare(start, point, {
      pageWidth: width, pageHeight: height, unitsPerPx: inverseScale, coarse: isCoarseSnapPointer(e),
    });
  };
  const settleDrawnSquareRef = useRef(settleDrawnSquare);
  settleDrawnSquareRef.current = settleDrawnSquare;

  // Commit the in-flight creation gesture. `finalClientPoint` (client coords)
  // refines drag-out shapes with the release position; freehand reads its
  // accumulated page-space samples from the ref. Emits JSON byte-identical to
  // the retired FabricDrawingCanvas path via annotationCreationCommit.js and
  // dispatches through the same onSaveAnnotations({source:'path:created'})
  // pipeline, so sync/undo/export see no difference.
  const commitShapeCreation = useCallback((finalClientPoint = null) => {
    const state = shapeCreationRef.current;
    if (!state) return;
    // Null the ref SYNCHRONOUSLY — the effect that mirrors state into this
    // ref (and the one that detaches the window listeners) are passive
    // effects, so a queued pointer event can dispatch before they flush and
    // re-enter this commit past the guard above, double-committing the
    // gesture with a drifted end point / duplicate survey marker.
    shapeCreationRef.current = null;
    const tool = state.tool;
    const action = tool === 'pen' ? 'pen-stroke'
      : tool === 'highlighter' ? 'highlight-stroke'
        : `${tool}-draw`;
    markAnnotationPointerRelease(state.gestureId, { action });
    setShapeCreation(null);

    const stampRegionId = shouldStampActiveRegionId({
      regionId: activeRegionId,
      spaceId: selectedSpaceId,
      pageNumber,
      spaces,
      isRegionOverlayEnabled,
    });
    // w32: a freehand stroke already has its id (other screens drew its ink
    // under that id while it was drawn, and drop it when this mark arrives).
    const id = state.liveId || ((typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `anno-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const dispatchCommit = (rawJson, committedTool = tool) => {
      const json = stampAnnotationCreationIdentity(rawJson, { authorId: viewerId });
      updateAnnotationGesture(state.gestureId, { annotationId: id });
      const current = annotationsRef.current;
      // UX 2026-09-16 (Drawboard PDF contract): the mark you just drew comes up
      // already selected, handles showing, while the tool STAYS armed — so the
      // next drag on empty page draws another one and a drag that starts on a
      // handle resizes this one. The new mark is appended, so it takes the last
      // index. Free-form ink is excluded on purpose (see autoSelectAfterCommit).
      // The selection is set in the same React batch as the save, so the layer
      // paints the committed shape and its handles in one frame.
      // Asked of the tool in hand: a shape held with the Pen is still ink, and
      // its handles would catch the next stroke (Walkthru does the same).
      if (shouldAutoSelectAfterCommit(tool)) {
        justDrawnRef.current = { id: getAnnotationRenderIdentity(json).annotationId, tool: activeTool };
        selectAnnotation((current?.objects?.length || 0));
      }
      // setShapeCreation(null) above + this save land in ONE batched React
      // render (React 18 batches native listeners too), so the preview frame
      // is replaced by the committed frame with no blank gap — the seam the
      // old preview-canvas handoff needed flushSync tricks to hide.
      onSaveAnnotations(
        { ...(current || {}), objects: [...(current?.objects || []), json] },
        { source: 'path:created', tool: committedTool },
      );
      recordAnnotationCommit({
        surface: 'SVGAnnotationLayer',
        source: 'path:created',
        action,
        pageNumber,
      });
    };

    if (FREEHAND_CREATION_TOOLS.includes(tool)) {
      const points = freehandPointsRef.current;
      freehandPointsRef.current = [];
      if (tool === 'survey-marker-freehand') {
        // A freehand Survey Marker: its box plus the stroke it was drawn with
        // (src/survey/markerShapes.js), at the survey bar's Width. Owner
        // 2026-10-22: a press that never moved (a tap) places a dot, like a
        // pen tap; it only picks instead when it landed on a mark it may pick.
        const markerWidth = getMarkerStrokeWidth();
        const tapped = state.passed === false;
        const tapPicks = state.pressFallback?.click === 'select' || state.pressFallback?.click === 'add';
        const markerBounds = tapped
          ? (tapPicks || state.pointerType === 'touch'
            ? null
            : buildDotMarkerBounds(points[0], { width: markerWidth }))
          : (buildStrokeMarkerBounds(points, { width: markerWidth })
            || buildDotMarkerBounds(points[0], { width: markerWidth }));
        if (markerBounds && typeof onSurveyMarkerCreated === 'function') {
          recordAnnotationCommit({
            surface: 'SVGAnnotationLayer',
            source: 'survey-marker:create',
            action: 'survey-marker-freehand-draw',
            pageNumber,
          });
          onSurveyMarkerCreated(markerBounds);
        } else if (!markerBounds && state.pressFallback) {
          applyPressFallbackRef.current?.(state.pressFallback);
        }
        return;
      }
      const snapped = smartInkRef.current.fit;
      resetSmartInk();
      if (snapped && isHoldToShapeEnabled() && (tool === 'pen' || tool === 'highlighter')) {
        const highlighter = tool === 'highlighter';
        const width = Number(strokeWidth) || 3;
        const common = {
          id, start: snapped.start, end: snapped.end,
          strokeColor: highlighter ? highlightColor : strokeColor,
          strokeOpacity: highlighter ? 100 : strokeOpacity,
          strokeWidth: highlighter ? Math.max(width, 8) : width,
          fillColor: 'transparent', fillOpacity: 0,
          lineBorderStyle: 'solid', cloudIntensity, selectedModuleId, stampRegionId, activeRegionId,
        };
        let shapeJson;
        if (snapped.vertices) {
          shapeJson = buildPolyShapeCommitJSON({ ...common, tool: 'polygon', points: snapped.vertices });
        } else if (snapped.kind === 'line' || snapped.kind === 'arrow') {
          shapeJson = buildLineCommitJSON({
            ...common, tool: snapped.kind, ...lineEndingCreateOptions(snapped.kind),
          });
        } else {
          shapeJson = buildBoundaryShapeCommitJSON({ ...common, tool: snapped.kind });
        }
        if (shapeJson) {
          if (highlighter) shapeJson.globalCompositeOperation = 'multiply';
          // A box turned while held keeps its turn, about its centre (as the rotate grabber saves it).
          if (snapped.angle && (snapped.kind === 'rect' || snapped.kind === 'ellipse')) shapeJson.angle = snapped.angle;
          endLiveStroke(true, points);
          dispatchCommit(shapeJson, snapped.vertices ? 'polygon' : snapped.kind);
          return;
        }
      }
      const json = buildFreehandCommitJSON({
        tool,
        id,
        authorId: viewerId,
        points,
        strokeColor,
        strokeOpacity,
        highlightColor,
        strokeWidth: Number(strokeWidth) || 3,
        selectedModuleId,
        stampRegionId,
        activeRegionId,
        penType: variablePenRef.current || (tool === 'pen' || tool === 'highlighter' ? activePenType() : 'basic'),
      });
      endLiveStroke(Boolean(json), points);
      if (json) dispatchCommit(json);
      return;
    }

    let end = (finalClientPoint && svgRef.current)
      ? screenToSVG(svgRef.current, finalClientPoint.x, finalClientPoint.y)
      : state.current;
    if (!end) return;
    if ((tool === 'line' || tool === 'arrow') && finalClientPoint && state.start) {
      end = resolveCreationSnap(state.start, end, finalClientPoint);
    }
    // Drawboard: the drag-out end stays on the page (pageEdgeRules.js), and
    // an arrow's head too (arrowheadEdge.js).
    end = clampPointToPage(end, width, height);
    end = keepDrawnArrowOnPage(tool, state.start, end, { arrowheadStyle, strokeWidth, pageWidth: width, pageHeight: height });
    if (finalClientPoint?.shiftKey && state.start && (tool === 'rect' || tool === 'ellipse') && shiftSquareOn()) {
      end = squareShapeEnd(state.start, end, width, height);
    } else if (finalClientPoint) {
      end = settleDrawnSquareRef.current(tool, state.start, end, finalClientPoint).point;
    }

    if (tool === 'survey-marker') {
      const left = Math.min(state.start.x, end.x);
      const top = Math.min(state.start.y, end.y);
      const markerWidth = Math.abs(end.x - state.start.x);
      const markerHeight = Math.abs(end.y - state.start.y);
      if (markerWidth > 2 && markerHeight > 2 && typeof onSurveyMarkerCreated === 'function') {
        recordAnnotationCommit({
          surface: 'SVGAnnotationLayer',
          source: 'survey-marker:create',
          action: 'survey-marker-draw',
          pageNumber,
        });
        onSurveyMarkerCreated({ x: left, y: top, width: markerWidth, height: markerHeight });
      }
      return;
    }

    if (tool === 'hyperlink') {
      // Nightly 'link-tool': the box goes to the link host (LinkToolHost),
      // which asks where it links to; commit() then saves the link mark on
      // this page as one Undo step, picked, like any drawn shape.
      const box = {
        x: Math.min(state.start.x, end.x),
        y: Math.min(state.start.y, end.y),
        width: Math.abs(end.x - state.start.x),
        height: Math.abs(end.y - state.start.y),
      };
      if (!(box.width >= LINK_MIN_SIZE && box.height >= LINK_MIN_SIZE)) return;
      // The Survey module / region scope is read now, at the drag, like
      // every drawn shape (applyScope); the layer is stamped on save.
      const scope = { selectedModuleId, stampRegionId, activeRegionId };
      const commit = (mark) => {
        const json = stampAnnotationCreationIdentity(applyScope({ ...mark }, scope), { authorId: viewerId });
        const current = annotationsRef.current;
        selectAnnotation(current?.objects?.length || 0);
        onSaveAnnotations(
          { ...(current || {}), objects: [...(current?.objects || []), json] },
          { source: 'path:created', tool },
        );
        recordAnnotationCommit({ surface: 'SVGAnnotationLayer', source: 'path:created', action: 'link-create', pageNumber });
      };
      window.dispatchEvent(new CustomEvent(LINK_BOX_DRAWN_EVENT, { detail: { pageNumber, box, id, commit } }));
      return;
    }

    const shared = {
      id,
      start: state.start,
      end,
      strokeColor,
      strokeOpacity,
      strokeWidth: Number(strokeWidth) || 3,
      lineBorderStyle,
      cloudIntensity,
      selectedModuleId,
      stampRegionId,
      activeRegionId,
    };
    let json = (tool === 'line' || tool === 'arrow')
      ? buildLineCommitJSON({ ...shared, tool, arrowheadStyle, arrowStartStyle, ...(measureMode ? {} : lineEndingCreateOptions(tool)) })
      : withToolHatch(buildBoundaryShapeCommitJSON({ ...shared, tool, fillColor, fillOpacity }));
    if (json && tool === 'line' && measureMode === 'calibrate') {
      const [a, b] = measureLineEndpoints(json);
      // Kept as a Length once the scale applies: a dimension line under measure-plus, like any new Length.
      onMeasureCalibrate?.(pageNumber, Math.hypot(b.x - a.x, b.y - a.y), stampAnnotationCreationIdentity(stampMeasure(json, 'length', null, { dim: isFeatureOn('measure-plus') }), { authorId: viewerId }));
      return;
    }
    if (json && tool === 'line' && measureMode === 'length') {
      json = stampMeasure(json, 'length', effectiveMeasureScale, { dim: isFeatureOn('measure-plus') });
    }
    if (json) dispatchCommit(json);
  }, [
    effectiveMeasureScale, measureMode, onMeasureCalibrate,
    activeRegionId, activeTool, arrowheadStyle, arrowStartStyle, cloudIntensity, fillColor, fillOpacity,
    isRegionOverlayEnabled, lineBorderStyle, onSaveAnnotations,
    onSurveyMarkerCreated, pageNumber, selectAnnotation, selectedModuleId, selectedSpaceId,
    spaces, strokeColor, strokeOpacity, strokeWidth, viewerId, resolveCreationSnap,
    width, height,
  ]);

  // Owner 2026-10-13: Smart fill. A press asks the registered provider
  // (src/survey/markerShapeProviders.js) for the outline under it; an answer
  // becomes a polygon marker through the same path a drawn box takes.
  const [smartFillPending, setSmartFillPending] = useState(null);
  const smartFillAbortRef = useRef(null);
  useEffect(() => () => smartFillAbortRef.current?.abort?.(), []);
  // A pending answer is dropped once the press no longer applies: another
  // tool, Rectangle / Freehand picked, or this document's tab sent behind.
  const smartFillLive = isSmartFillPressLive({ activeTool, markerDrawMode, isTabActive });
  const smartFillLiveRef = useRef(smartFillLive);
  smartFillLiveRef.current = smartFillLive;
  // Owner 2026-10-22: read this page's own drawing (its tag outlines) as
  // soon as Smart fill is armed and the page is on screen, so the first tap
  // answers at once. Pages off screen wait: pdf.js reads one page at a time,
  // and a 36-sheet set would put the page in view behind all the others.
  useEffect(() => {
    if (!smartFillLive) return undefined;
    const warm = () => {
      Promise.resolve(getMarkerShapePdfDocument()?.getPage?.(pageNumber))
        .then((pdfPage) => prewarmSmartFillPage(pdfPage))
        .catch(() => {});
    };
    const el = svgRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      warm();
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      warm();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, smartFillLive]);
  useEffect(() => {
    if (!smartFillLive) smartFillAbortRef.current?.abort?.();
  }, [smartFillLive]);
  // Owner 2026-10-27: a found outline becomes a Survey Marker at once, the
  // same as a drawn box: no Check it / Apply step.
  const startSmartFill = useCallback((point) => {
    smartFillAbortRef.current?.abort?.();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    smartFillAbortRef.current = controller;
    setSmartFillPending(point);
    const pageEl = svgRef.current?.closest?.('[data-page-number]');
    const pageCanvas = pageEl?.querySelector?.('canvas') || null;
    runMarkerShapeProvider('smartFill', {
      pageNumber,
      point,
      pageSize: { width, height },
      pageCanvas,
      // Cloud marks this page draws fill like clouds in the drawing.
      marks: visibleAnnotationObjectsRef.current,
      signal: controller?.signal || null,
    }).then((result) => {
      if (controller?.signal?.aborted || !smartFillLiveRef.current) return;
      const markerBounds = result ? buildPolygonMarkerBounds(result) : null;
      if (!markerBounds || typeof onSurveyMarkerCreated !== 'function') return;
      recordAnnotationCommit({
        surface: 'SVGAnnotationLayer',
        source: 'survey-marker:create',
        action: 'survey-marker-smart-fill',
        pageNumber,
      });
      onSurveyMarkerCreated(markerBounds, { smartFill: true });
    }).finally(() => {
      if (smartFillAbortRef.current !== controller) return;
      smartFillAbortRef.current = null;
      setSmartFillPending(null);
    });
  }, [height, onSurveyMarkerCreated, pageNumber, width]);

  // ---------------------------------------------------------------------------
  // Polygon / polyline click-to-place commit + cancel.
  // ---------------------------------------------------------------------------
  // `action` is 'close' when the user asked to snap the run shut (first-vertex
  // checkmark, or a click back on the first point). Owner ruling 2026-09-22:
  // only a POLYGON draft can be asked that — a polyline is a line and never
  // closes, so resolvePolyDraftFinish refuses 'close' on one. 'finish' ends the
  // shape where it stands: closed for the Polygon tool, open for Polyline.
  const commitPolyDraft = useCallback((action = 'finish', { select = true } = {}) => {
    const draft = polyDraftRef.current;
    if (!draft) return false;
    const resolved = resolvePolyDraftFinish(draft, action);
    // UX: too few points is NOT a silent discard — keep the draft alive so the
    // user simply keeps clicking instead of losing the corners already placed.
    if (!resolved.ok) return false;
    // Two points make no angle (KAL-1000): it waits for its third.
    if (measureMode === 'angle' && resolved.points.length < ANGLE_MEASURE_POINTS) return false;

    polyDraftRef.current = null;
    setPolyDraft(null);

    // Nightly 'measure-plus' (Drawboard, measure-extras.md §6): a Perimeter
    // closes only on a click back on its first point; finished at its last
    // point (double-click, the tick or Enter) it stays OPEN, a polylength.
    const openPerimeter = action === 'finish' && resolved.finalType === 'polygon'
      && measureMode === 'perimeter' && isFeatureOn('measure-plus');
    const tool = openPerimeter ? 'polyline' : resolved.finalType;
    const gestureAction = `${tool}-draw`;
    markAnnotationPointerRelease(draft.gestureId, { action: gestureAction });

    const stampRegionId = shouldStampActiveRegionId({
      regionId: activeRegionId,
      spaceId: selectedSpaceId,
      pageNumber,
      spaces,
      isRegionOverlayEnabled,
    });
    const id = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `anno-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const builtJson = buildPolyShapeCommitJSON({
      tool,
      id,
      points: resolved.points,
      strokeColor,
      strokeOpacity,
      fillColor,
      fillOpacity,
      strokeWidth: Number(strokeWidth) || 3,
      lineBorderStyle,
      cloudIntensity,
      selectedModuleId,
      stampRegionId,
      activeRegionId,
      // An angle's arms are straight: the Curve switch is for lines.
      curve: openPerimeter || measureMode === 'angle' ? false : polylineCurve,
    });
    if (!builtJson) return false;
    // Only a closed shape takes the tool's hatch, a measured one too.
    const hatched = withToolHatch(builtJson);
    let rawJson = measureMode ? hatched : withLineEndingDefaults(hatched);
    if (openPerimeter) rawJson = stampMeasure(builtJson, 'polylength', effectiveMeasureScale);
    else if (isPolyMeasureFor(tool, measureMode)) rawJson = stampMeasure(hatched, measureMode, effectiveMeasureScale, { depth: measureDepth });

    const json = stampAnnotationCreationIdentity(rawJson, { authorId: viewerId });
    updateAnnotationGesture(draft.gestureId, { annotationId: id });
    const current = annotationsRef.current;
    // Same Drawboard contract as the drag-out shapes above: the finished
    // polygon / polyline is selected the instant it lands, tool still armed.
    if (select && shouldAutoSelectAfterCommit(tool)) {
      justDrawnRef.current = { id: getAnnotationRenderIdentity(json).annotationId, tool: activeTool };
      selectAnnotation((current?.objects?.length || 0));
    }
    onSaveAnnotations(
      { ...(current || {}), objects: [...(current?.objects || []), json] },
      { source: 'path:created', tool },
    );
    recordAnnotationCommit({
      surface: 'SVGAnnotationLayer',
      source: 'path:created',
      action: gestureAction,
      pageNumber,
    });
    return true;
  }, [
    effectiveMeasureScale, measureMode, measureDepth,
    activeRegionId, activeTool, cloudIntensity, fillColor, fillOpacity, isRegionOverlayEnabled,
    lineBorderStyle, onSaveAnnotations, pageNumber, polylineCurve, selectAnnotation, selectedModuleId,
    selectedSpaceId, spaces, strokeColor, strokeOpacity, strokeWidth, viewerId,
  ]);
  // After the effect that reads it, on purpose: see finishPolyDraftRef above.
  useEffect(() => { finishPolyDraftRef.current = commitPolyDraft; }, [commitPolyDraft]);
  // A page scrolled far away is put away, and its draft went with it: finish
  // that one too.
  useEffect(() => () => {
    if (polyDraftRef.current) finishPolyDraftRef.current?.('finish', { select: false });
  }, []);

  const cancelPolyDraft = useCallback(() => {
    if (!polyDraftRef.current) return false;
    polyDraftRef.current = null;
    setPolyDraft(null);
    return true;
  }, []);

  // Page-unit scale for the draft's chrome (vertex dots, checkmark rings, the
  // first-vertex magnet). Screen constants are converted to page units so the
  // chrome stays a constant size on screen while the drawn geometry scales
  // with the page. It is the exact sizing the committed polygon's vertex
  // handles use, so the draft dots and the post-commit handles are the same
  // size at every zoom level (screen-constant since the 2026-10-13 Drawboard
  // canvas audit; selectionHandleVisibility.getHandleZoomScale).
  const polyHitScale = clampInverseScale(inverseScale);
  // UX 2026-09-09 (iOS Simulator pass): a finger needs a 44pt+ target, so
  // on a coarse pointer the finish checkmarks' hit discs and the first-vertex
  // magnet grow (polyDraftHitRadii); the drawn chrome does not change. The
  // same coarse flag gives the committed polygon's vertex grabbers an
  // invisible finger-sized hit disc so "drag one corner" works by touch.
  const inputKind = useInputModality();
  const isCoarsePointer = inputKind !== 'mouse';
  // UX 2026-09-16: the transparent band painted along a mark so it can be
  // picked by clicking NEAR its outline rather than exactly on it. 12 on a
  // mouse (unchanged), 24 on a finger — a fingertip covers roughly 9 mm, and
  // a 12-unit band made a hairline shape almost impossible to select by touch.
  // Drawboard's own web build selects on-stroke only; the wider band is the
  // touch concession, matching its phone build's far larger targets.
  // Owner 2026-10-04 ("I get the blue ring way earlier than when my cursor
  // touches it"): every mark's invisible hit stroke is its real ink width plus
  // a fixed screen tolerance (4 CSS px a side, 12 for a finger), in the units
  // that stroke is drawn in — never widened by zoom or by an enlarged mark's
  // scale. Hover, click-select and the Pan / tool hit test
  // (annotationHitTest.js) all read these same elements, so they agree.
  const markHitBand = (inkWidth, unitsPerPx = inverseScale) => getMarkHitBandWidth({ inkWidth, unitsPerPx, inputKind });
  const polyDraftRadii = polyDraftHitRadii({ coarsePointer: isCoarsePointer });
  // Touch hit surfaces use the UNdampened inverse scale so they are truly
  // screen-constant (the drawn chrome above now is too). A sqrt dampening,
  // used until 2026-10-13, shrank a nominal 24px disc to ~17pt at the phone's
  // fit-to-width zoom, and a finger 21pt off the checkmark placed a vertex
  // instead (iPhone 17 Pro simulator). clampInverseScale still caps growth on
  // extreme zoom-out.
  const polyHitSurfaceScale = isCoarsePointer ? clampInverseScale(inverseScale) : polyHitScale;
  const polyFirstPointSnapRadius = polyDraftRadii.firstPointSnapRadius * polyHitSurfaceScale;
  const polyDraftActive = !!polyDraft;

  // Rubber-band tracking. Attached to the window (not the SVG root) so the
  // preview keeps following the cursor across page gaps and chrome, the same
  // way the drag-out creation listeners do.
  useEffect(() => {
    if (!polyDraftActive) return undefined;
    const onMove = (e) => {
      if (!svgRef.current) return;
      const point = screenToSVG(svgRef.current, e.clientX, e.clientY);
      if (!point) return;
      setPolyDraft((prev) => {
        if (!prev) return prev;
        let next = updatePolyDraftPreview(prev, point, {
          shiftKey: e.shiftKey,
          snapRadius: polyFirstPointSnapRadius,
        });
        if (!next.snapToFirst) {
          next = { ...next, preview: resolveCreationSnap(prev.points?.[prev.points.length - 1] || null, point, e) };
        }
        polyDraftRef.current = next;
        return next;
      });
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [polyDraftActive, polyFirstPointSnapRadius, resolveCreationSnap]);
  useEffect(() => {
    if (!shapeCreation && !polyDraftActive) setDrawSnapEndpoint(null);
  }, [shapeCreation, polyDraftActive]);
  // Nightly 'snap-content': with a line, arrow, polyline, polygon or measure
  // tool armed, read this page's drawing into its snap index once the page is
  // on screen (so the first point already snaps), and show where the first
  // point would land while the pointer hovers (Drawboard's crosses).
  const snapHoverTool = snapContentFlag && !shapeCreation && !polyDraftActive
    && (((activeTool === 'line' || activeTool === 'arrow') && isShapeCreationTool) || isPolyCreationTool);
  useEffect(() => {
    if (!snapContentFlag) return undefined;
    if (!snapHoverTool) {
      if (!shapeCreationRef.current && !polyDraftRef.current) setDrawSnapEndpoint(null);
      return undefined;
    }
    const el = svgRef.current;
    if (!el) return undefined;
    const warm = () => { getPageSnapContentIndex(getMarkerShapePdfDocument(), pageNumber); };
    let observer = null;
    if (typeof IntersectionObserver === 'undefined') warm();
    else {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        warm();
      });
      observer.observe(el);
    }
    const onMove = (e) => {
      if (e.buttons || e.pointerType === 'touch') return;
      const point = screenToSVG(el, e.clientX, e.clientY);
      if (point) resolveCreationSnap(null, point, e);
    };
    const onLeave = () => setDrawSnapEndpoint(null);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      observer?.disconnect();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [snapContentFlag, snapHoverTool, pageNumber, resolveCreationSnap]);

  // Enter finishes, Escape cancels. Capture phase + stopPropagation so an
  // in-progress draft consumes Escape before the viewer's "clear selection"
  // handler sees it — cancelling the shape you are drawing is the more
  // specific intent.
  //
  // UX 2026-09-09 (defect 6): this must fire wherever focus sits. `window` in
  // the capture phase is already the first handler on the page, so the only
  // thing that could swallow the key was this guard: it used to bail on ANY
  // <input>, which handed Enter to buttons, checkboxes and the like. Picking
  // Polygon/Polyline from the shape menu leaves focus on that toolbar button,
  // and Enter on a focused button is exactly the case that must still finish
  // the draft (preventDefault also stops the button's own activation click).
  // Only a real typing surface keeps the key. The toolbar additionally blurs
  // itself when it arms one of these tools (releaseFocusForDraftTool).
  //
  // UX 2026-09-10 (round 4, defect 3): the sub-toolbar's NUMERIC fields ("Cloud
  // bump size", "Width") ARE text-entry surfaces by the test above, so focusing
  // one mid-draft made Enter and Escape do nothing at all — the draft could not
  // be finished or cancelled without clicking away first. Those fields now opt
  // out (data-draft-yields-keys), and because this handler stops propagation
  // the field's own Enter-to-blur never runs, so we blur it here: every one of
  // them commits its value on blur, which is what "Enter commits the field AND
  // finishes the draft" means. Escape blurs first as well, then cancels.
  const polyPointerTypeRef = useRef('mouse');
  // The finger that placed the last corner, while it is still down (a second
  // finger's own corner counts to the same press).
  const polyTouchPressRef = useRef(null);
  useEffect(() => {
    const lift = () => { polyTouchPressRef.current = null; };
    // Two fingers zoom: the corner the first one just placed comes off again.
    const onPinchStart = () => {
      const press = polyTouchPressRef.current;
      polyTouchPressRef.current = null;
      if (!press || polyDraftRef.current?.points?.length !== press.corners) return;
      polyDraftRef.current = press.before;
      setPolyDraft(press.before);
    };
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    window.addEventListener('survey-pdfjs-pinch-start', onPinchStart);
    return () => {
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
      window.removeEventListener('survey-pdfjs-pinch-start', onPinchStart);
    };
  }, []);
  const stepBackPolyDraft = useCallback(() => {
    if (!polyDraftRef.current) return false;
    const next = removeLastPolyDraftPoint(polyDraftRef.current, { keepPreview: polyPointerTypeRef.current === 'mouse' });
    if (!next) { cancelPolyDraft(); return true; }
    polyDraftRef.current = next;
    setPolyDraft(next);
    return true;
  }, [cancelPolyDraft]);
  const draftTabActiveRef = useRef(isTabActive);
  draftTabActiveRef.current = isTabActive;
  useEffect(() => {
    if (!polyDraftActive) return undefined;
    const onKeyDown = (e) => {
      // A draft left open in a tab behind keeps its points: Enter, Escape and
      // Backspace belong to the document in front.
      if (!draftTabActiveRef.current || !draftOwnsKeyboard(e.target)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        releaseFocusForDraftTool(e.target);
        commitPolyDraft('finish');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        releaseFocusForDraftTool(e.target);
        cancelPolyDraft();
      } else if (e.key === 'Backspace' && polyBackStepOn()) {
        // Backspace takes the last vertex off, not a mark (Nightly,
        // 'poly-back-step'); Undo does the same through the viewer.
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        stepBackPolyDraftForUndo(polyDraftOwner);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    const releaseOpen = markPolyDraftOpen(polyDraftOwner, () => finishPolyDraftRef.current?.('finish', { select: false }));
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      releaseOpen();
    };
  }, [polyDraftActive, commitPolyDraft, cancelPolyDraft]);
  // Its own effect: the one above runs again on every colour or width change,
  // which would put this draft in front of the one touched last.
  useEffect(() => (
    polyDraftActive && polyBackStepOn() ? setPolyDraftUndo(stepBackPolyDraft, polyDraftOwner) : undefined
  ), [polyDraftActive, stepBackPolyDraft]);

  const commitShapeCreationRef = useRef(commitShapeCreation);
  useEffect(() => { commitShapeCreationRef.current = commitShapeCreation; }, [commitShapeCreation]);
  const onSurveyMarkerCreatedRef = useRef(onSurveyMarkerCreated);
  useEffect(() => { onSurveyMarkerCreatedRef.current = onSurveyMarkerCreated; }, [onSurveyMarkerCreated]);

  // Window-level move/up/cancel while a creation gesture is in flight — the
  // same listener pattern the callout creation uses, so drags survive leaving
  // the page bounds without pointer capture.
  useEffect(() => {
    if (!shapeCreation) return undefined;
    const isFreehand = FREEHAND_CREATION_TOOLS.includes(shapeCreation.tool);
    const action = shapeCreation.tool === 'pen' ? 'pen-stroke'
      : shapeCreation.tool === 'highlighter' ? 'highlight-stroke'
        : `${shapeCreation.tool}-draw`;
    // Every handler filters on the gesture's own pointerId (parity with the
    // retired FabricDrawingCanvas): on touch surfaces a second finger tapping
    // the toolbar/page margin, or the physical mouse jiggling mid-touch-draw,
    // dispatches window pointer events that must never splice into, commit,
    // or cancel the in-flight gesture.
    const isGesturePointer = (e) => e.pointerId === shapeCreation.pointerId;
    // Click-to-place line/arrow (CLICK_PLACE_SHAPE_TOOLS): between the two
    // clicks the button is UP, so the preview follows plain hover moves of the
    // same kind of pointer; once the second press lands, only that press's
    // pointer counts. Read from the ref — it is updated synchronously on
    // every mode change, so a fast click cannot slip past a stale closure.
    const clickPlace = () => {
      const state = shapeCreationRef.current;
      return state && state.mode === 'click' ? state : null;
    };
    const tracksPointer = (e) => {
      const placing = clickPlace();
      if (!placing) return isGesturePointer(e);
      return placing.endPointerId != null
        ? e.pointerId === placing.endPointerId
        : e.pointerType === placing.pointerType;
    };
    const replaceDraft = (next) => {
      shapeCreationRef.current = next;
      setShapeCreation(next);
    };
    const cancelDraft = () => {
      shapeCreationRef.current = null;
      freehandPointsRef.current = [];
      resetSmartInk();
      endLiveStroke(false);
      markAnnotationPointerRelease(shapeCreation.gestureId, { action });
      setShapeCreation(null);
    };
    const onMove = (e) => {
      if (!svgRef.current || !tracksPointer(e)) return;
      if (e.buttons === 0 && !clickPlace()) {
        // Button released outside our listeners (e.g. over browser chrome) —
        // treat as release so no zombie preview survives.
        if (isFreehand) commitShapeCreationRef.current(null);
        else releaseDrag(e);
        return;
      }
      // Drawboard audit C4: a drag-out shape does not exist (no preview, no
      // commit) until the press passes the screen-px drag threshold. The ref
      // is set synchronously so a release in the same task sees it.
      const draft = shapeCreationRef.current;
      if (!isFreehand && draft && draft.mode === 'drag' && !draft.dragging) {
        if (!hasPassedShapeDragThreshold(draft.startClient, { x: e.clientX, y: e.clientY }, draft.pointerType)) return;
        shapeCreationRef.current = { ...draft, dragging: true };
      }
      markAnnotationPreviewFrame(shapeCreation.gestureId, { action });
      if (isFreehand) {
        // A freehand Survey Marker counts as drawn once it passes the shape
        // drag threshold (set on the ref at once, so a release in the same
        // task sees it, and on the state so the mirror keeps it).
        const passedNow = Boolean(draft && draft.passed === false && draft.startClient
          && hasPassedShapeDragThreshold(draft.startClient, { x: e.clientX, y: e.clientY }, draft.pointerType));
        if (passedNow) shapeCreationRef.current = { ...draft, passed: true };
        appendCoalescedPagePoints(e);
        liveStrokeRef.current?.push(freehandPointsRef.current);
        const inkTool = shapeCreationRef.current?.tool;
        if (isHoldToShapeEnabled() && !rulerEdgeRef.current && (inkTool === 'pen' || inkTool === 'highlighter')) {
          // Smart ink: a rest (SMART_INK_HOLD_MS) snaps the stroke.
          const ink = smartInkRef.current;
          if (ink.base) {
            const pen = freehandPointsRef.current[freehandPointsRef.current.length - 1];
            const next = adjustHeldShape(ink.base, ink.grab, pen);
            // Owner 2026-11-02 (as Drawboard): a drawn shape stops at the page edge.
            const outline = fittedPreviewPoints(next) || [];
            if (outline.every((p) => p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height)) ink.fit = next;
          } else {
            ink.watch ??= createHoldWatch(() => {
              if (smartInkRef.current !== ink || shapeCreationRef.current?.gestureId !== draft?.gestureId
                || !isHoldToShapeEnabled()) return false;
              const matrix = svgRef.current?.getScreenCTM?.();
              const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1; // screen px per page unit
              const fit = keepFitOnPage(fitStroke(freehandPointsRef.current, { scale }), width, height);
              if (!fit) return false;
              const pen = freehandPointsRef.current[freehandPointsRef.current.length - 1];
              ink.fit = fit;
              ink.base = fit;
              ink.grab = pen ? { x: pen.x, y: pen.y } : null;
              setShapeCreation((prev) => (prev ? { ...prev, tick: (prev.tick || 0) + 1 } : prev));
              return true;
            });
            ink.watch.move(e.clientX, e.clientY);
          }
        }
        setShapeCreation((prev) => (prev ? { ...prev, tick: (prev.tick || 0) + 1, ...(passedNow ? { passed: true } : {}) } : prev));
      } else {
        let point = screenToSVG(svgRef.current, e.clientX, e.clientY);
        if (point && draft && (draft.tool === 'line' || draft.tool === 'arrow') && draft.start) {
          point = resolveCreationSnap(draft.start, point, e);
        }
        // Owner 2026-11-02 (copy Drawboard): a drawn shape stops at the page edge.
        point = clampPointToPage(point, width, height);
        point = keepDrawnArrowOnPage(draft?.tool, draft?.start, point, { ...arrowEndStyleRef.current, pageWidth: width, pageHeight: height });
        // Shift: a square or circle (Drawboard PDF Pro trial audit 2026-11-09).
        if (point && e.shiftKey && draft?.start && (draft.tool === 'rect' || draft.tool === 'ellipse') && shiftSquareOn()) {
          point = squareShapeEnd(draft.start, point, width, height);
        }
        const settled = settleDrawnSquareRef.current(draft?.tool, draft?.start, point, e);
        point = settled.point;
        setShapeCreation((prev) => (prev ? {
          ...prev,
          ...(point ? { current: point } : {}),
          square: settled.square,
          ...(prev.mode === 'drag' ? { dragging: true } : {}),
        } : prev));
      }
    };
    // Release of a drag-out press. One that never passed the drag threshold
    // is a click: it picks the pressed mark (or drops the pick), puts a
    // Line / Arrow into click-to-place, and otherwise draws nothing.
    const releaseDrag = (e) => {
      const state = shapeCreationRef.current;
      const clicked = Boolean(state && state.mode === 'drag' && !state.dragging
        && !hasPassedShapeDragThreshold(state.startClient, { x: e.clientX, y: e.clientY }, state.pointerType));
      if (clicked && state.pressFallback) {
        // Drawboard rule 2: a click (not a drag) on a mark picks it; on empty
        // page with something picked it only drops the pick. Nothing drawn.
        cancelDraft();
        applyPressFallbackRef.current?.(state.pressFallback);
        return;
      }
      if (clicked && state.tool === 'survey-marker' && state.start) {
        // KAL-773: a tap with the Survey Marker tool places a small square
        // centred on it. A field user taps where the door is; before, only a
        // drag drew one, and a tap did nothing at all.
        cancelDraft();
        // A tap on or near a Survey Marker already there selects it instead of
        // placing an accidental second marker beside it (#1722).
        const hitPad = e.pointerType === 'touch' ? 16 : 6;
        let hitMarkerId = null;
        let bestDistSq = Infinity;
        for (const node of svgRef.current?.querySelectorAll?.('[data-survey-marker-id]') || []) {
          const r = node.getBoundingClientRect();
          if (
            e.clientX >= r.left - hitPad
            && e.clientX <= r.right + hitPad
            && e.clientY >= r.top - hitPad
            && e.clientY <= r.bottom + hitPad
          ) {
            const cx = (r.left + r.right) / 2;
            const cy = (r.top + r.bottom) / 2;
            const dSq = (e.clientX - cx) ** 2 + (e.clientY - cy) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              hitMarkerId = node.getAttribute('data-survey-marker-id');
            }
          }
        }
        if (hitMarkerId) {
          setSelectedSurveyMarkerId?.(hitMarkerId);
          return;
        }
        const box = tapSurveyMarkerBox(state.start, width, height);
        if (box && typeof onSurveyMarkerCreatedRef.current === 'function') {
          recordAnnotationCommit({
            surface: 'SVGAnnotationLayer',
            source: 'survey-marker:create',
            action: 'survey-marker-tap',
            pageNumber,
          });
          onSurveyMarkerCreatedRef.current(box);
        }
        return;
      }
      if (clicked && CLICK_PLACE_SHAPE_TOOLS.includes(state.tool)) {
        // A click, not a drag: the start is set, the end now follows the
        // pointer until the next click.
        replaceDraft({ ...state, mode: 'click', current: state.start, endPointerId: null });
        return;
      }
      if (clicked) {
        cancelDraft();
        return;
      }
      commitShapeCreationRef.current({ x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey, pointerType: e.pointerType });
    };
    const onUp = (e) => {
      const placing = clickPlace();
      if (placing) {
        // The second click's release sets the end.
        if (placing.endPointerId == null || e.pointerId !== placing.endPointerId) return;
        commitShapeCreationRef.current({ x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey, pointerType: e.pointerType });
        return;
      }
      if (!isGesturePointer(e)) return;
      if (isFreehand) {
        appendCoalescedPagePoints(e);
        commitShapeCreationRef.current(null);
        return;
      }
      releaseDrag(e);
    };
    // Click mode only: the second press. Window capture, so it is claimed
    // before this layer's own pointerdown would start a NEW line under it.
    const onDownCapture = (e) => {
      const placing = clickPlace();
      if (!placing || placing.endPointerId != null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isStylusPalm(e)) return; // a resting palm never places the end
      const svg = svgRef.current;
      if (!svg) return;
      const ownPage = svg.closest?.('[data-page-number]') || svg;
      const target = e.target;
      if (!target || !ownPage.contains(target)) {
        // A press on another page abandons this draft; a press on the
        // toolbar (colour, width) keeps it, and the preview shows the change.
        if (target?.closest?.('[data-page-number]')) cancelDraft();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const point = keepDrawnArrowOnPage(placing.tool, placing.start, clampPointToPage(screenToSVG(svg, e.clientX, e.clientY), width, height), { ...arrowEndStyleRef.current, pageWidth: width, pageHeight: height });
      replaceDraft({ ...placing, endPointerId: e.pointerId, ...(point ? { current: point } : {}) });
    };
    const onCancel = (e) => {
      // OS-level cancel (drawing touch converted to scroll/pinch, palm
      // rejection): never commit partial work. Foreign pointers' cancels
      // must not discard the gesture, hence the same pointerId filter.
      const placing = clickPlace();
      if (placing ? e.pointerId !== placing.endPointerId : !isGesturePointer(e)) return;
      cancelDraft();
    };
    window.addEventListener('pointerdown', onDownCapture, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointerdown', onDownCapture, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [shapeCreation, appendCoalescedPagePoints, endLiveStroke, resolveCreationSnap, width, height]);

  // Escape abandons a drag-out / click-placed shape draft (freehand ink has
  // its own rules). Capture phase + stopPropagation, like the polygon draft's
  // keys, so the viewer's "clear selection" handler does not see it too.
  const shapeDraftActive = !!shapeCreation && !FREEHAND_CREATION_TOOLS.includes(shapeCreation.tool);
  useEffect(() => {
    if (!shapeDraftActive) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape' || !draftOwnsKeyboard(e.target)) return;
      const state = shapeCreationRef.current;
      if (!state) return;
      e.preventDefault();
      e.stopPropagation();
      releaseFocusForDraftTool(e.target);
      shapeCreationRef.current = null;
      markAnnotationPointerRelease(state.gestureId, { action: `${state.tool}-draw` });
      setShapeCreation(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shapeDraftActive]);

  // zoomGeneration contract (CLAUDE.md invariant): a zoom gesture starting
  // mid-stroke commits the in-flight freehand work before the page re-lays
  // out — the exact behavior the fabric canvas flush provided. Drag-out
  // shapes keep tracking (they re-derive from live pointer coords).
  // The bump arrives through `zoomGenerationSignal` (see the SVGAnnotationLayer
  // wrapper at the end of this file), so a zoom start never re-renders the
  // whole layer; the reaction here is the same as when it came as a prop.
  const initialZoomGenRef = useRef(zoomGeneration);
  useEffect(() => {
    const onZoomGeneration = (next) => {
      if (next === initialZoomGenRef.current) return;
      initialZoomGenRef.current = next;
      cancelLasso();
      const state = shapeCreationRef.current;
      if (state && FREEHAND_CREATION_TOOLS.includes(state.tool)) {
        commitShapeCreationRef.current(null);
      }
    };
    if (!zoomGenerationSignal) {
      onZoomGeneration(zoomGeneration);
      return undefined;
    }
    onZoomGeneration(zoomGenerationSignal.get());
    return zoomGenerationSignal.subscribe(onZoomGeneration);
  }, [zoomGeneration, zoomGenerationSignal, cancelLasso]);

  // A second finger means the user is pinching the PDF, not finishing a mark —
  // cancel (never commit) the first finger's partial gesture. Parity with the
  // fabric canvas pinch handler.
  useEffect(() => {
    const cancelPinchGesture = () => {
      // A Smart fill tap still being read places nothing once it is a pinch.
      smartFillAbortRef.current?.abort?.();
      if (!shapeCreationRef.current) return;
      // Sync ref clear: the window pointerup listener is still attached until
      // the passive effect detaches it — without this a finger-lift racing
      // that flush would commit the drag-out shape the pinch just discarded.
      shapeCreationRef.current = null;
      freehandPointsRef.current = [];
      endLiveStroke(false);
      setShapeCreation(null);
    };
    window.addEventListener('survey-pdfjs-pinch-start', cancelPinchGesture);
    return () => window.removeEventListener('survey-pdfjs-pinch-start', cancelPinchGesture);
  }, []);

  // Unmount guard (proxy-window unmounts, page virtualization): commit
  // in-flight freehand work instead of dropping it — mirror of the fabric
  // canvas onBeforeDispose flush.
  useEffect(() => () => {
    const state = shapeCreationRef.current;
    if (state && FREEHAND_CREATION_TOOLS.includes(state.tool) && freehandPointsRef.current.length > 0) {
      commitShapeCreationRef.current(null);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // EDIT-13 (Phase 13 Plan 13-01): Delegated hover-intent listeners on svgRef
  // ---------------------------------------------------------------------------
  // Event delegation pattern: ONE pair of listeners on the stable svgRef.current
  // (SVG root ancestor, persists across all selection / edit-mode / annotation
  // reconciliations). Fires onOver/onOut for the mtr handle via
  // e.target.closest('[data-rotation-handle="mtr"]') so the mtr <g> can be
  // unmounted/remounted by React reconciliation without re-attaching listeners.
  //
  // Uses pointerover/pointerout (which BUBBLE per DOM Level 3 Events) rather
  // than pointerenter/pointerleave (which do NOT bubble and never reach svgRef
  // from descendants). The `e.relatedTarget && mtr.contains(e.relatedTarget)`
  // guard emulates enter/leave semantics (ignore internal-subtree traversals).
  //
  // Replaces the Phase 12 direct-attach pattern at :232-297 which had a
  // stale-ref bug when the mtr <g> DOM node was replaced by React reconciliation
  // (Gap 3 from v2.1 12-VERIFICATION.md).
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    // Edit-mode gate: pill NEVER arms while the user is mid-edit in a
    // Fabric-owned surface (text / callout). Bbox edit mode, by contrast,
    // IS the rotation-pill experience — so leave the pill armed when
    // editingAnnotationEditType === 'bbox' so the user can type an exact
    // angle into the pill after double-clicking.
    if (editingAnnotationIndex != null && editingAnnotationEditType !== 'bbox') {
      setRotInputVisibleDbg(false, 'in edit mode');
      if (rotInputHoverTimerRef.current) {
        clearTimeout(rotInputHoverTimerRef.current);
        rotInputHoverTimerRef.current = null;
      }
      if (rotInputCloseTimerRef.current) {
        clearTimeout(rotInputCloseTimerRef.current);
        rotInputCloseTimerRef.current = null;
      }
      return;
    }

    // UX: only show input when exactly one shape is selected. Multi-select and
    // empty selection clear timers and hide the pill (visibility gate).
    const hasSingleRegularSelection = selectedIds?.size === 1 && selectedSurveyMarkerIds.size === 0;
    const hasSurveyMarkerSelection = !!selectedSurveyMarkerId && (!selectedIds || selectedIds.size === 0);
    if (!hasSingleRegularSelection && !hasSurveyMarkerSelection) {
      setRotInputVisibleDbg(false, 'no single rotation target selected');
      if (rotInputHoverTimerRef.current) {
        clearTimeout(rotInputHoverTimerRef.current);
        rotInputHoverTimerRef.current = null;
      }
      if (rotInputCloseTimerRef.current) {
        clearTimeout(rotInputCloseTimerRef.current);
        rotInputCloseTimerRef.current = null;
      }
      return;
    }

    const onOver = (e) => {
      // A finger does not hover: its box opens by a tap or during a turn.
      if (e.pointerType === 'touch') return;
      const mtr = e.target?.closest?.('[data-rotation-handle="mtr"]');
      if (!mtr) return;
      // Emulate pointerenter: fire only when the pointer crosses INTO the mtr
      // subtree from outside. If relatedTarget is already inside mtr, this is
      // just internal bubbling — ignore.
      if (e.relatedTarget && mtr.contains(e.relatedTarget)) return;

      // Read visibility via ref (Issue 4 flicker fix) so this closure stays
      // current without forcing the effect to re-run on every visibility flip.
      rotInputHoveredRef.current = true;
      // Cancel any pending close timer — user came back to the handle
      if (rotInputCloseTimerRef.current) {
        clearTimeout(rotInputCloseTimerRef.current);
        rotInputCloseTimerRef.current = null;
      }
      // UX: 150ms hover-intent open delay matches tooltip conventions —
      // prevents flicker when the cursor crosses the handle without intent.
      if (!rotInputVisibleRef.current && !rotInputHoverTimerRef.current) {
        rotInputHoverTimerRef.current = setTimeout(() => {
          setRotInputVisibleDbg(true, '150ms hover-intent fired');
          rotInputHoverTimerRef.current = null;
        }, 150);
      }
    };

    const onOut = (e) => {
      const mtr = e.target?.closest?.('[data-rotation-handle="mtr"]');
      if (!mtr) return;
      // Emulate pointerleave: fire only when the pointer crosses OUT of the mtr
      // subtree to something outside. If relatedTarget is still inside mtr, this
      // is internal bubbling — ignore.
      if (e.relatedTarget && mtr.contains(e.relatedTarget)) return;

      rotInputHoveredRef.current = false;
      // Cancel pending open timer if user left before 150ms elapsed
      if (rotInputHoverTimerRef.current) {
        clearTimeout(rotInputHoverTimerRef.current);
        rotInputHoverTimerRef.current = null;
      }
      // UX: 500ms grace close gives the user time to travel ~100px from the
      // handle to the input pill and click into it. Only fires the actual
      // hide if the cursor still isn't over the input or handle when the
      // timer expires AND the pill input doesn't currently hold focus.
      // The activeElement guard is the load-bearing fix from Plan 12-02 Round 7:
      // pointerenter on the portaled pill div doesn't always fire (cursor can
      // teleport over it during a click), so hover state alone is unreliable.
      // If the user is typing in the input, we know they're engaged regardless
      // of hover. DO NOT REMOVE the activeElement check.
      if (rotInputVisibleRef.current && !rotInputCloseTimerRef.current) {
        rotInputCloseTimerRef.current = setTimeout(() => {
          const ae = document.activeElement;
          const focusedInPill = !!(ae && ae.closest && ae.closest('[data-rotation-input-field]'));
          if (focusedInPill) {
            // Plan 12-02 Round 7 fix — DO NOT remove
          } else if (!rotInputHoveredRef.current) {
            setRotInputVisibleDbg(false, '500ms grace expired (mtr leave path)');
          }
          rotInputCloseTimerRef.current = null;
        }, 500);
      }
    };

    // A finger never leaves by hovering out, so the box a tap opened would stay
    // up after the next turn. A new press shuts it: the turn shows its own, and
    // another tap opens it again.
    const onTouchPress = (e) => {
      if (e.pointerType !== 'touch' || !rotInputVisibleRef.current) return;
      if (e.target?.closest?.('[data-rotation-handle="mtr"]')) setRotInputVisibleDbg(false, 'finger pressed the grabber');
    };

    svgEl.addEventListener('pointerover', onOver);
    svgEl.addEventListener('pointerout', onOut);
    svgEl.addEventListener('pointerdown', onTouchPress, true);

    return () => {
      svgEl.removeEventListener('pointerdown', onTouchPress, true);
      svgEl.removeEventListener('pointerover', onOver);
      svgEl.removeEventListener('pointerout', onOut);
      if (rotInputHoverTimerRef.current) clearTimeout(rotInputHoverTimerRef.current);
      if (rotInputCloseTimerRef.current) clearTimeout(rotInputCloseTimerRef.current);
    };
    // CRITICAL: rotInputVisible is INTENTIONALLY NOT in the deps. We read it
    // via rotInputVisibleRef.current inside the closures so this effect only
    // re-runs when selectedIds or editingAnnotationIndex changes. This prevents
    // the visibility flicker loop where every setRotInputVisible(true/false)
    // tore down and re-attached the pointerover/pointerout listeners, eating
    // pointer events. The eslint-disable below is LOAD-BEARING. Do NOT add
    // annotations, visualTransform, or rotInputVisible to the dep array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, selectedSurveyMarkerId, selectedSurveyMarkerIds, setRotInputVisibleDbg, editingAnnotationIndex]);

  // Drawboard canvas audit 2026-10-13: a click (no drag) on the rotate grabber
  // shows the angle box at once and focuses it with the number selected
  // (hooks/useRotateHandleClick.js). The selection gate above still decides
  // whether the box may render at all.
  useRotateHandleClick({
    svgRef,
    onClick: () => {
      if (rotInputHoverTimerRef.current) {
        clearTimeout(rotInputHoverTimerRef.current);
        rotInputHoverTimerRef.current = null;
      }
      if (rotInputCloseTimerRef.current) {
        clearTimeout(rotInputCloseTimerRef.current);
        rotInputCloseTimerRef.current = null;
      }
      setRotInputVisibleDbg(true, 'click on the rotate grabber');
    },
  });

  // ---------------------------------------------------------------------------
  // EDIT-12: Derived state for RotationInputField props
  // ---------------------------------------------------------------------------
  // UX: active rotation drag forces the input visible regardless of hover
  // state — the input live-updates with the integer-rounded angle as the
  // shape rotates. This is the "drag wins" rule from CONTEXT.md.
  const isRotating = !!(visualTransform?.rotate);
  const isSurveyMarkerRotating = !!(
    surveyMarkerPreviewBounds &&
    surveyMarkerDragRef.current?.mode === 'rotate'
  );
  const showRotationInput = isRotating || isSurveyMarkerRotating || rotInputVisible;

  const selectedAnnotationIndex = (selectedIds && selectedIds.size === 1)
    ? Array.from(selectedIds)[0]
    : null;
  // w41 (restyle a selection): the WHOLE pick rides along as
  // `annotationIndices` (sorted, stable string key below), so the formatting
  // bar can show and change every selected mark, not only a single one.
  const selectedIndicesKey = selectedIds && selectedIds.size > 1
    ? Array.from(selectedIds).filter((index) => Number.isInteger(index)).sort((a, b) => a - b).join(',')
    : '';
  useEffect(() => {
    if (typeof onSelectionChange !== 'function') return;
    const annotationIndices = selectedIndicesKey
      ? selectedIndicesKey.split(',').map(Number)
      : [];
    // The picked marks' ids, read from the SAME objects the indices point
    // into (review 2026-09-25): the viewer later finds each mark by id, so a
    // remote insert/delete cannot move a change onto an unpicked mark.
    const idsFor = (indices) => indices.map((index) => (
      getAnnotationRenderIdentity(annotations?.objects?.[index]).annotationId || ''
    ));
    let reportedPages = pagesWithReportedPick.get(onSelectionChange);
    if (!reportedPages) {
      reportedPages = new Set();
      pagesWithReportedPick.set(onSelectionChange, reportedPages);
    }
    if (selectedAnnotationIndex == null) {
      // Review round 9: once the pick is dropped the mark is no longer "just
      // drawn" - picking it again later is an ordinary pick, whose bar edits
      // must not rewrite the tool's saved settings.
      if (annotationIndices.length === 0) {
        justDrawnRef.current = null;
        // Nothing picked here and nothing told before: skip the no-op (see
        // pagesWithReportedPick).
        if (!reportedPages.has(pageNumber)) return;
        reportedPages.delete(pageNumber);
      } else {
        reportedPages.add(pageNumber);
      }
      onSelectionChange({
        pageNumber,
        annotationIndex: null,
        annotation: null,
        annotationIndices,
        annotationIds: idsFor(annotationIndices),
      });
      return;
    }
    const annotation = annotations?.objects?.[selectedAnnotationIndex] || null;
    const annotationIds = idsFor([selectedAnnotationIndex]);
    const drawn = justDrawnRef.current;
    reportedPages.add(pageNumber);
    onSelectionChange({
      pageNumber,
      annotationIndex: selectedAnnotationIndex,
      annotation,
      annotationIndices: [selectedAnnotationIndex],
      annotationIds,
      justDrawn: Boolean(drawn && drawn.id && drawn.id === annotationIds[0] && drawn.tool === activeTool),
    });
  }, [selectedAnnotationIndex, selectedIndicesKey, annotations, pageNumber, onSelectionChange, activeTool]);
  // w64 (owner 2026-09-29): tell the History panel what is picked on THIS
  // page (marks, callouts, counters, Survey Markers) so, while it is open, it
  // can jump to those marks' lines. One window event per change of the pick
  // (never per drag frame: the key only holds ids and types); an empty pick
  // is sent on deselect and when the page layer goes away.
  const historyPickItems = useMemo(() => {
    const items = [];
    for (const index of selectedIds || []) {
      const object = annotations?.objects?.[index];
      const id = getAnnotationRenderIdentity(object).annotationId;
      if (id) items.push({ id: String(id), typeKey: historyTypeKey(object?.data?.type || object?.type, object) });
    }
    if (calloutSelectionSize > 0 && Array.isArray(callouts)) {
      // The callout selection set is shared by every page: keep this page's
      // (read from the callouts list, so a callout not yet in the page's
      // stacking order still counts).
      const wanted = new Set(Array.from(effectiveSelectedCalloutIds instanceof Set
        ? effectiveSelectedCalloutIds
        : (Array.isArray(effectiveSelectedCalloutIds) ? effectiveSelectedCalloutIds : [])).map(String));
      for (const callout of callouts) {
        if (callout?.id != null && callout.pageNumber === pageNumber && wanted.has(String(callout.id))) {
          items.push({ id: String(callout.id), typeKey: 'callout' });
        }
      }
    }
    for (const markerId of selectedSurveyMarkerIds) {
      if (markerId) items.push({ id: String(markerId), typeKey: 'surveyMarker' });
    }
    return items;
  }, [selectedIds, annotations, calloutSelectionSize, callouts, effectiveSelectedCalloutIds, pageNumber, selectedSurveyMarkerIds]);
  const historyPickKey = historyPickItems.map((item) => `${item.id}:${item.typeKey}`).join('|');
  const historyPickItemsRef = useRef(historyPickItems);
  historyPickItemsRef.current = historyPickItems;
  // Like the text-select report above: an empty pick is only sent to clear one
  // this layer sent, not on every mount and unmount while scrolling.
  const broadcastPickRef = useRef(false);
  useEffect(() => {
    const items = historyPickItemsRef.current || [];
    if (items.length === 0 && !broadcastPickRef.current) return;
    broadcastPickRef.current = items.length > 0;
    broadcastPageSelection(typeof window === 'undefined' ? null : window, pageNumber, items, documentId);
  }, [historyPickKey, pageNumber, documentId]);
  useEffect(() => () => {
    if (!broadcastPickRef.current) return;
    broadcastPickRef.current = false;
    broadcastPageSelection(typeof window === 'undefined' ? null : window, pageNumber, [], documentId);
  }, [pageNumber, documentId]);
  // UX 2026-04-20: counter pill reads data.pointerAngle + 90 so 0°
  // corresponds to "nub pointing straight up" (matches the mental model
  // the user described). Non-counter shapes read obj.angle as before.
  const _selectedObjForAngle = (selectedAnnotationIndex !== null)
    ? annotations?.objects?.[selectedAnnotationIndex]
    : null;
  const _selectedIsCounter = _selectedObjForAngle?.data?.type === 'counter';
  const _selectedCounterPreviewAngle = (
    _selectedIsCounter
    && counterHandlePreview?.annotationIndex === selectedAnnotationIndex
    && Number.isFinite(Number(counterHandlePreview.pointerAngle))
  )
    ? Number(counterHandlePreview.pointerAngle)
    : null;
  const persistedAngle = (selectedAnnotationIndex !== null)
    ? (_selectedIsCounter
        ? (((_selectedCounterPreviewAngle ?? _selectedObjForAngle?.data?.pointerAngle ?? 225) + 90 + 360) % 360)
        : (_selectedObjForAngle?.angle || 0))
    : 0;
  const liveRotationAngle = isRotating ? visualTransform.rotate.angle : persistedAngle;

  // EDIT-12: shape center in viewBox (page) coordinates. RotationInputField
  // converts this to screen coords via svgRef.current.getScreenCTM() and
  // uses it as the "anchor" for the radial pill placement (pill sits along
  // the ray from shapeCenter through the mtr handle, on the OUTSIDE).
  // The center is the bbox center of the unrotated bbox — invariant under
  // rotation since the SVGSelectionOverlay rotates around (cx, cy).
  //
  // useMemo is critical (Issue 4 fix): without it, this returns a fresh
  // {x, y} object on every parent render, which invalidates RotationInputField's
  // position useEffect dependency array on every parent re-render. That triggers
  // a high-frequency render loop on the child which interferes with the
  // controlled-input onChange and silently drops typed characters. Memoizing
  // on [selectedAnnotationIndex, annotations] gives a stable reference until
  // the selected annotation actually changes.
  const shapeCenterViewBox = useMemo(() => {
    if (selectedAnnotationIndex === null) return null;
    const obj = annotations?.objects?.[selectedAnnotationIndex];
    if (!obj) return null;
    const bbox = getAnnotationBBox(obj);
    return {
      x: bbox.left + bbox.width / 2,
      y: bbox.top + bbox.height / 2,
    };
  }, [selectedAnnotationIndex, annotations]);

  // EDIT-12 Gap 1 fix (Plan 12-03): track pending optimistic rotation so the
  // cleanup useEffect (below) can clear visualTransform once the persisted
  // annotation angle catches up. Stored in a ref (not state) so setting it
  // does not trigger a re-render.
  const pendingOptimisticRotationRef = useRef(null);

  const handleRotationInputCommit = useCallback((annotationIndex, newAngle) => {
    if (annotationIndex === null || annotationIndex === undefined) return;

    if (typeof annotationIndex === 'string' && annotationIndex.startsWith('survey:')) {
      const annotationId = annotationIndex.slice('survey:'.length);
      const surveyMarker = Array.isArray(surveyMarkers)
        ? surveyMarkers.find((entry) => entry?.annotationId === annotationId)
        : null;
      if (!surveyMarker) return;
      const nextBounds = normalizeSurveyMarkerBoundsValue({
        x: surveyMarker.x,
        y: surveyMarker.y,
        width: surveyMarker.width,
        height: surveyMarker.height,
        angle: newAngle,
      });
      onUpdateSurveyMarkerBounds?.(pageNumber, annotationId, nextBounds, {
        action: 'rotate',
      });
      setSurveyMarkerPreviewBounds(null);
      return;
    }

    // EDIT-12 Gap 1 fix: optimistic visual paint FIRST — cheap SVG transform
    // that makes the shape appear at the new angle on the next frame. This
    // matches the drag-rotate pattern (useSVGInteraction.js handlePointerMove
    // rotate branch) where visualTransform.rotate is set on every tick and
    // onSaveAnnotations only fires on pointerup. Drag feels instant because
    // the user sees the optimistic paint before the heavy save pipeline runs.
    // Typed-commit lag (UAT Gap 1) came from skipping this step and going
    // straight to onSaveAnnotations, which runs history fingerprinting +
    // JSON.stringify + deep-compare before React can re-render.
    // UX 2026-04-20: counters don't rotate via obj.angle — their pill value
    // maps to data.pointerAngle (with a -90° offset so the pill reads 0
    // when the nub points up). Skip the optimistic visual paint for
    // counters since there's no rotation transform to mirror; just commit.
    const targetObj = annotations?.objects?.[annotationIndex];
    const isCounterTarget = targetObj?.data?.type === 'counter';
    if (!isCounterTarget) {
      applyOptimisticRotation(annotationIndex, newAngle);
      pendingOptimisticRotationRef.current = { annotationIndex, angle: newAngle };
    }

    // Existing heavy save path — unchanged. Runs in parallel with the optimistic
    // paint; when the persisted annotation eventually reflects the new angle,
    // the cleanup useEffect below clears visualTransform.
    const updatedAnnotations = clonePage(annotations, [annotationIndex]);
    if (!updatedAnnotations.objects?.[annotationIndex]) {
      pendingOptimisticRotationRef.current = null;
      clearOptimisticRotation();
      return;
    }
    if (isCounterTarget) {
      const newPointerAngle = ((newAngle - 90) % 360 + 360) % 360;
      const prevData = updatedAnnotations.objects[annotationIndex].data || {};
      updatedAnnotations.objects[annotationIndex].data = {
        ...prevData,
        pointerAngle: newPointerAngle,
      };
    } else {
      updatedAnnotations.objects[annotationIndex].angle = newAngle;
    }
    onSaveAnnotations(updatedAnnotations, {
      source: 'rotation-input',
      action: 'rotate',
      checkpointPolicy: 'normal',
    });
  }, [
    annotations,
    onSaveAnnotations,
    applyOptimisticRotation,
    clearOptimisticRotation,
    onUpdateSurveyMarkerBounds,
    pageNumber,
    surveyMarkers,
  ]);

  // Nightly 'properties-panel': the panel's typed R turns the one picked mark
  // (the degree box's own commit) and its typed W / H resize a box mark.
  const transformTargetRef = useRef(null);
  // keysLive: one page mark is the whole pick (a callout or Survey Marker
  // with it makes a group, which the turn / scale keys leave alone).
  const pickedCalloutCount = selectedCalloutIds ? (selectedCalloutIds.size ?? selectedCalloutIds.length ?? 0) : 0;
  transformTargetRef.current = {
    selectedAnnotationIndex, selectedIds, annotations, onSaveAnnotations, handleRotationInputCommit, pageNumber,
    keysLive: isTabActive && editingAnnotationIndex == null && !editingCalloutId
      && selectedIds.size === 1 && pickedCalloutCount === 0 && selectedSurveyMarkerIds.size === 0,
  };
  useEffect(() => {
    const onTransform = (event) => {
      const detail = event?.detail || {};
      const t = transformTargetRef.current;
      if (!t || Number(detail.pageNumber) !== Number(t.pageNumber)) return;
      if (typeof document !== 'undefined' && document.body?.getAttribute('data-readonly') === 'true') return;
      if (detail.op === 'recolour') {
        // "Selected colors": every picked mark on this page that uses the
        // colour takes the new one, in one save (one Undo step). Locked
        // marks keep theirs.
        const objects = t.annotations?.objects || [];
        let updated = null;
        for (const i of t.selectedIds || []) {
          const object = objects[i];
          if (!object || object.locked || isUserLocked(object) || (!canMoveAnnotation(object) && object.data?.type !== 'text-markup')) continue;
          const next = recolourObject(object, detail.from, detail.to);
          if (!next) continue;
          updated = updated || clonePage(t.annotations);
          updated.objects[i] = next;
        }
        if (updated) t.onSaveAnnotations(updated, { source: 'properties-panel', action: 'recolour', checkpointPolicy: 'normal' });
        return;
      }
      if (detail.op === 'note') {
        // Nightly 'mark-note': every picked mark takes the typed note (blank
        // clears it), in one save. Locked marks keep theirs.
        const objects = t.annotations?.objects || [];
        let updated = null;
        for (const i of t.selectedIds || []) {
          const object = objects[i];
          if (!object || object.locked || !canMoveAnnotation(object)) continue;
          const next = withMarkNote(object, detail.text);
          if (!next) continue;
          updated = updated || clonePage(t.annotations);
          updated.objects[i] = next;
        }
        if (updated) t.onSaveAnnotations(updated, { source: 'properties-panel', action: 'note', checkpointPolicy: 'normal' });
        return;
      }
      if (detail.op === 'subject') {
        // Nightly 'mark-subject': every picked mark takes the typed subject
        // (blank clears it), in one save. Locked marks keep theirs.
        const objects = t.annotations?.objects || [];
        let updated = null;
        for (const i of t.selectedIds || []) {
          const object = objects[i];
          if (!object || object.locked || !canMoveAnnotation(object)) continue;
          const next = withMarkSubject(object, detail.text);
          if (!next) continue;
          updated = updated || clonePage(t.annotations);
          updated.objects[i] = next;
        }
        if (updated) t.onSaveAnnotations(updated, { source: 'properties-panel', action: 'subject', checkpointPolicy: 'normal' });
        return;
      }
      const index = t.selectedAnnotationIndex;
      const object = Number.isInteger(index) ? t.annotations?.objects?.[index] : null;
      // A user lock (data.lockedBy) holds here too, as it does for nudge and
      // the turn / scale keys.
      if (!object || object.locked || !canMoveAnnotation(object)) return;
      if (detail.op === 'turn' && canTypeTurn(object)) {
        t.handleRotationInputCommit(index, Number(detail.angle) || 0);
      } else if (detail.op === 'ending') {
        // Nightly 'line-endings': one end's head from Drawboard's grid.
        const next = setLineEndingOn(object, detail.side, detail.style);
        if (!next) return;
        const updated = clonePage(t.annotations);
        updated.objects[index] = next;
        t.onSaveAnnotations(updated, { source: 'properties-panel', action: 'line-ending', checkpointPolicy: 'normal' });
      } else if (detail.op === 'size') {
        const next = resizeObjectTo(object, detail.field, detail.value);
        if (!next) return;
        const updated = clonePage(t.annotations);
        updated.objects[index] = next;
        t.onSaveAnnotations(updated, { source: 'properties-panel', action: 'resize', checkpointPolicy: 'normal' });
      }
    };
    window.addEventListener(TRANSFORM_SELECTION_EVENT, onTransform);
    return () => window.removeEventListener(TRANSFORM_SELECTION_EVENT, onTransform);
  }, []);

  // Nightly 'turn-scale-keys' (Drawboard KS-01 / 02): Ctrl / Cmd + Left /
  // Right turn the one picked mark, Ctrl / Cmd + Up / Down scale a box mark.
  // Each press is one save and one Undo step.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.defaultPrevented || !isFeatureOn('turn-scale-keys')) return;
      const step = turnScaleKeyStep(e);
      if (!step) return;
      if (typeof document !== 'undefined') {
        if (isTypingTarget(document.activeElement)) return;
        if (document.body?.getAttribute('data-readonly') === 'true') return;
      }
      const t = transformTargetRef.current;
      if (!t?.keysLive) return; // a tab behind, a mark being edited, or a group
      const index = t.selectedAnnotationIndex;
      const object = Number.isInteger(index) ? t.annotations?.objects?.[index] : null;
      if (!object) return;
      // The keys belong to the pick from here on, even when this mark cannot
      // take them (a counter's body, a locked mark): Cmd + Left / Right would
      // otherwise send the browser Back / Forward.
      e.preventDefault();
      if (object.locked || !canMoveAnnotation(object)) return;
      if (step.op === 'turn') {
        if (!canTypeTurn(object)) return;
        const pending = pendingOptimisticRotationRef.current;
        const base = pending?.annotationIndex === index ? Number(pending.angle) : Number(object.angle);
        t.handleRotationInputCommit(index, wrapDegrees((Number.isFinite(base) ? base : 0) + step.by) ?? 0);
        return;
      }
      const next = scaleObjectBy(object, step.factor);
      if (!next) return;
      const updated = clonePage(t.annotations);
      updated.objects[index] = next;
      t.onSaveAnnotations(updated, { source: 'turn-scale-keys', action: 'resize', checkpointPolicy: 'normal' });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // EDIT-12 Gap 1 fix (Plan 12-03): clear the optimistic visualTransform
  // once the persisted annotation angle catches up to the pending commit.
  // This is the counterpart to the optimistic set in handleRotationInputCommit.
  //
  // We round both angles to integers before comparing because the input UI
  // only displays/accepts integer degrees (per 12-CONTEXT.md "Integer degrees
  // only"); the persisted angle may be a float from drag-rotate or from
  // prior edits. Rounding avoids a false "still pending" state when the
  // stored angle is e.g. 135.0000001.
  //
  // Running on `annotations` prop change means this fires on the React
  // render that includes the new angle — exactly the moment the optimistic
  // paint becomes redundant and can be cleared. We do NOT read or write
  // visualTransform directly here (it's owned by useSVGInteraction);
  // clearOptimisticRotation() routes through the hook's setter.
  useEffect(() => {
    const pending = pendingOptimisticRotationRef.current;
    if (!pending) return;
    const persistedObj = annotations?.objects?.[pending.annotationIndex];
    if (!persistedObj) {
      pendingOptimisticRotationRef.current = null;
      clearOptimisticRotation();
      return;
    }
    const persistedAngle = persistedObj.angle || 0;
    if (Math.round(persistedAngle) === Math.round(pending.angle)) {
      pendingOptimisticRotationRef.current = null;
      clearOptimisticRotation();
    }
  }, [annotations, clearOptimisticRotation]);

  const handleRotationInputCancel = useCallback(() => {
    // EDIT-12 Gap 1 fix (Plan 12-03): drop any in-flight optimistic paint on
    // Escape. Prevents a brief visual flash if the user types + Enter and
    // then Escape in quick succession.
    if (pendingOptimisticRotationRef.current) {
      pendingOptimisticRotationRef.current = null;
      clearOptimisticRotation();
    }
    setSurveyMarkerPreviewBounds(null);
    // No-op otherwise — input handles its own state revert. Parent doesn't
    // track typed value. Escape simply blurs the input and the displayed
    // angle snaps back to props.angle (the persisted value).
  }, [clearOptimisticRotation]);

  const commitCounterHandlePreview = useCallback((preview) => {
    if (!preview || preview.annotationIndex == null) return;
    const currentAnnotations = annotationsRef.current;
    const currentObj = currentAnnotations?.objects?.[preview.annotationIndex];
    if (currentObj?.data?.type !== 'counter') return;
    const currentAngle = Number(currentObj.data?.pointerAngle ?? 225);
    const nextAngle = Number(preview.pointerAngle);
    if (!Number.isFinite(nextAngle)) return;
    if (Math.abs(currentAngle - nextAngle) < 0.001) return;

    const updatedAnnotations = clonePage(currentAnnotations, [preview.annotationIndex]);
    const targetObj = updatedAnnotations.objects?.[preview.annotationIndex];
    if (!targetObj) return;
    targetObj.data = { ...(targetObj.data || {}), pointerAngle: nextAngle };
    onSaveAnnotations(updatedAnnotations, {
      source: 'counter:rotate-commit',
      action: 'counter-rotate',
      checkpointPolicy: 'normal',
    });
  }, [onSaveAnnotations]);

  useEffect(() => {
    const preview = counterHandlePreviewRef.current;
    if (!preview) return;
    if (selectedIds?.has?.(preview.annotationIndex)) return;
    if (!preview.committed) commitCounterHandlePreview(preview);
    counterHandlePreviewRef.current = null;
    setCounterHandlePreview(null);
  }, [commitCounterHandlePreview, selectedIds]);

  // A finished turn is saved on release; its preview stays only until the
  // saved angle comes back, so the pin never blinks to its old angle.
  useEffect(() => {
    if (!counterHandlePreviewRef.current?.committed || counterRotateDragRef.current) return;
    counterHandlePreviewRef.current = null;
    setCounterHandlePreview(null);
  }, [annotations]);

  // Issue 4 flicker fix: handleRotationInputHoverChange is a child callback,
  // so its identity matters — every reference change invalidates the child's
  // useCallback chains that depend on onHoverChange. Read rotInputVisible
  // and isRotating via refs so this callback is STABLE across visibility
  // and rotation changes.
  const isRotatingRef = useRef(false);
  useEffect(() => {
    isRotatingRef.current = isRotating || isSurveyMarkerRotating;
  }, [isRotating, isSurveyMarkerRotating]);

  const dismissRotationInput = useCallback(() => setRotInputVisibleDbg(false, 'press elsewhere'), [setRotInputVisibleDbg]);

  const handleRotationInputHoverChange = useCallback((hovered) => {
    if (typeof window !== 'undefined' && window.__SVG_ROTATION_INPUT_DEBUG === true) {
      console.debug(`[SVGAnnotationLayer] pill onHoverChange(${hovered}) visibleRef=${rotInputVisibleRef.current} rotatingRef=${isRotatingRef.current}`);
    }
    rotInputHoveredRef.current = hovered;
    if (hovered) {
      // Cancel grace timer if cursor entered the input itself — keeps the
      // pill open while the user is interacting with it.
      if (rotInputCloseTimerRef.current) {
        if (typeof window !== 'undefined' && window.__SVG_ROTATION_INPUT_DEBUG === true) {
          console.debug('[SVGAnnotationLayer] pill onHoverChange(true) — cancelling close timer');
        }
        clearTimeout(rotInputCloseTimerRef.current);
        rotInputCloseTimerRef.current = null;
      }
    } else {
      // UX: cursor left the input — start the same 500ms grace timer so
      // the user can travel back to the handle without dismissing the pill.
      // Suppressed during active rotation drag (drag overrides visibility).
      if (rotInputVisibleRef.current && !rotInputCloseTimerRef.current && !isRotatingRef.current) {
        if (typeof window !== 'undefined' && window.__SVG_ROTATION_INPUT_DEBUG === true) {
          console.debug('[SVGAnnotationLayer] pill onHoverChange(false) — scheduling 500ms grace');
        }
        rotInputCloseTimerRef.current = setTimeout(() => {
          // Same activeElement guard as the mtr-leave path — if the user is
          // currently typing in the pill input, never hide regardless of hover.
          const ae = document.activeElement;
          const focusedInPill = !!(ae && ae.closest && ae.closest('[data-rotation-input-field]'));
          if (focusedInPill) {
            if (typeof window !== 'undefined' && window.__SVG_ROTATION_INPUT_DEBUG === true) {
              console.debug('[SVGAnnotationLayer] grace timer expired but pill input is focused, NOT hiding');
            }
          } else if (!rotInputHoveredRef.current) {
            setRotInputVisibleDbg(false, '500ms grace expired (pill leave path)');
          } else {
            if (typeof window !== 'undefined' && window.__SVG_ROTATION_INPUT_DEBUG === true) {
              console.debug('[SVGAnnotationLayer] grace timer expired but cursor came back, NOT hiding');
            }
          }
          rotInputCloseTimerRef.current = null;
        }, 500);
      }
    }
    // No reactive deps — all state read via refs. setRotInputVisibleDbg is
    // already stable (useCallback with empty deps).
  }, [setRotInputVisibleDbg]);

  // ---------------------------------------------------------------------------
  // Helper: derive spaceId from regionId by searching through spaces data
  // ---------------------------------------------------------------------------
  const getSpaceIdForRegion = useMemo(() => {
    return (regionId) => {
      return getSpaceIdForRegionFromSpaces(regionId, spaces);
    };
  }, [spaces]);

  // ---------------------------------------------------------------------------
  // Filter SVG entries and collect indices eligible for selection chrome.
  // (Selection wrapping happens in render body to avoid useMemo invalidation
  //  on every selection/hover change)
  // ---------------------------------------------------------------------------
  const { filteredAnnotations, visibleAnnotationIndices } = useMemo(() => {
    const results = [];
    const visible = new Set();
    const filtered = { filteredAnnotations: results, visibleAnnotationIndices: visible };
    // 2026-05-03 — Viewport-culling fast exit. Off-window pages return an
    // empty render set so the SVG layer is mounted (preserving layout +
    // ref stability) but does no per-object work. The page gets its full
    // render the moment isPageInRenderWindow flips true on scroll.
    if (!isPageInRenderWindow) return filtered;
    const objects = Array.isArray(annotations?.objects)
      ? annotations.objects
      : [];

    // DIAG: log what the SVG layer receives for each page so we can
    // cross-reference with the [PDF-IMPORT] log. Only log when there's
    // a PDF-imported object to avoid noise on non-imported pages.
    // 2026-04-30: silenced — fires per-page on every memo recompute.
    // Re-enable per session via window.__DIAG_SVG_IMPORT_RECV = true.
    if (typeof window !== 'undefined' && window.__DIAG_SVG_IMPORT_RECV) {
      try {
        const hasPdfImported = objects.some((o) => o?.isPdfImported);
        if (hasPdfImported) {
          svgAnnotationDebug(`[SVG-RENDER] Page ${pageNumber} received ${objects.length} objects`,
            objects.map((o, i) => ({
              i,
              type: o?.type,
              pdfId: o?.pdfAnnotationId,
              text: typeof o?.text === 'string' ? o.text.slice(0, 30) : undefined,
              visible: o?.visible,
              isPdfImported: o?.isPdfImported,
              left: o?.left,
              top: o?.top,
              width: o?.width,
              height: o?.height,
            }))
          );
        }
      } catch (e) {
        console.warn('[SVG-RENDER] diag log failed', e);
      }
    }

    if (objects.length === 0) return filtered;

    // Diagnostic summary for user-shared logs. This answers: did this page
    // render authored curved/line-only filled outlines, open stroked ink, or
    // duplicate path geometry? Keep it aggregate-only so dense pages do not
    // spam thousands of per-path records.
    if (typeof window !== 'undefined' && window.__SVG_PATH_RENDER_DIAG === true) {
      try {
        const pathStats = {
          pageNumber,
          inputObjects: objects.length,
          pathCount: 0,
          filledCurved: 0,
          filledLineOnly: 0,
          openStrokedCurved: 0,
          openStrokedLineOnly: 0,
          exactDuplicateGroups: 0,
          bboxDuplicateGroups: 0,
          sampleProblemPaths: [],
        };
        const exactGroups = new Map();
        const bboxGroups = new Map();
        objects.forEach((candidate, idx) => {
          if (String(candidate?.type || '').toLowerCase() !== 'path' || !Array.isArray(candidate?.path)) return;
          pathStats.pathCount += 1;
          const attrs = renderPathToSvgAttrs(candidate);
          const d = renderPathToSvgD(candidate, attrs);
          const hasC = /\bC\b/.test(d);
          const hasQ = /\bQ\b/.test(d);
          const hasL = /\bL\b/.test(d);
          const isFilled = attrs.stroke === 'none' && attrs.fill && attrs.fill !== 'none';
          const isStroked = attrs.stroke && attrs.stroke !== 'none';
          if (isFilled && (hasC || hasQ)) pathStats.filledCurved += 1;
          else if (isFilled) {
            pathStats.filledLineOnly += 1;
            if (pathStats.sampleProblemPaths.length < 8) {
              pathStats.sampleProblemPaths.push({
                idx,
                kind: 'filled-line-only',
                id: candidate?.id || candidate?.data?.id || candidate?.pdfAnnotationId || null,
                fill: attrs.fill,
                stroke: attrs.stroke,
                strokeWidth: attrs.strokeWidth,
                commands: { hasC, hasQ, hasL },
                dHead: d.slice(0, 120),
              });
            }
          } else if (isStroked && (hasC || hasQ)) pathStats.openStrokedCurved += 1;
          else if (isStroked) {
            pathStats.openStrokedLineOnly += 1;
            if (pathStats.sampleProblemPaths.length < 8) {
              pathStats.sampleProblemPaths.push({
                idx,
                kind: 'open-stroked-line-only',
                id: candidate?.id || candidate?.data?.id || candidate?.pdfAnnotationId || null,
                stroke: attrs.stroke,
                strokeWidth: attrs.strokeWidth,
                vectorEffect: attrs.vectorEffect || null,
                commands: { hasC, hasQ, hasL },
                dHead: d.slice(0, 120),
              });
            }
          }
          const exactKey = `${attrs.fill}|${attrs.stroke}|${Math.round(candidate.left || 0)}|${Math.round(candidate.top || 0)}|${d}`;
          exactGroups.set(exactKey, (exactGroups.get(exactKey) || 0) + 1);
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const seg of candidate.path || []) {
            for (let j = 1; j + 1 < seg.length; j += 2) {
              const x = Number(seg[j]);
              const y = Number(seg[j + 1]);
              if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
            }
          }
          if (Number.isFinite(minX) && Number.isFinite(minY)) {
            const bboxKey = [
              attrs.fill,
              attrs.stroke,
              Math.round(candidate.left || 0),
              Math.round(candidate.top || 0),
              Math.round(maxX - minX),
              Math.round(maxY - minY),
            ].join('|');
            bboxGroups.set(bboxKey, (bboxGroups.get(bboxKey) || 0) + 1);
          }
        });
        pathStats.exactDuplicateGroups = [...exactGroups.values()].filter((count) => count > 1).length;
        pathStats.bboxDuplicateGroups = [...bboxGroups.values()].filter((count) => count > 1).length;
        if (!window.__diagSVGPathRenderStats) window.__diagSVGPathRenderStats = {};
        window.__diagSVGPathRenderStats[pageNumber] = pathStats;
        if (pathStats.pathCount > 0) {
          svgAnnotationDebug('[SVGPathRenderStats] ' + JSON.stringify(pathStats));
        }
      } catch (diagErr) {
        console.warn('[SVGPathRenderStats] failed ' + (diagErr?.message || String(diagErr)));
      }
    }

    // Compute region overlay state for this page
    let isOverlayEnabledForThisPage = false;
    if (activeRegions !== null && selectedSpaceId && isRegionOverlayEnabled) {
      const space = spaces?.find((s) => s.id === selectedSpaceId);
      if (space) {
        const page = space.assignedPages?.find((p) => p.pageId === pageNumber);
        if (page) {
          isOverlayEnabledForThisPage = isRegionOverlayEnabled(selectedSpaceId, pageNumber, page);
        }
      }
    }
    const hasActiveRegions =
      activeRegions !== null &&
      Array.isArray(activeRegions) &&
      activeRegions.some((region) => region && typeof region === 'object') &&
      isOverlayEnabledForThisPage;

    let count = 0;
    // Diagnostics: count each drop reason so the tool-switch probe can report
    // why the SVG layer dropped certain annotations (vs the eraser path).
    const dropReasons = {
      nullOrHiddenFlag: [],
      layerHidden: [],
      spaceMismatch: [],
      surveyHidden: [],
      scopedRegionHidden: [],
      pageScopedHidden: [],
      noElementDispatched: [],
      maxPreviewCap: [],
      // Bug 1 diag (2026-04-30): track every fabric object that the skip-guard
      // dropped because it carries a annotationId. This bucket should match the
      // count of survey markers rendered through the dedicated memo. If a
      // survey marker ID appears in the layer WITHOUT an entry here, it
      // means the deserializer-stamp regression is back and the same surveyMarker
      // is rendering twice. Inspect via window.__diagSVGFilterStats[page].
      surveyMarkerSkip: [],
    };

    // UX: in eraser mode the SVG layer renders every imported annotation,
    // not just textboxes. The App.jsx wrapper stays visible in eraser mode,
    // and the FabricEraserCanvas layer above it hides each imported object
    // with opacity: 0 (see FabricEraserCanvas.jsx imported-override block)
    // — so the SVG <g> underneath is the sole visual truth. This is the
    // Phase 2 extension of the 2026-04-10 rasterizer-mismatch structural
    // fix: it eliminates the ~0.16px per-edge shift on tool switch and
    // gives us smooth eraser-mode zoom for free (SVG viewBox is GPU-
    // composited while Fabric's ResizeObserver redraw happens invisibly).
    // No early-skip gate here — the filter renders in eraser mode
    // identically to selector mode.

    // 2026-05-03 — Per-page render cap removed. UX: a hard ceiling that
    // silently drops drawings is unacceptable for a PDF annotation app —
    // Adobe / Drawboard render every stroke. If a heavy page feels laggy
    // the right answer is viewport-only painting (skip drawings outside
    // the visible scroll window), not a hard cap. Tracked as follow-up.
    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      if (!obj) {
        dropReasons.nullOrHiddenFlag.push(i);
        continue;
      }
      // Skip legacy survey-marker rects baked into pageAnnotations by PAL
      // (they carry a annotationId). They now render through the dedicated
      // surveyMarkerElements memo below so surveyMarkers state stays
      // the single source of truth for survey markers.
      if (obj.annotationId) {
        // Bug 1 diag — track every skip so the user can compare against the
        // surveyMarkerElements render set; a mismatch means the de-
        // serializer regression is back and the same surveyMarker is rendering
        // twice (darker on second device).
        dropReasons.surveyMarkerSkip.push({ i, annotationId: obj.annotationId });
        continue;
      }
      // obj.visible is a transient Fabric runtime flag used by PAL to hide
      // non-survey annotations while survey mode is active. Fabric's toJSON
      // serializes it, so the survey-mode hide would persist into the saved
      // annotations and keep regular annotations invisible after exiting
      // survey mode. Visibility is owned by the three-layer filter below
      // (showSurveyPanel + selectedModuleId + space/region), not by this
      // persisted flag — so ignore it here.

      // --- Layer visibility check ---
      const layer = obj.layer || 'native';
      if (layerVisibility && layerVisibility[layer] === false) {
        dropReasons.layerHidden.push({ i, layer });
        continue;
      }
      // Layers panel: marks on a hidden layer neither draw nor hit-test (the
      // selectable set is built from these rendered entries).
      if (isOnHiddenLayer(obj, hiddenLayerIds)) {
        dropReasons.layerHidden.push({ i, layer: obj.layerId || 'default' });
        continue;
      }

      // --- Three-layer filtering (ported from PAL lines 8625-8840) ---
      const visibilityScope = getAnnotationVisibilityScope({
        moduleId: obj.moduleId,
        regionId: obj.regionId
      });
      const isScopedRegionAnnotation =
        visibilityScope === ANNOTATION_VISIBILITY_SCOPE.REGION ||
        visibilityScope === ANNOTATION_VISIBILITY_SCOPE.SURVEY_REGION;
      const derivedSpaceId = isScopedRegionAnnotation ? getSpaceIdForRegion(obj.regionId) : null;

      // 1. Space matching
      let matchesSpace = true;
      if (hasActiveRegions && !isScopedRegionAnnotation) {
        matchesSpace = true;
      } else if (isScopedRegionAnnotation && derivedSpaceId !== null) {
        matchesSpace = activeSpaceId !== null && derivedSpaceId === activeSpaceId;
      } else {
        matchesSpace = true;
      }

      // 2. Survey visibility
      const surveyAnnotationVisible = isAnnotationVisibleInSurveyMode({
        moduleId: obj.moduleId,
        regionId: obj.regionId,
        showSurveyPanel,
        selectedModuleId,
        annotation: obj,
      });

      // 3. Scoped region visibility
      let scopedRegionAnnotationVisible = true;
      if (isScopedRegionAnnotation) {
        if (derivedSpaceId === null) {
          scopedRegionAnnotationVisible = false;
        } else if (activeSpaceId === null) {
          scopedRegionAnnotationVisible = false;
        } else if (hasActiveRegions) {
          scopedRegionAnnotationVisible = true;
        } else if (activeRegionId !== null) {
          scopedRegionAnnotationVisible = obj.regionId === activeRegionId;
        } else {
          scopedRegionAnnotationVisible = false;
        }
      }

      // 4. Page-level visibility controls for canvas-scoped vs survey-scoped annotations.
      let pageScopedAnnotationVisible = true;
      if (!isScopedRegionAnnotation && selectedSpaceId !== null) {
        pageScopedAnnotationVisible = isAnnotationVisibleByPageControl({
          scope: visibilityScope,
          canvasVisible: getCanvasAnnotationVisibilityState
            ? getCanvasAnnotationVisibilityState(selectedSpaceId, pageNumber)
            : true,
          surveyVisible: getSurveyAnnotationVisibilityState
            ? getSurveyAnnotationVisibilityState(selectedSpaceId, pageNumber)
            : true
        });
      }

      // 5. Final visibility
      const isVisible =
        matchesSpace &&
        surveyAnnotationVisible &&
        scopedRegionAnnotationVisible &&
        pageScopedAnnotationVisible;

      if (!isVisible) {
        if (!matchesSpace) dropReasons.spaceMismatch.push({ i, derivedSpaceId, activeSpaceId });
        else if (!surveyAnnotationVisible) dropReasons.surveyHidden.push({ i, moduleId: obj.moduleId, selectedModuleId, showSurveyPanel });
        else if (!scopedRegionAnnotationVisible) dropReasons.scopedRegionHidden.push({ i, regionId: obj.regionId, activeSpaceId, activeRegionId });
        else if (!pageScopedAnnotationVisible) dropReasons.pageScopedHidden.push({ i, scope: visibilityScope });
        continue;
      }

      // Match PAL interaction rules:
      // - Background annotations stay visible in a space when the lightbulb is on,
      //   but they are not selectable/editable.
      // - Region-scoped annotations remain interactive only inside the active space.
      // w52: one shared rule (annotationFamilyRules) — callouts use it too.
      const isObjectInteractive = isInteractiveForActiveSpace({
        activeSpaceId,
        isScopedRegionAnnotation,
        derivedSpaceId,
      });

      // --- Type dispatch ---
      const objectType = String(obj.type || '').toLowerCase();
      let element = null;

      if (obj.data && obj.data.type === 'text-markup') {
        element = renderTextMarkup(obj, i);
        if (obj.data.markupType === 'highlight' && obj.data.overlapMode === 'uniform' && element) {
          element = cloneElement(element, { opacity: 0, 'data-uniform-hit-source': 'true' });
        }
      } else if (obj.data && obj.data.type === 'counter') {
        if (window.__COUNTER_SVG_DIAG) {
          svgAnnotationDebug(`[Counter SVG p${pageNumber}] dispatching renderCounter — i=${i}, displayNumber=${obj.data.displayNumber}, fill=${obj.fill}, numberColor=${obj.data.numberColor || 'unset'}, left=${obj.left}, top=${obj.top}, radius=${obj.radius}`);
        }
        element = renderCounter(obj, i);
      } else if (obj.data && obj.data.type === 'callout') {
        // Callouts render via the dedicated `filteredCallouts` loop (purpose-built
        // for the leader-line + textbox shape, with interaction + live preview) —
        // NOT the generic shared dispatch. Like the Counter tool, a callout is a
        // complex multi-part annotation that needs its own renderer; routing it
        // through the generic path dropped its interactivity and live preview.
        // Callout objects live in annotationsByPage ONLY for the unified Supabase
        // persistence path. Skip them here explicitly: must precede the `group`
        // branch below (line1/line2 are type:'line', so `hasLineChild` would
        // otherwise paint a callout as a stray arrow → double-render). Flag-OFF
        // there are no callout objects in annotationsByPage, so this never matches.
        element = null;
      } else if (objectType === 'path' && Array.isArray(obj.path) && obj.path.length > 0) {
        element = renderPath(obj, i);
      } else if (isPdfStampProxy(obj)) {
        element = <image {...getPdfStampProxySvgProps(obj)} {...lightInkPicture(obj)} data-pdf-stamp-proxy="true" data-symbol-stamp={isSymbolStamp(obj) ? obj.data.symbolStamp.id : undefined} />;
      } else if (objectType === 'rect') {
        element = renderRect(obj, i);
      } else if (objectType === 'line') {
        element = renderLine(obj, i);
      } else if (
        objectType === 'group' &&
        Array.isArray(obj.objects) &&
        obj.objects.length > 0
      ) {
        // fabric 7: toObject() emits capitalized types ('Line'), so a group
        // that round-trips through the eraser/edit canvases saves capitalized
        // children while legacy saves stay lowercase — compare case-insensitively.
        const hasLineChild = obj.objects.some(
          (o) => o && ['line', 'polyline', 'path'].includes(String(o.type || '').toLowerCase())
        );
        if (hasLineChild) {
          element = renderArrow(obj, i);
        }
      } else if (objectType === 'circle' || objectType === 'ellipse') {
        element = renderEllipse(obj, i);
      } else if (
        objectType === 'polygon' &&
        Array.isArray(obj.points) &&
        obj.points.length > 0
      ) {
        // PDF-imported polygons arrive with points[] but no path/objects —
        // needed so imported Polygon annotations render at parity with the
        // FabricEraserCanvas (which native-enlivens the same JSON).
        element = renderPolygon(obj, i);
      } else if (
        objectType === 'polyline' &&
        Array.isArray(obj.points) &&
        obj.points.length > 0
      ) {
        // Same fix as polygon, for open PolyLine annotations from the PDF.
        element = renderPolyline(obj, i);
      } else if (
        objectType === 'textbox' ||
        objectType === 'i-text' ||
        objectType === 'text'
      ) {
        element = renderText(obj, i);
      }

      if (element) {
        results.push({ obj, index: i, element, isObjectInteractive });
        visible.add(i);
        count++;
      } else if (isObjectInteractive && obj.isPdfImported && obj.data?.markupType === 'link'
        && buildTextMarkupLinkRegions([obj], { width, height }).length) {
        // TextMarkupLinkLayer owns imported links. They have no SVG paint,
        // but a visible link still needs its selection box or range handles.
        visible.add(i);
      } else {
        dropReasons.noElementDispatched.push({ i, type: objectType, hasPath: Array.isArray(obj?.path), hasObjects: Array.isArray(obj?.objects) });
      }
    }

    // Diagnostics sink: stash the drop reasons on window for the tool-switch
    // capture to pick up. Only stored — not logged per-object — to avoid spam.
    if (typeof window !== 'undefined') {
      if (!window.__diagSVGFilterStats) window.__diagSVGFilterStats = {};
      window.__diagSVGFilterStats[pageNumber] = {
        inputCount: objects.length,
        renderedCount: results.length,
        dropReasons: {
          nullOrHiddenFlag: dropReasons.nullOrHiddenFlag.length,
          layerHidden: dropReasons.layerHidden.length,
          spaceMismatch: dropReasons.spaceMismatch.length,
          surveyHidden: dropReasons.surveyHidden.length,
          scopedRegionHidden: dropReasons.scopedRegionHidden.length,
          pageScopedHidden: dropReasons.pageScopedHidden.length,
          noElementDispatched: dropReasons.noElementDispatched.length,
          maxPreviewCap: dropReasons.maxPreviewCap.length,
          surveyMarkerSkip: dropReasons.surveyMarkerSkip.length,
        },
        dropDetails: dropReasons,
      };
    }

    return filtered;
  }, [
    annotations?.objects,
    pageNumber,
    selectedModuleId,
    showSurveyPanel,
    selectedSpaceId,
    activeSpaceId,
    activeRegions,
    activeRegionId,
    spaces,
    getCanvasAnnotationVisibilityState,
    getSurveyAnnotationVisibilityState,
    isRegionOverlayEnabled,
    layerVisibility,
    hiddenLayerIds,
    getSpaceIdForRegion,
    activeTool,
    editingAnnotationIndex,
    isPageInRenderWindow,
    width,
    height,
    lightInkPicture,
  ]);

  useLayoutEffect(() => {
    renderedAnnotationEntriesRef.current = Array.isArray(filteredAnnotations)
      ? filteredAnnotations.filter((entry) => entry?.isObjectInteractive)
      : [];
    visibleAnnotationObjectsRef.current = Array.isArray(filteredAnnotations)
      ? filteredAnnotations.map((entry) => entry.obj)
      : [];
    if (typeof window !== 'undefined') {
      if (!window.__renderedAnnotationRegistry) window.__renderedAnnotationRegistry = {};
      window.__renderedAnnotationRegistry[pageNumber] = renderedAnnotationEntriesRef.current.map((entry) => ({
        index: entry.index,
        id: entry.obj?.id || null,
        fabricId: entry.obj?.data?.fabricId || null,
        annotationId: entry.obj?.annotationId || entry.obj?.data?.annotationId || null,
        type: entry.obj?.type || null,
        tool: entry.obj?.tool || null,
        dataType: entry.obj?.data?.type || null,
        moduleId: entry.obj?.moduleId || null,
        regionId: entry.obj?.regionId || null,
        spaceId: entry.obj?.spaceId || null,
      }));
    }
  }, [filteredAnnotations, pageNumber]);

  // ---------------------------------------------------------------------------
  // Survey marker rects — synthesized from the surveyMarkers prop and
  // filtered through the same three-layer visibility rules as annotation
  // objects. They are also selectable/editable through a lightweight SVG path
  // because they live in surveyMarkers, not annotations.objects.
  // ---------------------------------------------------------------------------
  const surveyMarkerElements = useMemo(() => {
    if (!Array.isArray(surveyMarkers) || surveyMarkers.length === 0) return [];

    let isOverlayEnabledForThisPage = false;
    if (activeRegions !== null && selectedSpaceId && isRegionOverlayEnabled) {
      const space = spaces?.find((s) => s.id === selectedSpaceId);
      if (space) {
        const page = space.assignedPages?.find((p) => p.pageId === pageNumber);
        if (page) {
          isOverlayEnabledForThisPage = isRegionOverlayEnabled(selectedSpaceId, pageNumber, page);
        }
      }
    }
    const hasActiveRegions =
      activeRegions !== null &&
      Array.isArray(activeRegions) &&
      activeRegions.some((region) => region && typeof region === 'object') &&
      isOverlayEnabledForThisPage;

    const elements = [];
    const dropReasons = {
      nullSurveyMarker: [],
      spaceMismatch: [],
      surveyHidden: [],
      scopedRegionHidden: [],
      pageScopedHidden: [],
    };
    for (let i = 0; i < surveyMarkers.length; i++) {
      const h = surveyMarkers[i];
      if (!h) {
        dropReasons.nullSurveyMarker.push({ i });
        continue;
      }

      const visibilityScope = getAnnotationVisibilityScope({
        moduleId: h.moduleId,
        regionId: h.regionId,
      });
      const isScopedRegionAnnotation =
        visibilityScope === ANNOTATION_VISIBILITY_SCOPE.REGION ||
        visibilityScope === ANNOTATION_VISIBILITY_SCOPE.SURVEY_REGION;
      const derivedSpaceId = isScopedRegionAnnotation ? getSpaceIdForRegion(h.regionId) : null;

      let matchesSpace = true;
      if (hasActiveRegions && !isScopedRegionAnnotation) {
        matchesSpace = true;
      } else if (isScopedRegionAnnotation && derivedSpaceId !== null) {
        matchesSpace = activeSpaceId !== null && derivedSpaceId === activeSpaceId;
      }

      const surveyAnnotationVisible = isAnnotationVisibleInSurveyMode({
        moduleId: h.moduleId,
        regionId: h.regionId,
        showSurveyPanel,
        selectedModuleId
      });

      let scopedRegionAnnotationVisible = true;
      if (isScopedRegionAnnotation) {
        if (activeSpaceId === null) {
          scopedRegionAnnotationVisible = false;
        } else if (hasActiveRegions) {
          scopedRegionAnnotationVisible = true;
        } else if (activeRegionId !== null) {
          scopedRegionAnnotationVisible = h.regionId === activeRegionId;
        } else {
          scopedRegionAnnotationVisible = false;
        }
      }

      let pageScopedAnnotationVisible = true;
      if (!isScopedRegionAnnotation && selectedSpaceId !== null) {
        pageScopedAnnotationVisible = isAnnotationVisibleByPageControl({
          scope: visibilityScope,
          canvasVisible: getCanvasAnnotationVisibilityState
            ? getCanvasAnnotationVisibilityState(selectedSpaceId, pageNumber)
            : true,
          surveyVisible: getSurveyAnnotationVisibilityState
            ? getSurveyAnnotationVisibilityState(selectedSpaceId, pageNumber)
            : true,
        });
      }

      const isVisible =
        matchesSpace &&
        surveyAnnotationVisible &&
        scopedRegionAnnotationVisible &&
        pageScopedAnnotationVisible;

      if (!isVisible) {
        const detail = {
          i,
          annotationId: h.annotationId || null,
          moduleId: h.moduleId || null,
          regionId: h.regionId || null,
          scope: visibilityScope,
          selectedModuleId,
          showSurveyPanel,
          derivedSpaceId,
          activeSpaceId,
          activeRegionId,
          pageNumber,
        };
        if (!matchesSpace) dropReasons.spaceMismatch.push(detail);
        else if (!surveyAnnotationVisible) dropReasons.surveyHidden.push(detail);
        else if (!scopedRegionAnnotationVisible) dropReasons.scopedRegionHidden.push(detail);
        else if (!pageScopedAnnotationVisible) dropReasons.pageScopedHidden.push(detail);
        continue;
      }

      const pseudoRect = {
        type: 'rect',
        annotationId: h.annotationId,
        left: h.x,
        top: h.y,
        width: h.width,
        height: h.height,
        fill: h.needsEntity ? 'transparent' : (h.color || 'rgba(255,235,59,0.25)'),
        stroke: h.needsEntity ? '#4A90E2' : 'transparent',
        strokeWidth: h.needsEntity ? 2 : 0,
        strokeDashArray: h.needsEntity ? [5, 5] : undefined,
        globalCompositeOperation: 'multiply',
        opacity: 1,
        scaleX: 1,
        scaleY: 1,
        angle: normalizeDegreesValue(h.angle),
      };
      elements.push({
        surveyMarker: h,
        bbox: pseudoRect,
        key: `survey-hl-${h.annotationId || i}`,
      });
    }
    if (typeof window !== 'undefined') {
      if (!window.__diagSurveyMarkerVisibilityStats) window.__diagSurveyMarkerVisibilityStats = {};
      window.__diagSurveyMarkerVisibilityStats[pageNumber] = {
        inputCount: surveyMarkers.length,
        renderedCount: elements.length,
        context: {
          selectedModuleId,
          showSurveyPanel,
          selectedSpaceId,
          activeSpaceId,
          activeRegionId,
          hasActiveRegions,
        },
        dropReasons: {
          nullSurveyMarker: dropReasons.nullSurveyMarker.length,
          spaceMismatch: dropReasons.spaceMismatch.length,
          surveyHidden: dropReasons.surveyHidden.length,
          scopedRegionHidden: dropReasons.scopedRegionHidden.length,
          pageScopedHidden: dropReasons.pageScopedHidden.length,
        },
        dropDetails: dropReasons,
      };
      if (window.__DIAG_SURVEY_REGION_VISIBILITY) {
        svgAnnotationDebug(
          `[SurveyMarkerVisibility p${pageNumber}] ` +
          JSON.stringify(window.__diagSurveyMarkerVisibilityStats[pageNumber])
        );
      }
    }
    return elements;
  }, [
    surveyMarkers,
    pageNumber,
    selectedModuleId,
    showSurveyPanel,
    selectedSpaceId,
    activeSpaceId,
    activeRegions,
    activeRegionId,
    spaces,
    getCanvasAnnotationVisibilityState,
    getSurveyAnnotationVisibilityState,
    isRegionOverlayEnabled,
    getSpaceIdForRegion,
  ]);

  // w53: the saved markers this page shows are the family members the hook
  // may pick with marquee / lasso and move with the selection.
  surveyMarkerMembersRef.current = surveyMarkerElements
    .filter((entry) => entry?.surveyMarker?.annotationId
      && !entry.surveyMarker.liveOverlay
      && (typeof isSurveyMarkerFamilyMember !== 'function'
        || isSurveyMarkerFamilyMember(entry.surveyMarker.annotationId)))
    .map((entry) => ({
      id: String(entry.surveyMarker.annotationId),
      box: {
        left: entry.bbox.left,
        top: entry.bbox.top,
        width: entry.bbox.width,
        height: entry.bbox.height,
        angle: entry.bbox.angle || 0,
      },
      stack: entry.surveyMarker.stack || null,
      // Owner ruling 2026-09-28: a user-locked marker stays put when the
      // selection it belongs to is dragged or nudged.
      locked: Boolean(entry.surveyMarker.lockedBy),
    }));

  // A selected marker the page stops showing (module switch, space change,
  // deleted) leaves the selection.
  useEffect(() => {
    if (selectedSurveyMarkerIds.size === 0) return;
    // (w53: one another screen is changing right now is look-only too.)
    const visible = new Set(surveyMarkerElements
      .filter((entry) => !entry?.surveyMarker?.liveOverlay)
      .map((entry) => entry?.surveyMarker?.annotationId));
    const kept = [...selectedSurveyMarkerIds].filter((id) => visible.has(id));
    if (kept.length !== selectedSurveyMarkerIds.size) {
      setSelectedSurveyMarkerIds(kept.length ? new Set(kept) : EMPTY_SURVEY_MARKER_IDS);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
    }
  }, [selectedSurveyMarkerIds, surveyMarkerElements]);

  // The marker pick starts empty, so a layer that mounts on another tool has
  // nothing to drop (a mount-time no-op set still re-rendered it, see
  // pagesWithReportedPick).
  const surveyMarkerResetSeenRef = useRef(false);
  useEffect(() => {
    const firstRun = !surveyMarkerResetSeenRef.current;
    surveyMarkerResetSeenRef.current = true;
    if (isSelectTool || firstRun) return;
    setSelectedSurveyMarkerId(null);
    setHoveredSurveyMarkerId(null);
    setSurveyMarkerPreviewBounds(null);
    surveyMarkerDragRef.current = null;
  }, [isSelectTool]);

  const deleteSelectedSurveyMarker = useCallback(() => {
    if (!selectedSurveyMarkerId) return;
    onDeleteSurveyMarker?.(selectedSurveyMarkerId);
    setSelectedSurveyMarkerId(null);
    setHoveredSurveyMarkerId(null);
    setSurveyMarkerPreviewBounds(null);
    surveyMarkerDragRef.current = null;
  }, [onDeleteSurveyMarker, selectedSurveyMarkerId]);

  // UX: w53 — Delete / Backspace with Survey Markers in a family selection
  // deletes those markers (one Undo step for the markers, the same ownership
  // rule as a single marker delete) and lets the marks' own Delete handler
  // run for the rest of the selection.
  useEffect(() => {
    if (!selectionKeysLive || selectedSurveyMarkerId || selectedSurveyMarkerIds.size === 0) return undefined;
    if (typeof onDeleteSurveyMarkers !== 'function') return undefined;
    // With marks selected too, the marks' Delete carries the markers (one
    // step, and nothing is deleted if its cross-author confirm is cancelled).
    if ((selectedIds?.size || 0) > 0) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (isTypingTarget(document.activeElement)) return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      const ids = [...selectedSurveyMarkerIds];
      setSelectedSurveyMarkerIds(EMPTY_SURVEY_MARKER_IDS);
      onDeleteSurveyMarkers(ids);
      if ((selectedIds?.size || 0) + calloutSelectionSize === 0) e.preventDefault();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectionKeysLive, selectedSurveyMarkerId, selectedSurveyMarkerIds, onDeleteSurveyMarkers, selectedIds, calloutSelectionSize]);

  useEffect(() => {
    if (!selectionKeysLive || !selectedSurveyMarkerId) return;

    const handleKeyDown = (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;

      const el = document.activeElement;
      if (el) {
        if (el.tagName === 'INPUT') return;
        if (el.tagName === 'TEXTAREA') return;
        if (el.isContentEditable === true) return;
        if (el.contentEditable === 'true') return;
      }

      e.preventDefault();
      e.stopPropagation();
      // w57: a nudge still waiting to save lands first (its own undo step).
      flushPendingNudges();
      deleteSelectedSurveyMarker();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [deleteSelectedSurveyMarker, selectionKeysLive, selectedSurveyMarkerId]);

  useLayoutEffect(() => {
    if (!pendingSurveyMarkerSelection) return;
    if (pendingSurveyMarkerSelection.pageNumber !== pageNumber) {
      setSelectedSurveyMarkerId(null);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
      return;
    }

    const annotationId = pendingSurveyMarkerSelection.annotationId;
    if (!annotationId) {
      setSelectedSurveyMarkerId(null);
      setSurveyMarkerPreviewBounds(null);
      surveyMarkerDragRef.current = null;
      return;
    }

    const isVisible = surveyMarkerElements.some((entry) =>
      entry?.surveyMarker?.annotationId === annotationId
    );
    if (!isVisible) return;

    deselectAll();
    onSelectedCalloutIdsChange?.(new Set());
    setSelectedSurveyMarkerId(annotationId);
    setHoveredSurveyMarkerId(null);
    setSurveyMarkerPreviewBounds(null);
    onPendingSurveyMarkerSelectionConsumed?.(pendingSurveyMarkerSelection);
  }, [
    deselectAll,
    onSelectedCalloutIdsChange,
    onPendingSurveyMarkerSelectionConsumed,
    pageNumber,
    pendingSurveyMarkerSelection,
    surveyMarkerElements,
  ]);

  const normalizeSurveyMarkerBounds = useCallback((bounds) => {
    return normalizeSurveyMarkerBoundsValue(bounds);
  }, []);

  const resizeSurveyMarkerBoundsRotated = useCallback((bounds, handleId, point, settle = null) => {
    const affectsX = !['mt', 'mb'].includes(handleId);
    const affectsY = !['ml', 'mr'].includes(handleId);
    const isLeftHandle = ['tl', 'ml', 'bl'].includes(handleId);
    const isTopHandle = ['tl', 'mt', 'tr'].includes(handleId);

    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    const anchorMap = {
      tl: { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
      tr: { x: bounds.x, y: bounds.y + bounds.height },
      bl: { x: bounds.x + bounds.width, y: bounds.y },
      br: { x: bounds.x, y: bounds.y },
      mt: { x: centerX, y: bounds.y + bounds.height },
      mb: { x: centerX, y: bounds.y },
      ml: { x: bounds.x + bounds.width, y: centerY },
      mr: { x: bounds.x, y: centerY },
    };
    const anchor = anchorMap[handleId] || { x: centerX, y: centerY };

    const angleRad = (bounds.angle * Math.PI) / 180;
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const anchorLocalDx = anchor.x - centerX;
    const anchorLocalDy = anchor.y - centerY;
    const worldAnchorX = centerX + anchorLocalDx * cosA - anchorLocalDy * sinA;
    const worldAnchorY = centerY + anchorLocalDx * sinA + anchorLocalDy * cosA;

    const ptrDxWorld = point.x - worldAnchorX;
    const ptrDyWorld = point.y - worldAnchorY;
    const ptrDxLocal = ptrDxWorld * cosA + ptrDyWorld * sinA;
    const ptrDyLocal = -ptrDxWorld * sinA + ptrDyWorld * cosA;

    let scaleX = 1;
    let scaleY = 1;
    if (affectsX && bounds.width !== 0) {
      const signedLocalDx = isLeftHandle ? -ptrDxLocal : ptrDxLocal;
      scaleX = signedLocalDx / bounds.width;
    }
    if (affectsY && bounds.height !== 0) {
      const signedLocalDy = isTopHandle ? -ptrDyLocal : ptrDyLocal;
      scaleY = signedLocalDy / bounds.height;
    }
    // w63: a Survey Marker flips through its fixed corner and never gets
    // thinner than 4 page units (or its own starting size) — the same rule as
    // every other mark (utils/resizeMinimum.js).
    if (affectsX) scaleX = clampResizeScale(scaleX, { rawSize: bounds.width, allowFlip: true });
    if (affectsY) scaleY = clampResizeScale(scaleY, { rawSize: bounds.height, allowFlip: true });

    let nextWidth = affectsX ? bounds.width * Math.abs(scaleX) : bounds.width;
    let nextHeight = affectsY ? bounds.height * Math.abs(scaleY) : bounds.height;
    if (settle) ({ width: nextWidth, height: nextHeight } = settle({ width: nextWidth, height: nextHeight, affectsX, affectsY, mirrored: (scaleX < 0) !== (scaleY < 0) }));

    let offsetFromAnchorX = 0;
    let offsetFromAnchorY = 0;
    if (affectsX) {
      offsetFromAnchorX = isLeftHandle ? -nextWidth / 2 : nextWidth / 2;
      if (scaleX < 0) offsetFromAnchorX = -offsetFromAnchorX;
    }
    if (affectsY) {
      offsetFromAnchorY = isTopHandle ? -nextHeight / 2 : nextHeight / 2;
      if (scaleY < 0) offsetFromAnchorY = -offsetFromAnchorY;
    }

    const worldOffsetX = offsetFromAnchorX * cosA - offsetFromAnchorY * sinA;
    const worldOffsetY = offsetFromAnchorX * sinA + offsetFromAnchorY * cosA;
    const nextCenterX = worldAnchorX + worldOffsetX;
    const nextCenterY = worldAnchorY + worldOffsetY;

    return {
      x: nextCenterX - nextWidth / 2,
      y: nextCenterY - nextHeight / 2,
      width: nextWidth,
      height: nextHeight,
      angle: bounds.angle,
    };
  }, []);

  const handleSurveyMarkerPointerDown = useCallback((e, entry) => {
    if (!isSelectTool || !entry?.surveyMarker?.annotationId) return;
    e.stopPropagation();
    e.preventDefault();
    const annotationId = entry.surveyMarker.annotationId;
    const now = Date.now();
    const previousClick = surveyMarkerClickRef.current;
    if (
      previousClick.annotationId === annotationId &&
      now - previousClick.time <= 350
    ) {
      surveyMarkerClickRef.current = { annotationId: null, time: 0 };
      onSurveyMarkerDoubleClick?.(annotationId);
      return;
    }
    surveyMarkerClickRef.current = { annotationId, time: now };

    // UX: w53 (2026-09-28) — a saved Survey Marker is picked like any mark:
    // Shift-click adds it to the selection (marks and callouts stay), Alt /
    // Option-click takes it out, and dragging a marker that is part of a
    // bigger selection moves the whole selection (Figma / Bluebeam rule). A
    // plain click still makes it the only selection. A marker still being
    // placed (not saved) keeps the single path.
    const isFamilyMember = typeof isSurveyMarkerFamilyMember !== 'function'
      || isSurveyMarkerFamilyMember(annotationId);
    if (isFamilyMember && e.altKey) {
      if (selectedSurveyMarkerIds.has(annotationId)) {
        const next = new Set(selectedSurveyMarkerIds);
        next.delete(annotationId);
        setSelectedSurveyMarkerIds(next.size ? next : EMPTY_SURVEY_MARKER_IDS);
      }
      return;
    }
    if (isFamilyMember && e.shiftKey) {
      if (!selectedSurveyMarkerIds.has(annotationId)) {
        setSelectedSurveyMarkerIds(new Set([...selectedSurveyMarkerIds, annotationId]));
      }
      return;
    }
    if (isFamilyMember && selectedSurveyMarkerIds.has(annotationId) && familySelectionSize > 1
      && typeof startFamilyGroupMove === 'function') {
      startFamilyGroupMove(e);
      return;
    }
    // Copy-drag (Visio): Ctrl / Cmd + drag on a lone marker picks it and
    // drags it as a group move, whose drop copies while the key is down.
    if (isFamilyMember && !entry.surveyMarker.lockedBy && typeof onDuplicateFamily === 'function'
      && typeof startFamilyGroupMove === 'function' && isCopyDragEvent(e)) {
      deselectAll();
      onSelectedCalloutIdsChange?.(new Set());
      setSelectedSurveyMarkerId(annotationId);
      startFamilyGroupMove(e, { markerIds: [annotationId] });
      return;
    }

    const startPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
    const originalBounds = normalizeSurveyMarkerBounds({
      x: entry.bbox.left,
      y: entry.bbox.top,
      width: entry.bbox.width,
      height: entry.bbox.height,
      angle: entry.bbox.angle,
    });
    deselectAll();
    onSelectedCalloutIdsChange?.(new Set());
    setSelectedSurveyMarkerId(annotationId);
    // A user-locked marker (owner ruling 2026-09-28) is selected, not dragged.
    if (entry.surveyMarker.lockedBy) return;
    surveyMarkerDragRef.current = {
      mode: 'move',
      annotationId,
      startPoint,
      originalBounds,
      ...pressStartFacts(e),
    };
    // dragMode: the marker's own drag is a selection gesture (rule 11).
    setSurveyMarkerPreviewBounds({ annotationId, bounds: originalBounds, dragMode: 'move' });
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) {}
  }, [deselectAll, isSelectTool, normalizeSurveyMarkerBounds, onSelectedCalloutIdsChange, onSurveyMarkerDoubleClick, isSurveyMarkerFamilyMember, selectedSurveyMarkerIds, familySelectionSize, startFamilyGroupMove, setSelectedSurveyMarkerId, onDuplicateFamily]);

  const handleSurveyMarkerDoubleClick = useCallback((e, entry) => {
    if (!entry?.surveyMarker?.annotationId) return;
    e.stopPropagation();
    e.preventDefault();
    onSurveyMarkerDoubleClick?.(entry.surveyMarker.annotationId);
  }, [onSurveyMarkerDoubleClick]);

  const handleSurveyMarkerHandlePointerDown = useCallback((e, entry, handleId) => {
    if (!isSelectTool || !entry?.surveyMarker?.annotationId) return;
    // A user-locked marker shows no grabbers; never resize / rotate it.
    if (entry.surveyMarker.lockedBy) return;
    e.stopPropagation();
    e.preventDefault();
    const startPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
    const originalBounds = normalizeSurveyMarkerBounds({
      x: entry.bbox.left,
      y: entry.bbox.top,
      width: entry.bbox.width,
      height: entry.bbox.height,
      angle: entry.bbox.angle,
    });
    const centerX = originalBounds.x + originalBounds.width / 2;
    const centerY = originalBounds.y + originalBounds.height / 2;
    setSelectedSurveyMarkerId(entry.surveyMarker.annotationId);
    surveyMarkerDragRef.current = {
      mode: handleId === 'mtr' ? 'rotate' : 'resize',
      handleId,
      annotationId: entry.surveyMarker.annotationId,
      startPoint,
      originalBounds,
      centerX,
      centerY,
      startPointerAngle: handleId === 'mtr'
        ? normalizeAngle(Math.atan2(startPoint.y - centerY, startPoint.x - centerX))
        : 0,
      ...pressStartFacts(e),
    };
    setSurveyMarkerPreviewBounds({ annotationId: entry.surveyMarker.annotationId, bounds: originalBounds, dragMode: surveyMarkerDragRef.current.mode });
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) {}
  }, [isSelectTool, normalizeSurveyMarkerBounds]);

  const updateSurveyMarkerDrag = useCallback((e, commit = false) => {
    const drag = surveyMarkerDragRef.current;
    if (!drag) return false;

    e.stopPropagation();
    e.preventDefault();
    // Owner 2026-11-10: a click only picks. Until the POINTER itself has
    // travelled past the click slop on screen, nothing moves, resizes, turns
    // or snaps: a release there is a click, even if the page moved under a
    // still pointer (a bar coming in) or a neighbour sits within snapping
    // reach (the old release snapped the marker to it with no drag at all).
    if (!drag.travelled) {
      if (!hasPressTravelled(drag, e)) {
        if (commit) {
          surveyMarkerDragRef.current = null;
          setSurveyMarkerPreviewBounds(null);
          setSnapGuides(null);
        }
        return true;
      }
      drag.travelled = true;
    }
    const point = screenToSVG(svgRef.current, e.clientX, e.clientY);
    const dx = point.x - drag.startPoint.x;
    const dy = point.y - drag.startPoint.y;
    let nextBounds;
    // Canvas audit chunks 2 + 3: a Survey Marker snaps and turns like any
    // other mark (snapGuides.js); Alt = free.
    const ob = drag.originalBounds;
    const snapFree = isSnapFreeModifier(e);
    const annotationSnapFree = isAnnotationSnapFree(e);
    if (drag.snapTargets === undefined) {
      drag.snapTargets = collectSnapTargets({ markerIds: [drag.annotationId] });
    }
    let guides = null;
    if (drag.mode === 'rotate') {
      const pointerAngle = normalizeAngle(Math.atan2(point.y - drag.centerY, point.x - drag.centerX));
      nextBounds = {
        ...ob,
        angle: normalizeDegreesValue(snapRotationDegrees(ob.angle + pointerAngle - drag.startPointerAngle, { shift: e.shiftKey, free: snapFree })),
      };
    } else if (drag.mode === 'resize') {
      const upright = Math.abs(normalizeDegreesValue(ob.angle || 0)) < 0.01;
      const snapped = upright && !annotationSnapFree && !e.shiftKey
        ? snapResizePoint(point, drag.handleId, drag.snapTargets, snapThreshold(inverseScale))
        : null;
      // KAL-1061: a Survey Marker settles on a square too (squareSnap.js).
      let square = false;
      let mirrored = false;
      const settle = annotationSnapFree || e.shiftKey ? null : (asked) => {
        const pointer = { unitsPerPx: inverseScale, coarse: isCoarseSnapPointer(e) };
        drag.squareGate ??= createSquareSnapGate({ width: ob.width, height: ob.height, corner: asked.affectsX && asked.affectsY, ...pointer });
        const size = snapToSquare({
          ...asked,
          heldX: !!snapped && snapped.x !== point.x,
          heldY: !!snapped && snapped.y !== point.y,
          gate: drag.squareGate,
          ...pointer,
        });
        square = size.square;
        mirrored = asked.mirrored;
        return size;
      };
      nextBounds = resizeSurveyMarkerBoundsRotated(ob, drag.handleId, snapped || point, settle);
      if (snapped) {
        guides = buildSnapGuides({ left: nextBounds.x, top: nextBounds.y, width: nextBounds.width, height: nextBounds.height }, snapped.features, drag.snapTargets);
      }
      if (square) guides = withSquareGuide(guides, squareGuide({ ...nextBounds, left: nextBounds.x, top: nextBounds.y }, drag.handleId, mirrored));
    } else {
      let mdx = dx;
      let mdy = dy;
      const box = boxWorldBounds({ left: ob.x, top: ob.y, width: ob.width, height: ob.height, angle: ob.angle || 0 });
      if (box && !annotationSnapFree) {
        const frame = snapMoveFrame(box, dx, dy, drag.snapTargets, snapThreshold(inverseScale));
        mdx = frame.dx;
        mdy = frame.dy;
        guides = frame.guides;
      }
      nextBounds = { ...ob, x: ob.x + mdx, y: ob.y + mdy };
    }
    setSnapGuides(commit ? null : guides);

    if (commit) {
      surveyMarkerDragRef.current = null;
      setSurveyMarkerPreviewBounds(null);
      const changed =
        Math.abs(nextBounds.x - drag.originalBounds.x) > 0.1 ||
        Math.abs(nextBounds.y - drag.originalBounds.y) > 0.1 ||
        Math.abs(nextBounds.width - drag.originalBounds.width) > 0.1 ||
        Math.abs(nextBounds.height - drag.originalBounds.height) > 0.1 ||
        Math.abs(nextBounds.angle - drag.originalBounds.angle) > 0.1;
      if (changed) {
        onUpdateSurveyMarkerBounds?.(pageNumber, drag.annotationId, nextBounds, {
          action: drag.mode,
        });
      }
    } else {
      setSurveyMarkerPreviewBounds({ annotationId: drag.annotationId, bounds: nextBounds, dragMode: drag.mode });
    }
    return true;
  }, [onUpdateSurveyMarkerBounds, pageNumber, resizeSurveyMarkerBoundsRotated, collectSnapTargets, setSnapGuides, inverseScale]);

  // UX: w52 (2026-09-28) — arrow-key nudge for a selected Survey Marker, the
  // same contract shapes and callouts get from useSVGInteraction: 1 page unit
  // per press, Shift = 10, previewed live (local preview, no save per press),
  // committed as ONE update (one undo step) after a short idle. w57: any other
  // key or a pointerdown commits it first (rendered at once), so Undo, Delete
  // or a click acts on the moved marker. Never hijacks the keys while typing,
  // with the right-click menu open, on a read-only document, mid-drag, or when
  // no Survey Marker is selected on this page.
  const surveyMarkerNudgeRef = useRef(null);
  const commitSurveyMarkerNudge = useCallback(({ sync = false } = {}) => {
    const burst = surveyMarkerNudgeRef.current;
    if (!burst) return;
    surveyMarkerNudgeRef.current = null;
    if (burst.timer) clearTimeout(burst.timer);
    const run = () => {
      setSurveyMarkerPreviewBounds(null);
      if (burst.dx === 0 && burst.dy === 0) return;
      onUpdateSurveyMarkerBounds?.(pageNumber, burst.annotationId, {
        ...burst.originalBounds,
        x: burst.originalBounds.x + burst.dx,
        y: burst.originalBounds.y + burst.dy,
      }, { action: 'move' });
    };
    if (sync) flushSync(run);
    else run();
  }, [onUpdateSurveyMarkerBounds, pageNumber]);

  useEffect(() => {
    if (!isSelectTool || !selectedSurveyMarkerId) return undefined;
    if (selectedIds?.size > 0) return undefined;
    // Same idle rule as the family nudge: never while an arrow is held.
    const scheduleIdleCommit = (burst) => {
      if (burst.timer) clearTimeout(burst.timer);
      burst.timer = setTimeout(() => {
        if (surveyMarkerNudgeRef.current !== burst) return;
        if (isNudgeKeyStillHeld(burst, Date.now())) {
          scheduleIdleCommit(burst);
          return;
        }
        commitSurveyMarkerNudge({ sync: true });
      }, NUDGE_IDLE_COMMIT_MS);
    };
    const onKeyDown = (e) => {
      const delta = nudgeDeltaForKey(e);
      if (!delta) {
        if (surveyMarkerNudgeRef.current && !isArrowKey(e.key) && e.key !== 'Shift') {
          commitSurveyMarkerNudge({ sync: true });
        }
        return;
      }
      if (e.defaultPrevented) return;
      if (isTypingTarget(document.activeElement)) return;
      if (isArrowOwningPopoverOpen(document)) return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      if (surveyMarkerDragRef.current) return;
      let burst = surveyMarkerNudgeRef.current;
      if (!burst || burst.annotationId !== selectedSurveyMarkerId) {
        const entry = surveyMarkerElements.find((candidate) => (
          candidate?.surveyMarker?.annotationId === selectedSurveyMarkerId
        ));
        if (!entry?.bbox) return;
        // A user-locked marker does not nudge (owner ruling 2026-09-28).
        if (entry.surveyMarker?.lockedBy) return;
        burst = {
          annotationId: selectedSurveyMarkerId,
          originalBounds: normalizeSurveyMarkerBounds({
            x: entry.bbox.left,
            y: entry.bbox.top,
            width: entry.bbox.width,
            height: entry.bbox.height,
            angle: entry.bbox.angle,
          }),
          dx: 0,
          dy: 0,
          timer: null,
          keysDown: new Set(),
        };
        surveyMarkerNudgeRef.current = burst;
      }
      e.preventDefault();
      e.stopPropagation();
      burst.keysDown.add(e.key);
      burst.lastKeyDownAt = Date.now();
      scheduleIdleCommit(burst);
      const b = burst.originalBounds;
      const next = clampNudgeDelta(
        [{ left: b.x, top: b.y, width: b.width, height: b.height }],
        burst.dx + delta.dx,
        burst.dy + delta.dy,
        width,
        height,
      );
      if (next.dx === burst.dx && next.dy === burst.dy) return;
      burst.dx = next.dx;
      burst.dy = next.dy;
      setSurveyMarkerPreviewBounds({
        annotationId: burst.annotationId,
        bounds: { ...b, x: b.x + burst.dx, y: b.y + burst.dy },
      });
    };
    // Taps in quick succession are one move (one bounds update, one Undo
    // step); the burst commits after NUDGE_IDLE_COMMIT_MS, not per release.
    const onKeyUp = (e) => {
      const burst = surveyMarkerNudgeRef.current;
      if (!burst || !isArrowKey(e.key)) return;
      burst.keysDown.delete(e.key);
      if (burst.keysDown.size === 0) scheduleIdleCommit(burst);
    };
    const onPointerDown = () => {
      if (surveyMarkerNudgeRef.current) commitSurveyMarkerNudge({ sync: true });
    };
    // A microtask later: a window blur can fire inside a React commit.
    const onBlur = () => queueMicrotask(() => commitSurveyMarkerNudge({ sync: true }));
    // Undo / Redo and the marker Delete key (their listeners run before this
    // one) save a running burst first.
    const unregisterFlush = registerPendingNudgeFlush(() => {
      if (surveyMarkerNudgeRef.current) commitSurveyMarkerNudge({ sync: true });
    });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
      unregisterFlush();
      commitSurveyMarkerNudge();
    };
  }, [isSelectTool, selectedSurveyMarkerId, selectedIds, surveyMarkerElements, normalizeSurveyMarkerBounds, commitSurveyMarkerNudge, width, height]);

  // The box that mixes with the page (KAL-1042, below), and what it paints.
  const [pageTintBox, setPageTintBox] = useState(null);
  const pageTintRef = useRef(NO_PAGE_TINT);
  const renderSurveyMarkerEntry = useCallback((entry) => {
    if (!entry?.surveyMarker?.annotationId) return null;
    const annotationId = entry.surveyMarker.annotationId;
    // w53: a marker in a family selection rides the selection's live move
    // (group drag translate, or a nudge burst's preview) and glows like the
    // other selected members.
    let liveDx = 0;
    let liveDy = 0;
    if (visualTransform?.id === 'group' && visualTransform.affectedMarkerIds?.has?.(String(annotationId))) {
      liveDx = visualTransform.markerDelta?.dx ?? visualTransform.dx ?? 0;
      liveDy = visualTransform.markerDelta?.dy ?? visualTransform.dy ?? 0;
    }
    const isFamilySelected = selectedSurveyMarkerIds.has(annotationId);
    // A group resize previews each selected marker's new box.
    const preview = surveyMarkerPreviewBounds?.annotationId === annotationId
      ? surveyMarkerPreviewBounds.bounds
      : (visualTransform?.id === 'group' ? visualTransform.markerPreviews?.[String(annotationId)] || null : null);
    const bbox = preview
      ? {
          ...entry.bbox,
          left: preview.x,
          top: preview.y,
          width: preview.width,
          height: preview.height,
          angle: normalizeDegreesValue(preview.angle),
        }
      : entry.bbox;
    const isSelectedSurveyMarker = selectedSurveyMarkerId === annotationId;
    const isHoveredSurveyMarker = hoveredSurveyMarkerId === annotationId || (isFamilySelected && !isSelectedSurveyMarker);
    const centerX = bbox.left + bbox.width / 2;
    const centerY = bbox.top + bbox.height / 2;
    const rotationTransform = bbox.angle
      ? `rotate(${bbox.angle}, ${centerX}, ${centerY})`
      : undefined;
    // Owner 2026-10-13: a freehand / smart-fill marker paints, glows and takes
    // presses on its outline (src/survey/markerShapeSvg.jsx); its box still
    // carries the selection handles.
    const projectedShape = projectSurveyMarkerEntryShape(entry.surveyMarker, bbox);
    const hitInteractive = annotationHitTargetsInteractive && !entry.surveyMarker.liveOverlay;
    // #1815: Keep existing 12 pt dot/small markers visible (~14 px on phone,
    // ~10 px on desktop) at default fit-to-page zoom without altering saved bounds.
    const compactMarkerViewport = isCoarsePointer
      || isPhoneLayout()
      || (typeof window !== 'undefined' && window.innerWidth <= 767);
    const visibleStrokeWidth = projectedShape?.type === 'stroke'
      ? effectiveMarkerStrokeWidth(projectedShape, { inverseScale, compact: compactMarkerViewport })
      : undefined;
    const visualBox = !projectedShape
      ? effectiveMarkerBoxRect(bbox, { inverseScale, compact: compactMarkerViewport })
      : bbox;
    const paint = projectedShape ? (
      <SurveyMarkerShapePaint
        projected={projectedShape}
        strokeWidth={visibleStrokeWidth}
        needsEntity={Boolean(entry.surveyMarker.needsEntity)}
        color={bbox.fill}
        opacity={bbox.opacity}
        transform={rotationTransform}
      />
    ) : (
      <rect
        x={visualBox.left}
        y={visualBox.top}
        width={visualBox.width}
        height={visualBox.height}
        fill={bbox.fill}
        stroke={bbox.stroke}
        strokeWidth={bbox.strokeWidth}
        strokeDasharray={Array.isArray(bbox.strokeDashArray) ? bbox.strokeDashArray.join(',') : undefined}
        opacity={bbox.opacity}
        transform={rotationTransform}
        style={{
          pointerEvents: 'none',
          mixBlendMode: bbox.globalCompositeOperation === 'multiply' ? 'multiply' : undefined,
        }}
      />
    );

    const tintBox = liesOnCover(bbox, pageTintRef.current.covers) ? null : pageTintBox;
    return (
      <g
        key={entry.key}
        data-survey-marker-id={annotationId}
        data-survey-marker-kind={projectedShape ? projectedShape.type : undefined}
        transform={liveDx || liveDy ? `translate(${liveDx} ${liveDy})` : undefined}
        style={{ pointerEvents: isSelectTool ? 'auto' : 'none' }}
      >
        {/* Copy-drag: the original stays where it is while its copy moves. */}
        {visualTransform?.copy === true && (liveDx || liveDy) ? (
          <g transform={`translate(${-liveDx} ${-liveDy})`} style={{ pointerEvents: 'none' }} data-copy-drag-original="true">
            <PageTinted box={tintBox}>{paint}</PageTinted>
          </g>
        ) : null}
        <PageTinted box={tintBox} transform={liveDx || liveDy ? `translate(${liveDx} ${liveDy})` : undefined}>
          {paint}
        </PageTinted>
        {isHoveredSurveyMarker && !isSelectedSurveyMarker && projectedShape && (
          <SurveyMarkerShapeGlow
            projected={projectedShape}
            strokeWidth={visibleStrokeWidth}
            transform={rotationTransform}
          />
        )}
        {isHoveredSurveyMarker && !isSelectedSurveyMarker && !projectedShape && (
          <rect
            x={visualBox.left}
            y={visualBox.top}
            width={visualBox.width}
            height={visualBox.height}
            fill="none"
            stroke="#4a90e2"
            strokeOpacity={0.4}
            // UX 2026-07-14 (zoom-scaling unification): page-unit glow that
            // scales with zoom — the same max(6, sw+4) contract as the gold
            // rect/ellipse hover glow, replacing the screen-constant
            // 2×inverseScale outline.
            strokeWidth={6}
            transform={rotationTransform}
            style={{ pointerEvents: 'none' }}
          />
        )}
        {projectedShape ? (
          <path
            data-survey-marker-hit-target="true"
            {...surveyMarkerShapeHitProps(projectedShape, {
              interactive: hitInteractive,
              strokeWidth: visibleStrokeWidth,
              hitBand: markHitBand(projectedShape.type === 'stroke' ? (visibleStrokeWidth ?? projectedShape.width) : 1),
            })}
            transform={rotationTransform}
            style={{ cursor: isSelectTool ? 'move' : undefined }}
            onPointerDown={(e) => handleSurveyMarkerPointerDown(e, entry)}
            onDoubleClick={(e) => handleSurveyMarkerDoubleClick(e, entry)}
            onPointerEnter={() => setHoveredSurveyMarkerId(annotationId)}
            onPointerLeave={() => setHoveredSurveyMarkerId((prev) => (prev === annotationId ? null : prev))}
          />
        ) : (
        <rect
          data-survey-marker-hit-target="true"
          x={visualBox.left}
          y={visualBox.top}
          width={Math.max(visualBox.width, 10)}
          height={Math.max(visualBox.height, 10)}
          fill="rgba(0,0,0,0.001)"
          stroke="none"
          transform={rotationTransform}
          // w53: a marker drawn from another screen's in-flight change is
          // look-only until its row lands (nothing is saved from it).
          pointerEvents={hitInteractive ? 'all' : 'none'}
          style={{ cursor: isSelectTool ? 'move' : undefined }}
          onPointerDown={(e) => handleSurveyMarkerPointerDown(e, entry)}
          onDoubleClick={(e) => handleSurveyMarkerDoubleClick(e, entry)}
          onPointerEnter={() => setHoveredSurveyMarkerId(annotationId)}
          onPointerLeave={() => setHoveredSurveyMarkerId((prev) => (prev === annotationId ? null : prev))}
        />
        )}
        {isSelectedSurveyMarker && selectionChromeHost && createPortal((
          // Out of the page clip (owner 2026-11-02): the grabbers draw past
          // the page edge. Same live translate and pointer rule as the marker.
          <g
            data-survey-marker-chrome={annotationId}
            transform={liveDx || liveDy ? `translate(${liveDx} ${liveDy})` : undefined}
            style={{ pointerEvents: isSelectTool ? 'auto' : 'none' }}
          >
            <SVGSelectionOverlay
              bbox={{
                left: bbox.left,
                top: bbox.top,
                width: bbox.width,
                height: bbox.height,
                angle: bbox.angle,
              }}
              inverseScale={inverseScale}
              onHandleDrag={(e, handleId) => handleSurveyMarkerHandlePointerDown(e, entry, handleId)}
              onBodyPress={(e) => handleSurveyMarkerPointerDown(e, entry)}
              isGroupSelection={false}
              // A box marker shows its own outline, as a picked rectangle does: a
              // dashed frame on top of its dashes ran out of step with them.
              hideBoundingBox={!projectedShape}
              padding={0}
              // w58: Cmd / Ctrl held hides the resize grabbers (rotate stays).
              hideResizeHandles={modifierMoveActive}
              locked={Boolean(entry.surveyMarker.lockedBy)}
            />
          </g>
        ), selectionChromeHost)}
      </g>
    );
  }, [
    selectionChromeHost,
    handleSurveyMarkerHandlePointerDown,
    handleSurveyMarkerDoubleClick,
    handleSurveyMarkerPointerDown,
    hoveredSurveyMarkerId,
    inverseScale,
    // markHitBand sizes the hit band by input; without this a pen-drawn
    // marker kept the mouse band until some other change re-rendered it.
    inputKind,
    isSelectTool,
    selectedSurveyMarkerId,
    surveyMarkerPreviewBounds,
    visualTransform,
    selectedSurveyMarkerIds,
    modifierMoveActive,
    pageTintBox,
  ]);

  const selectedSurveyMarkerEntry = useMemo(() => {
    if (!selectedSurveyMarkerId || selectedAnnotationIndex !== null) return null;
    return surveyMarkerElements.find((entry) =>
      entry?.surveyMarker?.annotationId === selectedSurveyMarkerId
    ) || null;
  }, [selectedAnnotationIndex, selectedSurveyMarkerId, surveyMarkerElements]);

  const selectedSurveyMarkerRotationBounds = useMemo(() => {
    if (!selectedSurveyMarkerEntry) return null;
    const annotationId = selectedSurveyMarkerEntry.surveyMarker.annotationId;
    const preview = surveyMarkerPreviewBounds?.annotationId === annotationId
      ? surveyMarkerPreviewBounds.bounds
      : null;
    return normalizeSurveyMarkerBoundsValue({
      x: preview?.x ?? selectedSurveyMarkerEntry.bbox.left,
      y: preview?.y ?? selectedSurveyMarkerEntry.bbox.top,
      width: preview?.width ?? selectedSurveyMarkerEntry.bbox.width,
      height: preview?.height ?? selectedSurveyMarkerEntry.bbox.height,
      angle: preview?.angle ?? selectedSurveyMarkerEntry.bbox.angle,
    });
  }, [selectedSurveyMarkerEntry, surveyMarkerPreviewBounds]);

  const rotationInputAnnotationIndex = selectedSurveyMarkerRotationBounds
    ? `survey:${selectedSurveyMarkerId}`
    : selectedAnnotationIndex;
  const rotationInputAngle = selectedSurveyMarkerRotationBounds
    ? selectedSurveyMarkerRotationBounds.angle
    : liveRotationAngle;
  const rotationInputCenterViewBox = selectedSurveyMarkerRotationBounds
    ? {
        x: selectedSurveyMarkerRotationBounds.x + selectedSurveyMarkerRotationBounds.width / 2,
        y: selectedSurveyMarkerRotationBounds.y + selectedSurveyMarkerRotationBounds.height / 2,
      }
    : shapeCenterViewBox;

  // ---------------------------------------------------------------------------
  // Phase 14 CALL-10 — invisible hit-target overlays for callout parts
  // ---------------------------------------------------------------------------
  // UX: The visible chrome from renderCallout (Plan 14-01) has 2-3px lines
  // and a 2-3px arrowTip circle — too thin for reliable touch/drag. Plan
  // 14-03 Task 2 adds a sibling <g> with transparent 12px-radius circles
  // at knee + arrowTip, and transparent 12px-stroke lines overlaying
  // line1/line2, so useSVGInteraction's pointerdown hit-test sees a
  // generous drag target. The 12px size matches the deleted HTML overlay's
  // .callout-handle size (muscle-memory continuity per
  // 14-UI-SPEC.md Interaction Contract 4). The transparent stroke keeps
  // the overlay invisible but `pointer-events: all/stroke` makes it
  // clickable. Rendered AFTER the visible chrome (via the wrap <g> in
  // filteredCallouts) so hit targets sit on top.
  const renderCalloutHitTargets = useCallback((callout, pageSize, isSelected, skipAutoRoute, options = {}) => {
    // UX: Phase 19 follow-up — in multi-selection, callout handles stay
    // hidden and a soft blue outline glow replaces them (matching the
    // annotation hover-glow style). `showGlow` also drives the callout's
    // cursor-hover indicator for solo callouts.
    const { showHandles = true, showGlow = false, dragInvalid = false, inverseScale = 1, locked = false } = options;
    if (!callout || !callout.arrowTip || !callout.knee) return null;
    // UX: 2026-05-18 — handle ring colour. Normally the unified blue; while
    // the callout is being dragged to a spot that fails the rule check,
    // EVERY handle on the callout turns red together as one clear "this
    // callout is in a bad spot" warning (user request 2026-05-18).
    const ringColor = dragInvalid ? HANDLE_RING_INVALID : HANDLE_RING;
    // Handle radius — shared HANDLE_RADIUS, one size on screen at every zoom
    // so callout handles match every other handle (Drawboard audit 2026-10-13).
    // Zoom-out balloon fix: clamp inverseScale first so the VISIBLE callout
    // handles (and their matching transparent hit circles) stop growing on
    // extreme zoom-out. No-op at rest (inverseScale ≈ 1) / on zoom-in.
    const calloutHandleR = HANDLE_RADIUS * clampInverseScale(inverseScale);
    // UX 2026-09-16: an invisible hit pad behind each callout grabber — 32 px
    // on a mouse (Drawboard PDF measures 34 x 34 on its handles), 44 pt on a
    // finger — so the knee, the arrow tip and the four text-box corners can be
    // grabbed without pixel-hunting the 11 px dot.
    //
    // ONLY while the callout is selected and its handles are showing. The
    // 2026-05-18 ruling still stands for an UNSELECTED callout: its knee and
    // arrow keep a grab zone exactly the size of the dot, so passing near a
    // callout never snatches the arrow away from the click you meant. Once the
    // callout is selected the user is plainly aiming at its chrome, so the
    // full pad is the right target.
    const calloutHitPad = (isSelected && showHandles)
      ? resolveHandleHitPadPageSize({
        inputKind,
        inverseScale: clampInverseScale(inverseScale),
        minPadPageUnits: calloutHandleR * 2,
      })
      : calloutHandleR * 2;
    const calloutHitR = calloutHitPad / 2;
    const { width: W, height: H } = pageSize;
    const atX = callout.arrowTip.x * W;
    const atY = callout.arrowTip.y * H;
    const storedKnee = { x: callout.knee.x * W, y: callout.knee.y * H };
    // The box exactly as renderCallout draws it: taller than the stored box
    // by the descender strip. The leader's box end and auto-routed knee come
    // from THAT box, so the hit lines, the hover halo and the grabbers all
    // use this one connection and sit on the drawn ink (owner 2026-11-12:
    // the halo traced a different leader than the one drawn). borderWidth 0
    // as in the renderer: the stored dims already are the outer border.
    const visBox = calloutVisibleBox(callout, W, H);
    const { x: tbX, y: tbY, width: tbW } = visBox;
    const conn = calculateCalloutConnection(
      visBox.x, visBox.y, visBox.width, visBox.height,
      storedKnee,
      { x: atX, y: atY },
      0,
    );
    // A reopened callout can still store a knee inside the label. Its
    // visible dot and transparent touch pad must follow the painted line.
    const { x: kX, y: kY } = skipAutoRoute ? storedKnee : conn.effectiveKnee;
    // The selected callout's grabbers are Drawboard's set: the arrow tip,
    // the knee and the text box's resize grabbers (owner 2026-11-12 took
    // back the attach and mid-segment grabbers added 2026-10-26).
    const showChrome = isSelected && showHandles;
    const boxLayout = showChrome ? calloutBoxHandleLayout(callout, visBox) : null;
    // The arrowhead as renderCallout draws it: part of the callout's press
    // and hover target (a pointer on the head alone showed no outline) and
    // traced by the halo.
    const lineThickness = Math.max(1, callout.style?.lineThickness || 2);
    const headStyle = callout.style?.arrowheadStyle ?? ARROWHEAD_STYLES.SOLID_TRIANGLE;
    const headSpec = headStyle === ARROWHEAD_STYLES.NONE
      ? null
      : buildArrowheadRenderSpec(
        headStyle, atX, atY,
        Math.atan2(atY - conn.line2Start.y, atX - conn.line2Start.x) * 180 / Math.PI,
        HANDLE_RING, lineThickness,
        { length: Math.hypot(atX - conn.line2Start.x, atY - conn.line2Start.y) },
      );
    return (
      <g
        key={`callout-hit-${callout.id}`}
        data-callout-id={callout.id}
        // Press / hover surfaces and grabbers, not the drawn callout: their
        // size follows the input in use (mouse, pen, finger).
        data-callout-hit-targets="true"
      >
        {/* UX: widened line1 hit target (textbox→knee). pointerEvents: stroke
            so transparent fill doesn't catch events away from the visible
            line; only the 12px stroke zone captures. */}
        {!conn.shouldHideLine1 && (
          <line
            data-callout-part="line1"
            x1={conn.line1Start.x}
            y1={conn.line1Start.y}
            x2={conn.effectiveKnee.x}
            y2={conn.effectiveKnee.y}
            stroke="transparent"
            strokeWidth={markHitBand(Number(callout.style?.lineThickness) || 1, inverseScale)}
            strokeLinecap="round"
            style={{ cursor: 'move', pointerEvents: 'stroke' }}
          />
        )}
        {/* UX: widened line2 hit target (knee→arrowTip) */}
        <line
          data-callout-part="line2"
          x1={conn.line2Start.x}
          y1={conn.line2Start.y}
          x2={atX}
          y2={atY}
          stroke="transparent"
          strokeWidth={markHitBand(Number(callout.style?.lineThickness) || 1, inverseScale)}
          strokeLinecap="round"
          style={{ cursor: 'move', pointerEvents: 'stroke' }}
        />
        {/* The box border takes the same forgiving band as the leaders, but
            only outward (a ring from the border's middle out), so a pointer
            on the border's outer edge still finds the callout and the words
            inside keep their own double-click target. */}
        {(() => {
          const out = markHitBand(visBox.borderWidth, inverseScale) / 2;
          const inset = visBox.borderWidth / 2;
          const ring = (x, y, w, h) => `M${x},${y}h${w}v${h}h${-w}Z`;
          return (
            <path
              data-callout-part="textBox"
              data-callout-band="true"
              d={ring(visBox.x - out, visBox.y - out, visBox.width + 2 * out, visBox.height + 2 * out)
                + ring(visBox.x + inset, visBox.y + inset, Math.max(0, visBox.width - 2 * inset), Math.max(0, visBox.height - 2 * inset))}
              fillRule="evenodd"
              fill="transparent"
              style={{ cursor: 'move', pointerEvents: 'fill' }}
            />
          );
        })()}
        {headSpec && (
          <g
            data-callout-part="line2"
            stroke="transparent"
            style={{ cursor: 'move', pointerEvents: 'all' }}
          >
            {renderArrowheadHalo(headSpec, markHitBand(lineThickness, inverseScale) / 2)}
          </g>
        )}
        {/* UX: 2026-05-18 — arrowTip hit target sized to the visible handle
            (calloutHandleR). The old fixed 12px disc was far larger than the
            handle, so the user could grab the arrow just by getting near it;
            the grab zone now matches what they actually see. */}
        <circle
          data-callout-part="arrowTip"
          cx={atX}
          cy={atY}
          r={calloutHitR}
          fill="transparent"
          style={{ cursor: GRAB_HANDLE_CURSOR, pointerEvents: 'all' }}
        />
        {/* UX: Phase 15 UAT-3 (2026-04-18) — knee hit target tracks the
            AUTO-ROUTED midpoint (effectiveKnee) when idle so users grab
            the visible bend after the renderer reroutes. BUT during an
            active knee drag the handle follows the raw stored knee so the
            handle stays under the cursor and doesn't snap to a computed
            midpoint mid-drag. */}
        <circle
          data-callout-part="knee"
          cx={kX}
          cy={kY}
          // UX: 2026-05-18 — knee hit target sized to the visible handle
          // (calloutHandleR), not an oversized 12px disc, so the knee can
          // only be grabbed by landing on it.
          r={calloutHitR}
          fill="transparent"
          style={{ cursor: GRAB_HANDLE_CURSOR, pointerEvents: 'all' }}
        />
        {/* UX: Phase 15 UAT-3 (2026-04-17) — visible drag chrome when the
            callout is selected. Knee + arrow tip use combined-tools'
            white/blue square look (distinguishes them from shape resize
            handles). The text box's eight grabbers are SVGSelectionOverlay's own
            (Owner Test 45, 2026-10-06 - they were four corner circles)
            so callout resize chrome is a rectangle's. Each grabber carries
            data-callout-part='textBox-<tl|mt|tr|mr|br|mb|bl|ml>' so the
            interaction hook can route them to a resize drag mode. */}
        {showGlow && (() => {
          // UX: Phase 19 follow-up — callout hover / multi-select glow over
          // the whole callout: text box border, both leader segments and the
          // arrowhead. pointer-events none so it never takes a press.
          //
          // Owner 2026-10-02: ONE seamless halo. Every part is painted opaque
          // inside a single group and the group carries the translucency, so
          // where the leader, the head and the box overlap nothing doubles up
          // into a darker seam. And it traces the INK: the same connection
          // renderCallout draws (its box is taller by the descender buffer,
          // and the leader's box end and auto-routed knee are computed from
          // that taller box - the halo used the shorter one, so the leader's
          // halo sat off the real line), the same line / head thickness, the
          // box glow centred on the box's own border line.
          const glowBoxH = visBox.height;
          const glowConn = conn;
          const boxStroke = Math.max(1, lineThickness * 0.7);
          const lineGlowSw = Math.max(5, lineThickness + 4);
          const spec = headSpec;
          // Owner Test 45 (2026-10-06): a clouded box's halo follows its humps
          // - the cloud renderCallout paints (utils/markBorderOutline.js).
          const glowBoxCloud = calloutBoxCloudGeometry(callout, {
            x: tbX, y: tbY, width: tbW, height: glowBoxH, borderWidth: boxStroke,
          });
          return (
            <g
              data-hover-halo="callout"
              opacity={HOVER_HALO_OPACITY}
              stroke="#4a90e2"
              fill="none"
              style={{ pointerEvents: 'none' }}
            >
              {glowBoxCloud ? (
                <path
                  d={cloudCommandsToPathData(glowBoxCloud.outline)}
                  transform={glowBoxCloud.transform}
                  strokeWidth={boxStroke + 4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <rect
                  x={tbX}
                  y={tbY}
                  width={tbW}
                  height={glowBoxH}
                  strokeWidth={boxStroke + 4}
                  strokeLinejoin="miter"
                />
              )}
              {!glowConn.shouldHideLine1 && (
                <line
                  x1={glowConn.line1Start.x}
                  y1={glowConn.line1Start.y}
                  x2={glowConn.effectiveKnee.x}
                  y2={glowConn.effectiveKnee.y}
                  strokeWidth={lineGlowSw}
                  strokeLinecap="round"
                />
              )}
              <line
                x1={glowConn.line2Start.x}
                y1={glowConn.line2Start.y}
                x2={atX}
                y2={atY}
                strokeWidth={lineGlowSw}
                strokeLinecap="round"
              />
              {renderArrowheadHalo(spec, Math.max(3, lineThickness + 2))}
            </g>
          );
        })()}
        {/* Owner ruling 2026-09-28: a selected user-locked callout shows no
            grabbers (it cannot be resized or re-routed) and a small lock
            on its text box's top-right corner. */}
        {isSelected && locked && (
          <SelectionLockBadge x={tbX + tbW} y={tbY} radius={calloutHandleR * 1.25} />
        )}
        {isSelected && showHandles && (
          <>
            {/* UX: knee + arrow handles use the same white circle + gray
                stroke + drop shadow as the textbox corner handles so all
                callout chrome is visually consistent. Purely cosmetic
                (pointer-events none); the transparent hit circles above
                own click behavior. */}
            <circle
              data-callout-grabber="true"
              cx={kX}
              cy={kY}
              r={calloutHandleR}
              fill={HANDLE_FILL}
              stroke={ringColor}
              strokeWidth={1.5 * clampInverseScale(inverseScale)}
              style={{
                filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.15))',
                pointerEvents: 'none',
              }}
            />
            <circle
              data-callout-grabber="true"
              cx={atX}
              cy={atY}
              r={calloutHandleR}
              fill={HANDLE_FILL}
              stroke={ringColor}
              strokeWidth={1.5 * clampInverseScale(inverseScale)}
              style={{
                filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.15))',
                pointerEvents: 'none',
              }}
            />
            {/* Owner Test 45 (2026-10-06): the text box's grabbers are a
                rectangle's - all eight, on the drawn border (a clouded box:
                on the outer hump edge with the dashed frame), drawn by the
                same SVGSelectionOverlay. Callouts have no rotation in their
                data, so no rotate grabber. Each carries data-callout-part
                textBox-<id> and lets the press bubble to the delegated
                callout handler (useSVGInteraction 'textBoxResize'). */}
            {boxLayout && (
              <SVGSelectionOverlay
                bbox={boxLayout.bbox}
                handleAnchors={boxLayout.anchors}
                frameRect={boxLayout.frame}
                alwaysShowResizeHandles={!!boxLayout.frame}
                hideBoundingBox={!boxLayout.frame}
                padding={0}
                inverseScale={inverseScale}
                hideRotationHandle
                delegateHandlePress
                handlePartAttributes={(id) => ({ 'data-callout-part': `textBox-${id}` })}
              />
            )}
          </>
        )}
      </g>
    );
    // inputKind sizes the invisible grabber pads (grabber + 4 px mouse / 32 pen /
    // 44 pt finger), so a pointer-kind change has to rebuild the hit targets.
  }, [inputKind]);

  // ---------------------------------------------------------------------------
  // Filter and render callout annotations
  // ---------------------------------------------------------------------------
  // UX: CALL-10 (Phase 14 Plan 14-03) — SVGAnnotationLayer now owns callout
  // rendering. This useMemo dispatches through svgAnnotationRenderers.renderCallout
  // with the Plan 14-01 signature `(callout, index, pageSize, calculateConnection)`
  // and emits data-callout-id / data-callout-part attributes for event delegation
  // (same pattern as v2.2 EDIT-13 rotation-handle delegation). Plan 14-01 revised
  // the renderer; Plan 14-03 unwinds the `return [];` short-circuit that was
  // gating it off. See 14-RESEARCH.md Example 2 + 14-CONTEXT.md Area 1 for the
  // decision. The legacy CalloutOverlay system in src/components/Callout/* is
  // replaced by null-render stubs in Plan 14-03 Task 1 — no doubled visuals
  // because the old system renders nothing.
  //
  // Plan 14-03 Task 2: we also wrap each rendered callout with an invisible
  // hit-target overlay group (transparent circles at arrowTip/knee, widened
  // line1/line2 strokes) sized to 12px for touch targets. The existing
  // visible renderCallout chrome stays exactly as Plan 14-01 shipped it; the
  // hit overlays sit on top for pointer capture.
  const filteredCallouts = useMemo(() => {
    // Callouts ALWAYS render here — this is their dedicated renderer (visible
    // chrome + interaction hit-targets + live preview), the single owner of how a
    // callout looks and behaves. The shared annotationsByPage dispatch explicitly
    // SKIPS callout objects (it only carries them for the unified Supabase
    // persistence path), so there is no double-render. This is flag-independent:
    // the keystone flag governs persistence/sync, not rendering — forcing callouts
    // through the generic shared dispatch (the earlier attempt) dropped the
    // text-box hit zone and live preview, so callouts keep their own renderer the
    // same way the Counter tool keeps renderCounter. (Plan 14-01/14-03.)
    // 2026-05-03 — Viewport-culling fast exit (parity with filteredAnnotations).
    if (!isPageInRenderWindow) return [];
    if (!Array.isArray(callouts) || callouts.length === 0) return [];
    const pageSize = { width, height };
    const elements = [];
    const overlays = [];
    // w52: callouts the user may pick on this page (visible + interactive).
    const selectableIds = new Set();
    let count = 0;
    // w52 (2026-09-28): each callout's slot in the page's ONE stacking order
    // (annotations.objects, where its projected group lives). The render
    // below interleaves callouts with every other mark by this slot, so a
    // callout sits above or below any mark exactly as ordered — never forced
    // above all of them. A callout with no slot (not projected yet) draws on
    // top, as before.
    const stackIndexById = new Map();
    (Array.isArray(annotations?.objects) ? annotations.objects : []).forEach((object, index) => {
      if (object?.data?.type === 'callout' && object?.data?.id != null) {
        const key = String(object.data.id);
        if (!stackIndexById.has(key)) stackIndexById.set(key, index);
      }
    });

    for (let i = 0; i < callouts.length; i++) {
      // 2026-05-03 — Callout render cap removed for parity with the per-page
      // shape/path cap removal. Same UX rationale: never silently drop a
      // user's drawing. If perf needs help, viewport-only painting is the
      // right tool.
      const callout = callouts[i];
      if (!callout) continue;

      // UX: per-page filter — only show callouts for this page
      if (callout.pageNumber !== pageNumber) continue;

      if (!isAnnotationVisibleInContext({
        annotation: callout,
        pageNumber,
        selectedModuleId,
        showSurveyPanel,
        selectedSpaceId,
        activeSpaceId,
        activeRegions,
        activeRegionId,
        spaces,
        getCanvasAnnotationVisibilityState,
        getSurveyAnnotationVisibilityState,
        isRegionOverlayEnabled,
        layerVisibility,
        hiddenLayerIds,
      })) {
        continue;
      }

      // w52: the space interactivity rule every other mark obeys — inside an
      // active space only that space's region-scoped marks can be picked; the
      // rest stay visible as background but inert (no hit zone, no hover).
      const calloutInteractive = isAnnotationInteractiveInActiveSpace({
        annotation: callout,
        activeSpaceId,
        getSpaceIdForRegion,
      });
      if (calloutInteractive) selectableIds.add(String(callout.id));

      const previewPatch = visualTransform?.calloutPreviews?.[callout.id] || null;
      let displayCallout = previewPatch ? { ...callout, ...previewPatch } : callout;

      // UX: Phase 15 UAT-1 restructure (2026-04-17) — when a callout is in
      // edit mode, render its 4 static chrome parts (line1, line2, arrowTip,
      // textBox rect) but skip the text foreignObject. FabricEditCanvas
      // overlays the textbox child via the known-good text-edit path; the
      // static parts remain as visual anchors underneath. Replaces the prior
      // full-callout skip which left the edit canvas orphaned visually.
      // UX 2026-07-14 (same-surface editor): while THIS callout's text is
      // being edited, TextEditOverlay is the visible text surface (caret and
      // glyphs share one CSS layout), so the SVG skips only the text
      // foreignObject. Border rect + leader lines keep rendering here from
      // the live bounds broadcast. Non-edited callouts always show text.
      const hideText = !!(editingCalloutId && displayCallout.id === editingCalloutId);
      // UX: Phase 15 UAT-2 — pass live textbox bounds only to the currently-
      // editing callout so line1 retracts to the live edge as the textbox
      // auto-grows. Other callouts render from stored normalized dims.
      const liveBoundsForCallout = (editingCalloutId && displayCallout.id === editingCalloutId)
        ? (liveCalloutEditBounds || null)
        : null;

      // The app's own bend goes along with the box as the words grow it.
      if (liveBoundsForCallout?.width > 0 && liveBoundsForCallout.height > 0 && width > 0 && height > 0) {
        const knee = calloutKneeAfter(displayCallout, {
          ...displayCallout,
          textBoxPosition: { x: liveBoundsForCallout.left / width, y: liveBoundsForCallout.top / height },
          textBoxWidth: liveBoundsForCallout.width / width,
          textBoxHeight: liveBoundsForCallout.height / height,
          style: { ...displayCallout.style, fontSize: liveBoundsForCallout.fontSize ?? displayCallout.style?.fontSize },
        }, width, height);
        if (knee !== displayCallout.knee) displayCallout = { ...displayCallout, knee };
      }

      // UX: Phase 15 UAT-3 (2026-04-18) — during an active knee, textbox,
      // or textbox-resize drag on THIS callout, renderCallout skips the
      // auto-routing branch so line1/line2 meet at the raw stored knee.
      // Release-time rollback handles invalid drops. Other drags keep
      // the auto-routing path.
      const dragPart = activeCalloutDrag && activeCalloutDrag.id === displayCallout.id
        ? activeCalloutDrag.partType
        : null;
      // UX: 2026-05-18 — the knee stays exactly where the user placed it
      // during ANY drag of this callout, arrow drags included. It does not
      // auto-route to follow the arrow. An arrow position that would make the
      // knee→arrow line cut through the textbox is rejected by the validator.
      const skipAutoRoute = !!dragPart && (dragPart !== 'knee' || !!previewPatch?.knee);
      // UX: CALL-10 — new signature takes pageSize object, emits data attributes.
      // renderCallout draws the visible chrome (textbox rect + text foreignObject +
      // leader lines), each carrying data-callout-id / data-callout-part so pointer
      // hit-testing, selection, whole-callout drag, and double-click edit entry all
      // resolve off callouts[]. liveBoundsForCallout + skipAutoRoute feed the live
      // text-grow and live-drag preview.
      const element = renderCallout(displayCallout, i, pageSize, calculateCalloutConnection, hideText, liveBoundsForCallout, skipAutoRoute);
      // A null element means renderCallout declined (off-page / not visible) — skip
      // this callout entirely (no chrome, no hit-targets).
      if (!element) continue;

      // UX: Phase 14 Task 2 — invisible hit-target overlays for callout
      // parts. The 12px radius / 12px line strokeWidth matches the deleted
      // HTML overlay's .callout-handle size (muscle-memory continuity per
      // 14-UI-SPEC.md Interaction Contract 4). The group carries
      // data-callout-id so useSVGInteraction's pointerdown hit-test can
      // identify which callout was clicked even when the visible chrome
      // is too thin for touch.
      // UX: Phase 15 UAT-3 — visible handles paint only when this callout
      // is in the current selection set.
      const isSelected = effectiveSelectedCalloutIds.has
        ? effectiveSelectedCalloutIds.has(displayCallout.id)
        : false;
      // UX: Phase 19 follow-up — group-selection parity for callouts.
      // Compute total selection count (annotations + callouts). When
      // more than one thing is selected overall, the callout's handles
      // hide and it paints the same hover-glow style as group-member
      // annotations. Cursor hover on a non-selected callout also paints
      // the glow so there's a "you can click me" affordance for users.
      const totalSelected =
        (selectedIds?.size || 0) + (effectiveSelectedCalloutIds?.size || 0);
      const isMultiSelect = totalSelected > 1;
      const isHovered = hoveredCalloutId === displayCallout.id;
      // UX 2026-04-20: hide the callout's corner/knee/arrow-tip handles
      // while the user is in text-edit mode for that same callout. Edit is
      // text-content-only; the user doesn't need resize/knee chrome
      // competing with the growing text box. Handles re-appear after
      // commit because editingCalloutId clears.
      const isEditingThisCallout = editingCalloutId === displayCallout.id;
      const calloutLocked = isUserLocked(displayCallout);
      // w58: Cmd / Ctrl held -> the knee, tip and text-box corner grabbers
      // hide; the callout moves from anywhere in its box instead.
      const showHandles = isSelected && !isMultiSelect && !isEditingThisCallout && !calloutLocked
        && !modifierMoveActive;
      const showGlow = (isSelected && isMultiSelect) || (!isSelected && isHovered)
        || (isSelected && calloutLocked);
      // UX: 2026-05-18 — while THIS callout is being dragged, the live
      // preview carries `calloutDragInvalid` set by useSVGInteraction's
      // per-frame rule check. When true, the dragged handle's ring paints
      // red so the user sees the spot won't be accepted before releasing.
      const dragInvalid = !!dragPart
        && visualTransform?.id === 'callout'
        && visualTransform?.calloutDragInvalid === true;
      const hitTargets = renderCalloutHitTargets(
        displayCallout,
        pageSize,
        isSelected,
        skipAutoRoute,
        { showHandles, showGlow, dragInvalid, inverseScale, locked: calloutLocked && !isMultiSelect },
      );

      // UX: 2026-04-20 v2 — group-move callout ride-along. When this
      // callout is part of an active group-move drag, wrap it in a live
      // translate transform so it tracks the cursor in lockstep with the
      // group's annotations. Replaces the prior setCallouts-per-frame
      // approach which caused visible lag (callout trailed behind shapes
      // because state had to round-trip through App.jsx every frame).
      // The actual position write happens once at pointerup.
      const groupMoveTransform = (
        visualTransform?.id === 'group'
        && visualTransform?.affectedCalloutIds
        && visualTransform.affectedCalloutIds.has?.(displayCallout.id)
      )
        ? `translate(${visualTransform.dx || 0}, ${visualTransform.dy || 0})`
        : undefined;
      // Copy-drag: the callout also stays drawn where it is.
      const calloutCopyOrigin = groupMoveTransform && visualTransform.copy === true
        ? (
          <g
            transform={`translate(${-(visualTransform.dx || 0)}, ${-(visualTransform.dy || 0)})`}
            style={{ pointerEvents: 'none' }}
            data-copy-drag-original="true"
          >
            {element}
          </g>
        )
        : null;

      // w52: a SELECTED callout's handles + hit zone are drawn above every
      // mark (like shape handles), not in its stack slot, so a mark stacked
      // over the callout never hides or steals its handles. The callout body
      // stays in its slot.
      const liftHandles = isSelected && calloutInteractive;
      if (!calloutInteractive) {
        // w52: inert background callout — chrome only, and pointer-events off
        // on the wrap (the chrome sets none of its own) so clicks fall through
        // to the page exactly as they do for an inert shape.
        elements.push(
          // eslint-disable-next-line react/jsx-key
          <g
            key={`callout-wrap-${displayCallout.id || i}`}
            data-stack-index={stackIndexById.get(String(displayCallout.id))}
            data-callout-inert="true"
            pointerEvents="none"
            style={{ pointerEvents: 'none' }}
            transform={groupMoveTransform}
          >
            {calloutCopyOrigin}
            {element}
          </g>
        );
        count++;
        continue;
      }
      if (liftHandles) {
        overlays.push(
          <g
            key={`callout-handles-${displayCallout.id || i}`}
            data-callout-handle-overlay="true"
            data-callout-hover-zone={displayCallout.id}
            transform={groupMoveTransform}
            // A pen press here must never start a text selection: one left
            // behind by a drag turns the next grabber press into a native
            // drag-and-drop that swallows the rest of the stroke.
            style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
            data-edit-entry-kind={editEntryTargetsMounted ? 'callout' : undefined}
            data-pan-edit-entry={editEntryTargetsMounted ? 'true' : undefined}
            onPointerEnter={(e) => handleCalloutPointerEnter(displayCallout.id, e)}
            onPointerLeave={() => handleCalloutPointerLeave(displayCallout.id)}
          >
            {hitTargets}
          </g>
        );
      }

      elements.push(
        // UX: wrap visible element + invisible hit targets in a shared
        // fragment via an outer <g> so the hit targets render AFTER the
        // visible chrome (on top of it, catching pointer events).
        // eslint-disable-next-line react/jsx-key
        <g
          key={`callout-wrap-${displayCallout.id || i}`}
          data-callout-hover-zone={displayCallout.id}
          data-stack-index={stackIndexById.get(String(displayCallout.id))}
          transform={groupMoveTransform}
          // UX 2026-09-15 (Drawboard parity — Pan is a selection mode): the
          // callout's edit-entry label. Mounted in Pan AND in every Select
          // mode; attributes only, so the callout still never swallows a pan
          // drag and paints no extra chrome. The wrap <g> is the carrier
          // because it covers BOTH the visible chrome and the hit-target
          // overlay, and it already wraps the [data-callout-id] subtree that
          // resolveAnnotationAt resolves the callout id from.
          data-edit-entry-kind={editEntryTargetsMounted ? 'callout' : undefined}
          data-pan-edit-entry={editEntryTargetsMounted ? 'true' : undefined}
          onPointerEnter={(e) => handleCalloutPointerEnter(displayCallout.id, e)}
          onPointerLeave={() => handleCalloutPointerLeave(displayCallout.id)}
        >
          {calloutCopyOrigin}
          {element}
          {liftHandles ? null : hitTargets}
        </g>
      );
      count++;
    }

    elements.selectedOverlays = overlays;
    elements.selectableCalloutIds = selectableIds;
    return elements;
    // NOTE: activeTool removed from deps (it doesn't affect rendering, only
    // interaction). renderCallout and calculateCalloutConnection are
    // module-scope imports. renderCalloutHitTargets changes when switching
    // between a mouse, a finger and a pen, which need different hit areas.
    // visualTransform added 2026-04-20 v2 — drives the group-move callout
    // ride-along translate so callouts stay in lockstep with annotations
    // during group drag.
    // UX: 2026-05-18 — inverseScale MUST be a dependency. The callout handles
    // size themselves from it (HANDLE_RADIUS * inverseScale); without it
    // here this memo holds a stale value and the handles swell on zoom while
    // every other shape's handles (which re-read it fresh) stay constant.
    // UX 2026-07-17 — hoveredCalloutId + selectedIds MUST be dependencies.
    // showGlow/isMultiSelect read both; without them the memo held a stale
    // snapshot and the callout hover glow NEVER painted (and the
    // "1 callout + 1 annotation selected" multi-select glow never updated).
    // Per-hover recompute of this loop is cheap (callouts are few per page).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callouts, annotations?.objects, pageNumber, selectedModuleId, showSurveyPanel, selectedSpaceId, activeSpaceId, activeRegions, activeRegionId, spaces, getCanvasAnnotationVisibilityState, getSurveyAnnotationVisibilityState, isRegionOverlayEnabled, layerVisibility, hiddenLayerIds, width, height, editingCalloutId, liveCalloutEditBounds, effectiveSelectedCalloutIds, activeCalloutDrag, visualTransform, inverseScale, isPageInRenderWindow, hoveredCalloutId, selectedIds, editEntryTargetsMounted, getSpaceIdForRegion, modifierMoveActive, renderCalloutHitTargets]);

  // w52: publish which callouts this page lets the user pick, for the
  // interaction hook's click / marquee / lasso gates (isCalloutSelectable).
  useLayoutEffect(() => {
    selectableCalloutIdsRef.current = filteredCallouts?.selectableCalloutIds || new Set();
  }, [filteredCallouts]);

  // Diagnostic: after the SVG callouts are laid out, walk the DOM and record
  // the source data + every rendered element's screen rect per callout id.
  // Save Log reads window.__calloutGeomBuffer on demand.
  useEffect(() => {
    if (!Array.isArray(callouts) || callouts.length === 0) return;
    // Double-RAF so foreignObject children have laid out. Single RAF can fire
    // before the browser has run the foreignObject's block-layout pass on
    // Chromium — the second frame is safe.
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        for (let i = 0; i < callouts.length; i++) {
          const c = callouts[i];
          if (!c || c.pageNumber !== pageNumber) continue;
          captureSvgCallout(c, pageNumber, {
            editingCalloutId: editingCalloutId || null,
            pageSize: { width, height },
          });
        }
      });
    });
    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [callouts, pageNumber, editingCalloutId, width, height]);

  const objectCount = filteredAnnotations.length;
  const calloutCount = filteredCallouts.length;

  // Owner 2026-11-03: "they all need to load at the same time". Every mark
  // of a page mounts in the same frame. (2026-05-03 to 2026-11-03 a heavy
  // page mounted in waves of 300 a frame with filled shapes first, so on a
  // busy sheet some kinds of mark showed a second or two before others.)
  // The page's PDF drawing shows in that frame too: the overlay stays hidden
  // until the page's bitmap is on its canvas (styles/pageReveal.css).
  const stagedAnnotations = filteredAnnotations;

  // KAL-1042: the page's highlights are painted in a box of their own that
  // mixes with the PDF, so they tint its words (utils/pageTint.js).
  const hasPageTint = stagedAnnotations.some(({ obj }) => tintsPage(obj) || isSolidHighlight(obj))
    || surveyMarkerElements.length > 0
    || activeTool === 'highlighter' || activeTool === 'survey-marker-freehand';
  const [pageTintHost, setPageTintHost] = useState(null);
  useLayoutEffect(() => {
    setPageTintHost(hasPageTint ? svgRef.current?.closest('.survey-pdfjs-page-div') || null : null);
  }, [hasPageTint]);
  const pageTint = useMemo(() => {
    if (!hasPageTint) return NO_PAGE_TINT;
    const styles = new Map((callouts || []).map((c) => [String(c?.id), c?.style]));
    const shown = new Set(filteredCallouts.map((element) => element?.props?.['data-stack-index']));
    const entries = stagedAnnotations.concat((annotations?.objects || []).flatMap((obj, index) => (
      obj?.data?.type === 'callout' && shown.has(index)
        ? [{ index, obj, covers: (styles.get(String(obj.data.id))?.fillOpacity ?? 0.4) >= 0.5 }]
        : []
    ))).sort((a, b) => a.index - b.index);
    const next = planPageTint(entries, getAnnotationWorldAABB);
    // The same answer keeps its identity, so a kept wrapper stays kept.
    if (next.key !== pageTintRef.current.key) pageTintRef.current = next;
    return pageTintRef.current;
  }, [hasPageTint, stagedAnnotations, filteredCallouts, callouts, annotations?.objects]);

  const applyLineEditPreview = useCallback((obj, lineEdit) => {
    if (!obj || !lineEdit) return obj;
    // measure-plus leader drag: only the dimension line's offset changes.
    // A caption drag: only where the caption sits.
    if (lineEdit.dimLeader != null || lineEdit.dimCaptionOffset || lineEdit.dimCaptionTurn != null) {
      if (!isDimensionMeasure(obj)) return obj;
      const measure = obj.data.measure;
      const dim = lineEdit.dimLeader != null
        ? { ...measure.dim, leader: lineEdit.dimLeader }
        : lineEdit.dimCaptionTurn != null
          ? { ...measure.dim, captionTurn: lineEdit.dimCaptionTurn }
          : { ...measure.dim, captionOffset: lineEdit.dimCaptionOffset };
      return { ...obj, data: { ...obj.data, measure: { ...measure, dim } } };
    }
    const nextData = { ...(obj.data || {}) };
    if (lineEdit.hasMidpoint && lineEdit.midpoint) {
      nextData.midpoint = lineEdit.midpoint;
    } else {
      delete nextData.midpoint;
    }
    return {
      ...obj,
      left: lineEdit.left,
      top: lineEdit.top,
      width: lineEdit.width,
      height: lineEdit.height,
      x1: lineEdit.x1,
      y1: lineEdit.y1,
      x2: lineEdit.x2,
      y2: lineEdit.y2,
      data: nextData,
    };
  }, []);

  // Log mount/unmount
  // 2026-04-30: silenced — re-fires on every objectCount/calloutCount/size
  // change, not just true mount. Re-enable via window.__DIAG_SVG_MOUNT = true.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.__DIAG_SVG_MOUNT) {
      svgAnnotationDebug(
        `[SVG p${pageNumber}] MOUNT — ${objectCount} annotations, ${calloutCount} callouts, viewBox=${width}x${height}`
      );
    }
    return () => {
      // Cleanup on unmount
    };
  }, [pageNumber, objectCount, calloutCount, width, height]);

  // Off unless asked for: window.__DIAG_SVG_RENDER_SUMMARY = true. The rows are
  // built only then (1,500 marks inside a PDF cost ~30 ms a page).
  useEffect(() => {
    if (typeof window === 'undefined' || !window.__DIAG_SVG_RENDER_SUMMARY) return;
    const rows = filteredAnnotations
      .filter(({ obj }) => obj?.isPdfImported)
      .map(({ obj, index }) => summarizeImportedSvgAnnotationForDebug(obj, index));
    const signature = JSON.stringify(rows);
    if (rows.length > 0 && importedDebugRef.current !== signature) {
      svgAnnotationDebug(
        `[SVG-Imported p${pageNumber}] renderSummary — imported=${rows.length}, activeSpaceId=${activeSpaceId}, selectedSpaceId=${selectedSpaceId}, activeRegionId=${activeRegionId}, showSurveyPanel=${showSurveyPanel}, rows=${JSON.stringify(rows.slice(0, 12))}`
      );
    }
    importedDebugRef.current = signature;
  }, [activeRegionId, activeSpaceId, filteredAnnotations, pageNumber, selectedSpaceId, showSurveyPanel]);

  // Log every render (to detect re-renders during zoom)
  // 2026-04-30: silenced — fires on EVERY render of every page. Re-enable
  // per session via window.__DIAG_SVG_RENDER = true.
  if (typeof window !== 'undefined' && window.__DIAG_SVG_RENDER) {
    svgAnnotationDebug(
      `[SVG p${pageNumber}] render — ${objectCount} objs, viewBox=${width}x${height}`
    );
  }

  // Perf (2026-09-30): the per-mark bbox and path matrix below were re-derived
  // for every mark on every render (each zoom commit, zoomGeneration bump and
  // scroll re-render) — most of the layer's cost on a heavily marked page.
  // Cached only for the committed objects this layer was handed (immutable
  // state); live previews build new objects and are always computed fresh.
  const markWrapperCacheRef = useRef(null);
  const cachedMarkGeometry = (kind, target, committed, compute) => {
    if (!committed || !target || typeof target !== 'object') return compute(target);
    return sharedGeometry(kind, target, compute);
  };

  // ---------------------------------------------------------------------------
  // Render: wrap each annotation with hit-area, hover, and interaction handlers
  // ---------------------------------------------------------------------------
  // Measure labels of marks being dragged, rebuilt from the same live preview
  // the mark itself paints (filled in by the loop below), so the value and the
  // pill follow every handle, bend and move frame by frame.
  const liveMeasureLabels = new Map();
  const renderMarkWrapper = ({ obj, index: i, element, isObjectInteractive }) => {
    // During resize, create a temporary modified copy for rendering
    // (Imported paths use SVG transform instead — handled in computedTransform below)
    let renderObj = obj;
    let renderElement = element;
    if (visualTransform?.previewObjects && visualTransform.previewObjects[i]) {
      renderObj = visualTransform.previewObjects[i];
      const previewType = String(renderObj.type || '').toLowerCase();
      if (renderObj?.data?.type === 'text-markup') {
        renderElement = renderTextMarkup(renderObj, i);
      } else if (renderObj?.data?.type === 'counter') {
        renderElement = renderCounter(renderObj, i);
      } else if (previewType === 'path' && Array.isArray(renderObj.path) && renderObj.path.length > 0) {
        renderElement = renderPath(renderObj, i);
      } else if (isPdfStampProxy(renderObj)) {
        renderElement = <image {...getPdfStampProxySvgProps(renderObj)} {...lightInkPicture(renderObj)} data-pdf-stamp-proxy="true" data-symbol-stamp={isSymbolStamp(renderObj) ? renderObj.data.symbolStamp.id : undefined} />;
      } else if (previewType === 'rect') {
        renderElement = renderRect(renderObj, i);
      } else if (previewType === 'line') {
        renderElement = renderLine(renderObj, i);
      } else if (previewType === 'group' && Array.isArray(renderObj.objects) && renderObj.objects.length > 0) {
        renderElement = renderArrow(renderObj, i);
      } else if (previewType === 'circle' || previewType === 'ellipse') {
        renderElement = renderEllipse(renderObj, i);
      } else if (previewType === 'polygon' && Array.isArray(renderObj.points) && renderObj.points.length > 0) {
        renderElement = renderPolygon(renderObj, i);
      } else if (previewType === 'polyline' && Array.isArray(renderObj.points) && renderObj.points.length > 0) {
        renderElement = renderPolyline(renderObj, i);
      } else if (previewType === 'textbox' || previewType === 'i-text' || previewType === 'text') {
        renderElement = renderText(renderObj, i);
      }
    }
    if (
      obj?.data?.type === 'counter'
      && counterHandlePreview?.annotationIndex === i
      && Number.isFinite(Number(counterHandlePreview.pointerAngle))
    ) {
      renderObj = {
        ...obj,
        data: {
          ...(obj.data || {}),
          pointerAngle: Number(counterHandlePreview.pointerAngle),
        },
      };
      renderElement = renderCounter(renderObj, i);
    }
    if (
      obj?.data?.type === 'counter'
      && visualTransform?.id === i
      && Number.isFinite(Number(visualTransform.counterPointerAngle))
    ) {
      renderObj = {
        ...renderObj,
        data: {
          ...(renderObj.data || {}),
          pointerAngle: Number(visualTransform.counterPointerAngle),
        },
      };
      renderElement = renderCounter(renderObj, i);
    }
    if (visualTransform?.lineEdit && visualTransform.id === i) {
      renderObj = applyLineEditPreview(obj, visualTransform.lineEdit);
      renderElement = renderLine(renderObj, i);
    }
    const absoluteCoordPath = isAbsoluteCoordPath(obj);
    const usesPathPageResize = String(obj?.type || '').toLowerCase() === 'path'
      && visualTransform?.id === i
      && Array.isArray(visualTransform.resize?.pageMatrix);
    if (usesPathPageResize) {
      // Drawn as it will be saved: ink keeps its width while it is sized.
      // Stretched, a highlighter jumped 4 px on letting go (KAL-1065).
      renderObj = rebuildResizedPaperInk(applyPageAffineToInkObject(obj, visualTransform.resize.pageMatrix), obj);
      renderElement = renderPath(renderObj, i);
    }
    if (
      visualTransform?.resize
      && visualTransform.id === i
      && !usesPathPageResize
      && !isImportedPath(obj)
      && !absoluteCoordPath
    ) {
      renderObj = {
        ...obj,
        scaleX: visualTransform.resize.scaleX,
        scaleY: visualTransform.resize.scaleY,
        left: visualTransform.resize.left,
        top: visualTransform.resize.top,
      };
      // UX 2026-04-19: lines and arrows don't honor scaleX in the line
      // renderer (endpoints come straight from left/width/x1/x2), so the
      // live preview has to bake the scale into those fields directly —
      // just like the polygon/polyline path bakes it into points + scale.
      // Resolve the line's current absolute endpoints, scale them around
      // the drag anchor, then rewrite renderObj with the new endpoint-
      // derived bbox + offsets. Arrows follow the same path once they
      // route their line child through the same drag handler (future).
      const objectType = String(renderObj.type || '').toLowerCase();
      if (objectType === 'line') {
        const vr = visualTransform.resize;
        const cx = (obj.left ?? 0) + (obj.width ?? 0) / 2;
        const cy = (obj.top ?? 0) + (obj.height ?? 0) / 2;
        const absX1 = cx + (obj.x1 ?? 0);
        const absY1 = cy + (obj.y1 ?? 0);
        const absX2 = cx + (obj.x2 ?? 0);
        const absY2 = cy + (obj.y2 ?? 0);
        // Signed: past the opposite side the line mirrors (owner 2026-11-03).
        const sx = signedLineResizeScale(vr.scaleX);
        const sy = signedLineResizeScale(vr.scaleY);
        // Step 1: scale endpoints + stored midpoint around the LOCAL
        // anchor in pre-rotation frame. This produces a naive new
        // shape whose local anchor stayed put but whose curve-
        // inclusive bbox center (the rotation pivot) has drifted.
        const naiveX1 = vr.anchorX + (absX1 - vr.anchorX) * sx;
        const naiveY1 = vr.anchorY + (absY1 - vr.anchorY) * sy;
        const naiveX2 = vr.anchorX + (absX2 - vr.anchorX) * sx;
        const naiveY2 = vr.anchorY + (absY2 - vr.anchorY) * sy;
        const storedMid = obj?.data?.midpoint;
        const naiveMid = storedMid
          ? { x: vr.anchorX + (storedMid.x - vr.anchorX) * sx, y: vr.anchorY + (storedMid.y - vr.anchorY) * sy }
          : null;
        // Step 2: Δ-compensation so the WORLD anchor (the visible
        // handle edge the user is pulling AGAINST) stays pinned at
        // any angle. Same (R - I)·Δ shift used by endpoint/midpoint
        // drag. Without this, a rotated line grows in both directions
        // as the pivot drifts — which is the exact symptom reported
        // 2026-04-20.
        const pivotOld = computeLineBboxCenter(
          { x1: absX1, y1: absY1, x2: absX2, y2: absY2 },
          storedMid || null,
        );
        const pivotNaive = computeLineBboxCenter(
          { x1: naiveX1, y1: naiveY1, x2: naiveX2, y2: naiveY2 },
          naiveMid,
        );
        const angleRadR = ((obj.angle ?? 0) * Math.PI) / 180;
        const cosR = Math.cos(angleRadR);
        const sinR = Math.sin(angleRadR);
        const dXr = pivotNaive.x - pivotOld.x;
        const dYr = pivotNaive.y - pivotOld.y;
        const shiftXr = (cosR - 1) * dXr - sinR * dYr;
        const shiftYr = sinR * dXr + (cosR - 1) * dYr;
        const newAbsX1 = naiveX1 + shiftXr;
        const newAbsY1 = naiveY1 + shiftYr;
        const newAbsX2 = naiveX2 + shiftXr;
        const newAbsY2 = naiveY2 + shiftYr;
        const shiftedMid = naiveMid
          ? { x: naiveMid.x + shiftXr, y: naiveMid.y + shiftYr }
          : null;
        const newBoxLeft = Math.min(newAbsX1, newAbsX2);
        const newBoxTop = Math.min(newAbsY1, newAbsY2);
        const newBoxW = Math.max(1, Math.abs(newAbsX2 - newAbsX1));
        const newBoxH = Math.max(1, Math.abs(newAbsY2 - newAbsY1));
        const newCx = newBoxLeft + newBoxW / 2;
        const newCy = newBoxTop + newBoxH / 2;
        const newData = shiftedMid
          ? { ...obj.data, midpoint: shiftedMid }
          : obj.data;
        renderObj = {
          ...obj,
          left: newBoxLeft,
          top: newBoxTop,
          width: newBoxW,
          height: newBoxH,
          x1: newAbsX1 - newCx,
          y1: newAbsY1 - newCy,
          x2: newAbsX2 - newCx,
          y2: newAbsY2 - newCy,
          scaleX: 1,
          scaleY: 1,
          data: newData,
        };
      }
      // Re-render the element with modified props
      // UX 2026-04-20: counter pins must re-dispatch to renderCounter during
      // resize, not to renderEllipse — otherwise the live drag preview loses
      // the nub tip and the number and the user sees a plain circle until
      // they release. Mirror the initial dispatch's counter-first ordering.
      if (renderObj?.data?.type === 'counter') {
        renderElement = renderCounter(renderObj, i);
      } else if (objectType === 'path' && Array.isArray(renderObj.path) && renderObj.path.length > 0) {
        renderElement = renderPath(renderObj, i);
      } else if (isPdfStampProxy(renderObj)) {
        // A stamp follows the grabber too; it is drawn the right way round
        // even when a grabber has passed the opposite side.
        renderElement = <image {...getPdfStampProxySvgProps(renderObj)} {...lightInkPicture(renderObj)} data-pdf-stamp-proxy="true" data-symbol-stamp={isSymbolStamp(renderObj) ? renderObj.data.symbolStamp.id : undefined} />;
      } else if (objectType === 'rect') {
        renderElement = renderRect(renderObj, i);
      } else if (objectType === 'line') {
        renderElement = renderLine(renderObj, i);
      } else if (objectType === 'group' && Array.isArray(renderObj.objects) && renderObj.objects.length > 0) {
        renderElement = renderArrow(renderObj, i);
      } else if (objectType === 'circle' || objectType === 'ellipse') {
        renderElement = renderEllipse(renderObj, i);
      } else if (objectType === 'polygon' && Array.isArray(renderObj.points) && renderObj.points.length > 0) {
        renderElement = renderPolygon(renderObj, i);
      } else if (objectType === 'polyline' && Array.isArray(renderObj.points) && renderObj.points.length > 0) {
        renderElement = renderPolyline(renderObj, i);
      } else if (objectType === 'textbox' || objectType === 'i-text' || objectType === 'text') {
        renderElement = renderText(renderObj, i);
      }
    }

    // renderPath's historical transform predates persisted flip/skew. Override
    // only its transform prop here so visible ink, hover, and hit testing all
    // use the same Fabric 7.4 matrix without changing paint or path bytes.
    if (
      String(renderObj?.type || '').toLowerCase() === 'path'
      && renderElement
    ) {
      // A moved-only plain <path> gets the move written into its data instead
      // (resolveBakedFabricPath); the drawn result is the same.
      let baked = renderElement.type === 'path'
        ? cachedMarkGeometry('bakedPath', renderObj, renderObj === obj, resolveBakedFabricPath)
        : null;
      if (!isBakedPathCurrent(baked, renderObj)) baked = null;
      renderElement = cloneElement(renderElement, baked
        ? { d: baked.d, transform: undefined }
        : { transform: cachedMarkGeometry('pathTransform', renderObj, renderObj === obj, buildFabricPathSvgTransform) });
    }

    const bbox = cachedMarkGeometry('bbox', renderObj, renderObj === obj, getAnnotationBBox);
    const annotationIsSelected = selectedIds.has(i);
    // UX: Phase 19 follow-up — members of a multi-selection share the
    // same visual treatment as cursor-hover (blue glow) instead of each
    // getting their own dashed box. The outer group union box and its
    // handles carry the "you have a group selection" affordance, so the
    // inner per-annotation dashed boxes were redundant and noisy. Single-
    // selection (size === 1) keeps its own full overlay with handles.
    // UX: Phase 19 follow-up — treat combined selection count (annotation
    // + callout) as the "is this a multi-select?" signal. Using just
    // selectedIds.size missed the case where the user picked one
    // annotation plus one callout, which left the annotation still
    // rendering its own single-shape bounding box with handles.
    const totalSelectedForHover =
      (selectedIds?.size || 0) + (effectiveSelectedCalloutIds?.size || 0);
    const annotationIsHovered = (hoveredId === i && !annotationIsSelected)
      || (annotationIsSelected && totalSelectedForHover > 1);

    // Compute transform attribute based on interaction mode
    const computedTransform = (() => {
      if (!visualTransform) return undefined;
      // Single annotation visual transform (from Plan 02)
      if (typeof visualTransform.id === 'number' && visualTransform.id === i) {
        if (visualTransform.previewObjects?.[i]) return undefined;
        if (visualTransform.resize) {
          if (usesPathPageResize) return undefined;
          if (Array.isArray(visualTransform.resize.pageMatrix)) {
            return `matrix(${visualTransform.resize.pageMatrix.join(' ')})`;
          }
          // Imported paths: use SVG transform to scale around anchor point
          if (isImportedPath(obj) || absoluteCoordPath) {
            const { scaleX, scaleY, anchorX, anchorY } = visualTransform.resize;
            return `translate(${anchorX}, ${anchorY}) scale(${scaleX}, ${scaleY}) translate(${-anchorX}, ${-anchorY})`;
          }
          // Standard objects (including lines after 2026-04-19 endpoint bake):
          // element is re-rendered at new scale, no transform needed.
          return undefined;
        }
        if (visualTransform.rotate) {
          // Use deltaAngle for the wrapper — the annotation renderer already applies
          // its committed angle internally, so we only add the change to avoid double-rotation.
          const { deltaAngle, cx, cy } = visualTransform.rotate;
          return `rotate(${deltaAngle}, ${cx}, ${cy})`;
        }
        if (visualTransform.counterPointerAngle != null) {
          return undefined;
        }
        // Move: simple translate
        return `translate(${visualTransform.dx}, ${visualTransform.dy})`;
      }
      // Group visual transform (Plan 03)
      if (visualTransform.id === 'group' && visualTransform.affectedIds?.has(i)) {
        return `translate(${visualTransform.dx}, ${visualTransform.dy})`;
      }
      return undefined;
    })();
    const copyDragOrigin = visualTransform?.copy === true
      && !visualTransform.previewObjects
      && (visualTransform.id === i || (visualTransform.id === 'group' && visualTransform.affectedIds?.has(i)))
      ? `translate(${-(visualTransform.dx || 0)}, ${-(visualTransform.dy || 0)})`
      : null;
    if (obj?.data?.measure && (renderObj !== obj || computedTransform)) {
      // Lay out rotated captions at the new angle so they stay readable
      // throughout a turn, just as they do once the angle is saved.
      const turn = visualTransform?.id === i && visualTransform.rotate;
      const measureObj = turn ? { ...renderObj, angle: turn.angle } : renderObj;
      liveMeasureLabels.set(i, {
        label: displayedMeasureLabel(measureObj, effectiveMeasureScale),
        captions: measureObj !== obj && isFeatureOn('measure-plus')
          ? measureSegmentCaptions(measureObj, markMeasureScale(measureObj, effectiveMeasureScale))
          : null,
        transform: turn ? undefined : computedTransform,
      });
    }

    const isBeingEdited = editingAnnotationIndex != null && i === editingAnnotationIndex;
    // UX 2026-04-19: bbox edit mode (counter / line / arrow / polygon /
    // polyline double-click) does NOT mount a Fabric edit canvas — the SVG
    // layer renders the uniform resize + rotate chrome itself. The shape
    // must stay visible with pointer-events active, otherwise the user sees
    // a bounding box with no shape inside and no way to dismiss.
    const isBboxEdit = isBeingEdited && editingAnnotationEditType === 'bbox';
    // Plan 15-04 Step 1: extended "SVG stays visible as the visual truth" pattern
    // from shapes to textbox + i-text + text. Sidesteps the Canvas 2D vs SVG
    // rasterizer divergence documented in CLAUDE.md 2026-04-10 and fixes the
    // edit-enter visual jump (Bug C). Fabric will be rendered transparently in
    // a follow-up step so only the caret shows; for now both layers may
    // visually overlap while we confirm the swap is structurally safe.
    const objTypeForEdit = String(obj.type || '').toLowerCase();
    const isInPlaceEdit = isBeingEdited && EDIT_IN_PLACE_TYPES.has(objTypeForEdit);
    const hideForEdit = isBeingEdited && !isInPlaceEdit && !isBboxEdit;
    // Owner after Test 46: carried onto another page -> hidden here (a
    // copy-drag hides only the copy; the original stays drawn).
    const carriedAway = visualTransform?.crossPageAway === true
      && (visualTransform.id === i || (visualTransform.id === 'group' && visualTransform.affectedIds?.has(i)));
    const hideForCrossPage = carriedAway && !copyDragOrigin;

    // UX 2026-07-14 (same-surface editor): during edit, TextEditOverlay is
    // the visible glyph surface — caret and letters share ONE CSS layout, so
    // they can never drift apart (the fabric-era caret bug). hideText=true
    // makes the SVG skip only the glyph foreignObject; the border/background
    // rects keep painting here from liveTextEditBounds, which still feeds
    // per-keystroke width/height so the box grows with the overlay's wrap.
    // Both surfaces consume buildPlainTextContentStyle, so the glyphs the
    // overlay shows are pixel-identical to what the SVG paints post-commit.
    if (isBeingEdited && TEXT_EDIT_TYPES.has(objTypeForEdit)) {
      renderElement = renderText(renderObj, i, liveTextEditBounds || null, true);
    }
    const tinted = (moves, hidden) => (pageTintBox && pageTint.indices.has(i) && renderElement ? (
      <PageTinted box={pageTintBox} transform={moves} hidden={hidden} layerId={obj?.layerId || 'default'}>
        {renderElement}
      </PageTinted>
    ) : renderElement);
    const renderIdentity = getAnnotationRenderIdentity(obj);
    // UX 2026-09-15 (Drawboard parity — Pan is a selection mode): label every
    // editor-bearing carrier so a Pan-mode double-click / double-tap can route
    // to the right editor straight off the DOM, with no second copy of the
    // type→editor switch. Attributes only — pointer events are untouched, so
    // this cannot steal a pan drag and paints no hover / selection chrome.
    // null for pen strokes and plain shapes, which have no second-level editor.
    const editEntryKind = (editEntryTargetsMounted && isObjectInteractive)
      ? resolveEditEntryKind(obj)
      : null;

    // UX 2026-09-09 (Drawboard PDF): a CLOUD's scallop glow paints UNDER the
    // ink. Resolved here, ABOVE the visible render, because the glow is a
    // 2.85x-wide #4a90e2 stroke at 0.666 opacity — emitted after the ink (as
    // it was, inside the hit-target group) it covered the user's stroke and a
    // selected red cloud read blue. Drawboard keeps the cloud's own colour and
    // shows the highlight only as a rim, which is what an underlay gives.
    // One resolve serves both the underlay and the hit target below.
    const cloudRenderGeometry = resolveAnnotationCloudSpec(renderObj)
      ? resolveCloudAnnotationGeometry(renderObj)
      : null;
    // Owner Test 45: a clouded text box glows along its humps like a clouded
    // rectangle (its border IS that rectangle cloud); it keeps hit-testing by
    // its whole box, so only the glow takes this geometry.
    const cloudGlowGeometry = cloudRenderGeometry
      || (objTypeForEdit === 'textbox' && !isBeingEdited ? markBorderCloudGeometry(renderObj) : null);
    // KAL-1001: a cloud picked on its own shows its handles only, as every other
    // shape does. annotationIsHovered also covers a group pick.
    const cloudGlowVisible = !!cloudGlowGeometry && annotationIsHovered;
    // UX 2026-09-10 (round 4, defect 4): painting the glow UNDER the ink is
    // only safe while the ink is opaque. At the app's translucent cloud stroke
    // (rgba alpha 0.5) the 0.666-opacity blue showed straight THROUGH the
    // crowns and a red cloud read purple the moment it was selected —
    // reproduced live in Drawboard PDF too, which uses a plain unmasked
    // underlay. The glow now carries the same knockout the fill does: the ink
    // band (the outline stroked at the ink width) is masked OUT of it, so the
    // blue is a ring on either side of the stroke and never sits beneath it.
    const cloudGlowPaint = cloudGlowVisible
      ? buildCloudGlowPaint(cloudGlowGeometry, {
        maskId: cloudGlowMaskIdFor(`p${pageNumber}-${obj?.id || renderIdentity.annotationId || i}`),
      })
      : null;

    return (
      <g
        key={`wrapper-${obj.id || i}`}
        data-annotation-index={i}
        data-annotation-id={renderIdentity.annotationId}
        data-pdf-annotation-id={obj?.pdfAnnotationId || obj?.data?.pdfAnnotationId || ''}
        data-pdf-annotation-type={obj?.pdfAnnotationType || obj?.data?.pdfAnnotationType || ''}
        // Phase 29 (Plan 29-04 Info 1 resolution) — e2e test seams.
        // data-anno-id mirrors the CRDT-side annoId (Plan 29-02 bridge writes
        // the same key into Y.Map), giving Playwright a stable selector that
        // survives Fabric.js internal handle churn. data-author-id surfaces
        // meta.authorId from the Y.Map sidecar (Plan 29-06 awareness consumer
        // reads this attribute too) so two-clients-undo-isolation can verify
        // per-user attribution without scraping internal state. Pure attribute
        // pass-through — ZERO behavior change. CLAUDE.md SVG rule honored
        // (viewBox owns all zoom; no JS coordination added).
        data-anno-id={renderIdentity.annotationId}
        data-author-id={renderIdentity.authorId}
        // Nightly 'layer-focus': the mark's layer, so the focus stylesheet
        // (utils/layerFocus.js) can fade the other layers. Attribute only.
        data-mark-layer={obj?.layerId || 'default'}
        // Pan/Select edit-entry hit layer (see panEditEntryEnabled). Present in
        // Pan AND in every Select mode; absent for annotations with no editor.
        data-edit-entry-kind={editEntryKind || undefined}
        data-pan-edit-entry={editEntryKind ? 'true' : undefined}
        style={{
          cursor: annotationIsSelected ? 'move' : (annotationIsHovered ? 'pointer' : undefined),
          opacity: (hideForEdit || hideForCrossPage) ? 0 : undefined,
          // UX 2026-04-19: bbox edit mode keeps pointer events live so the
          // user can click the SVG handles (resize + rotate) and drag the
          // shape inside the uniform box. Without this, the handles render
          // but don't react to clicks.
          pointerEvents: (isBeingEdited && !isBboxEdit) ? 'none' : undefined,
        }}
        transform={computedTransform}
      >
        {/* Cloud scallop glow — an UNDERLAY, painted before the ink so the
            cloud keeps its own colour and the blue only shows as a rim
            (Drawboard PDF). In page units, so it hugs the crowns at every
            zoom instead of a fixed pixel band. Stays on while selected. */}
        {cloudGlowPaint && (
          <g transform={cloudGlowPaint.transform} style={{ pointerEvents: 'none' }}>
            {cloudGlowPaint.mask && (
              <mask
                id={cloudGlowPaint.mask.id}
                maskUnits="userSpaceOnUse"
                x={cloudGlowPaint.mask.x}
                y={cloudGlowPaint.mask.y}
                width={cloudGlowPaint.mask.width}
                height={cloudGlowPaint.mask.height}
              >
                <rect
                  x={cloudGlowPaint.mask.x}
                  y={cloudGlowPaint.mask.y}
                  width={cloudGlowPaint.mask.width}
                  height={cloudGlowPaint.mask.height}
                  fill="#fff"
                />
                <path
                  d={cloudGlowPaint.d}
                  fill="none"
                  stroke="#000"
                  strokeWidth={cloudGlowPaint.inkWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  data-cloud-glow-knockout="true"
                />
              </mask>
            )}
            <path
              d={cloudGlowPaint.d}
              fill="none"
              stroke="#4a90e2"
              strokeOpacity={CLOUD_HOVER_GLOW_OPACITY}
              strokeWidth={cloudGlowPaint.glowWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              mask={cloudGlowPaint.mask ? `url(#${cloudGlowPaint.mask.id})` : undefined}
              data-cloud-glow="true"
              style={{ pointerEvents: 'none' }}
            />
          </g>
        )}
        {/* Copy-drag: the original stays where it is while its copy follows
            the pointer — drawn here, undoing the wrapper's move translate. */}
        {copyDragOrigin && (
          <g transform={copyDragOrigin} style={{ pointerEvents: 'none' }} data-copy-drag-original="true">
            {tinted(undefined, hideForEdit)}
          </g>
        )}
        {/* Actual annotation render — pointerEvents none so clicks pass to hit rect */}
        <g style={{ pointerEvents: 'none', opacity: carriedAway && copyDragOrigin ? 0 : undefined }}>
          {tinted(computedTransform, hideForEdit || carriedAway)}
        </g>
        {/* Hover outline + hit area — line uses line-shaped hit, counter uses
            pin-shaped outline matching renderCounter, others use rect */}
        {(() => {
          const objTypeLower = String(renderObj.type || '').toLowerCase();
          const isCounterObj = renderObj.data?.type === 'counter';

          if (objTypeLower === 'line') {
            const ep = getLineEndpoints(renderObj);
            const isArrow = renderObj.tool === 'arrow';
            // UX 2026-04-20: the hover-glow arrowhead must point along the
            // same direction as the SVG arrowhead. For curved lines/arrows
            // the SVG arrowhead rotates to the bezier's tangent at t=1 (via
            // getCurveEndAngle) — the straight chord angle used previously
            // made the glow triangle face a different direction than the
            // visible one once the line was bent.
            const __mp = renderObj.data?.midpoint;
            const __isCurved = !!__mp
              && distanceToLineSegment(__mp, { x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }) > 1;
            const arrowAngleDeg = __isCurved
              ? getCurveEndAngle({ x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }, __mp)
              : (Math.atan2(ep.y2 - ep.y1, ep.x2 - ep.x1) * 180 / Math.PI);
            // UX 2026-04-20: mirror renderLine's rotation wrapper so the
            // hover glow + hit area rotate with the line. Pivot is the
            // curve-inclusive bbox center (same as renderLine, the bbox-
            // edit overlay, and the single-click handle wrapper) so every
            // surface that reacts to the user's pointer lines up with
            // the visible rotated shape instead of sitting at a stale
            // pre-rotation position.
            const lineAngle = renderObj.angle ?? 0;
            const lineBC = computeLineBboxCenter(
              { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
              renderObj.data?.midpoint || null,
            );
            const lineCx = lineBC.x;
            const lineCy = lineBC.y;
            const lineRotate = lineAngle !== 0
              ? `rotate(${lineAngle}, ${lineCx}, ${lineCy})`
              : undefined;
            // UX 2026-04-20: curved lines / arrows need the hover glow and
            // the invisible hit area to trace the bezier, not the straight
            // chord between endpoints. Detect curve via the same 1-px
            // hysteresis renderLine uses (distanceToLineSegment > 1) and
            // fall back to a straight segment when the midpoint is within
            // the threshold or absent.
            const lineMidpoint = renderObj.data?.midpoint;
            const lineIsCurved = !!lineMidpoint
              && distanceToLineSegment(lineMidpoint, { x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }) > 1;
            const lineCurveD = lineIsCurved
              ? getCurvedPath({ x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }, lineMidpoint)
              : null;
            return (
              <g transform={lineRotate}>
                {/* Hover halo along the line and round its arrowheads.
                    Owner 2026-10-02: ONE seamless shape - every part opaque
                    inside one group that carries the translucency, so the
                    shaft's halo and the head's halo never stack into a
                    darker seam where they overlap. Both ends' heads, the
                    same endings renderLine draws (resolveLineEndingStyles). */}
                {annotationIsHovered && (lineIsCurved || !isDimensionMeasure(renderObj)) && (() => {
                  const lineSw = renderObj.strokeWidth || 2;
                  const endings = resolveLineEndingStyles(renderObj);
                  const headGlowSw = Math.max(3, lineSw + 2);
                  const startAngleDeg = __isCurved
                    ? getCurveEndAngle({ x: ep.x2, y: ep.y2 }, { x: ep.x1, y: ep.y1 }, __mp)
                    : (Math.atan2(ep.y1 - ep.y2, ep.x1 - ep.x2) * 180 / Math.PI);
                  const from = { x: ep.x1, y: ep.y1 };
                  const to = { x: ep.x2, y: ep.y2 };
                  const headOptions = {
                    geometry: endings.geometry,
                    length: __isCurved ? curvedLineLength(from, to, __mp) : Math.hypot(to.x - from.x, to.y - from.y),
                  };
                  const endSpec = endings.endStyle && endings.endStyle !== ARROWHEAD_STYLES.NONE
                    ? buildArrowheadRenderSpec(endings.endStyle, ep.x2, ep.y2, arrowAngleDeg, '#4a90e2', lineSw, headOptions)
                    : null;
                  const startSpec = endings.startStyle && endings.startStyle !== ARROWHEAD_STYLES.NONE
                    ? buildArrowheadRenderSpec(endings.startStyle, ep.x1, ep.y1, startAngleDeg, '#4a90e2', lineSw, headOptions)
                    : null;
                  return (
                    <g
                      data-hover-halo={isArrow ? 'arrow' : 'line'}
                      opacity={HOVER_HALO_OPACITY}
                      stroke="#4a90e2"
                      fill="none"
                      style={{ pointerEvents: 'none' }}
                    >
                      {lineIsCurved ? (
                        <path d={lineCurveD} strokeWidth={Math.max(6, lineSw + 4)} strokeLinecap="round" />
                      ) : (
                        <line
                          x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2}
                          strokeWidth={Math.max(6, lineSw + 4)}
                          strokeLinecap="round"
                        />
                      )}
                      {renderArrowheadHalo(endSpec, headGlowSw)}
                      {renderArrowheadHalo(startSpec, headGlowSw)}
                    </g>
                  );
                })()}
                {/* Invisible thick hit area — path when curved so clicks
                    along the bend register, line otherwise. */}
                {lineIsCurved ? (
                  <path
                    d={lineCurveD}
                    stroke="transparent"
                    fill="none"
                    strokeWidth={markHitBand((renderObj.strokeWidth || 2) / inverseScale, 1)}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'stroke' : 'none'}
                    data-shape-hit-target="line"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                ) : (
                  <line
                    x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2}
                    stroke="transparent"
                    strokeWidth={markHitBand((renderObj.strokeWidth || 2) / inverseScale, 1)}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    // UX: Plan 14-02 UX-01 — gate on isSelectTool (not
                    // isInteractive) so click-to-select / hover / double-click
                    // only fire in Select mode. Line/arrow/callout creation
                    // tools flow their pointer events to handleSvgPointerDown
                    // on the SVG root instead of re-selecting this existing
                    // annotation mid-drag.
                    pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'stroke' : 'none'}
                    data-shape-hit-target="line"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                )}
                {/* 'measure-plus': a dimension line is drawn off its points,
                    so the line the user sees takes the press too, and the
                    halo traces its ink, not the bare paper between them. */}
                {!lineIsCurved && isDimensionMeasure(renderObj) && (() => {
                  const geo = dimensionLineGeometry(ep, { leader: dimensionLeader(renderObj) });
                  if (!geo) return null;
                  return (
                    <>
                      {annotationIsHovered && (
                        <path
                          data-hover-halo="dimension"
                          d={[[geo.a, geo.b], ...geo.extensions].map(([p, q]) => `M ${p.x},${p.y} L ${q.x},${q.y}`).join(' ')}
                          fill="none"
                          stroke="#4a90e2"
                          opacity={HOVER_HALO_OPACITY}
                          strokeWidth={Math.max(6, (renderObj.strokeWidth || 2) + 4)}
                          strokeLinecap="round"
                          style={{ pointerEvents: 'none' }}
                        />
                      )}
                      <line
                        x1={geo.a.x} y1={geo.a.y} x2={geo.b.x} y2={geo.b.y}
                        stroke="transparent"
                        strokeWidth={markHitBand((renderObj.strokeWidth || 2) / inverseScale, 1)}
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'stroke' : 'none'}
                        data-shape-hit-target="dimension-line"
                        onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                        onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                        onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                        onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                      />
                    </>
                  );
                })()}
              </g>
            );
          }

          if (isCounterObj) {
            // UX: counter hover outline hugs the pin shape (circle body + nub),
            // NOT the enclosing bbox rect — a square-glow around a pin-shaped
            // counter looks wrong. Geometry mirrors renderCounter exactly so
            // the glow tracks the nub direction via data.pointerAngle. Tangent
            // + long-arc path matches svgAnnotationRenderers.jsx:541-564.
            const r = (renderObj.radius || 14) * Math.abs(renderObj.scaleX || 1);
            const cx = (renderObj.left || 0) + r;
            const cy = (renderObj.top || 0) + r;
            const pointerAngleDeg = renderObj.data?.pointerAngle ?? 225;
            const angleRad = (pointerAngleDeg * Math.PI) / 180;
            const tipExt = r * 0.5;
            const tipDistance = r + tipExt;
            const tipX = cx + Math.cos(angleRad) * tipDistance;
            const tipY = cy + Math.sin(angleRad) * tipDistance;
            const tangentHalfAngle = Math.acos(r / tipDistance);
            const t1a = angleRad + tangentHalfAngle;
            const t2a = angleRad - tangentHalfAngle;
            const t1x = cx + Math.cos(t1a) * r;
            const t1y = cy + Math.sin(t1a) * r;
            const t2x = cx + Math.cos(t2a) * r;
            const t2y = cy + Math.sin(t2a) * r;
            const pinPathD = `M ${tipX},${tipY} L ${t1x},${t1y} A ${r},${r} 0 1 1 ${t2x},${t2y} Z`;
            const counterHitProps = getShapeHitTargetProps({
              fill: renderObj.fill,
              stroke: renderObj.stroke,
              strokeWidth: renderObj.strokeWidth || 1,
              hitStrokeWidth: markHitBand(renderObj.strokeWidth || 1),
              isInteractive: annotationHitTargetsInteractive && isObjectInteractive,
            });
            return (
              <g>
                {/* Pin-shaped hover glow — stroke only so the number + fill
                    show through. pointer-events none; hit detection stays on
                    the invisible hit-area rect below. A picked pin has it too:
                    it has no box, and beside others you could not tell which
                    one the handles belong to (KAL-1065). */}
                {(annotationIsHovered || annotationIsSelected) && (
                  <path
                    d={pinPathD}
                    fill="none"
                    stroke="#4a90e2"
                    strokeOpacity={0.4}
                    // UX 2026-07-14 (zoom-scaling unification): page-unit glow
                    // that scales with zoom — same max(6, sw+4) contract as the
                    // gold rect/ellipse hover glow (pin is filled, sw 0 → 6).
                    strokeWidth={6}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <path
                  d={pinPathD}
                  fill={counterHitProps.fill}
                  stroke={counterHitProps.stroke}
                  strokeWidth={counterHitProps.strokeWidth}
                  pointerEvents={counterHitProps.pointerEvents}
                  data-shape-hit-target="counter"
                  onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                  onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                  onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                  onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                />
              </g>
            );
          }

          if (objTypeLower === 'group' && Array.isArray(renderObj.objects) && renderObj.objects.length > 0) {
            // fabric 7: toObject() emits capitalized child types — compare
            // case-insensitively (legacy saves stay lowercase).
            const lineChild = renderObj.objects.find(
              (o) => o && ['line', 'polyline', 'path'].includes(String(o.type || '').toLowerCase())
            );
            const arrowHead = renderObj.objects.find(
              (o) => o && (o.name === 'arrowHead' || String(o.type || '').toLowerCase() === 'triangle')
            );
            if (lineChild) {
              const x1 = (renderObj.left || 0) + (lineChild.x1 || 0);
              const y1 = (renderObj.top || 0) + (lineChild.y1 || 0);
              const x2 = (renderObj.left || 0) + (lineChild.x2 || 0);
              const y2 = (renderObj.top || 0) + (lineChild.y2 || 0);
              const dx = x2 - x1;
              const dy = y2 - y1;
              const angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);
              const headSize = groupArrowHeadSize(renderObj.strokeWidth || 2, Math.hypot(dx, dy));
              const lineEndX = arrowHead ? x2 - (headSize / 3) * Math.cos(angleDeg * Math.PI / 180) : x2;
              const lineEndY = arrowHead ? y2 - (headSize / 3) * Math.sin(angleDeg * Math.PI / 180) : y2;
              const hitStrokeWidth = markHitBand((renderObj.strokeWidth || 2) / inverseScale, 1);
              return (
                <g>
                  {annotationIsHovered && (
                    // Owner 2026-10-02: one seamless halo (HOVER_HALO_OPACITY).
                    <g
                      data-hover-halo="arrow"
                      opacity={HOVER_HALO_OPACITY}
                      stroke="#4a90e2"
                      fill="none"
                      style={{ pointerEvents: 'none' }}
                    >
                      <line
                        x1={x1}
                        y1={y1}
                        x2={lineEndX}
                        y2={lineEndY}
                        strokeWidth={Math.max(6, (renderObj.strokeWidth || 2) + 4)}
                        strokeLinecap="round"
                      />
                      {arrowHead && (
                        <polygon
                          points={`${-headSize / 3},${-headSize / 2} ${headSize * 2 / 3},0 ${-headSize / 3},${headSize / 2}`}
                          strokeWidth={Math.max(3, (renderObj.strokeWidth || 2) + 2)}
                          strokeLinejoin="round"
                          transform={`translate(${x2},${y2}) rotate(${angleDeg})`}
                        />
                      )}
                    </g>
                  )}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={lineEndX}
                    y2={lineEndY}
                    stroke="rgba(0,0,0,0.001)"
                    strokeWidth={hitStrokeWidth}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'stroke' : 'none'}
                    data-shape-hit-target="group-line"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                  {arrowHead && (
                    <polygon
                      points={`${-headSize / 3},${-headSize / 2} ${headSize * 2 / 3},0 ${-headSize / 3},${headSize / 2}`}
                      fill="rgba(0,0,0,0.001)"
                      stroke="rgba(0,0,0,0.001)"
                      strokeWidth={Math.max(2, renderObj.strokeWidth || 2)}
                      strokeLinejoin="round"
                      transform={`translate(${x2},${y2}) rotate(${angleDeg})`}
                      pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'all' : 'none'}
                      data-shape-hit-target="group-arrowhead"
                      onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                      onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                      onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                      onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                    />
                  )}
                </g>
              );
            }
          }

          // UX 2026-09-09: a CLOUD (rect, ellipse/circle, polygon or polyline
          // carrying the Cloud border style) hovers and hit-tests on its
          // scalloped crowns, not on the base shape they were built from - the
          // studio's own hit surface is a transparent 18-unit stroke along the
          // crowns, and Drawboard's hover outline hugs the scallops, so a
          // click or hover on a hump apex lands on the cloud instead of the
          // page. A filled cloud is also grabbable across its whole scalloped
          // interior (the same region the fill paints); an unfilled one stays
          // edge-only like every other hollow shape.
          // Resolved once at the top of this annotation's render — the glow
          // underlay (painted BEFORE the ink) and this hit surface share it.
          const cloudHitGeometry = cloudRenderGeometry;
          if (cloudHitGeometry) {
            const cloudD = cloudCommandsToPathData(cloudHitGeometry.outline);
            const cloudFillD = cloudHitGeometry.fill && hasVisiblePaint(renderObj.fill)
              ? cloudCommandsToPathData(cloudHitGeometry.fill)
              : null;
            const sw = cloudHitGeometry.strokeWidth || 1;
            const cloudInteractive = annotationHitTargetsInteractive && isObjectInteractive;
            return (
              <g transform={cloudHitGeometry.transform}>
                {cloudFillD && (
                  <path
                    d={cloudFillD}
                    fill="rgba(0,0,0,0.001)"
                    fillRule="nonzero"
                    stroke="none"
                    pointerEvents={cloudInteractive ? 'fill' : 'none'}
                    data-shape-hit-target="cloud-fill"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                )}
                <path
                  d={cloudD}
                  fill="none"
                  stroke="rgba(0,0,0,0.001)"
                  strokeWidth={markHitBand(sw, inverseScale / getSvgMatrixMaxScale(cloudHitGeometry.transform))}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents={cloudInteractive ? 'stroke' : 'none'}
                  data-shape-hit-target="cloud"
                  onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                  onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                  onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                  onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                />
              </g>
            );
          }

          // UX: shape-tracing hover halos and hit targets. These branches
          // duplicate the shape's own geometry instead of using bbox rects,
          // so blank interiors of unfilled shapes and concave polygon voids
          // are not selectable.
          if ((objTypeLower === 'polygon' || objTypeLower === 'polyline')
              && Array.isArray(renderObj.points) && renderObj.points.length > 0) {
            const isPolygonShape = objTypeLower === 'polygon';
            const pointsStr = renderObj.points
              .map((p) => `${p?.x ?? 0},${p?.y ?? 0}`)
              .join(' ');
            // A curve's glow follows the smooth curve it draws (polySpline.js).
            const glowSplineStep = isPolygonShape ? 0 : polySplineStep(renderObj);
            const glowCurveD = glowSplineStep ? splinePathD(renderObj.points, glowSplineStep) : null;
            const GlowTag = glowCurveD ? 'path' : 'polyline';
            // ...and its hit band follows that curve too, not the stored samples.
            const hitPointsStr = glowSplineStep
              ? smoothPolylinePoints(renderObj, SPLINE_HIT_TOLERANCE).map((p) => `${p.x},${p.y}`).join(' ')
              : pointsStr;
            const shapeLeft = renderObj.left ?? 0;
            const shapeTop = renderObj.top ?? 0;
            const shapeAngle = renderObj.angle ?? 0;
            const shapeSx = renderObj.scaleX ?? 1;
            const shapeSy = renderObj.scaleY ?? 1;
            const shapePathOffsetX = renderObj.pathOffset?.x || 0;
            const shapePathOffsetY = renderObj.pathOffset?.y || 0;
            // UX 2026-04-20: match renderPolygon / renderPolyline rotation
            // center. The previous `rotate(${angle})` with no center spun the
            // hover glow around the parent group's origin, not the shape
            // centroid — so the glow flew off to the wrong position the
            // moment the user rotated a polygon/polyline. Compute the same
            // rotCenter (scaled, pathOffset-adjusted centroid of the point
            // array) the shape renderer uses so the glow traces the rotated
            // shape exactly.
            let shapeMinX = Infinity, shapeMaxX = -Infinity, shapeMinY = Infinity, shapeMaxY = -Infinity;
            for (const p of renderObj.points) {
              const px = typeof p?.x === 'number' ? p.x : 0;
              const py = typeof p?.y === 'number' ? p.y : 0;
              if (px < shapeMinX) shapeMinX = px;
              if (px > shapeMaxX) shapeMaxX = px;
              if (py < shapeMinY) shapeMinY = py;
              if (py > shapeMaxY) shapeMaxY = py;
            }
            const shapeRawCenterX = (shapeMinX + shapeMaxX) / 2;
            const shapeRawCenterY = (shapeMinY + shapeMaxY) / 2;
            const shapeRotCenterX = shapeSx * (shapeRawCenterX - shapePathOffsetX);
            const shapeRotCenterY = shapeSy * (shapeRawCenterY - shapePathOffsetY);
            let shapeTransform = `translate(${shapeLeft}, ${shapeTop})`;
            if (shapeAngle !== 0) {
              shapeTransform += ` rotate(${shapeAngle}, ${shapeRotCenterX}, ${shapeRotCenterY})`;
            }
            if (shapeSx !== 1 || shapeSy !== 1) shapeTransform += ` scale(${shapeSx}, ${shapeSy})`;
            shapeTransform += ` translate(${-shapePathOffsetX}, ${-shapePathOffsetY})`;
            const sw = renderObj.strokeWidth || 1;
            const polyHitProps = getShapeHitTargetProps({
              fill: isPolygonShape ? renderObj.fill : 'none',
              stroke: renderObj.stroke,
              strokeWidth: sw,
              hitStrokeWidth: markHitBand(sw, inverseScale / (Math.max(Math.abs(shapeSx), Math.abs(shapeSy)) || 1)),
              isInteractive: annotationHitTargetsInteractive && isObjectInteractive,
            });
            return (
              <g>
                {annotationIsHovered && (
                  isPolygonShape ? (
                    <polygon
                      points={pointsStr}
                      transform={shapeTransform}
                      data-hover-glow="polygon"
                      fill="none"
                      stroke="#4a90e2"
                      strokeOpacity={0.4}
                      strokeWidth={Math.max(6, sw + 4)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ pointerEvents: 'none' }}
                    />
                  ) : (
                    <GlowTag
                      {...(glowCurveD ? { d: glowCurveD } : { points: pointsStr })}
                      transform={shapeTransform}
                      data-hover-glow="polyline"
                      fill="none"
                      stroke="#4a90e2"
                      strokeOpacity={0.4}
                      strokeWidth={Math.max(6, sw + 4)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ pointerEvents: 'none' }}
                    />
                  )
                )}
                {isPolygonShape ? (
                  <polygon
                    points={pointsStr}
                    transform={shapeTransform}
                    fill={polyHitProps.fill}
                    stroke={polyHitProps.stroke}
                    strokeWidth={polyHitProps.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents={polyHitProps.pointerEvents}
                    data-shape-hit-target="polygon"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                ) : (
                  <polyline
                    points={hitPointsStr}
                    transform={shapeTransform}
                    fill="none"
                    stroke={polyHitProps.stroke}
                    strokeWidth={polyHitProps.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents={polyHitProps.pointerEvents}
                    data-shape-hit-target="polyline"
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                )}
              </g>
            );
          }

          if (objTypeLower === 'rect') {
            // Rect hover: fat stroked rectangle tracing the shape's own edges.
            // Dims come straight from the renderRect formula (renderObj.width
            // * scaleX, etc.) so the halo aligns to the drawn rect, not the
            // bbox AABB (they coincide for non-rotated rects; for rotated
            // rects the rect renders with its own rotate transform).
            const rectW = Math.abs((renderObj.width || 0) * (renderObj.scaleX || 1));
            const rectH = Math.abs((renderObj.height || 0) * (renderObj.scaleY || 1));
            const rectL = renderObj.left || 0;
            const rectT = renderObj.top || 0;
            const rectCX = rectL + rectW / 2;
            const rectCY = rectT + rectH / 2;
            const sw = renderObj.strokeWidth || 1;
            const rectRotate = renderObj.angle
              ? `rotate(${renderObj.angle}, ${rectCX}, ${rectCY})`
              : undefined;
            const rectHitProps = getShapeHitTargetProps({
              fill: renderObj.fill,
              stroke: renderObj.stroke,
              strokeWidth: sw,
              hitStrokeWidth: markHitBand(sw),
              isInteractive: annotationHitTargetsInteractive && isObjectInteractive,
            });
            // Owner Test 15 (2026-10-02): the glow traces the border itself -
            // centred on the stroke's own line (renderRect pulls an inset-
            // contract border in by half its width) with the stroke's sharp
            // miter corners. It had round joins, so its corners were rounded
            // while the rectangle's are square and it did not hug the outline.
            const rectGlowInset = hoverGlowStrokeInset(renderObj);
            return (
              <g>
                {annotationIsHovered && (
                  <rect
                    x={rectL + rectGlowInset}
                    y={rectT + rectGlowInset}
                    width={Math.max(0, rectW - 2 * rectGlowInset)}
                    height={Math.max(0, rectH - 2 * rectGlowInset)}
                    transform={rectRotate}
                    fill="none"
                    stroke="#4a90e2"
                    strokeOpacity={0.4}
                    strokeWidth={Math.max(6, sw + 4)}
                    strokeLinejoin="miter"
                    strokeMiterlimit={4}
                    data-hover-glow="rect"
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <rect
                  x={rectL}
                  y={rectT}
                  width={rectW}
                  height={rectH}
                  transform={rectRotate}
                  fill={rectHitProps.fill}
                  stroke={rectHitProps.stroke}
                  strokeWidth={rectHitProps.strokeWidth}
                  strokeLinejoin="round"
                  pointerEvents={rectHitProps.pointerEvents}
                  data-shape-hit-target="rect"
                  onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                  onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                  onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                  onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                />
              </g>
            );
          }

          if (objTypeLower === 'circle' || objTypeLower === 'ellipse') {
            // Ellipse/circle hover: fat stroked ellipse at the same cx/cy/rx/ry
            // as renderEllipse. Circle uses radius*scale; ellipse uses rx/ry*scale.
            let rx;
            let ry;
            if (objTypeLower === 'circle' || renderObj.radius != null) {
              rx = (renderObj.radius || 0) * Math.abs(renderObj.scaleX || 1);
              ry = (renderObj.radius || 0) * Math.abs(renderObj.scaleY || 1);
            } else {
              rx = (renderObj.rx || 0) * Math.abs(renderObj.scaleX || 1);
              ry = (renderObj.ry || 0) * Math.abs(renderObj.scaleY || 1);
            }
            const cx = (renderObj.left || 0) + rx;
            const cy = (renderObj.top || 0) + ry;
            const sw = renderObj.strokeWidth || 1;
            const ellipseRotate = renderObj.angle
              ? `rotate(${renderObj.angle}, ${cx}, ${cy})`
              : undefined;
            const ellipseHitProps = getShapeHitTargetProps({
              fill: renderObj.fill,
              stroke: renderObj.stroke,
              strokeWidth: sw,
              hitStrokeWidth: markHitBand(sw),
              isInteractive: annotationHitTargetsInteractive && isObjectInteractive,
            });
            // Owner Test 15: centred on the border's own line, like the rect.
            const ellipseGlowInset = hoverGlowStrokeInset(renderObj);
            return (
              <g>
                {annotationIsHovered && (
                  <ellipse
                    cx={cx}
                    cy={cy}
                    rx={Math.max(0, rx - ellipseGlowInset)}
                    ry={Math.max(0, ry - ellipseGlowInset)}
                    transform={ellipseRotate}
                    data-hover-glow="ellipse"
                    fill="none"
                    stroke="#4a90e2"
                    strokeOpacity={0.4}
                    strokeWidth={Math.max(6, sw + 4)}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  transform={ellipseRotate}
                  fill={ellipseHitProps.fill}
                  stroke={ellipseHitProps.stroke}
                  strokeWidth={ellipseHitProps.strokeWidth}
                  pointerEvents={ellipseHitProps.pointerEvents}
                  data-shape-hit-target={objTypeLower}
                  onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                  onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                  onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                  onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                />
              </g>
            );
          }

          if (objTypeLower === 'path' && Array.isArray(renderObj.path) && renderObj.path.length > 0) {
            // UX: pen-stroke hover halo and hit target both trace the actual
            // path geometry, not the surrounding bbox. Small marks like an
            // "i" dot and its stem must remain independently selectable.
            const pathAttrs = renderPathToSvgAttrs(renderObj);
            const pathD = renderPathToSvgD(renderObj, pathAttrs);
            // Filled stroke-outline ink: imported authored outlines AND
            // native pen/eraser-carved ink (filledOutline via evenodd /
            // paperEraserGeometry). Both store the visible stroke as a filled
            // outline polygon, so the whole stroke body must hover/click —
            // not just its edges. Predicate lives in svgPathAttrs.js.
            const isFilledPdfInkOutline = isFilledInkOutlineAttrs(pathAttrs);
            // Same baked geometry as the visible path (resolveBakedFabricPath):
            // hover halo and hit target stay exactly on the ink.
            const cachedBakedPath = cachedMarkGeometry('bakedPath', renderObj, renderObj === obj, resolveBakedFabricPath);
            const bakedPath = isBakedPathCurrent(cachedBakedPath, renderObj) ? cachedBakedPath : null;
            const pathTransform = bakedPath ? undefined : cachedMarkGeometry('pathTransform', renderObj, renderObj === obj, buildFabricPathSvgTransform);
            const targetD = bakedPath ? bakedPath.d : pathD;
            const targetTransform = bakedPath ? undefined : pathTransform;
            const sw = renderObj.strokeWidth || 1;
            // Zoom-out balloon fix: clamp inverseScale for the VISIBLE filled-ink
            // hover stroke so it stops growing on extreme zoom-out. The hit
            // stroke below (hitStrokeWidth) is a transparent target — left as-is.
            const hoverInv = clampInverseScale(inverseScale);
            const hoverStrokeWidth = isFilledPdfInkOutline
              ? Math.max(1.25 * hoverInv, Math.min(2 * hoverInv, sw + 0.5))
              : Math.max(6, sw + 4);
            // Filled-outline ink hit props (fill = interior hit, plus a
            // transparent boundary band for native ink so hairline strokes
            // stay grabbable). Null for plain stroked paths.
            const inkHitProps = getFilledInkHitTargetProps(pathAttrs, { strokeWidth: sw, inverseScale });
            // Owner 2026-10-04: the band is the ink at its current scale plus
            // a fixed screen tolerance. A filled ink outline (the pen's own
            // ink) counts its fill, and its edge band is a non-scaling stroke
            // in CSS px, so an enlarged (even stretched) stroke never widens
            // it. A stroked path's ink scales with its matrix, so the
            // tolerance is divided back out by the most-stretched axis.
            const hitVectorEffect = inkHitProps ? 'non-scaling-stroke' : pathAttrs.vectorEffect;
            const hitStrokeWidth = inkHitProps
              ? markHitBand(0, 1)
              : markHitBand(pathAttrs.strokeWidth || sw || 1, pathAttrs.vectorEffect === 'non-scaling-stroke'
                ? 1
                : inverseScale / getSvgMatrixMaxScale(pathTransform));
            const pathPointerEvents = annotationHitTargetsInteractive && isObjectInteractive
              ? (isFilledPdfInkOutline ? 'all' : 'stroke')
              : 'none';
            return (
              <>
                {annotationIsHovered && (
                  // Owner 2026-10-02: one seamless halo - the rim is opaque
                  // inside a group carrying the translucency, so its inner
                  // half never doubles over the light body (0.4 x 0.3 = the
                  // same 0.12 body tint as before).
                  <g opacity={HOVER_HALO_OPACITY} data-hover-halo="path" style={{ pointerEvents: 'none' }}>
                    <path
                      d={targetD}
                      transform={targetTransform}
                      stroke="#4a90e2"
                      strokeWidth={hoverStrokeWidth}
                      fill={isFilledPdfInkOutline ? '#4a90e2' : 'none'}
                      fillOpacity={isFilledPdfInkOutline ? 0.3 : undefined}
                      // Eraser-carved ink is evenodd — forward the rule so
                      // carved holes don't glow filled.
                      fillRule={isFilledPdfInkOutline ? pathAttrs.fillRule : undefined}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
                <path
                  d={targetD}
                  transform={targetTransform}
                  fill={inkHitProps ? inkHitProps.fill : 'none'}
                  fillRule={inkHitProps ? inkHitProps.fillRule : undefined}
                  stroke={inkHitProps ? inkHitProps.stroke : 'rgba(0,0,0,0.001)'}
                  strokeWidth={hitStrokeWidth}
                  strokeLinecap={pathAttrs.strokeLinecap}
                  strokeLinejoin={pathAttrs.strokeLinejoin}
                  strokeMiterlimit={pathAttrs.strokeMiterlimit}
                  strokeDasharray={pathAttrs.strokeDasharray?.join(' ')}
                  strokeDashoffset={pathAttrs.strokeDashoffset}
                  vectorEffect={hitVectorEffect}
                  pointerEvents={pathPointerEvents}
                  data-path-hit-target="true"
                  // Never drawn, still pressed: 'all' and 'stroke' take the
                  // pointer whether or not the shape is visible, and its
                  // geometry is there for Pan's own test.
                  visibility="hidden"
                  onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onMouseDown={(e) => handleAnnotationPointerDown(e, i)}
                  onMouseMove={handlePointerMove}
                  onMouseUp={handlePointerUp}
                  onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                  onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                  onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                />
              </>
            );
          }

          return (
            <g transform={bbox.angle ? `rotate(${bbox.angle}, ${bbox.left + bbox.width / 2}, ${bbox.top + bbox.height / 2})` : undefined}>
              {/* Hover / selection glow: text markups trace their actual line,
                  squiggle, or highlight shape instead of painting a fat box over
                  the words. Other generic types keep the bbox hover outline. */}
              {renderObj?.data?.type === 'text-markup' ? (
                (annotationIsHovered || annotationIsSelected) && (() => {
                  const tmType = String(renderObj.data.markupType || renderObj.exportType || '').toLowerCase();
                  if (tmType === 'highlight' || tmType === 'redact') {
                    const quadGlowD = buildTextMarkupQuadPathD(renderObj);
                    if (!quadGlowD) return null;
                    return (
                      <path
                        d={quadGlowD}
                        fill="none"
                        stroke={HANDLE_RING}
                        strokeOpacity={annotationIsSelected ? 0.7 : 0.55}
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        data-hover-glow={`text-markup-${tmType}`}
                        style={{ pointerEvents: 'none' }}
                      />
                    );
                  }
                  const lineGlowD = textMarkupLinePathD(renderObj);
                  if (!lineGlowD) return null;
                  const tmLineWidth = Number.isFinite(renderObj.data.lineWidth)
                    ? Math.max(0, renderObj.data.lineWidth)
                    : 1.2;
                  return (
                    <path
                      d={lineGlowD}
                      fill="none"
                      stroke={HANDLE_RING}
                      strokeOpacity={annotationIsSelected ? 0.6 : 0.45}
                      strokeWidth={Math.max(4.5, tmLineWidth + 3.5)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      data-hover-glow={`text-markup-${tmType}`}
                      style={{ pointerEvents: 'none' }}
                    />
                  );
                })()
              ) : (
                annotationIsHovered && !cloudGlowGeometry && (
                  <rect
                    x={bbox.left}
                    y={bbox.top}
                    width={bbox.width}
                    height={bbox.height}
                    fill="none"
                    stroke="#4a90e2"
                    strokeOpacity={0.4}
                    // UX 2026-07-14 (zoom-scaling unification): page-unit glow
                    // that scales with zoom — same max(6, sw+4) contract as the
                    // gold rect/ellipse hover glow (covers text boxes and every
                    // other type that lands in this generic bbox fallback).
                    strokeWidth={Math.max(6, (Number(renderObj.strokeWidth) || 1) + 4)}
                    style={{ pointerEvents: 'none' }}
                  />
                )
              )}
              {/* Invisible hit-area ON TOP for easier clicking. A text
                  markup takes clicks on its own word runs only: one box over
                  every line of a multi-line highlight covered most of the
                  page and swallowed every box-select started on it (#1650). */}
              {(() => {
                const quadHitPath = textMarkupHitPath(renderObj);
                return quadHitPath ? (
                  <path
                    d={quadHitPath}
                    fill="transparent"
                    stroke="transparent"
                    strokeWidth={4}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'all' : 'none'}
                    onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                    onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                    onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                    onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
                  />
                ) : null;
              })()}
              {!textMarkupHitPath(renderObj) && <rect
                x={bbox.left}
                y={bbox.top}
                width={Math.max(bbox.width, 10)}
                height={Math.max(bbox.height, 10)}
                fill="transparent"
                // A text box takes a press near its border like every other
                // mark; without the band the border's outer half was dead.
                stroke={TEXT_EDIT_TYPES.has(objTypeLower) ? 'transparent' : 'none'}
                strokeWidth={TEXT_EDIT_TYPES.has(objTypeLower) ? markHitBand(Number(renderObj.strokeWidth) || 0) : undefined}
                data-text-hit-target={TEXT_EDIT_TYPES.has(objTypeLower) ? 'true' : undefined}
                // UX: Plan 14-02 UX-01 — generic annotation hit-area gated on
                // isSelectTool so creation tools (line/arrow/callout) don't
                // re-select existing annotations mid-drag. See the isSelectTool
                // vs isInteractive comment at the derivation site (~line 142).
                pointerEvents={annotationHitTargetsInteractive && isObjectInteractive ? 'all' : 'none'}
                onPointerDown={(e) => handleAnnotationPointerDown(e, i)}
                onPointerEnter={(e) => handleAnnotationPointerEnter(e, i)}
                onPointerLeave={(e) => handleAnnotationPointerLeave(e, i)}
                onDoubleClick={(e) => handleAnnotationDoubleClick(e, i)}
              />}
            </g>
          );
        })()}
      </g>
    );
  };
  // Perf (dense-sheet drags): a mark whose inputs did not change keeps its
  // wrapper element, so a drag frame rebuilds and reconciles only the marks
  // it moves (utils/markWrapperCache.js). Every value renderMarkWrapper reads
  // from this component is listed here or in the per-mark key
  // (tests/markWrapperCache.test.mjs checks the list against the body).
  if (!markWrapperCacheRef.current) markWrapperCacheRef.current = createMarkWrapperCache();
  const markWrapperLiveState = { visualTransform, counterHandlePreview, editingAnnotationIndex };
  const markWrapperMultiSelection = ((selectedIds?.size || 0) + (effectiveSelectedCalloutIds?.size || 0)) > 1;
  const wrappedAnnotations = mapMarkWrappers(
    markWrapperCacheRef.current,
    [
      markWrapperMultiSelection, annotationHitTargetsInteractive, editEntryTargetsMounted,
      effectiveMeasureScale, inverseScale, inputKind, pageNumber, applyLineEditPreview,
      handleAnnotationPointerDown, handleAnnotationPointerEnter, handleAnnotationPointerLeave,
      handleAnnotationDoubleClick, handlePointerMove, handlePointerUp,
      lightInkPicture, pageTintBox, pageTint,
    ],
    stagedAnnotations,
    (entry) => (markWrapperIsLive(entry.index, markWrapperLiveState)
      ? null
      : [entry.obj, entry.element, entry.isObjectInteractive, selectedIds.has(entry.index), hoveredId === entry.index]),
    renderMarkWrapper,
  );

  // w52 (2026-09-28): ONE stack per page. Callouts are drawn in their slot
  // among every other mark (filteredCallouts carries each slot as
  // data-stack-index), so Bring to front / Send to back work across types.
  // w53 (2026-09-28): Survey Markers draw in their place in the same stack
  // (their `stack` names the marks they sit between — surveyMarkerFamily.js).
  // A marker with no place yet (every marker before w53) draws on top, as
  // it always did.
  const markerElementsByGap = (() => {
    if (surveyMarkerElements.length === 0) return null;
    const byId = new Map(surveyMarkerElements.map((entry) => [String(entry.surveyMarker.annotationId), entry]));
    const gaps = markerIdsByGap(
      annotations?.objects || [],
      surveyMarkerElements.map((entry) => ({
        id: String(entry.surveyMarker.annotationId),
        stack: entry.surveyMarker.stack || null,
      })),
    );
    const out = new Map();
    for (const [gap, ids] of gaps) {
      out.set(gap, ids.map((id) => renderSurveyMarkerEntry(byId.get(id))).filter(Boolean));
    }
    return out;
  })();

  // Nightly 'box-drag-move' (utils/boxDragMove.js): with no key held, the
  // same box is a move zone drawn UNDER the marks (a mouse or pen), or a
  // finger gets a move grip under the box. The zone lives under Select, and
  // under Pan while a press is handed to the pick (useSelectionGrabHandoff
  // arms the layer). Under a drawing tool a drag inside the box still draws:
  // a mark just drawn stays picked, and a shape drawn inside it must not move
  // it instead (its outline and grabbers still grab it, as before). The grip
  // shows under every tool that may grab the pick, so it is there to be
  // pressed. Text Select keeps the page for text drags; a text box or
  // callout being typed in keeps its text.
  const boxDragKind = boxDragMoveKind(inputKind);
  const boxDragMoveReady = (() => {
    if (!boxDragMoveOn() || modifierMoveActive || familySelectionSize === 0) return false;
    if (activeTool === 'text-select' || isCalloutTextEditMode || (editingAnnotationIndex != null && !isBboxEditMode)) return false;
    if (boxDragKind === 'zone'
      ? !(isSelectTool && (activeTool === 'select' || activeTool === 'pan'))
      : !(isSelectTool || selectionGrabbableByTool)) return false;
    if (typeof document !== 'undefined' && document.body?.getAttribute('data-readonly') === 'true') return false;
    // Only when a picked member may move (locked marks and text markup stay put).
    for (const idx of selectedIds || []) {
      if (canMoveAnnotation(annotations?.objects?.[idx])) return true;
    }
    if (calloutSelectionSize > 0 && Array.isArray(callouts)) {
      const selectable = selectableCalloutIdsRef.current;
      for (const callout of callouts) {
        if (!callout || callout.pageNumber !== pageNumber || !effectiveSelectedCalloutIds.has?.(callout.id)) continue;
        if (selectable instanceof Set && !selectable.has(callout.id)) continue;
        if (!isUserLocked(callout)) return true;
      }
    }
    if (surveyMarkerSelectionSize > 0) {
      for (const member of surveyMarkerMembersRef.current || []) {
        if (member && !member.locked && selectedSurveyMarkerIds.has(String(member.id))) return true;
      }
    }
    return false;
  })();
  const boxDragMoveActive = boxDragMoveReady && interactionState === 'idle';

  // UX w58 (owner 2026-09-28): the move zone — while Cmd (Mac) / Ctrl
  // (Windows) is held, the selection's whole box (grown to a comfortable
  // minimum on a tiny mark) is one transparent move handle with the move
  // cursor, drawn above everything on the page. A press ON the selected
  // marks themselves always moves; a press on a rotate grabber where it lies
  // outside the marks is handed to that grabber, so rotating with the key
  // held still rotates (a tiny counter's nub grabber covers the counter at
  // 25 % zoom, which is why the mark itself wins). Hidden while a drag /
  // rotate / resize is running (the drag owns the pointer then).
  const modifierMoveZone = (() => {
    if (!(modifierMoveActive || boxDragMoveActive) || interactionState !== 'idle') return null;
    const boxes = [];
    for (const idx of selectedIds || []) {
      const obj = annotations?.objects?.[idx];
      if (obj) boxes.push(getAnnotationBBox(obj));
    }
    if (calloutSelectionSize > 0 && Array.isArray(callouts)) {
      for (const callout of callouts) {
        if (!callout || callout.pageNumber !== pageNumber) continue;
        if (!effectiveSelectedCalloutIds.has?.(callout.id)) continue;
        const at = callout.arrowTip;
        const kn = callout.knee;
        const tp = callout.textBoxPosition;
        if (!at || !kn || !tp) continue;
        const tbW = Number.isFinite(callout.textBoxWidth) ? callout.textBoxWidth : 0;
        const tbH = Number.isFinite(callout.textBoxHeight) ? callout.textBoxHeight : 0;
        const xs = [at.x, kn.x, tp.x, tp.x + tbW].map((n) => n * width);
        const ys = [at.y, kn.y, tp.y, tp.y + tbH].map((n) => n * height);
        boxes.push({
          left: Math.min(...xs),
          top: Math.min(...ys),
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys),
        });
      }
    }
    if (surveyMarkerSelectionSize > 0) {
      for (const entry of surveyMarkerElements) {
        const markerId = entry?.surveyMarker?.annotationId;
        if (!markerId || !selectedSurveyMarkerIds.has(markerId) || !entry.bbox) continue;
        boxes.push({
          left: entry.bbox.left,
          top: entry.bbox.top,
          width: entry.bbox.width,
          height: entry.bbox.height,
          angle: entry.bbox.angle || 0,
        });
      }
    }
    const zone = resolveModifierMoveZone(boxes, { inverseScale });
    return zone ? { ...zone, markBoxes: boxes } : null;
  })();

  // Hands a press on to another element as an identical pointerdown, so that
  // element's own handlers run and capture the pointer.
  const redispatchPointerDown = (target, e) => {
    if (!target || typeof PointerEvent !== 'function') return false;
    const n = e.nativeEvent || e;
    target.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: n.clientX,
      clientY: n.clientY,
      screenX: n.screenX,
      screenY: n.screenY,
      pointerId: n.pointerId,
      pointerType: n.pointerType,
      isPrimary: n.isPrimary,
      button: n.button,
      buttons: n.buttons,
      width: n.width,
      height: n.height,
      pressure: n.pressure,
      metaKey: n.metaKey,
      ctrlKey: n.ctrlKey,
      shiftKey: n.shiftKey,
      altKey: n.altKey,
    }));
    return true;
  };

  // The rotate grabber under a point of the zone, unless the point is on
  // the selected marks themselves (then the press is a move).
  const ROTATE_GRABBER_SELECTOR = '[data-rotation-handle="mtr"], [data-handle-hit-pad="counter-rotate"]';
  const rotateGrabberUnderZonePoint = (zoneEl, clientX, clientY) => {
    if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return null;
    // Cheap bail-out: no rotate grabber on this page, nothing to hand off.
    if (!svgRef.current?.querySelector?.(ROTATE_GRABBER_SELECTOR)) return null;
    const pagePoint = screenToSVG(svgRef.current, clientX, clientY);
    if (isPointInBoxes(pagePoint, modifierMoveZone?.markBoxes)) return null;
    return document.elementsFromPoint(clientX, clientY).find((el) => (
      el !== zoneEl
      && svgRef.current?.contains?.(el)
      && el.closest?.(ROTATE_GRABBER_SELECTOR)
    )) || null;
  };

  const handleModifierMoveZonePointerMove = (e) => {
    // Cursor: the rotate grabber's own cursor where a press would rotate.
    const rotateEl = rotateGrabberUnderZonePoint(e.currentTarget, e.clientX, e.clientY);
    const next = rotateEl ? (getComputedStyle(rotateEl).cursor || 'crosshair') : 'move';
    if (e.currentTarget.style.cursor !== next) e.currentTarget.style.cursor = next;
  };

  const handleModifierMoveZonePointerDown = (e) => {
    // Only the primary button moves; any other press falls through untouched.
    if (e.button != null && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (typeof document !== 'undefined' && document.body?.getAttribute('data-readonly') === 'true') return;
    // The 'box-drag-move' grip is drawn on top of everything: a press on it
    // always moves, even over a turned mark's rotate grabber.
    if (!e.currentTarget?.hasAttribute?.('data-box-move-grip')) {
      const rotateEl = rotateGrabberUnderZonePoint(e.currentTarget, e.clientX, e.clientY);
      // The hand-off re-dispatches the press on the grabber. Window-level
      // pointerdown listeners therefore see this press twice; they only read
      // it (selection-dismiss ignores modifier presses, the key store reads
      // the same modifier state), so that is harmless.
      if (rotateEl && redispatchPointerDown(rotateEl, e)) return;
    }
    const started = startModifierMove?.(e);
    if (started !== 'survey-marker') return;
    // One Survey Marker selected: its own move drag (the same one a press on
    // the marker body starts), captured on the page <svg>.
    const entry = surveyMarkerElements.find((candidate) => (
      candidate?.surveyMarker?.annotationId === selectedSurveyMarkerId
    ));
    if (!entry?.bbox || entry.surveyMarker.lockedBy || entry.surveyMarker.liveOverlay) return;
    // Land a pending arrow-key nudge first so the drag starts from where the
    // marker is shown (and the nudge is not lost under the drag's commit).
    commitSurveyMarkerNudge();
    surveyMarkerDragRef.current = {
      mode: 'move',
      annotationId: entry.surveyMarker.annotationId,
      startPoint: screenToSVG(svgRef.current, e.clientX, e.clientY),
      originalBounds: normalizeSurveyMarkerBounds({
        x: entry.bbox.left,
        y: entry.bbox.top,
        width: entry.bbox.width,
        height: entry.bbox.height,
        angle: entry.bbox.angle,
      }),
      ...pressStartFacts(e),
    };
    setSurveyMarkerPreviewBounds({
      annotationId: entry.surveyMarker.annotationId,
      bounds: surveyMarkerDragRef.current.originalBounds,
      dragMode: 'move',
    });
    try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
  };

  moveGripPressRef.current = handleModifierMoveZonePointerDown;

  // 'box-drag-move' zone (under the marks): a mouse / pen press inside the
  // pick moves it, the same move the Cmd / Ctrl zone starts. Under Select,
  // Shift (add to the pick / box select) and a finger (pan) are no move: the
  // press goes on, unchanged, to what lies under the zone. Under Pan the press
  // was handed here as a press on the selection, so it moves, as a press on
  // the picked mark itself does.
  const handleBoxDragMoveZonePointerDown = (e) => {
    if (activeTool === 'select' && (e.pointerType === 'touch' || e.shiftKey)) {
      const zoneEl = e.currentTarget;
      let below = null;
      try {
        below = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== zoneEl) || null;
      } catch (_) { below = null; }
      if (below) {
        e.stopPropagation();
        redispatchPointerDown(below, e);
      }
      return;
    }
    handleModifierMoveZonePointerDown(e);
  };

  const stackedMarks = (() => {
    if (filteredCallouts.length === 0 && !markerElementsByGap) return wrappedAnnotations;
    const slotted = [];
    const unslotted = [];
    for (const element of filteredCallouts) {
      const slot = element?.props?.['data-stack-index'];
      if (Number.isInteger(slot)) slotted.push([slot, element]);
      else unslotted.push(element);
    }
    slotted.sort((a, b) => a[0] - b[0]);
    const markerGaps = markerElementsByGap
      ? [...markerElementsByGap.keys()].sort((a, b) => a - b)
      : [];
    let nextGap = 0;
    const merged = [];
    // Markers whose gap sits at or below `index` draw before the element in
    // slot `index`.
    const flushMarkersUpTo = (index) => {
      while (nextGap < markerGaps.length && markerGaps[nextGap] <= index) {
        merged.push(...markerElementsByGap.get(markerGaps[nextGap]));
        nextGap += 1;
      }
    };
    let next = 0;
    wrappedAnnotations.forEach((element, position) => {
      const index = stagedAnnotations[position]?.index;
      while (next < slotted.length && Number.isInteger(index) && slotted[next][0] < index) {
        flushMarkersUpTo(slotted[next][0]);
        merged.push(slotted[next][1]);
        next += 1;
      }
      if (Number.isInteger(index)) flushMarkersUpTo(index);
      merged.push(element);
    });
    while (next < slotted.length) {
      flushMarkersUpTo(slotted[next][0]);
      merged.push(slotted[next][1]);
      next += 1;
    }
    // Unslotted callouts, then markers with no place (on top), as before.
    const out = unslotted.length ? merged.concat(unslotted) : merged;
    while (nextGap < markerGaps.length) {
      out.push(...markerElementsByGap.get(markerGaps[nextGap]));
      nextGap += 1;
    }
    return out;
  })();

  // Perf (dense sheets): moved marks paint in their own composited layer,
  // shifted by a CSS translate (utils/dragLift.js).
  const liftedMoveIndices = liftedMoveIndicesFor(visualTransform);
  const liftedMarks = liftedMoveIndices
    ? stackedMarks
      .filter((element) => liftedMoveIndices.has(element?.props?.['data-annotation-index']))
      .map((element) => cloneElement(element, { transform: undefined }))
    : [];
  const pageMarks = liftedMarks.length
    ? stackedMarks.filter((element) => !liftedMoveIndices.has(element?.props?.['data-annotation-index']))
    : stackedMarks;
  // Filled while the page layer renders (the group frame), drawn in the lift layer.
  let liftedGroupFrame = null;

  const uniformTextMarkupElements = useMemo(() => {
    const groups = new Map();
    for (const entry of stagedAnnotations) {
      const obj = entry?.obj;
      if (obj?.data?.type !== 'text-markup' || obj.data.markupType !== 'highlight' || obj.data.overlapMode !== 'uniform') continue;
      const key = `${obj.fill || obj.stroke || '#f4d35e'}:${Number(obj.opacity ?? 0.3)}`;
      if (!groups.has(key)) groups.set(key, { color: obj.fill || obj.stroke || '#f4d35e', opacity: Number(obj.opacity ?? 0.3), quads: [] });
      const quads = (obj.data.quads || []).map((q) => (obj?.isPdfImported ? q : padTextHighlightQuad(q)));
      groups.get(key).quads.push(...quads);
    }
    return Array.from(groups.values()).map((group, index) => (
      <path
        key={`uniform-text-markup-${index}`}
        d={group.quads.map((q) => `M ${q.x1} ${q.y1} L ${q.x2} ${q.y2} L ${q.x4} ${q.y4} L ${q.x3} ${q.y3} Z`).join(' ')}
        fill={group.color}
        fillRule="nonzero"
        opacity={screenHighlightOpacity(Math.max(0, Math.min(1, group.opacity)))}
        pointerEvents="none"
        data-uniform-text-markup-mask="true"
      />
    ));
  }, [stagedAnnotations]);

  // Owner 2026-11-02 (copy Drawboard, utils/pageEdgeRules.js): marks are
  // clipped to the page, grabbers are not. While a mark turns, the part past
  // the edge shows (Drawboard does the same) and is clipped again on release.
  const pageClipPath = `url(#${pageClipId})`;
  // A stroke being drawn over a picture or a filled shape stays with the marks.
  const strokeTintBox = () => (liesOnCover(pointsBox(freehandPointsRef.current), pageTint.covers) ? null : pageTintBox);
  const marksClipPath = (isRotating || isSurveyMarkerRotating) ? undefined : pageClipPath;

  return (
    // The grip stays beside the rotate handle for the whole of a drag, so the
    // handle under the finger never shifts.
    <MoveGripProvider press={boxDragMoveReady && boxDragKind === 'grip' ? pressMoveGrip : null}>
    <svg
      ref={svgRef}
      data-svg-annotation-layer={pageNumber}
      // styles.css lifts the picked page above its neighbours, so grabbers
      // hanging past its edge are never under the next page.
      data-page-has-selection={pageHasSelection ? 'true' : undefined}
      // A press on the selection under Pan belongs to the selection, not the
      // pan scroller (its documented opt-out seam).
      data-pan-interactive={selectionGrabArmed ? 'true' : undefined}
      // Drawboard rule 11: handles hide while the selection is moved,
      // resized or rotated (styles.css), and come back on release.
      // A Survey Marker's own drag counts too (its preview carries dragMode).
      data-selection-gesture={isSelectionGestureActive(interactionState, surveyMarkerPreviewBounds?.dragMode) ? 'true' : undefined}
      // Owner 2026-10-04: a tool that may not grab the pick presses through
      // its handles (styles.css).
      data-selection-chrome-inert={pageHasSelection && !isSelectTool && !selectionGrabbableByTool ? 'true' : undefined}
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="100%"
      // UX: Plan 14-02 UX-01 — apply `tool-crosshair` class when the user is
      // in a creation tool (line / arrow / callout) AND no drag is in
      // progress. The class is defined in src/styles.css and sets
      // `cursor: crosshair`. Dragging state wins via the inline
      // `cursor: 'grabbing'` rule below because inline style beats class
      // specificity. See 14-UI-SPEC.md Interaction Contract 1.
      className={(isCreationTool && interactionState !== 'dragging') ? 'tool-crosshair' : undefined}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        // UX (KAL-239): in text-selection mode the SVG root must NOT claim the
        // whole page. An `auto` root is hit-testable across its entire box, so
        // it sat on top of the selectable text layer and made text selection
        // impossible — the reason the mode was never usable. Individual
        // annotation hit targets set their own pointerEvents, and events on
        // them still reach their own handlers, so clicking an annotation keeps
        // selecting it; every other
        // pixel now falls through to the text layer underneath. Marquee
        // (empty-space drag) select is intentionally off in this mode — that
        // gesture IS the text selection.
        pointerEvents: isInteractive && (
          activeTool !== 'text-select' || textSelectManipulationArmed || interactionState !== 'idle'
        ) ? 'auto' : 'none',
        // Owner 2026-11-02 (copy Drawboard): the selection's grabbers draw past
        // the page edge and stay grabbable. The marks themselves are clipped
        // to the page by pageClipPath below, not by this box.
        overflow: 'visible',
        // A double-click picks marks, not words: the browser would paint its own
        // text selection over the words of a stamp or text box nearby.
        userSelect: activeTool === 'text-select' ? undefined : 'none',
        WebkitUserSelect: activeTool === 'text-select' ? undefined : 'none',
        // One-finger creation strokes must not scroll the page on touch
        // devices — the fabric upper canvas used to set this implicitly.
        touchAction: (isCreationTool || (activeTool === 'select' && selectionMode === 'lasso')) ? 'none' : undefined,
        // UX (owner ruling 2026-09-17): no floating tool badge beside the
        // pointer. A drawing tool is a plain crosshair (the `.tool-crosshair`
        // class above), a drag shows the closed hand, and everything else keeps
        // the cursor it inherits. This is exactly what the app did before the
        // 2026-09-16 badge cursor, and the owner asked for it back.
        cursor: interactionState === 'dragging' ? 'grabbing'
              : interactionState === 'rotating' || (activeTool === 'select' && selectionMode === 'lasso') ? 'crosshair'
              : undefined,
      }}
      preserveAspectRatio="none"
      // Drawboard audit C1: a palm-sized touch (utils/touchContact.js) is not
      // a tool press - no stroke, shape, marker, selection or erase. Taken in
      // the capture phase so no mark's own handler sees it either; a stroke
      // already under way ignores it (its listeners follow its own pointerId).
      onPointerDownCapture={(e) => {
        if (isStylusPalm(e)) { e.stopPropagation(); e.preventDefault(); return; }
        // A pen / finger press near a selected poly's side belongs to that
        // side even when the browser hit-tests it onto the mark beneath the
        // side band (Android stylus): see claimPolyEdgePress.
        e.currentTarget.querySelector?.('[data-poly-edge-hit]')?.__claimPolyEdgePress?.(e);
        // Nightly 'drag-auto-scroll': a drag held near the view's edge scrolls it.
        if (isInteractive && e.button === 0 && AUTO_SCROLL_TOOLS.has(activeTool) && isFeatureOn('drag-auto-scroll')) {
          autoScrollStopRef.current?.();
          autoScrollStopRef.current = startMarkDragAutoScroll(svgRef.current, e);
        }
      }}
      onPointerDown={(e) => {
        if (isInteractive) {
          // Form-widget click hand-down, step 1 of 2 (see formWidgetClickRef).
          // Only a press on the SVG ROOT itself qualifies: if any annotation
          // hit target claimed it, the user clicked their own markup and the
          // markup wins — that is the whole point of painting it on top.
          formWidgetClickRef.current = null;
          releaseFormWidgetSelectionGuard();
          if (e.button === 0 && e.target === svgRef.current) {
            const widget = liveFormWidgetAtPoint(e.clientX, e.clientY);
            if (widget) {
              formWidgetClickRef.current = {
                pointerId: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                slop: e.pointerType === 'touch' ? 12 : 4,
                widget,
              };
              armFormWidgetSelectionGuard();
            }
          }
          if (shouldIgnoreLassoPointer?.(e.pointerId, e.pointerType)) {
            e.stopPropagation();
            e.preventDefault();
            return;
          }
          if (shouldHandoffLassoPointer?.(e.pointerId)) {
            cancelLasso?.();
            return;
          }
          e.stopPropagation(); // Prevent Pdfjs from seeing SVG events (SVGAnimatedString crash)
          // Drawboard rules 2-4 / 8 (owner 2026-10-02, utils/selectModes.js
          // resolveToolPress): a drawing tool's press that is NOT on the
          // selection (a press on the selection is handed to its move /
          // resize machinery while the layer is armed). Shift-click adds the
          // mark; a press that turns out to be a click picks the mark it
          // landed on (or only drops the pick on empty page); a drag is the
          // tool's own, even when it starts on a mark.
          const grabbingSelection = selectionGrabArmedRef.current;
          let pressFallback = null;
          if (isCreationTool && !grabbingSelection && e.button === 0 && !polyDraftRef.current) {
            // A pick on another page of this file counts too: a click off the
            // picked mark onto the next page drops it, as it does on its own
            // page (the mark stayed picked, owner 2026-11-12).
            const press = resolvePagePress(e.nativeEvent, {
              tool: activeTool,
              pageNumber,
              objects: annotations?.objects,
              hasSelection: pageHasSelection || hasOtherPageSelection(pageNumber, documentId),
              measuresFromEnd: measuresFromEnd(e),
            });
            // Shift-click adds the mark. With a tool whose drag draws (Shapes),
            // wait for the release: a Shift-drag from a mark draws a square or
            // circle (R3-F), a Shift-click still adds.
            if (press.click === 'add' && press.drag === 'none') {
              applyPressFallback(press);
              e.preventDefault();
              return;
            }
            if (press.clearsSelection) {
              clearPageSelection();
              clearOtherPageSelections(pageNumber, documentId);
            }
            if (press.drag === 'none' && press.click === 'deselect' && !(isPolyCreationTool && polyClickStartsOn())) {
              e.preventDefault();
              return;
            }
            // Polygon / Polyline before the first point: a click on a Shapes
            // mark picks it (owner 2026-10-04) instead of starting a shape.
            if (press.drag === 'none' && press.click === 'select') {
              applyPressFallback({ ...press, pointerType: e.pointerType, x: e.clientX, y: e.clientY });
              e.preventDefault();
              return;
            }
            if (press.click === 'select' || press.click === 'deselect' || press.click === 'add') {
              pressFallback = { ...press, pointerType: e.pointerType, x: e.clientX, y: e.clientY };
            }
          }
          // UX: Phase 14 CREATE-01 (callout half) — when the callout tool
          // is active and the click lands on empty SVG space (NOT inside
          // an existing callout), start a transient creation drag. If the
          // click is inside an existing callout, fall through to
          // handleSvgPointerDown which dispatches the callout-part drag
          // via useSVGInteraction (Plan 14-03 Task 2).
          if (activeTool === 'callout' && !grabbingSelection) {
            // UX: Phase 15 UAT-3 — clicking empty space with the callout
            // tool active also dismisses any currently-selected callout so
            // starting a new callout doesn't leave stale handles on the
            // previous one. Matches Select-mode behavior where clicking
            // empty space deselects.
            if (onSelectedCalloutIdsChange) onSelectedCalloutIdsChange(new Set());
            const pt = screenToSVG(svgRef.current, e.clientX, e.clientY);
            setCalloutCreation({ arrowTip: pt, currentPointer: pt, pressFallback, startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType });
            e.preventDefault();
            return;
          }
          // Polygon / polyline: every left click drops one vertex. Finishing
          // is always explicit — a checkmark control, Enter, or (polygon only)
          // a click back on the first point — so an accidental click never
          // ends the shape.
          if (isPolyCreationTool && e.button === 0 && !grabbingSelection) {
            const point = screenToSVG(svgRef.current, e.clientX, e.clientY);
            if (point) {
              polyPointerTypeRef.current = e.pointerType || 'mouse';
              const draft = polyDraftRef.current;
              // A click inside the first vertex's magnet closes the shape,
              // Drawboard-style — it wins over "place another point here".
              // Owner ruling 2026-09-22: the magnet exists on a POLYGON draft
              // only (isPointNearPolyDraftFirstPoint is false for a polyline),
              // so clicking a polyline's first point just drops another vertex
              // there instead of shutting the run into a shape.
              if (draft && isPointNearPolyDraftFirstPoint(point, draft, polyFirstPointSnapRadius)) {
                commitPolyDraft('close');
                e.preventDefault();
                return;
              }
              if (!draft) {
                const gestureId = beginAnnotationGesture({
                  surface: 'SVGAnnotationLayer',
                  tool: activeTool,
                  type: activeTool,
                  action: `${activeTool}-draw`,
                  pointerDown: true,
                  pageNumber,
                });
                const created = createPolyDraft(activeTool, resolveCreationSnap(null, point, e));
                const next = created ? { ...created, gestureId } : null;
                polyDraftRef.current = next;
                setPolyDraft(next);
                polyTouchPressRef.current = e.pointerType === 'touch' ? { before: null, corners: 1 } : null;
              } else {
                const last = draft.points?.[draft.points.length - 1] || null;
                const next = addPolyDraftPoint(draft, resolveCreationSnap(last, point, e));
                polyDraftRef.current = next;
                setPolyDraft(next);
                polyTouchPressRef.current = e.pointerType === 'touch' ? { before: polyTouchPressRef.current ? polyTouchPressRef.current.before : draft, corners: next.points.length } : null;
                touchPolyDraftUndo(stepBackPolyDraft, polyDraftOwner);
                // Nightly 'measure-angle': an Angle is done on its third click.
                if (measureMode === 'angle' && next?.points?.length >= ANGLE_MEASURE_POINTS) commitPolyDraft('finish');
              }
              e.preventDefault();
            }
            return;
          }
          // Owner 2026-10-13: the Survey Marker tool's Freehand and Smart fill
          // modes (src/survey). Rectangle falls through to the drag-out below.
          if (activeTool === 'survey-marker' && isShapeCreationTool && markerDrawMode !== 'rectangle'
            && e.button === 0 && !grabbingSelection) {
            const point = screenToSVG(svgRef.current, e.clientX, e.clientY);
            if (point && markerDrawMode === 'freehand') {
              const gestureId = beginAnnotationGesture({
                surface: 'SVGAnnotationLayer',
                tool: 'survey-marker',
                type: 'survey-marker',
                action: 'survey-marker-freehand-draw',
                pointerDown: true,
                pageNumber,
              });
              freehandPointsRef.current = [];
              variablePenRef.current = false;
              appendCoalescedPagePoints(e.nativeEvent);
              // docs/GESTURE-CONTRACT.md D2: a press that travels past the
              // shape drag threshold (10 px finger, 6 px mouse / pen) draws
              // the stroke; one that does not is a tap - a dot marker (mouse
              // / pen) or nothing (finger).
              setShapeCreation({
                tool: 'survey-marker-freehand', gestureId, pointerId: e.pointerId, tick: 0, pressFallback,
                startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType, passed: false,
              });
            } else if (point && markerDrawMode === 'smartFill') {
              startSmartFill(point);
            }
            e.preventDefault();
            return;
          }
          // Unified renderer phase 2 — shape/freehand creation starts here,
          // on the same surface that renders the committed result. The
          // window-level effect above tracks the drag and commits.
          if ((isShapeCreationTool || isFreehandCreationTool) && e.button === 0 && !grabbingSelection) {
            const point = screenToSVG(svgRef.current, e.clientX, e.clientY);
            if (point) {
              const tool = activeTool;
              const action = tool === 'pen' ? 'pen-stroke'
                : tool === 'highlighter' ? 'highlight-stroke'
                  : `${tool}-draw`;
              const gestureId = beginAnnotationGesture({
                surface: 'SVGAnnotationLayer',
                tool,
                type: tool === 'highlighter' ? 'highlighter'
                  : tool === 'pen' ? 'path'
                    : tool === 'survey-marker' ? 'survey-marker' : tool,
                action,
                pointerDown: true,
                pageNumber,
              });
              if (isFreehandCreationTool) {
                resetSmartInk();
                freehandPointsRef.current = [];
                const penType = activePenType();
                // The Pen and the Highlighter share one type (KAL-1064).
                variablePenRef.current = tool === 'pen' || tool === 'highlighter'
                  ? (penType === 'basic' && e.pointerType === 'pen' ? 'pro' : penType === 'basic' ? null : penType)
                  : null;
                appendCoalescedPagePoints(e.nativeEvent);
                // w32: other screens see this stroke grow while it is drawn.
                const liveId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
                  ? crypto.randomUUID()
                  : `anno-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                endLiveStroke(false);
                liveStrokeRef.current = beginLiveStroke({
                  documentId,
                  id: liveId,
                  page: pageNumber,
                  // Tape shows to others as plain ink in its colour while drawn.
                  tool: tool === 'tape' ? 'pen' : tool,
                  color: tool === 'highlighter' ? highlightColor : composeAnnotationColor(strokeColor, strokeOpacity),
                  width: tool === 'highlighter'
                    ? Math.max(Number(strokeWidth) || 3, 8)
                    : (Number(strokeWidth) || 3),
                });
                setShapeCreation({ tool, gestureId, pointerId: e.pointerId, tick: 0, liveId });
              } else {
                const start = (tool === 'line' || tool === 'arrow') ? resolveCreationSnap(null, point, e) : point;
                setShapeCreation({
                  tool,
                  gestureId,
                  start,
                  current: start,
                  pointerId: e.pointerId,
                  pointerType: e.pointerType,
                  // screen point of the press: a release within
                  // the shape drag threshold of it turns a line/arrow into
                  // click-to-place mode (see the window effect).
                  startClient: { x: e.clientX, y: e.clientY },
                  mode: 'drag',
                  // A release within the drag threshold picks the mark
                  // pressed (or drops the pick) instead of drawing.
                  pressFallback,
                });
              }
              e.preventDefault();
            }
            return;
          }
          // A callout's box takes presses a little past its border; a text box
          // sitting right there is what was aimed at (a small one on a phone
          // could not be picked at all).
          const annotationWrapper = e.target?.closest?.('[data-annotation-index]')
            || textMarkUnderCalloutBand(e.target, e.clientX, e.clientY, annotations?.objects);
          if (annotationWrapper && svgRef.current?.contains?.(annotationWrapper)) {
            const annotationIndex = Number(annotationWrapper.getAttribute('data-annotation-index'));
            if (Number.isInteger(annotationIndex)) {
              // w53: the hook decides whether the Survey Markers in the
              // selection stay (Shift / Alt click, dragging the selection)
              // or go (a plain click on another mark).
              setSurveyMarkerPreviewBounds(null);
              surveyMarkerDragRef.current = null;
              handleAnnotationPointerDown(e, annotationIndex);
              return;
            }
          }
          // #1815: In Select mode, give Survey Markers the same touch/mouse
          // hit slop (16 px touch, 6 px mouse) that placement taps have so a
          // phone tap on or slightly off a small/dot marker selects it cleanly
          // instead of falling through to empty-page deselect/marquee.
          if (
            isSelectTool
            && activeTool !== 'text-select'
            && e.button === 0
            && !e.target?.closest?.('[data-callout-id], [data-survey-marker-id]')
            && surveyMarkerElements.length > 0
          ) {
            const nearMarker = findNearestSurveyMarkerAt(e, svgRef.current?.parentElement || svgRef.current);
            if (nearMarker?.annotationId) {
              const entry = surveyMarkerElements.find(
                (candidate) =>
                  String(candidate?.surveyMarker?.annotationId) === String(nearMarker.annotationId)
                  && !candidate?.surveyMarker?.liveOverlay,
              );
              if (entry) {
                handleSurveyMarkerPointerDown(e, entry);
                return;
              }
            }
          }
          setSurveyMarkerPreviewBounds(null);
          surveyMarkerDragRef.current = null;
          handleSvgPointerDown(e);
        }
      }}
      onPointerMove={isInteractive ? (e) => {
        // Lifting a moved mark into the lift layer remounts it, which drops
        // a pointer capture it held; the page layer takes the drag back so
        // the drop still lands here.
        if (liftedMarks.length && !e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
        }
        if (surveyMarkerDragRef.current && updateSurveyMarkerDrag(e, false)) return;
        handlePointerMove(e);
      } : undefined}
      onPointerUp={isInteractive ? (e) => {
        // Form-widget click hand-down, step 2 of 2. Runs after the normal
        // gesture has ended so a marquee/lasso still commits its selection
        // first; a gesture that travelled is never handed down.
        const pendingWidget = formWidgetClickRef.current;
        formWidgetClickRef.current = null;
        releaseFormWidgetSelectionGuard();
        if (surveyMarkerDragRef.current && updateSurveyMarkerDrag(e, true)) return;
        handlePointerUp(e);
        if (pendingWidget && pendingWidget.pointerId === e.pointerId
          && Math.hypot(e.clientX - pendingWidget.x, e.clientY - pendingWidget.y) <= pendingWidget.slop) {
          forwardClickToFormWidget(pendingWidget.widget);
        }
      } : undefined}
      onPointerCancel={isInteractive ? (e) => {
        formWidgetClickRef.current = null;
        releaseFormWidgetSelectionGuard();
        cancelLasso?.(e.pointerId);
        handlePointerCancel(e);
        if (surveyMarkerDragRef.current) {
          surveyMarkerDragRef.current = null;
          setSurveyMarkerPreviewBounds(null);
        }
      } : undefined}
      onLostPointerCapture={isInteractive ? (e) => {
        cancelLasso?.(e.pointerId);
      } : undefined}
      // UX: Phase 15 UAT #1 — double-click anywhere inside a callout (text
      // foreignObject, connector segments, arrowTip, knee) must enter edit
      // mode so the user can type/edit text. The existing
      // handleAnnotationDoubleClick already hit-tests data-callout-id and
      // calls onRequestEditMode(id, 'callout'), but without this root-level
      // binding the handler never fires when the click target is inside
      // the callout's foreignObject (no onDoubleClick on that element).
      // The handler safely no-ops for non-callout double-clicks on the SVG
      // background because its secondary branch requires annotations.objects[index]
      // and `index` is undefined here. Gated on isSelectTool so double-
      // clicking empty space during creation tools doesn't misfire.
      // UX 2026-09-15: also armed under Pan (panEditEntryEnabled) so a native
      // dblclick that DOES reach this layer routes identically in both modes —
      // the documented seam for the desktop double-click edit-entry work.
      // Inert today in Pan: the SVG root stays pointerEvents:'none' there, so
      // nothing dispatches to it and pan drags are untouched. The pointer route
      // (double-tap resolved through resolveAnnotationAt) is what fires in Pan.
      onDoubleClick={(isSelectTool || panEditEntryEnabled) ? handleAnnotationDoubleClick : undefined}
    >
      <defs>
        <clipPath id={pageClipId}>
          <rect x={0} y={0} width={width} height={height} />
        </clipPath>
      </defs>
      {/* Nightly 'box-drag-move': the pick's move zone, under every mark (a
          press on another mark inside the box still picks that mark). */}
      {boxDragMoveActive && boxDragKind === 'zone' && modifierMoveZone && (
        <rect
          data-box-drag-move-zone="true"
          x={modifierMoveZone.left}
          y={modifierMoveZone.top}
          width={modifierMoveZone.width}
          height={modifierMoveZone.height}
          transform={modifierMoveZone.angle
            ? `rotate(${modifierMoveZone.angle}, ${modifierMoveZone.cx}, ${modifierMoveZone.cy})`
            : undefined}
          fill="transparent"
          stroke="none"
          style={{ cursor: 'move', pointerEvents: 'all' }}
          onPointerDown={handleBoxDragMoveZonePointerDown}
        />
      )}
      <g data-page-clip="marks" clipPath={marksClipPath}>
      {inPageTint(pageTintBox, uniformTextMarkupElements)}
      {/* w53: Survey Markers draw inside stackedMarks, each in its place in
          the page's one stack. They are stored outside annotations.objects,
          so renderSurveyMarkerEntry owns their click, move and resize. */}
      {pageMarks}
      </g>
      {/* A picked Survey Marker's grabbers are portaled here, out of the
          page clip (renderSurveyMarkerEntry). */}
      <g data-selection-chrome-host="true" ref={setSelectionChromeHost} />
      {/* Owner 2026-10-01: selecting a Survey Marker never shows a floating
          Delete chip beside it (phone or desktop, one or many). Delete stays
          on the long-press / right-click menu, the Delete key and the Survey
          panel. */}
      {/* w52: callouts are drawn inside stackedMarks above (one stack); a
          selected callout's handles sit here, above every mark. */}
      {filteredCallouts.selectedOverlays}
      {/* Live previews, marquee and lasso stay clipped to the page as before. */}
      <g data-page-clip="previews" clipPath={pageClipPath}>
      {/* UX: Plan 15-04 Issue 2 — new-text creation preview. FabricEditCanvas
          paints the in-flight textbox transparent during create (same pattern
          as existing-text edit) and broadcasts live bounds with
          `isCreating: true`. Here we synthesize a textbox render-obj from the
          bounds alone (there's no backing annotation yet) and route it
          through renderText so the SVG is the visible truth from the first
          frame — no Fabric→SVG swap on commit. */}
      {liveTextEditBounds?.isCreating && liveTextEditBounds.width > 0 && (
        <g style={{ pointerEvents: 'none' }}>
          {renderText({
            type: 'textbox',
            left: liveTextEditBounds.left,
            top: liveTextEditBounds.top,
            width: liveTextEditBounds.width,
            height: liveTextEditBounds.height,
            scaleX: 1,
            scaleY: 1,
            angle: 0,
            fontSize: liveTextEditBounds.fontSize || 16,
            fontFamily: liveTextEditBounds.fontFamily || 'Helvetica',
            fill: liveTextEditBounds.fill || '#007AFF',
            stroke: liveTextEditBounds.stroke || '#000000',
            strokeWidth: liveTextEditBounds.strokeWidth ?? 1,
            ...(liveTextEditBounds.backgroundColor ? { backgroundColor: liveTextEditBounds.backgroundColor } : {}),
            ...(liveTextEditBounds.strokeDashArray ? { strokeDashArray: liveTextEditBounds.strokeDashArray } : {}),
            text: liveTextEditBounds.text || '',
            opacity: 1,
            // w43: a box drawn with the Style picker on Cloud previews its
            // cloud border while it is typed into.
            ...(liveTextEditBounds.cloudIntensity != null
              ? { data: { pdfCloudIntensity: liveTextEditBounds.cloudIntensity } }
              : {}),
            // hideText=true (4th arg): TextEditOverlay shows the typed
            // glyphs + caret during creation; this preview contributes only
            // the box chrome (border/background) so text never double-paints.
          }, 'text-creation-preview', liveTextEditBounds, true)}
        </g>
      )}
      {/* UX: Phase 14 CREATE-01 (callout half) — transient click-drag
          preview. Dashed at 0.6 opacity so the committed callout is
          visually distinct (solid, full opacity). Cleared on pointerup
          (via the window listener), tool switch, or empty drag. See
          14-UI-SPEC.md Interaction Contract 3 callout preview composition
          and 14-CONTEXT.md Area 4 CREATE-01 callout preview. */}
      {calloutCreation && (
        <g className="callout-preview" opacity={0.6} style={{ pointerEvents: 'none' }}>
          {(() => {
            const previewW = 120;
            const previewH = 32;
            const tbX = calloutCreation.currentPointer.x;
            const tbY = calloutCreation.currentPointer.y;
            const arrowTip = calloutCreation.arrowTip;
            const knee = calloutBend({ x: tbX, y: tbY, width: previewW, height: previewH }, arrowTip) || arrowTip;
            // Keep the ghost geometry in lockstep with the committed callout
            // renderer: connector starts on the textbox edge, not its center.
            const conn = calculateCalloutConnection(tbX, tbY, previewW, previewH, knee, arrowTip, 0);
            // UX: 2026-05-18 — the creation preview shows a real arrowhead,
            // the one the bar shows, so the ghost matches the committed
            // callout. Mirrors renderCallout's arrowhead path:
            // angle is the tangent of line2 (knee → arrow tip), and line2 is
            // shortened into the back of a triangle head so its tail doesn't
            // poke through the point.
            const previewHead = arrowheadStyle || ARROWHEAD_STYLES.SOLID_TRIANGLE;
            const previewArrowAngleRad = Math.atan2(
              arrowTip.y - conn.line2Start.y,
              arrowTip.x - conn.line2Start.x,
            );
            const previewHeadInset = previewHead === ARROWHEAD_STYLES.SOLID_TRIANGLE
              || previewHead === ARROWHEAD_STYLES.OPEN_TRIANGLE
              ? 8 / 3 // a third of max(8, lineThickness*3) at thickness 2
              : 0;
            const previewLine2EndX = arrowTip.x - previewHeadInset * Math.cos(previewArrowAngleRad);
            const previewLine2EndY = arrowTip.y - previewHeadInset * Math.sin(previewArrowAngleRad);
            const previewArrowhead = renderArrowhead(
              previewHead,
              arrowTip.x, arrowTip.y,
              previewArrowAngleRad * 180 / Math.PI,
              '#1e293b', 2,
            );
            return (
              <>
                <rect
                  x={tbX}
                  y={tbY}
                  width={previewW}
                  height={previewH}
                  fill="transparent"
                  stroke="#1e293b"
                  strokeWidth={Math.max(1, 2 * 0.7)}
                  strokeDasharray="5,5"
                  rx={0}
                  ry={0}
                />
                {!conn.shouldHideLine1 && (
                  <line
                    x1={conn.line1Start.x}
                    y1={conn.line1Start.y}
                    x2={conn.effectiveKnee.x}
                    y2={conn.effectiveKnee.y}
                    stroke="#1e293b"
                    strokeWidth={2}
                    strokeDasharray="5,5"
                    strokeLinecap="round"
                  />
                )}
                <line
                  x1={conn.line2Start.x}
                  y1={conn.line2Start.y}
                  x2={previewLine2EndX}
                  y2={previewLine2EndY}
                  stroke="#1e293b"
                  strokeWidth={2}
                  strokeDasharray="5,5"
                  strokeLinecap="round"
                />
                {previewArrowhead}
              </>
            );
          })()}
        </g>
      )}
      {/* Unified renderer phase 2 — live creation previews. Drag-out shapes
          render through the SAME committed renderers (renderRect/renderEllipse)
          with the same drawn-centered-stroke geometry the commit will store, so
          the preview frame and the committed frame are pixel-identical — the
          "shape jumps on release" class of bugs cannot exist structurally.
          Line/arrow and survey-marker keep the dashed translucent in-progress
          styling the fabric preview had (commit restores solid, per CREATE-01);
          freehand shows the stroked centerline (the swept paper-ink outline
          appears at commit, same as the fabric brush behaved). */}
      {shapeCreation && (shapeCreation.tool === 'rect' || shapeCreation.tool === 'ellipse') && (() => {
        // UX 2026-09-09: with the Cloud style armed the drag-out preview IS a
        // cloud (the studio shows the crowns re-fitting live while drawing),
        // and its vertices are the exact drag points - no half-stroke inset,
        // because the crowns bulge past the box anyway and the studio places
        // corner crowns on the raw pointer positions. Same rule as the commit
        // builder, so the preview frame and the committed frame coincide.
        // UX 2026-10-02 (owner): built by the commit builder itself, so the
        // dash style (dashed / dotted) shows while dragging too — before, the
        // preview hand-copied the geometry and fill but not the dash.
        const previewObj = withToolHatch(buildBoundaryShapeCommitJSON({
          tool: shapeCreation.tool,
          id: `creation-preview-p${pageNumber}`,
          start: shapeCreation.start,
          end: shapeCreation.current,
          strokeColor,
          strokeOpacity,
          fillColor,
          fillOpacity,
          strokeWidth: Number(strokeWidth) || 3,
          lineBorderStyle,
          cloudIntensity,
        }));
        return (
          <g className="shape-creation-preview" style={{ pointerEvents: 'none' }}>
            {!previewObj ? null : shapeCreation.tool === 'ellipse'
              ? renderEllipse(previewObj, 'creation-preview')
              : renderRect(previewObj, 'creation-preview')}
          </g>
        );
      })()}
      {shapeCreation && (shapeCreation.tool === 'line' || shapeCreation.tool === 'arrow') && (() => {
        // UX 2026-10-02 (owner): the preview IS the mark — built by the same
        // commit builder and painted by the same renderer, so its colour,
        // width, dash style and arrowheads are what lands on release. The
        // group is always mounted (even before the line has length) so the
        // draft is visible to the overlay watchdog in PDFViewer.
        const draftJson = buildLineCommitJSON({
          tool: shapeCreation.tool,
          id: `creation-preview-p${pageNumber}`,
          start: shapeCreation.start,
          end: shapeCreation.current,
          strokeColor,
          strokeOpacity,
          strokeWidth: Number(strokeWidth) || 3,
          arrowheadStyle,
          arrowStartStyle,
          ...(measureMode ? {} : lineEndingCreateOptions(shapeCreation.tool)),
          lineBorderStyle,
          cloudIntensity,
        });
        // 'measure-plus': a Length draws as its dimension line while dragged.
        const previewJson = draftJson && measureMode === 'length' && shapeCreation.tool === 'line' && isFeatureOn('measure-plus')
          ? stampMeasure(draftJson, 'length', effectiveMeasureScale, { dim: true })
          : draftJson;
        return (
          <g
            className="shape-creation-preview"
            data-shape-draft-mode={shapeCreation.mode || 'drag'}
            style={{ pointerEvents: 'none' }}
          >
            {previewJson ? renderLine(previewJson, 'creation-preview') : null}
          </g>
        );
      })()}
      {/* Polygon / polyline click-to-place preview.
          UX 2026-10-02 (owner): the whole run — placed corners PLUS the edge
          to the cursor — is the real mark, built by the commit builder and
          painted by the committed renderer: stroke colour, width, dash style
          and (polygon, from 3 points) the fill and closing edge, exactly what
          finishing here would commit. No dashed placeholder edge. The
          vertex dots still mark which corners are placed. The finish checkmarks — latest
          vertex (finish here) always, plus first vertex (close) on a POLYGON
          draft only — are the only interactive parts; everything else is
          pointer-transparent so a click in the middle of the run still drops a
          vertex. */}
      {segmentCaptionMarks.length > 0 && (
        <g className="measure-segment-captions" style={{ pointerEvents: 'none' }}>
          {segmentCaptionMarks.map(({ key, index, layerId, color, captions }) => {
            const live = liveMeasureLabels.get(index);
            const displayed = live?.captions ?? captions;
            if (!displayed.length) return null;
            return (
              <g key={key} data-segment-captions-for={key} data-mark-layer={layerId} transform={live?.transform}>
                {displayed.map((c) => (
                  <text
                    key={c.index}
                    data-segment-caption={c.index}
                    x={c.x}
                    y={c.y}
                    transform={`rotate(${c.angle} ${c.x} ${c.y})`}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={c.fontPt}
                    fontFamily="Helvetica"
                    fill={color}
                    stroke="white"
                    strokeWidth={c.fontPt * 0.4}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    style={{ userSelect: 'none' }}
                  >
                    {c.text}
                  </text>
                ))}
              </g>
            );
          })}
        </g>
      )}
      {measureLabels.length > 0 && (
        <HoldSizeGroup pageWidth={width} inverseScale={inverseScale} className="measure-labels" data-measure-label-count={measureLabels.length} style={{ pointerEvents: 'none' }}>
          {measureLabels.map(({ key, index, label, layerId }) => {
            const live = liveMeasureLabels.get(index);
            // The same rule as the line's own halo (annotationIsHovered).
            const halo = (hoveredId === index && !selectedIds.has(index))
              || (selectedIds.has(index) && ((selectedIds?.size || 0) + (effectiveSelectedCalloutIds?.size || 0)) > 1);
            const pill = renderMeasureLabel(live ? live.label : label, key, clampInverseScale(inverseScale), { width, height }, { halo });
            if (!pill) return null;
            // Layer focus (utils/layerFocus.js) fades a label with its mark (#1651).
            return (
              <g key={key} data-measure-label-for={index} data-mark-layer={layerId} transform={live?.transform || undefined}>
                {pill}
              </g>
            );
          })}
        </HoldSizeGroup>
      )}
      {measureMode && shapeCreation && shapeCreation.tool === 'line' && shapeCreation.start && shapeCreation.current
        && !(measureMode === 'length' && isFeatureOn('measure-plus'))
        && renderMeasureLabel(buildMeasureLabel(stampMeasure({
          type: 'Line', left: Math.min(shapeCreation.start.x, shapeCreation.current.x), top: Math.min(shapeCreation.start.y, shapeCreation.current.y),
          width: Math.abs(shapeCreation.current.x - shapeCreation.start.x), height: Math.abs(shapeCreation.current.y - shapeCreation.start.y),
          x1: shapeCreation.start.x - (shapeCreation.start.x + shapeCreation.current.x) / 2,
          y1: shapeCreation.start.y - (shapeCreation.start.y + shapeCreation.current.y) / 2,
          x2: shapeCreation.current.x - (shapeCreation.start.x + shapeCreation.current.x) / 2,
          y2: shapeCreation.current.y - (shapeCreation.start.y + shapeCreation.current.y) / 2,
        }, 'length', null), measureMode === 'calibrate' ? null : effectiveMeasureScale), 'measure-draft-length', clampInverseScale(inverseScale))}
      {/* Nightly 'measure-draw-readout': length and angle beside the pointer
          while a Length is drawn (Drawboard's "4in · 0°"). */}
      {measureDrawReadoutOn && measureMode === 'length' && shapeCreation && shapeCreation.tool === 'line'
        && shapeCreation.start && shapeCreation.current && (() => {
          const u = clampInverseScale(inverseScale);
          const readout = drawReadout(shapeCreation.start, shapeCreation.current, effectiveMeasureScale, u, { width, height });
          return readout ? (
            <g data-measure-draw-readout={readout.text}>
              {renderMeasureLabel({ kind: 'length', text: readout.text, x: readout.x, y: readout.y, angle: 0 }, 'measure-draw-readout', u)}
            </g>
          ) : null;
        })()}
      {measureMode && measureMode !== 'calibrate' && effectiveMeasureScale
        && <LiveSizeGroup pageWidth={width} inverseScale={inverseScale} draw={(live) => renderMeasureScaleBar(effectiveMeasureScale, height, clampInverseScale(live))} />}
      {polyDraft && polyDraft.points.length > 0 && (() => {
        const runPoints = polyDraft.preview
          ? [...polyDraft.points, polyDraft.preview]
          : polyDraft.points;
        // A polygon is only a polygon from 3 corners; before that the run is
        // drawn as the open line it currently is, in the polygon's stroke.
        const runTool = polyDraft.tool === 'polygon' && runPoints.length >= 3 ? 'polygon' : 'polyline';
        const builtRun = buildPolyShapeCommitJSON({
          tool: runTool,
          id: `creation-preview-p${pageNumber}`,
          points: runPoints,
          strokeColor,
          strokeOpacity,
          fillColor,
          fillOpacity,
          strokeWidth: Number(strokeWidth) || 3,
          lineBorderStyle,
          cloudIntensity,
          curve: polylineCurve && measureMode !== 'angle',
        });
        // Ends and hatch show while drawing, as they land.
        const runJson = measureMode ? withToolHatch(builtRun)
          : polyDraft.tool === 'polyline' ? withLineEndingDefaults(builtRun) : withToolHatch(builtRun);
        const controls = polyDraftFinishControlPoints(polyDraft);
        const canClose = canClosePolyDraft(polyDraft);
        // An Angle ends by itself on its third point, so it has no tick.
        const canFinish = canFinishPolyDraft(polyDraft) && measureMode !== 'angle';
        const ringR = POLY_FINISH_CONTROL_SCREEN_RADIUS * polyHitScale;
        const hitR = polyDraftRadii.finishHitRadius * polyHitSurfaceScale;
        const tickR = 4.6 * polyHitScale;
        const vertexR = 3 * polyHitScale;
        const checkPath = (c) => (
          `M ${c.x - tickR} ${c.y + tickR * 0.05} `
          + `L ${c.x - tickR * 0.26} ${c.y + tickR * 0.72} `
          + `L ${c.x + tickR * 1.05} ${c.y - tickR * 0.85}`
        );
        const finishControl = (point, action, enabled) => (
          <g
            key={action}
            data-poly-draft-action={action}
            data-hold-size=""
            style={{ pointerEvents: enabled ? 'auto' : 'none', cursor: enabled ? 'pointer' : 'default', transformOrigin: `${point.x}px ${point.y}px` }}
            onPointerDown={(e) => {
              // Stop the SVG root's pointerdown from also treating this as
              // "place another vertex here".
              e.stopPropagation();
              e.preventDefault();
              if (enabled) commitPolyDraft(action);
            }}
          >
            <circle cx={point.x} cy={point.y} r={hitR} fill="transparent" stroke="none" />
            <circle
              cx={point.x}
              cy={point.y}
              r={ringR}
              fill={enabled ? '#2f6fed' : '#aeb8c9'}
              stroke="#ffffff"
              strokeWidth={2 * polyHitScale}
            />
            <path
              d={checkPath(point)}
              fill="none"
              stroke="#ffffff"
              strokeWidth={2.2 * polyHitScale}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
        return (
          <HoldSizeGroup pageWidth={width} inverseScale={inverseScale} className="poly-creation-preview">
            {runJson && (
              <g style={{ pointerEvents: 'none' }}>
                {runTool === 'polygon'
                  ? renderPolygon(runJson, 'creation-preview')
                  : renderPolyline(runJson, 'creation-preview')}
              </g>
            )}
            {/* Over the run, so the line never strikes the reading through. */}
            {isPolyMeasureFor(polyDraft.tool, measureMode) && polyDraft.points.length >= (polyDraft.tool === 'polyline' ? 1 : 2)
              && renderMeasureLabel(buildMeasureLabel(stampMeasure({
                type: polyDraft.tool,
                points: polyDraftMeasurePoints(polyDraft, polylineCurve && measureMode === 'polylength'),
              }, measureMode, null, { depth: measureDepth }), effectiveMeasureScale), `measure-draft-${measureMode}`, clampInverseScale(inverseScale))}
            {polyDraft.points.map((p, i) => (
              <circle
                key={`poly-draft-vertex-${i}`}
                cx={p.x}
                cy={p.y}
                r={vertexR}
                fill="#ffffff"
                stroke="#4a90e2"
                strokeWidth={1.5 * polyHitScale}
                data-hold-size=""
                style={{ pointerEvents: 'none', transformOrigin: `${p.x}px ${p.y}px` }}
              />
            ))}
            {/* The close checkmark exists only where closing is legal, which
                since the 2026-09-22 ruling means the Polygon tool alone —
                polyDraftFinishControlPoints hands back a null `first` for a
                polyline, so its first vertex is a plain dot with no control
                and no way to shut the run into a shape. */}
            {controls?.first && canClose && finishControl(controls.first, 'close', true)}
            {controls && canFinish && finishControl(controls.last, 'finish', true)}
          </HoldSizeGroup>
        );
      })()}
      {shapeCreation && shapeCreation.tool === 'survey-marker' && (
        <rect
          className="shape-creation-preview"
          x={Math.min(shapeCreation.start.x, shapeCreation.current.x)}
          y={Math.min(shapeCreation.start.y, shapeCreation.current.y)}
          width={Math.abs(shapeCreation.current.x - shapeCreation.start.x)}
          height={Math.abs(shapeCreation.current.y - shapeCreation.start.y)}
          fill="transparent"
          stroke="#4A90E2"
          strokeWidth={2}
          strokeDasharray="5,5"
          style={{ pointerEvents: 'none' }}
        />
      )}
      {/* Hyperlink (Nightly 'link-tool'): the drag shows the link as it will
          land, in the last style and colour used. */}
      {shapeCreation && shapeCreation.tool === 'hyperlink' && (() => {
        const x = Math.min(shapeCreation.start.x, shapeCreation.current.x);
        const y = Math.min(shapeCreation.start.y, shapeCreation.current.y);
        const w = Math.abs(shapeCreation.current.x - shapeCreation.start.x);
        const h = Math.abs(shapeCreation.current.y - shapeCreation.start.y);
        const look = readLinkLastLook();
        const paint = linkMarkPaint({ stroke: look.color, strokeWidth: LINK_DEFAULT_WIDTH, data: { linkStyle: look.style } }, w, h);
        return (
          <g className="shape-creation-preview" data-link-preview="true" transform={`translate(${x}, ${y})`} style={{ pointerEvents: 'none' }}>
            <rect x={0} y={0} width={w} height={h} fill={paint.fill} stroke="none" />
            {paint.box && paint.strokeWidth > 0 && (
              <rect x={0} y={0} width={w} height={h} fill="none" stroke={paint.stroke} strokeWidth={paint.strokeWidth} strokeDasharray={paint.dash ? paint.dash.join(',') : undefined} />
            )}
            {paint.underline && paint.strokeWidth > 0 && (
              <line {...paint.underline} stroke={paint.stroke} strokeWidth={paint.strokeWidth} />
            )}
          </g>
        );
      })()}
      {/* Smart fill: where the press landed, while the provider works. */}
      {smartFillPending && (
        <circle
          data-smart-fill-pending="true"
          cx={smartFillPending.x}
          cy={smartFillPending.y}
          r={8 * clampInverseScale(inverseScale)}
          fill="none"
          stroke="#4A90E2"
          strokeWidth={2 * clampInverseScale(inverseScale)}
          strokeDasharray="4,3"
          style={{ pointerEvents: 'none' }}
        />
      )}
      {/* w32: other screens' strokes while they are being drawn. */}
      <LiveStrokeGhosts documentId={documentId} pageNumber={pageNumber} tintBox={pageTintBox} />
      {/* Owner after Test 46: a mark carried over from another page, at the
          pointer, clipped by this page. Only a picture until it is let go. */}
      {crossPageGhost && (
        <g
          data-cross-page-ghost="true"
          transform={`translate(${crossPageGhost.dx}, ${crossPageGhost.dy})`}
          style={{ pointerEvents: 'none' }}
        >
          {crossPageGhost.objects.map((ghostObj, k) => {
            const ghostIndex = -1000 - k;
            const kind = crossPageGhostKind(ghostObj);
            let el = kind === 'path' ? renderPath(ghostObj, ghostIndex)
              : kind === 'rect' ? renderRect(ghostObj, ghostIndex)
              : kind === 'line' ? renderLine(ghostObj, ghostIndex)
              : kind === 'arrow' ? renderArrow(ghostObj, ghostIndex)
              : kind === 'ellipse' ? renderEllipse(ghostObj, ghostIndex)
              : kind === 'polygon' ? renderPolygon(ghostObj, ghostIndex)
              : kind === 'polyline' ? renderPolyline(ghostObj, ghostIndex)
              : kind === 'text' ? renderText(ghostObj, ghostIndex)
              : null;
            if (el && kind === 'path') el = cloneElement(el, { transform: buildFabricPathSvgTransform(ghostObj) });
            return el ? <g key={`cross-page-ghost-${k}`}>{el}</g> : null;
          })}
        </g>
      )}
      {/* Pen types (Nightly): a Pro or Calligraphy stroke draws its varying
          width as it goes, from the same factors the saved ink uses. */}
      {shapeCreation && variablePenRef.current && !smartInkRef.current.fit
        && freehandPointsRef.current.length > 0 && (() => {
        const highlighter = shapeCreation.tool === 'highlighter';
        const width = Number(strokeWidth) || 3;
        const w = highlighter ? Math.max(width, 8) : width;
        const pts = smoothPenInputPoints(freehandPointsRef.current);
        const factors = penWidthFactors(pts, variablePenRef.current, w) || pts.map(() => 1);
        return inPageTint(highlighter ? strokeTintBox() : null, (
          <path
            className="freehand-creation-preview"
            data-preview-tick={shapeCreation.tick}
            data-pen-type={variablePenRef.current}
            d={variableWidthPreviewD(pts, factors.map((f) => Math.max(0.25, (w * f) / 2)))}
            fill={highlighter ? highlightColor : strokeColor}
            fillOpacity={highlighter ? undefined : Math.max(0, Math.min(1, (strokeOpacity ?? 100) / 100))}
            fillRule="nonzero"
            style={{ pointerEvents: 'none', mixBlendMode: highlighter ? 'multiply' : undefined }}
          />
        ));
      })()}
      {shapeCreation && FREEHAND_CREATION_TOOLS.includes(shapeCreation.tool)
        && (!variablePenRef.current || smartInkRef.current.fit)
        && freehandPointsRef.current.length > 0 && inPageTint(shapeCreation.tool === 'pen' ? null : strokeTintBox(), (
        <polyline
          className="freehand-creation-preview"
          data-preview-tick={shapeCreation.tick}
          data-smart-ink={smartInkRef.current.fit ? smartInkRef.current.fit.kind : undefined}
          points={(fittedPreviewPoints(smartInkRef.current.fit)
            || (shapeCreation.tool === 'survey-marker-freehand'
              ? freehandPointsRef.current
              : smoothInkCenterline(freehandPointsRef.current))
          ).map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          stroke={shapeCreation.tool === 'highlighter' ? highlightColor
            : shapeCreation.tool === 'survey-marker-freehand' ? (surveyMarkerDrawColor || MARKER_FREEHAND_PREVIEW_COLOR)
              : strokeColor}
          strokeWidth={shapeCreation.tool === 'highlighter'
            ? Math.max(Number(strokeWidth) || 3, 8)
            : shapeCreation.tool === 'survey-marker-freehand' ? markerStrokeWidth
              : (Number(strokeWidth) || 3)}
          strokeOpacity={shapeCreation.tool === 'pen' ? Math.max(0, Math.min(1, (strokeOpacity ?? 100) / 100)) : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            pointerEvents: 'none',
            ...(shapeCreation.tool === 'highlighter' || shapeCreation.tool === 'survey-marker-freehand'
              ? { mixBlendMode: 'multiply' } : {}),
          }}
        />
      ))}
      {/* UX: Phase 19 — AutoCAD marquee rectangle. Blue solid fill when
          dragging left-to-right (Window mode, selects only fully enclosed
          annotations). Green dashed when dragging right-to-left (Crossing
          mode, selects any annotation the box touches). Rendered above
          annotation content but below the selection/hover overlays below,
          with pointer-events: none so it never intercepts events headed
          for annotations underneath. Constants copied verbatim from the
          dormant Fabric reference (see 19-CONTEXT.md → Visual treatment). */}
      {marqueeRect && (
        <rect
          data-marquee-selection-preview="true"
          data-marquee-mode={marqueeDirection}
          x={marqueeRect.left}
          y={marqueeRect.top}
          width={marqueeRect.width}
          height={marqueeRect.height}
          fill={marqueeDirection === 'window'
            ? 'rgba(0, 100, 255, 0.15)'
            : 'rgba(0, 200, 100, 0.15)'}
          stroke={marqueeDirection === 'window'
            ? 'rgba(0, 100, 255, 0.8)'
            : 'rgba(0, 200, 100, 0.8)'}
          style={screenLine(1, inverseScale, marqueeDirection === 'window' ? null : [5, 5])}
          pointerEvents="none"
        />
      )}
      {!liftedMarks.length && <SnapGuidesLayer guides={snapGuides} inverseScale={inverseScale} />}
      {shapeCreation?.square && shapeCreation.start && shapeCreation.current && (
        <SnapGuidesLayer
          guides={withSquareGuide(null, {
            x1: shapeCreation.start.x, y1: shapeCreation.start.y, x2: shapeCreation.current.x, y2: shapeCreation.current.y,
          })}
          inverseScale={inverseScale}
        />
      )}
      {drawSnapEndpoint && (
        <SnapGuidesLayer guides={{ lines: [], points: [], endpoint: drawSnapEndpoint }} inverseScale={inverseScale} />
      )}
      {lassoPoints?.length > 0 && (
        <g data-lasso-selection-preview="true" pointerEvents="none">
          <path
            data-lasso-selection-trail="true"
            data-lasso-mode={lassoMode || 'window'}
            d={`${lassoPoints.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')}${lassoMode === 'fence' ? '' : ' Z'}`}
            fill={lassoMode === 'window'
              ? 'rgba(0, 100, 255, 0.15)'
              : lassoMode === 'crossing' ? 'rgba(0, 200, 100, 0.15)' : 'none'}
            stroke={lassoMode === 'window'
              ? 'rgba(0, 100, 255, 0.8)'
              : lassoMode === 'crossing' ? 'rgba(0, 200, 100, 0.8)' : 'rgba(245, 174, 38, 1)'}
            style={screenLine(1, inverseScale, lassoMode === 'window' ? null : lassoMode === 'crossing' ? [5, 5] : [3, 4])}
            strokeLinecap="round"
            strokeLinejoin="round"
            fillRule="evenodd"
          />
        </g>
      )}
      </g>
      {/* Selection overlays — rendered on top of all annotations */}
      {/* Outside the page clip: a grabber past the page edge is never cut off. */}
      {/* Single selection: individual bounding box with handles.
          UX: Phase 19 follow-up — suppress this when a callout is also
          selected. With one annotation + one callout the combined count
          is > 1, which means the outer group union bbox should be the
          only chrome — same as two annotations. */}
      {selectedIds.size === 1 && (effectiveSelectedCalloutIds?.size || 0) === 0 && selectedSurveyMarkerIds.size === 0 && Array.from(selectedIds).map((selectedIndex) => {
        const obj = visualTransform?.previewObjects?.[selectedIndex]
          || annotations?.objects?.[selectedIndex];
        if (!obj) return null;
        if (!visualTransform?.previewObjects?.[selectedIndex] && !visibleAnnotationIndices.has(selectedIndex)) return null;
        // During edit: FabricEditCanvas provides its own handles. For border-flush types
        // (rect, text) there's no dashed bbox to preserve, so hide the overlay entirely.
        // For non-border-flush types (circle, ellipse, triangle), keep the dashed bbox
        // visible but strip the handles (Fabric provides those).
        // Counter is a special case: bbox + resize handles are never shown — Shottr UX is
        // a single rotation handle at the nubbin tip in selection mode, and the floating
        // mini-toolbar (color + size) in edit mode. Selection-mode rotation handle is
        // rendered below; edit-mode short-circuit returns null to clear the SVG selection
        // chrome and let FabricEditCanvas + MiniToolbar own the surface.
        const editObjType = String(obj.type || '').toLowerCase();
        const editIsBorderFlush = editObjType === 'text' || editObjType === 'textbox' || editObjType === 'i-text' || editObjType === 'rect';
        const editIsCounter = obj.data?.type === 'counter';
        const isBeingEditedNow = editingAnnotationIndex != null && selectedIndex === editingAnnotationIndex;
        // UX 2026-04-19: when THIS counter is in bbox edit mode (user
        // double-clicked it), fall through to the default SVGSelectionOverlay
        // so the uniform resize + rotate chrome renders. In any other edit
        // state, hide the SVG chrome — the edit canvas owns the surface.
        // The broad `editingAnnotationIndex != null` guard catches state-
        // desync edge cases where editingAnnotationIndex is set but
        // selectedIndex briefly doesn't match (e.g. mid-double-click frame).
        const counterInBboxMode = editIsCounter && isBeingEditedNow && editingAnnotationEditType === 'bbox';
        if (editIsCounter && editingAnnotationIndex != null && !counterInBboxMode) return null;
        if (isBeingEditedNow && editIsBorderFlush) return null;

        // Counter selection (not in bbox edit mode): render only the rotation handle at the
        // nubbin tip. No dashed bbox, no resize handles — Shottr-style minimal chrome.
        // Drag updates `data.pointerAngle` live with checkpointPolicy:'skip', then commits
        // a single normal checkpoint on pointerup so the rotation is one undo entry.
        // A locked line, polygon or counter takes the default frame below, which
        // shows the lock and no grips, as every other locked mark does.
        const pickLocked = isUserLocked(obj);
        if (editIsCounter && !counterInBboxMode && !pickLocked) {
          // Apply visualTransform translate so the rotation handle follows the counter
          // during a live drag (otherwise the handle stays anchored to the stored
          // position while the SVG counter visually moves with visualTransform.dx/dy).
          const counterDragTransform = (visualTransform && typeof visualTransform.id === 'number'
              && visualTransform.id === selectedIndex && !visualTransform.resize && !visualTransform.rotate)
            ? `translate(${visualTransform.dx || 0}, ${visualTransform.dy || 0})`
            : undefined;
          const radius = (obj.radius || 14) * Math.abs(obj.scaleX || 1);
          const cx = (obj.left || 0) + radius;
          const cy = (obj.top || 0) + radius;
          // Use existing data.pointerAngle (default 225°, matches renderCounter default).
          const pointerAngleDeg = counterHandlePreview?.annotationIndex === selectedIndex
            ? Number(counterHandlePreview.pointerAngle)
            : (obj.data?.pointerAngle ?? 225);
          const angleRad = (pointerAngleDeg * Math.PI) / 180;
          // renderCounter's tipExtension formula: where the visible nub ends.
          const tipExtension = radius * 0.5;
          const tipDistance = radius + tipExtension;
          // UX: one on-screen handle size at every zoom (Drawboard audit
          // 2026-10-13). Radius comes from the shared HANDLE_RADIUS constant
          // so every handle is one size.
          // Zoom-out balloon fix: clamp inverseScale first so this visible
          // handle + its shadow stop growing on extreme zoom-out (no-op at rest).
          const is = clampInverseScale(inverseScale);
          // A finger gets the Move grip beside it (KAL-1063), so it takes the
          // look and size of every other pick's rotate handle.
          const besideGrip = boxDragMoveReady && boxDragKind === 'grip';
          const gripPhone = isPhoneLayout();
          const gripR = ((gripPhone ? BOX_MOVE_GRIP_PHONE_PX : BOX_MOVE_GRIP_PX) / 2) * is;
          const gripIcon = (gripPhone ? BOX_MOVE_GRIP_PHONE_ICON_PX : BOX_MOVE_GRIP_ICON_PX) * is;
          const handleR = besideGrip ? gripR : HANDLE_RADIUS * is;
          // Owner 2026-10-22: the grabber floats just past the nub tip, in
          // line with it, instead of sitting on the tail. On the tail it
          // turned the pin when you meant to drag it, and zoomed out it
          // covered most of the pin.
          const grabberDistance = tipDistance + handleR + COUNTER_GRABBER_GAP_PX * is;
          const tipX = cx + Math.cos(angleRad) * grabberDistance;
          const tipY = cy + Math.sin(angleRad) * grabberDistance;
          // UX 2026-09-16: invisible hit pad behind the counter's rotate
          // grabber — the grabber + 4 px on a mouse (w63), 44 pt on a finger. It is the only grabber on a selected
          // counter, so nothing crowds it. It takes every press; the visible
          // dot takes none.
          const counterHitPad = resolveHandleHitPadPageSize({
            inputKind,
            inverseScale: clampInverseScale(inverseScale),
            minPadPageUnits: handleR * 2,
          });
          // A press that lands on the pin itself (a finger-sized pad can
          // reach over it) is the pin's own press: it moves the pin.
          const pressIsOnPin = (e) => {
            const point = svgRef.current ? screenToSVG(svgRef.current, e.clientX, e.clientY) : null;
            return !!point && Math.hypot(point.x - cx, point.y - cy) <= tipDistance;
          };
          const pinId = getAnnotationRenderIdentity(obj).annotationId;
          const pinElementUnder = (e) => {
            if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return null;
            return document.elementsFromPoint(e.clientX, e.clientY).find((el) => (
              svgRef.current?.contains?.(el)
              && !el.closest?.('[data-counter-rotate-grabber]')
              && el.closest?.('[data-annotation-id]')?.getAttribute('data-annotation-id') === String(pinId)
            )) || null;
          };
          const counterRotateHandlers = {
                onPointerDown: (e) => {
                  if (pressIsOnPin(e)) {
                    const pinEl = pinElementUnder(e);
                    if (pinEl) {
                      e.stopPropagation();
                      e.preventDefault();
                      redispatchPointerDown(pinEl, e);
                      return;
                    }
                  }
                  e.stopPropagation();
                  try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                  counterRotateDragRef.current = {
                    annotationIndex: selectedIndex,
                    centerX: cx,
                    centerY: cy,
                  };
                  const preview = {
                    annotationIndex: selectedIndex,
                    pointerAngle: pointerAngleDeg,
                  };
                  counterHandlePreviewRef.current = preview;
                  setCounterHandlePreview(preview);
                },
                onPointerMove: (e) => {
                  const drag = counterRotateDragRef.current;
                  if (!drag || drag.annotationIndex !== selectedIndex) return;
                  const svgEl = svgRef.current;
                  if (!svgEl) return;
                  const point = screenToSVG(svgEl, e.clientX, e.clientY);
                  if (!point) return;
                  const newAngleDeg = Math.atan2(point.y - drag.centerY, point.x - drag.centerX) * 180 / Math.PI;
                  const preview = {
                    annotationIndex: selectedIndex,
                    pointerAngle: newAngleDeg,
                  };
                  counterHandlePreviewRef.current = preview;
                  setCounterHandlePreview(preview);
                },
                onPointerUp: (e) => {
                  const drag = counterRotateDragRef.current;
                  counterRotateDragRef.current = null;
                  try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                  const preview = counterHandlePreviewRef.current;
                  if (!drag || !preview || drag.annotationIndex !== selectedIndex) return;
                  // Saved on release, so Undo takes back the turn, not the pin.
                  counterHandlePreviewRef.current = { ...preview, committed: true };
                  commitCounterHandlePreview(preview);
                },
                onPointerCancel: () => {
                  counterRotateDragRef.current = null;
                  counterHandlePreviewRef.current = null;
                  setCounterHandlePreview(null);
                },
          };
          return (
            <g key={`counter-rotate-wrapper-${selectedIndex}`} transform={counterDragTransform}>
            <g data-counter-rotate-grabber="true" data-turn-cx={cx} data-turn-cy={cy}>
              <circle
                data-handle-hit-pad="counter-rotate"
                cx={tipX}
                cy={tipY}
                r={counterHitPad / 2}
                fill="transparent"
                stroke="none"
                style={{ cursor: ROTATE_HANDLE_CURSOR, pointerEvents: 'auto', touchAction: 'none' }}
                {...counterRotateHandlers}
              />
              <circle
                cx={tipX}
                cy={tipY}
                r={handleR}
                fill={HANDLE_FILL}
                stroke={besideGrip ? HANDLE_EDGE : HANDLE_RING}
                strokeWidth={(besideGrip ? 1 : 1.5) * is}
                style={{
                  // The pad under it takes the press. This circle carries no grip
                  // name, so with Pan on a press on it moved the page (KAL-1065).
                  pointerEvents: 'none',
                  // UX: same scale as handleR above (clamped, so the shadow
                  // stops growing on extreme zoom-out). Matches SVGSelectionOverlay.
                  filter: `drop-shadow(0 ${1 * is}px ${3 * is}px rgba(0,0,0,0.25))`,
                }}
              />
              {besideGrip && (
                <image href={rotateIconSvg} x={tipX - gripIcon / 2} y={tipY - gripIcon / 2} width={gripIcon} height={gripIcon} pointerEvents="none" />
              )}
            </g>
            <CounterMoveGrip
              centre={{ x: cx, y: cy }}
              rotate={{ x: tipX, y: tipY }}
              pinRadius={radius}
              radius={gripR}
              icon={gripIcon}
              // Off while the pin turns: it would swing round with the handle.
              hidden={Boolean(counterHandlePreview)}
              inverseScale={inverseScale}
              handleScale={is}
            />
            </g>
          );
        }

        let selectionObj = (visualTransform?.lineEdit && visualTransform.id === selectedIndex)
          ? applyLineEditPreview(obj, visualTransform.lineEdit)
          : obj;
        if (
          selectionObj?.data?.type === 'counter'
          && visualTransform?.id === selectedIndex
          && Number.isFinite(Number(visualTransform.counterPointerAngle))
        ) {
          selectionObj = {
            ...selectionObj,
            data: {
              ...(selectionObj.data || {}),
              pointerAngle: Number(visualTransform.counterPointerAngle),
            },
          };
        }

        const textMarkupSelectionChrome = getTextMarkupSelectionChrome(selectionObj);
        // KAL-407: a library symbol is a stamp you placed, so it resizes and
        // rotates like a shape; only stamps imported from the PDF stay locked.
        // Nightly 'insert-image': a placed picture is yours too, so it moves like a shape.
        const isLockedStampProxy = isPdfStampProxy(selectionObj) && !isSymbolStamp(selectionObj) && !isInsertedImage(selectionObj);

        // Apply visualTransform to bbox so overlay follows annotation live during drag/resize/rotate
        // UX 2026-09-09: the object the selection chrome (cloud cusps / hull)
        // is resolved from - the live resize preview while a handle drags.
        let selectionChromeObj = selectionObj;
        let bbox = getAnnotationBBox(
          isLockedStampProxy && selectionObj?.data?.pdfStampAppearanceRotationBaked === true
            ? { ...selectionObj, angle: 0 }
            : selectionObj
        );
        let overlayTransform;
        if (visualTransform && typeof visualTransform.id === 'number' && visualTransform.id === selectedIndex) {
          if (visualTransform.previewObjects?.[selectedIndex]) {
            // The preview object already carries its final page-space quads.
            // Do not add a generic move transform on top of that geometry.
          } else if (visualTransform.resize) {
            // During resize: recompute bbox from a transformed copy of the object so
            // type-specific bbox math (e.g. textbox descender buffer) is applied fresh
            // instead of being scaled along with the stored bbox height.
            const resizeObjType = String(obj.type || '').toLowerCase();
            if (
              resizeObjType === 'path'
              && Array.isArray(visualTransform.resize.pageMatrix)
            ) {
              bbox = getAnnotationBBox(rebuildResizedPaperInk(
                applyPageAffineToInkObject(
                  obj,
                  visualTransform.resize.pageMatrix,
                ),
                obj,
              ));
            } else if (resizeObjType === 'line') {
              // UX 2026-04-19 / 20: live-resize bbox for lines.
              // Mirrors the shifted-final-points math used by the
              // visible shape render above so the dashed frame
              // traces the exact same new shape. Three steps:
              //   1. Scale endpoints + midpoint in LOCAL frame
              //      around the local anchor → naive new points.
              //   2. Compute Δ between the naive curve-inclusive
              //      bbox center and the original, and derive the
              //      (R - I)·Δ shift that pins the world anchor at
              //      any rotation angle.
              //   3. Shift all three points by that vector, then
              //      derive the curve-inclusive bbox that the
              //      SVGSelectionOverlay should render.
              const vr = visualTransform.resize;
              const cx = (obj.left ?? 0) + (obj.width ?? 0) / 2;
              const cy = (obj.top ?? 0) + (obj.height ?? 0) / 2;
              const absX1 = cx + (obj.x1 ?? 0);
              const absY1 = cy + (obj.y1 ?? 0);
              const absX2 = cx + (obj.x2 ?? 0);
              const absY2 = cy + (obj.y2 ?? 0);
              const sx = signedLineResizeScale(vr.scaleX);
              const sy = signedLineResizeScale(vr.scaleY);
              const naiveX1 = vr.anchorX + (absX1 - vr.anchorX) * sx;
              const naiveY1 = vr.anchorY + (absY1 - vr.anchorY) * sy;
              const naiveX2 = vr.anchorX + (absX2 - vr.anchorX) * sx;
              const naiveY2 = vr.anchorY + (absY2 - vr.anchorY) * sy;
              const storedMid = obj?.data?.midpoint;
              const naiveMid = storedMid
                ? {
                    x: vr.anchorX + (storedMid.x - vr.anchorX) * sx,
                    y: vr.anchorY + (storedMid.y - vr.anchorY) * sy,
                  }
                : null;
              const pivotOldL = computeLineBboxCenter(
                { x1: absX1, y1: absY1, x2: absX2, y2: absY2 },
                storedMid || null,
              );
              const pivotNaiveL = computeLineBboxCenter(
                { x1: naiveX1, y1: naiveY1, x2: naiveX2, y2: naiveY2 },
                naiveMid,
              );
              const angleRadL = ((obj.angle ?? 0) * Math.PI) / 180;
              const cosL = Math.cos(angleRadL);
              const sinL = Math.sin(angleRadL);
              const dXL = pivotNaiveL.x - pivotOldL.x;
              const dYL = pivotNaiveL.y - pivotOldL.y;
              const shiftXL = (cosL - 1) * dXL - sinL * dYL;
              const shiftYL = sinL * dXL + (cosL - 1) * dYL;
              const finalX1 = naiveX1 + shiftXL;
              const finalY1 = naiveY1 + shiftYL;
              const finalX2 = naiveX2 + shiftXL;
              const finalY2 = naiveY2 + shiftYL;
              const finalMid = naiveMid
                ? { x: naiveMid.x + shiftXL, y: naiveMid.y + shiftYL }
                : null;
              // Curve-inclusive bbox of the shifted shape.
              const xsLive = [finalX1, finalX2];
              const ysLive = [finalY1, finalY2];
              if (finalMid) {
                const Cxc = 2 * finalMid.x - 0.5 * finalX1 - 0.5 * finalX2;
                const Cyc = 2 * finalMid.y - 0.5 * finalY1 - 0.5 * finalY2;
                const denomX = finalX1 - 2 * Cxc + finalX2;
                const denomY = finalY1 - 2 * Cyc + finalY2;
                if (Math.abs(denomX) > 1e-9) {
                  const tx = (finalX1 - Cxc) / denomX;
                  if (tx > 0 && tx < 1) {
                    const o = 1 - tx;
                    xsLive.push(o * o * finalX1 + 2 * o * tx * Cxc + tx * tx * finalX2);
                  }
                }
                if (Math.abs(denomY) > 1e-9) {
                  const ty = (finalY1 - Cyc) / denomY;
                  if (ty > 0 && ty < 1) {
                    const o = 1 - ty;
                    ysLive.push(o * o * finalY1 + 2 * o * ty * Cyc + ty * ty * finalY2);
                  }
                }
              }
              const minXL = Math.min(...xsLive);
              const maxXL = Math.max(...xsLive);
              const minYL = Math.min(...ysLive);
              const maxYL = Math.max(...ysLive);
              bbox = {
                left: minXL,
                top: minYL,
                width: Math.max(1, maxXL - minXL),
                height: Math.max(1, maxYL - minYL),
                angle: obj.angle ?? 0,
              };
            } else if (isImportedPath(obj) || isAbsoluteCoordPath(obj)) {
              const sourceBbox = getAnnotationBBox(obj);
              bbox = {
                left: visualTransform.resize.left,
                top: visualTransform.resize.top,
                width: sourceBbox.width * Math.abs(visualTransform.resize.scaleX),
                height: sourceBbox.height * Math.abs(visualTransform.resize.scaleY),
                angle: sourceBbox.angle ?? 0,
              };
            } else {
              const transformedObj = {
                ...obj,
                scaleX: visualTransform.resize.scaleX,
                scaleY: visualTransform.resize.scaleY,
                left: visualTransform.resize.left,
                top: visualTransform.resize.top,
              };
              bbox = getAnnotationBBox(transformedObj);
              selectionChromeObj = transformedObj;
            }
          } else if (visualTransform.rotate) {
            // During rotate: update angle on bbox
            bbox = { ...bbox, angle: visualTransform.rotate.angle };
          } else {
            // During move: apply translate to the overlay group
            overlayTransform = `translate(${visualTransform.dx}, ${visualTransform.dy})`;
          }
        }

        // Line-type annotations: endpoint handles only on single-click (no bbox, no dashed outline).
        // UX 2026-04-19: when the line is in bbox edit mode (user double-clicked
        // it), fall through to the default SVGSelectionOverlay so the uniform
        // resize + rotate chrome appears instead of the endpoint handles.
        const isLineType = !pickLocked && String(selectionObj.type || '').toLowerCase() === 'line';
        const lineInBboxMode = isLineType && isBeingEditedNow && editingAnnotationEditType === 'bbox';
        // w58: Cmd / Ctrl held -> no end or bend grabbers (a line has no
        // rotate grabber here); the line moves from anywhere in its box.
        // A plain dashed frame keeps it visibly selected.
        if (isLineType && !lineInBboxMode && modifierMoveActive) {
          return (
            <g key={`selection-wrapper-${selectedIndex}`} transform={overlayTransform}>
              <SVGSelectionOverlay
                key={`selection-${selectedIndex}`}
                bbox={bbox}
                inverseScale={inverseScale}
                isGroupSelection={false}
                moveOnly={true}
              />
            </g>
          );
        }
        if (isLineType && !lineInBboxMode) {
          const ep = getLineEndpoints(selectionObj);
          const dx = overlayTransform ? (visualTransform?.dx || 0) : 0;
          const dy = overlayTransform ? (visualTransform?.dy || 0) : 0;
          const isArrow = selectionObj.tool === 'arrow';
          // Arrow: handle at arrowhead tip (ep2) and line start (ep1)
          // Line: handles at both endpoints
          // Screen-constant scale to match SVGSelectionOverlay handle sizing.
          // Zoom-out balloon fix: clamp inverseScale first so these visible
          // endpoint handles + shadows stop growing on extreme zoom-out (no-op at rest).
          const handleIs = clampInverseScale(inverseScale);
          const handleR = HANDLE_RADIUS * handleIs;
          const handleStyle = {
            filter: `drop-shadow(0 ${1 * handleIs}px ${3 * handleIs}px rgba(0,0,0,0.15))`,
            cursor: GRAB_HANDLE_CURSOR,
            pointerEvents: 'auto',
          };
          // UX 2026-09-16: an invisible pad behind each endpoint / bend grabber
          // so a line can be re-aimed without pixel-hunting the 11 px dot —
          // The grabber + 4 px on a mouse (w63), 44 pt on a
          // finger. It shrinks on a short line so the two ends and the bend
          // grabber never fight over the same press.
          const lineHandleSpan = Math.hypot(ep.x2 - ep.x1, ep.y2 - ep.y1);
          const lineHitPad = resolveHandleHitPadPageSize({
            inputKind,
            inverseScale: clampInverseScale(inverseScale),
            // Endpoint -> midpoint grabber is half the run, and that is the
            // closest neighbour either end has.
            neighbourSpacingPageUnits: lineHandleSpan > 0 ? lineHandleSpan / 2 : undefined,
            minPadPageUnits: handleR * 2,
          });
          // #1130: with Line / Arrow armed, a pen / finger press on the end of
          // the line just drawn starts the NEXT line there (snapped onto that
          // end) instead of re-aiming the old one - chaining lines is what a
          // press with the drawing tool on a line end means. The press falls
          // through to the layer's creation handler. Mouse and Select keep
          // the end grabber.
          const lineToolChainsFromEnd = (e, handleId) => (handleId === 'p1' || handleId === 'p2')
            && (activeTool === 'line' || activeTool === 'arrow')
            && (e.pointerType === 'pen' || e.pointerType === 'touch');
          const renderLineHitPad = (handleId, cx, cy) => (
            <rect
              data-handle-hit-pad={handleId}
              x={cx - lineHitPad / 2}
              y={cy - lineHitPad / 2}
              width={lineHitPad}
              height={lineHitPad}
              rx={lineHitPad / 4}
              fill="transparent"
              stroke="none"
              style={{ cursor: GRAB_HANDLE_CURSOR, pointerEvents: 'auto', touchAction: 'none' }}
              onPointerDown={(e) => { if (lineToolChainsFromEnd(e, handleId)) return; e.stopPropagation(); handleHandlePointerDown(e, handleId); }}
            />
          );
          // Phase 15 LINE-01 / ARROW-01 — midpoint curvature handle.
          // Position: the peak of the bend when curved, the chord centre when straight.
          // Offset by the same visual-drag transform (dx, dy) as the endpoints
          // so all three handles move together during a 'move' drag.
          const dataMidpoint = selectionObj.data?.midpoint;
          const midpointBase = resolveMidpointHandlePosition(
            { x: ep.x1, y: ep.y1 },
            { x: ep.x2, y: ep.y2 },
            dataMidpoint,
          );
          // UX: 3rd handle, visibly smaller than endpoints (r=5 vs r=7) to
          // signal "secondary control" per 15-UI-SPEC §A. Same white-fill /
          // blue-ring / drop-shadow as the endpoints so the visual language
          // is unified. All three show the point grabbers' pointing hand
          // (utils/handleCursors.js). Dispatches handleId='midpoint' to the existing hook
          // dispatcher — wired in useSVGInteraction.js Plan 15-03 Task 3.
          // The curve-bend handle is intentionally a touch smaller than the
          // primary handles (HANDLE_RADIUS_SECONDARY vs HANDLE_RADIUS) so it
          // still reads as a secondary control after the size unification.
          const midpointR = HANDLE_RADIUS_SECONDARY * handleIs;
          // UX 2026-04-20: rotate the endpoint + midpoint handles with the
          // line so single-click selection chrome tracks the rotated shape
          // instead of sitting at the pre-rotation endpoints. Pivot is
          // the curve-inclusive bbox center — same one renderLine, the
          // bbox-edit frame, and the hit-area wrapper all use.
          const lineSelAngle = selectionObj.angle ?? 0;
          const lineSelBC = computeLineBboxCenter(
            { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
            selectionObj.data?.midpoint || null,
          );
          const lineSelCx = lineSelBC.x + dx;
          const lineSelCy = lineSelBC.y + dy;
          const lineSelRotate = lineSelAngle !== 0
            ? `rotate(${lineSelAngle}, ${lineSelCx}, ${lineSelCy})`
            : undefined;
          // measure-plus: a dimension line has no bend grabber; a pill on the
          // dimension line drags its leader instead (Drawboard's offset grabber).
          const dimLayout = isDimensionMeasure(selectionObj) ? dimensionMarkLayout(selectionObj, ep) : null;
          const dimGeo = dimLayout?.geo || null;
          // The caption takes a plain drag (grab cursor) to move it anywhere.
          const captionGrab = dimGeo && dimLayout.lines.length > 0 ? {
            x: dimGeo.caption.x + dx,
            y: dimGeo.caption.y + dy,
            angle: dimGeo.caption.angle,
            w: dimLayout.captionWidth + 4,
            h: dimLayout.captionHeight + 2,
          } : null;
          // Drawboard's small circle above the caption turns it. Its centre
          // in page space (the mark may be turned) goes on the grabber, so
          // the drag measures its angle round the caption.
          const captionTurnGrab = captionGrab ? (() => {
            const r = (captionGrab.angle * Math.PI) / 180;
            const up = captionGrab.h / 2 + 14 * handleIs;
            const hx = captionGrab.x + Math.sin(r) * up;
            const hy = captionGrab.y - Math.cos(r) * up;
            const lr = (lineSelAngle * Math.PI) / 180;
            const turnPt = (px, py) => ({
              x: lineSelCx + (px - lineSelCx) * Math.cos(lr) - (py - lineSelCy) * Math.sin(lr),
              y: lineSelCy + (px - lineSelCx) * Math.sin(lr) + (py - lineSelCy) * Math.cos(lr),
            });
            return { x: hx, y: hy, stemX: captionGrab.x + Math.sin(r) * (captionGrab.h / 2), stemY: captionGrab.y - Math.cos(r) * (captionGrab.h / 2), centre: turnPt(captionGrab.x, captionGrab.y) };
          })() : null;
          // An inline caption sits mid-line, so the pill sits a quarter along.
          const pillAt = dimensionCaptionPlace(selectionObj) === 'above' ? 0.5 : 0.25;
          const leaderPill = dimGeo ? {
            x: dimGeo.a.x + (dimGeo.b.x - dimGeo.a.x) * pillAt + dx,
            y: dimGeo.a.y + (dimGeo.b.y - dimGeo.a.y) * pillAt + dy,
            angle: (Math.atan2(ep.y2 - ep.y1, ep.x2 - ep.x1) * 180) / Math.PI,
            w: 20 * handleIs,
            h: 8 * handleIs,
          } : null;
          return (
            <g key={`selection-wrapper-${selectedIndex}`} transform={lineSelRotate}>
              {/* Invisible hit pads, under the visible dots so a direct hit on
                  a dot still goes to that dot. */}
              {renderLineHitPad('p1', ep.x1 + dx, ep.y1 + dy)}
              {renderLineHitPad('p2', ep.x2 + dx, ep.y2 + dy)}
              {captionGrab && (
                <rect
                  data-handle="dim-caption"
                  x={captionGrab.x - captionGrab.w / 2}
                  y={captionGrab.y - captionGrab.h / 2}
                  width={captionGrab.w}
                  height={captionGrab.h}
                  transform={`rotate(${captionGrab.angle}, ${captionGrab.x}, ${captionGrab.y})`}
                  fill="transparent"
                  stroke="none"
                  style={{ cursor: 'grab', pointerEvents: 'auto', touchAction: 'none' }}
                  onPointerDown={(e) => { e.stopPropagation(); handleHandlePointerDown(e, 'dim-caption'); }}
                />
              )}
              {captionTurnGrab && (
                <g data-caption-turn-grabber="true" data-turn-cx={captionGrab.x} data-turn-cy={captionGrab.y}>
                  <line
                    x1={captionTurnGrab.stemX} y1={captionTurnGrab.stemY}
                    x2={captionTurnGrab.x} y2={captionTurnGrab.y}
                    stroke={HANDLE_RING}
                    style={{ ...screenLine(1, inverseScale), pointerEvents: 'none' }}
                  />
                  <circle
                    data-handle="dim-caption-turn"
                    data-centre-x={captionTurnGrab.centre.x}
                    data-centre-y={captionTurnGrab.centre.y}
                    cx={captionTurnGrab.x} cy={captionTurnGrab.y}
                    r={HANDLE_RADIUS_SECONDARY * handleIs}
                    fill={HANDLE_FILL}
                    stroke={HANDLE_RING}
                    strokeWidth={1.5 * handleIs}
                    style={{ cursor: 'grab', pointerEvents: 'auto', touchAction: 'none' }}
                    onPointerDown={(e) => { e.stopPropagation(); handleHandlePointerDown(e, 'dim-caption-turn'); }}
                  />
                </g>
              )}
              {!dimGeo && renderLineHitPad('midpoint', midpointBase.x + dx, midpointBase.y + dy)}
              {leaderPill && renderLineHitPad('leader', leaderPill.x, leaderPill.y)}
              {/* Start handle (line start / arrow tail) */}
              <circle
                data-line-grabber="p1"
                cx={ep.x1 + dx} cy={ep.y1 + dy}
                r={handleR}
                fill={HANDLE_FILL}
                stroke={HANDLE_RING}
                strokeWidth={1.5 * handleIs}
                style={handleStyle}
                onPointerDown={(e) => { if (lineToolChainsFromEnd(e, 'p1')) return; e.stopPropagation(); handleHandlePointerDown(e, 'p1'); }}
              />
              {/* End handle — same style as start handle, centered on arrowhead */}
              <circle
                data-line-grabber="p2"
                cx={ep.x2 + dx} cy={ep.y2 + dy}
                r={handleR}
                fill={HANDLE_FILL}
                stroke={HANDLE_RING}
                strokeWidth={1.5 * handleIs}
                style={handleStyle}
                onPointerDown={(e) => { if (lineToolChainsFromEnd(e, 'p2')) return; e.stopPropagation(); handleHandlePointerDown(e, 'p2'); }}
              />
              {/* Phase 15 midpoint curvature handle — Phase 15 LINE-01/ARROW-01.
                  Smaller r than endpoints (HANDLE_RADIUS_SECONDARY vs
                  HANDLE_RADIUS) marks it as a "secondary control" per
                  15-UI-SPEC §A. Sits on the curve at t=0.5 when
                  curved, geometric midpoint when straight. onPointerDown
                  dispatches 'midpoint' handleId to the existing
                  handleHandlePointerDown hook (see useSVGInteraction.js). */}
              {leaderPill && (
                <g transform={`rotate(${leaderPill.angle}, ${leaderPill.x}, ${leaderPill.y})`}>
                  <rect
                    data-handle="leader"
                    x={leaderPill.x - leaderPill.w / 2}
                    y={leaderPill.y - leaderPill.h / 2}
                    width={leaderPill.w}
                    height={leaderPill.h}
                    rx={leaderPill.h / 2}
                    fill={HANDLE_FILL}
                    stroke={HANDLE_RING}
                    strokeWidth={1.5 * handleIs}
                    style={handleStyle}
                    onPointerDown={(e) => { e.stopPropagation(); handleHandlePointerDown(e, 'leader'); }}
                  />
                </g>
              )}
              {!dimGeo && <circle
                data-handle="midpoint"
                cx={midpointBase.x + dx}
                cy={midpointBase.y + dy}
                r={midpointR}
                fill={HANDLE_FILL}
                stroke={HANDLE_RING}
                strokeWidth={1.5 * handleIs}
                style={handleStyle}
                onPointerDown={(e) => { e.stopPropagation(); handleHandlePointerDown(e, 'midpoint'); }}
              >
                {/* Browser-native tooltip per 15-UI-SPEC §Copywriting. */}
                <title>Drag to bend</title>
              </circle>}
            </g>
          );
        }

        // Border-flush types: handles sit directly on the shape's own stroke, no dashed bbox
        const objType = String(obj.type || '').toLowerCase();
        const isBorderFlush = objType === 'text' || objType === 'textbox' || objType === 'i-text' || objType === 'rect';

        // UX 2026-04-20: polygon / polyline single-click shows one grab dot
        // per vertex (the shape's proprietary handles), NOT the default
        // dashed-box overlay. Double-click (bbox edit mode) keeps the
        // uniform resize + rotate chrome per the handoff contract.
        const isPolyShape = !pickLocked && (objType === 'polygon' || objType === 'polyline')
          && Array.isArray(obj.points) && obj.points.length > 0;
        const polyInBboxMode = isPolyShape && isBeingEditedNow && editingAnnotationEditType === 'bbox';
        if (isPolyShape && !polyInBboxMode) {
          const pLeft = obj.left ?? 0;
          const pTop = obj.top ?? 0;
          const pAngle = obj.angle ?? 0;
          const pScaleX = obj.scaleX ?? 1;
          const pScaleY = obj.scaleY ?? 1;
          const pPathOffsetX = obj.pathOffset?.x || 0;
          const pPathOffsetY = obj.pathOffset?.y || 0;
          const pxs = obj.points.map((p) => Number(p?.x) || 0);
          const pys = obj.points.map((p) => Number(p?.y) || 0);
          // Linear, not a spread: a polygon's point list is unbounded (arrayExtrema).
          const pRawCx = (minOf(pxs) + maxOf(pxs)) / 2;
          const pRawCy = (minOf(pys) + maxOf(pys)) / 2;
          const pRotCenterX = pScaleX * (pRawCx - pPathOffsetX);
          const pRotCenterY = pScaleY * (pRawCy - pPathOffsetY);
          const radP = (pAngle * Math.PI) / 180;
          const cosP = Math.cos(radP);
          const sinP = Math.sin(radP);
          // Replicate renderPolygon transform chain per-point to get each
          // vertex's world position: translate → rotate → scale → pathOffset.
          const polyToWorld = (p) => {
            const lx = (Number(p?.x) || 0) - pPathOffsetX;
            const ly = (Number(p?.y) || 0) - pPathOffsetY;
            const sx = lx * pScaleX;
            const sy = ly * pScaleY;
            const dx = sx - pRotCenterX;
            const dy = sy - pRotCenterY;
            const rx = pRotCenterX + dx * cosP - dy * sinP;
            const ry = pRotCenterY + dx * sinP + dy * cosP;
            return { x: pLeft + rx, y: pTop + ry };
          };
          const worldPoints = obj.points.map(polyToWorld);
          // Screen-constant scale mirrors SVGSelectionOverlay + endpoint
          // handles so vertex dots are one size at every zoom.
          // Zoom-out balloon fix: clamp inverseScale first so these visible
          // vertex handles + shadows stop growing on extreme zoom-out (no-op at rest).
          const vHandleIs = clampInverseScale(inverseScale);
          const vHandleR = HANDLE_RADIUS * vHandleIs;
          // A curved polyline stores its drawn curve; only every step-th
          // point is a clicked corner with a handle (polySpline.js).
          const splineStep = polySplineStep(obj);
          const isCorner = (i) => !splineStep || i % splineStep === 0;
          const cornerWorldPoints = splineStep ? worldPoints.filter((_, i) => isCorner(i)) : worldPoints;
          // The side band follows the drawn curve, not the stored samples:
          // 8x finer along the same parameter, hits mapped back (polySpline.js).
          const edgeFine = splineStep ? 8 : 1;
          const edgeWorldPoints = splineStep
            ? fineSplinePoints(obj.points, splineStep, edgeFine).map(polyToWorld)
            : worldPoints;
          // UX 2026-09-16: an invisible hit disc sits behind each vertex dot so
          // the corner can be grabbed without landing on the 11 px dot — 32 px
          // wide on a mouse (Drawboard PDF measures 34 x 34 on its handles),
          // 44 pt on a finger (Apple HIG). Screen-constant via the clamped
          // inverse scale. It shrinks when two corners sit closer together than
          // a full pad, so the nearer corner always wins the press.
          const vNeighbourSpacing = cornerWorldPoints.length > 1
            ? cornerWorldPoints.reduce((best, wp, i) => {
              const prev = cornerWorldPoints[(i - 1 + cornerWorldPoints.length) % cornerWorldPoints.length];
              const gap = Math.hypot(wp.x - prev.x, wp.y - prev.y);
              return gap > 0 && gap < best ? gap : best;
            }, Infinity)
            : Infinity;
          const vTouchHitR = resolveHandleHitPadPageSize({
            inputKind,
            inverseScale: clampInverseScale(inverseScale),
            neighbourSpacingPageUnits: Number.isFinite(vNeighbourSpacing) ? vNeighbourSpacing : undefined,
            minPadPageUnits: vHandleR * 2,
          }) / 2;
          const vHandleStyle = {
            filter: `drop-shadow(0 ${1 * vHandleIs}px ${3 * vHandleIs}px rgba(0,0,0,0.15))`,
            cursor: GRAB_HANDLE_CURSOR,
            pointerEvents: 'auto',
          };
          const clearVertexLongPress = () => {
            clearTimeout(polyVertexLongPressRef.current?.timer);
            polyVertexLongPressRef.current = null;
          };
          const onVertexPointerDown = (i) => (e) => {
            e.stopPropagation();
            // Right button: leave it to onContextMenu (no drag).
            if (e.button === 2) return;
            if (e.altKey && e.pointerType === 'mouse') {
              e.preventDefault();
              removeFocusablePolyVertex(selectedIndex, i);
              return;
            }
            setFocusedPolyVertex({ annotationIndex: selectedIndex, vertexIndex: i });
            if (e.pointerType === 'touch' || e.pointerType === 'pen') {
              startPolyLongPress(e, { vertexIndex: i });
            }
            handleHandlePointerDown(e, `vertex-${i}`);
          };
          // Touch/pen hold still 500 ms on a corner (Delete point) or a side
          // (Add point here); moving more than 8 px or lifting cancels it.
          // Survives what a held Android stylus sends (adb `input stylus
          // swipe x y x y 900`): moves within 8 px, and a pointercancel while
          // the touch stream says the contact is still down (the browser took
          // the touch for a gesture). Lifting, or moving further, cancels.
          const startPolyLongPress = (e, target) => {
              const gate = polyPressGateRef.current;
              const token = gate.arm(e.clientX, e.clientY);
              // Same contact already armed (another path saw this press): no-op.
              if (!token) { window.__polyEdgeDebugLog?.({ type: 'timer-dedupe', reason: 'same press already armed' }); return; }
              clearVertexLongPress();
              const start = { x: e.clientX, y: e.clientY };
              let touchDown = Boolean(e.fromTouchStream);
              const dbg = (what, reason) => window.__polyEdgeDebugLog?.({ type: `timer-${what}`, reason });
              const far = (x, y) => Math.hypot(x - start.x, y - start.y) > 8;
              const onMove = (ev) => { if (far(ev.clientX, ev.clientY)) cleanup('moved'); };
              const onTouchMove = (ev) => { const t = ev.touches?.[0]; if (t && far(t.clientX, t.clientY)) cleanup('moved'); };
              const onTouchStart = () => { touchDown = true; };
              const onUp = () => { gate.end(); cleanup('lifted'); };
              const onCancel = () => { if (!touchDown) { gate.end(); cleanup('pointercancel'); } };
              const cleanup = (reason) => {
                if (polyVertexLongPressRef.current?.cleanup === cleanup) {
                  clearVertexLongPress();
                  if (reason) dbg('cancel', reason);
                }
                if (reason === 'moved') gate.end();
                window.removeEventListener('pointermove', onMove, true);
                window.removeEventListener('pointerup', onUp, true);
                window.removeEventListener('pointercancel', onCancel, true);
                window.removeEventListener('touchstart', onTouchStart, true);
                window.removeEventListener('touchmove', onTouchMove, true);
                window.removeEventListener('touchend', onUp, true);
                window.removeEventListener('touchcancel', onUp, true);
              };
              window.addEventListener('pointermove', onMove, true);
              window.addEventListener('pointerup', onUp, true);
              window.addEventListener('pointercancel', onCancel, true);
              window.addEventListener('touchstart', onTouchStart, true);
              window.addEventListener('touchmove', onTouchMove, true);
              window.addEventListener('touchend', onUp, true);
              window.addEventListener('touchcancel', onUp, true);
              polyVertexLongPressRef.current = {
                cleanup,
                timer: setTimeout(() => {
                  cleanup();
                  if (!gate.fire(token)) return;
                  // Still watch for the lift, so the pen leaving the glass on
                  // the menu it just opened is not taken as a menu choice.
                  const onLift = () => {
                    gate.end();
                    ['pointerup', 'touchend', 'touchcancel'].forEach((t) => window.removeEventListener(t, onLift, true));
                  };
                  ['pointerup', 'touchend', 'touchcancel'].forEach((t) => window.addEventListener(t, onLift, true));
                  dbg('fire', 'held 500 ms');
                  setPolyVertexMenu({ annotationIndex: selectedIndex, ...target, x: start.x, y: start.y, touch: true });
                }, 500),
              };
              dbg('start', target.edge ? `side ${target.edge.segmentIndex} t=${target.edge.t.toFixed(2)}` : `corner ${target.vertexIndex}`);
          };
          const onVertexContextMenu = (i) => (e) => {
            e.preventDefault();
            e.stopPropagation();
            setFocusedPolyVertex({ annotationIndex: selectedIndex, vertexIndex: i });
            setPolyVertexMenu({ annotationIndex: selectedIndex, vertexIndex: i, x: e.clientX, y: e.clientY, touch: isTouchMenuInput(contextMenuInputOf(e)) });
          };
          // A cloud's crowns bulge outside the corner-to-corner sides by an
          // amount that grows with zoom and stroke, while the side band is
          // screen-constant, so on pen / touch the band also covers the crowns
          // (a press on the drawn scallops otherwise missed it). Mouse keeps
          // the plain band.
          const polyCloudChrome = cloudSelectionChrome(obj);
          const polyEdgeReach = polyCloudChrome && isCoarsePointer
            ? cloudPolyEdgeReach(obj.points.map((p) => ({
              x: pLeft + pScaleX * ((Number(p?.x) || 0) - pPathOffsetX),
              y: pTop + pScaleY * ((Number(p?.y) || 0) - pPathOffsetY),
            })), polyCloudChrome.frame)
            : 0;
          const polyEdgeTolerance = (vTouchHitR || vHandleR * 2) + polyEdgeReach;
          // Double-click is mouse/pen; a finger long-presses the side instead.
          const edgeHit = (e, band = e.currentTarget) => {
            const ctm = band?.getScreenCTM?.();
            if (!ctm) return null;
            const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
            return fineHitToStored(insertVertexOnNearestEdge(edgeWorldPoints, pt, polyEdgeTolerance, { closed: String(obj.type).toLowerCase() === 'polygon' }), edgeFine, obj.points.length);
          };
          const onEdgeDoubleClick = (e) => {
            e.stopPropagation();
            e.preventDefault();
            if (polyEdgePointerTypeRef.current === 'touch') return;
            const hit = edgeHit(e);
            if (hit) insertPolyVertexOnEdge(selectedIndex, hit.segmentIndex, hit.t);
          };
          const onEdgeContextMenu = (e) => {
            const hit = edgeHit(e);
            if (!hit) return;
            e.preventDefault();
            e.stopPropagation();
            const touch = polyEdgePointerTypeRef.current === 'touch' || isTouchMenuInput(contextMenuInputOf(e));
            // A touch long-press already opened (or is about to open) the menu.
            if (touch && polyVertexLongPressRef.current) return;
            // A pen / touch long-press that already fired owns the menu.
            if ((touch || polyEdgePointerTypeRef.current === 'pen') && polyPressGateRef.current.pressLive()) return;
            setPolyVertexMenu({ annotationIndex: selectedIndex, edge: { segmentIndex: hit.segmentIndex, t: hit.t }, x: e.clientX, y: e.clientY, touch });
          };
          // The pen / touch long-press is armed by the window-level claim
          // (polyEdgeBandElRef), which sees the press before this handler.
          const onEdgePointerDown = (e) => {
            polyEdgePointerTypeRef.current = e.pointerType;
            handleAnnotationPointerDown(e, selectedIndex);
          };
          const POLY_EDGE_CLAIM_SKIP = '[data-resize-handle], [data-handle-hit-pad], [data-add-vertex], [data-rotation-handle], [data-poly-vertex-insert]';
          const polyEdgeCtx = {
            ownsTarget: (t) => Boolean(t?.closest?.(`[data-annotation-index="${selectedIndex}"], [data-poly-edge-hit]`)),
            arm: (x, y, target, pointerType, pointerId) => {
              const band = polyEdgeBandElRef.current;
              if (!band) return false;
              if (target?.closest?.(POLY_EDGE_CLAIM_SKIP)) return false;
              const hit = fineHitToStored(polyEdgeHitAtClient(x, y, band.getScreenCTM?.(), edgeWorldPoints, polyEdgeTolerance, { closed: String(obj.type).toLowerCase() === 'polygon' }), edgeFine, obj.points.length);
              if (!hit) return false;
              polyEdgePointerTypeRef.current = pointerType;
              startPolyLongPress({ clientX: x, clientY: y, pointerId, fromTouchStream: pointerId == null }, { edge: { segmentIndex: hit.segmentIndex, t: hit.t } });
              return true;
            },
          };
          // Android stylus (and touch-adjusted finger) presses on a side were
          // hit-tested onto the selected mark itself (or the bare layer) even
          // though elementFromPoint reported the side band, so the side's
          // long-press never armed and the press started a move instead. The
          // layer root's capture listener asks the band to claim any pen /
          // touch press within its tolerance, whatever element it landed on.
          const claimPolyEdgePress = (band) => (e) => {
            if (e.pointerType !== 'pen' && e.pointerType !== 'touch') return false;
            const t = e.target;
            if (t?.closest?.('[data-poly-edge-hit], [data-resize-handle], [data-handle-hit-pad], [data-add-vertex], [data-rotation-handle], [data-poly-vertex-insert]')) return false;
            const root = e.currentTarget;
            const onSelf = t === root || Boolean(t?.closest?.(`[data-annotation-index="${selectedIndex}"]`));
            if (!onSelf) return false;
            if (!edgeHit(e, band)) return false;
            e.stopPropagation();
            polyEdgePointerTypeRef.current = e.pointerType;
            handleAnnotationPointerDown(e, selectedIndex);
            return true;
          };
          const vertexFocused = (i) => focusedPolyVertex?.annotationIndex === selectedIndex && focusedPolyVertex.vertexIndex === i;
          // UX 2026-09-09 (Drawboard PDF, defect 4): a polygon / polyline
          // CLOUD shows its padded dashed frame on single click too, on top of
          // the vertex dots — without it the selected cloud gave no sign of
          // how far its crowns actually reach, and the frame only ever
          // appeared in double-click bbox mode. Vertex dots stay the only
          // GRABBERS here (resize grabbers belong to bbox mode); the frame is
          // pure feedback. Plain polygons/polylines pass null (polyCloudChrome,
          // above) and are unchanged. The frame lives in the unrotated page
          // frame, so it rotates about the same pivot the cloud itself does.
          return (
            <g key={`selection-wrapper-${selectedIndex}`} transform={overlayTransform}>
              {polyCloudChrome && (
                <rect
                  data-cloud-frame="true"
                  x={polyCloudChrome.frame.left}
                  y={polyCloudChrome.frame.top}
                  width={polyCloudChrome.frame.width}
                  height={polyCloudChrome.frame.height}
                  fill="none"
                  stroke="#4a90e2"
                  transform={polyCloudChrome.angle
                    ? `rotate(${polyCloudChrome.angle}, ${polyCloudChrome.rotationCenter.x}, ${polyCloudChrome.rotationCenter.y})`
                    : undefined}
                  style={{ ...screenLine(2, inverseScale, [4, 4]), pointerEvents: 'none' }}
                />
              )}
              {!modifierMoveActive && interactionState === 'idle' && worldPoints.length > 1 && (
                <polyline
                  data-poly-edge-hit="true"
                  ref={(el) => { if (el) { el.__claimPolyEdgePress = claimPolyEdgePress(el); el.__polyEdgeCtx = polyEdgeCtx; polyEdgeBandElRef.current = el; } else if (polyEdgeBandElRef.current && !polyEdgeBandElRef.current.isConnected) polyEdgeBandElRef.current = null; }}
                  points={[...edgeWorldPoints, ...(String(obj.type).toLowerCase() === 'polygon' ? [edgeWorldPoints[0]] : [])].map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={polyEdgeTolerance * 2}
                  style={{ pointerEvents: 'stroke', cursor: 'copy', touchAction: 'none' }}
                  onPointerDown={onEdgePointerDown}
                  onDoubleClick={onEdgeDoubleClick}
                  onContextMenu={onEdgeContextMenu}
                />
              )}
              {/* Midsegment handles insert one point, pick it (Delete takes it back
                  off, not the whole mark), then use the normal vertex drag.
                  Hidden while a corner is being dragged (they would trail the
                  old outline) and on sides too short to fit one beside the
                  corner dots. */}
              {!modifierMoveActive && interactionState === 'idle' && cornerWorldPoints.slice(0, String(obj.type).toLowerCase() === 'polygon' ? cornerWorldPoints.length : -1).map((wp, i) => {
                const next = cornerWorldPoints[(i + 1) % cornerWorldPoints.length];
                if (Math.hypot(next.x - wp.x, next.y - wp.y) < vHandleR * 6) return null;
                // On a curve the "+" sits on the curve, halfway between corners.
                const onCurve = splineStep ? splineSpanMidpoint(worldPoints, splineStep, i) : null;
                const x = onCurve ? onCurve.x : (wp.x + next.x) / 2;
                const y = onCurve ? onCurve.y : (wp.y + next.y) / 2;
                return <g key={`insert-vertex-${i}`} role="button" aria-label="Add vertex" data-add-vertex={i} onPointerDown={(e) => { e.stopPropagation(); setFocusedPolyVertex({ annotationIndex: selectedIndex, vertexIndex: (i + 1) * (splineStep || 1) }); handleHandlePointerDown(e, `insert-vertex-${i}`); }} style={{ cursor: 'crosshair', pointerEvents: 'auto' }}>
                  <circle cx={x} cy={y} r={vTouchHitR || vHandleR * 2} fill="transparent" />
                  <circle cx={x} cy={y} r={vHandleR * 0.75} fill={HANDLE_FILL} stroke={HANDLE_RING} strokeWidth={vHandleIs} />
                  <path d={`M ${x - vHandleR * 0.35} ${y} H ${x + vHandleR * 0.35} M ${x} ${y - vHandleR * 0.35} V ${y + vHandleR * 0.35}`} stroke={HANDLE_RING} strokeWidth={vHandleIs} pointerEvents="none" />
                </g>;
              })}
              {/* Curve handles: Shift on a picked curve shows each span's two
                  handles, dashed back to its corners (Takeoff). They stay
                  while one is dragged, even if Shift is let go. */}
              {splineStep > 0 && !modifierMoveActive && (dragState?.current?.active && dragState.current.curveHandle
                ? dragState.current.annotationIndex === selectedIndex
                : curveHandlesShiftHeld && interactionState === 'idle'
                  && document.body.getAttribute('data-readonly') !== 'true' && !isUserLocked(obj)) && (() => {
                const toWorld = (p) => {
                  const sx = (p.x - pPathOffsetX) * pScaleX - pRotCenterX;
                  const sy = (p.y - pPathOffsetY) * pScaleY - pRotCenterY;
                  return { x: pLeft + pRotCenterX + sx * cosP - sy * sinP, y: pTop + pRotCenterY + sx * sinP + sy * cosP };
                };
                const spans = splineSpans(obj.points.map((p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 })), splineStep);
                const ctrlR = vHandleR * 0.8;
                return (
                  <g data-curve-handles="true">
                    {spans.map((span, si) => [['c1', span.from], ['c2', span.to]].map(([which, anchor]) => {
                      const a = toWorld(anchor);
                      const c = toWorld(span[which]);
                      const id = `curve-handle-${si}-${which}`;
                      return (
                        <g key={id}>
                          <line x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="#4a90e2" style={screenLine(1, inverseScale, [4, 4])} opacity={0.8} pointerEvents="none" />
                          {vTouchHitR > 0 && (
                            <circle data-handle-hit-pad={id} cx={c.x} cy={c.y} r={vTouchHitR * 0.8} fill="transparent" stroke="none" style={{ pointerEvents: 'auto', cursor: GRAB_HANDLE_CURSOR }} onPointerDown={(e) => { if (e.button === 2) return; e.stopPropagation(); handleHandlePointerDown(e, id); }} />
                          )}
                          {/* A curve handle bends the line; it is not a resize
                              grabber, so it carries the hit-pad mark that every
                              press router already treats as "on a handle". */}
                          <circle
                            data-handle-hit-pad={id}
                            data-curve-handle={`${si}-${which}`}
                            cx={c.x}
                            cy={c.y}
                            r={ctrlR}
                            fill="#4a90e2"
                            stroke="#ffffff"
                            strokeWidth={1.5 * vHandleIs}
                            style={vHandleStyle}
                            onPointerDown={(e) => { if (e.button === 2) return; e.stopPropagation(); handleHandlePointerDown(e, id); }}
                          />
                        </g>
                      );
                    }))}
                  </g>
                );
              })()}
              {/* w58: Cmd / Ctrl held -> corner grabbers hide (move instead). */}
              {!modifierMoveActive && worldPoints.map((wp, i) => isCorner(i) && (
                <g key={`vertex-${i}`}>
                  {vTouchHitR > 0 && (
                    <circle
                      data-resize-handle={`vertex-${i}`}
                      data-handle-hit-pad={`vertex-${i}`}
                      cx={wp.x}
                      cy={wp.y}
                      r={vTouchHitR}
                      fill="transparent"
                      stroke="none"
                      data-poly-vertex-index={i}
                      style={{ pointerEvents: 'auto', cursor: GRAB_HANDLE_CURSOR }}
                      onPointerDown={onVertexPointerDown(i)}
                      onContextMenu={onVertexContextMenu(i)}
                    />
                  )}
                  <circle
                    data-resize-handle={`vertex-${i}`}
                    cx={wp.x}
                    cy={wp.y}
                    data-poly-vertex-index={i}
                    data-poly-vertex-focused={vertexFocused(i) ? 'true' : undefined}
                    r={vHandleR}
                    fill={vertexFocused(i) ? '#4a90e2' : '#ffffff'}
                    stroke="#4a90e2"
                    strokeWidth={1.5 * vHandleIs}
                    style={vHandleStyle}
                    onPointerDown={onVertexPointerDown(i)}
                    onContextMenu={onVertexContextMenu(i)}
                  >
                    <title>{canRemovePolyVertex(obj) ? 'Drag to move. Alt/Option-click or Delete to remove.' : 'Drag to move'}</title>
                  </circle>
                </g>
              ))}
            </g>
          );
        }

        // UX 2026-04-20: lines now pivot around the curve-inclusive
        // bbox center everywhere — renderLine, the hit area, single-
        // click handles, drag math, and resize math all resolve to the
        // same point. SVGSelectionOverlay's default rotate transform
        // uses bbox.left + bbox.width/2 which IS that same center
        // (because getLineBBox emits the curve-inclusive tight bbox
        // whose geometric middle equals computeLineBboxCenter). No
        // rotationCenter override needed — keep it null so the default
        // wins for both lines and every other shape type.
        let overlayRotationCenter = null;

        // UX 2026-04-20: counter in bbox edit mode uses a CANONICAL (nub-
        // up) bbox that spans the bubble + nub extension, rotated as a
        // whole by (pointerAngle + 90) around the bubble center. This
        // places the rotation handle / pill directly in front of the
        // nub tip at any angle (at 0° / nub up → above the bbox) and
        // keeps the bbox hugging the whole pin as it swings. The counter
        // bubble + number stay upright because the renderer never reads
        // obj.angle for counters.
        if (counterInBboxMode) {
          const counterBboxObj = (visualTransform?.resize && visualTransform.id === selectedIndex)
            ? {
                ...selectionObj,
                scaleX: visualTransform.resize.scaleX,
                scaleY: visualTransform.resize.scaleY,
                left: visualTransform.resize.left,
                top: visualTransform.resize.top,
              }
            : selectionObj;
          const rawRadius = counterBboxObj.radius || 14;
          const r = rawRadius * Math.abs(counterBboxObj.scaleX || 1);
          const bodyX = (counterBboxObj.left || 0) + r;
          const bodyY = (counterBboxObj.top || 0) + r;
          const tipExt = r * 0.5;
          const pointerAngleDeg = counterBboxObj.data?.pointerAngle != null
            ? counterBboxObj.data.pointerAngle
            : 225;
          const overlayAngleDeg = ((pointerAngleDeg + 90) % 360 + 360) % 360;
          bbox = {
            left: bodyX - r,
            top: bodyY - r - tipExt,
            width: 2 * r,
            height: 2 * r + tipExt,
            angle: overlayAngleDeg,
          };
          overlayRotationCenter = { x: bodyX, y: bodyY };
        }

        // UX 2026-04-20 diag: log the bbox that the default
        // SVGSelectionOverlay is about to render for a line/arrow, along
        // with the overlay's own rotation-pivot choice (bbox center) and
        // the endpoint midpoint for comparison. Scoped to line-family
        // objects so the log stream stays focused. Throttled per object
        // via the same 150ms per-id clock used by getLineBBox /
        // renderLine. Drop this side-by-side next to [LineBboxDiag]
        // getLineBBox entries to see exactly what the overlay pivot was
        // when the user clicked/rotated/released.
        if (window.__LINE_BBOX_DIAG) try {
          const objTypeLower = String(obj.type || '').toLowerCase();
          if (objTypeLower === 'line' || objTypeLower === 'group') {
            const nowMs = (typeof performance !== 'undefined' && performance.now)
              ? performance.now()
              : Date.now();
            if (!window.__lineOverlayLastLog) window.__lineOverlayLastLog = new Map();
            const key = obj?.id ?? `idx:${selectedIndex}`;
            const last = window.__lineOverlayLastLog.get(key) || 0;
            if (nowMs - last >= 150) {
              window.__lineOverlayLastLog.set(key, nowMs);
              const bboxCx = bbox.left + bbox.width / 2;
              const bboxCy = bbox.top + bbox.height / 2;
              const effCx = overlayRotationCenter?.x ?? bboxCx;
              const effCy = overlayRotationCenter?.y ?? bboxCy;
              const payload = {
                ts: new Date().toISOString(),
                selectedIndex,
                objId: obj?.id ?? null,
                objType: obj?.type ?? null,
                tool: obj?.tool ?? null,
                isBeingEditedNow,
                editType: editingAnnotationEditType ?? null,
                lineInBboxMode,
                hasVisualTransform: !!(visualTransform && visualTransform.id === selectedIndex),
                visualTransformKind: visualTransform?.resize
                  ? 'resize'
                  : visualTransform?.rotate
                    ? 'rotate'
                    : (visualTransform?.dx || visualTransform?.dy) ? 'move' : null,
                bboxPassedToOverlay: bbox,
                bboxGeometricCenter: { x: bboxCx, y: bboxCy },
                explicitRotationCenter: overlayRotationCenter,
                effectiveRotationPivot: { x: effCx, y: effCy },
                pivotDeltaFromBboxCenter: {
                  dx: effCx - bboxCx,
                  dy: effCy - bboxCy,
                },
                isBorderFlush,
                padding: isBorderFlush ? 0 : 2,
              };
              svgAnnotationDebug('[LineBboxDiag] overlayMount ' + JSON.stringify(payload));
            }
          }
        } catch (_) { /* swallow diag errors */ }

        // UX 2026-09-09: a cloud's dashed frame is the outer hull of the humps
        // padded by one stroke width, and its eight grabbers sit on that
        // frame's corners and edge midpoints - Drawboard PDF puts its handles
        // outside the cloud, never on the inner box the cloud was drawn from
        // and never stacked on a crown. Resolved from the live resize preview
        // so the frame tracks the crowns re-fitting during a drag. Non-cloud
        // shapes pass null through.
        // Owner Test 45: a clouded text box gets the same chrome (its border
        // is the rectangle cloud - utils/markBorderOutline.js).
        const cloudChrome = !isLockedStampProxy && !counterInBboxMode
          ? markBorderCloudChrome(selectionChromeObj)
          : null;
        if (cloudChrome) overlayRotationCenter = cloudChrome.rotationCenter;

        return (
          <g key={`selection-wrapper-${selectedIndex}`} transform={overlayTransform} data-selection-context-index={selectedIndex}>
            <rect data-selection-context-hitbox="true" x={bbox.left} y={bbox.top} width={bbox.width} height={bbox.height} fill="none" pointerEvents="none" />
            <SVGSelectionOverlay
              key={`selection-${selectedIndex}`}
              bbox={bbox}
              handleAnchors={cloudChrome ? cloudChrome.anchors : null}
              frameRect={cloudChrome ? cloudChrome.frame : null}
              // UX 2026-09-10 (round 4, defect 2): a cloud in bbox mode always
              // shows all eight grabbers. On a frame too short for the edge
              // pills (a 2-point polyline cloud is 157 x 20 page units) the
              // four edge grabbers become corner-sized dots instead of being
              // culled — without them the cloud's short axis could not be
              // resized at all.
              alwaysShowResizeHandles={!!cloudChrome}
              inverseScale={inverseScale}
              onHandleDrag={isLockedStampProxy
                ? undefined
                : (e, handleId) => handleHandlePointerDown(e, handleId)}
              // UX 2026-04-19: only mask the overlay handles when the edit
              // surface is a Fabric canvas (which would render its own
              // handles). In bbox edit mode the SVG layer IS the edit
              // surface — it must show the corner + edge + rotate handles
              // itself, so drop the mask in that case.
              isGroupSelection={isBeingEditedNow && editingAnnotationEditType !== 'bbox'}
              hideBoundingBox={textMarkupSelectionChrome.hideBoundingBox
                || isLockedStampProxy
                || (isBorderFlush && !cloudChrome)}
              padding={isLockedStampProxy || isBorderFlush || cloudChrome ? 0 : 2}
              rotationCenter={overlayRotationCenter}
              // Legacy marks have no safe character-offset model for range
              // handles, so their standard box supplies visible selection feedback.
              // w58: Cmd / Ctrl held hides the resize grabbers (rotate stays).
              hideResizeHandles={textMarkupSelectionChrome.hideResizeHandles || modifierMoveActive}
              horizontalResizeOnly={selectionObj?.data?.type === 'text-markup'}
              horizontalHandlePositions={selectionObj?.data?.type === 'text-markup'
                ? getTextMarkupRangeHandlePositions(selectionObj)
                : null}
              locked={isUserLocked(selectionObj)}
            />
          </g>
        );
      })}
      {/* Multi-select: individual dashed boxes (no handles) + group union box with handles */}
      {familySelectionSize > 1 && (
        <>
          {/* UX: Phase 19 follow-up — individual dashed boxes per member
              were removed. Each selected annotation now picks up the
              cursor-hover blue glow via the shared annotationIsHovered
              branch in the annotation render path above. The outer group
              union box below is the only selection chrome rendered for
              a multi-selection. */}
          {/* Group union bounding box with handles */}
          {(() => {
            // UX: 2026-04-20 v2 — during a group-rotate drag the outer
            // dashed bbox should rotate as a rigid frame WITH the shapes.
            // Without this, the per-render world-AABB recomputation makes
            // the bbox grow / shrink to wrap the rotated shapes' axis-
            // aligned silhouettes, which looks wrong (resize during
            // rotate). When visualTransform.groupRotate is present, use
            // the snapshot bbox captured at drag start and apply a rotate
            // transform around the original pivot — same trick as
            // single-shape rotate via SVGSelectionOverlay's transform.
            const groupRotateLive = visualTransform?.id === 'group'
              ? visualTransform?.groupRotate
              : null;
            // UX: 2026-04-21 v7 — while a group-resize is in flight on a
            // rotated group, the hook broadcasts the new (tilted) frame
            // dims + center so we can redraw the dashed box to match the
            // live pointer drag. This keeps the tilt AND hugs the shapes.
            const groupResizeLive = visualTransform?.id === 'group'
              ? visualTransform?.groupResize
              : null;

            // UX 2026-04-20: use the rotation-aware world AABB so a rotated
            // line / arrow / shape in the selection contributes its true
            // on-screen silhouette to the outer dashed frame. Passing the
            // LOCAL bbox here caused the group frame to clip the visible
            // arc of a rotated curved line or arrow when combined with a
            // non-rotated shape.
            const bboxes = Array.from(selectedIds)
              .map(idx => visualTransform?.previewObjects?.[idx] || annotations?.objects?.[idx])
              .filter(Boolean)
              .map(obj => getAnnotationWorldAABB(obj));
            // UX: Phase 19 follow-up — callouts participate in the group
            // union bbox too. Without this, a selection mixing annotations
            // and callouts drew an outer box that only covered the
            // annotations, leaving callouts stranded outside the group.
            if (effectiveSelectedCalloutIds && callouts && callouts.length > 0) {
              const pageW = width;
              const pageH = height;
              for (const callout of callouts) {
                if (!callout || !effectiveSelectedCalloutIds.has?.(callout.id)) continue;
                const previewPatch = visualTransform?.calloutPreviews?.[callout.id] || null;
                const displayCallout = previewPatch ? { ...callout, ...previewPatch } : callout;
                // UX: Phase 19 follow-up bugfix — the app-wide callouts
                // array mixes callouts from every PDF page. Without
                // this page filter, a selection that included callouts
                // on OTHER pages would balloon this page's outer
                // dashed box to cover those off-page callouts. Match
                // the same filter the callout render loop uses.
                if (displayCallout.pageNumber !== pageNumber) continue;
                // Defensive: skip callouts with missing anchors so a
                // malformed record can't drag the bbox toward (0,0).
                const at = displayCallout.arrowTip;
                const kn = displayCallout.knee;
                const tp = displayCallout.textBoxPosition;
                if (!at || !kn || !tp) continue;
                const tbW = Number.isFinite(displayCallout.textBoxWidth) ? displayCallout.textBoxWidth : 0;
                const tbH = Number.isFinite(displayCallout.textBoxHeight) ? displayCallout.textBoxHeight : 0;
                const xs = [at.x, kn.x, tp.x, tp.x + tbW].map((n) => n * pageW);
                const ys = [at.y, kn.y, tp.y, tp.y + tbH].map((n) => n * pageH);
                bboxes.push({
                  left: Math.min(...xs),
                  top: Math.min(...ys),
                  width: Math.max(...xs) - Math.min(...xs),
                  height: Math.max(...ys) - Math.min(...ys),
                });
              }
            }
            // w53: selected Survey Markers widen the frame like any member
            // (a drag or nudge preview moves the whole frame by translate).
            for (const entry of surveyMarkerElements) {
              const markerId = entry?.surveyMarker?.annotationId;
              if (!markerId || !selectedSurveyMarkerIds.has(markerId)) continue;
              const resizePreview = visualTransform?.markerPreviews?.[String(markerId)] || null;
              const bounds = boxWorldBounds(resizePreview
                ? {
                    left: resizePreview.x,
                    top: resizePreview.y,
                    width: resizePreview.width,
                    height: resizePreview.height,
                    angle: resizePreview.angle || 0,
                  }
                : {
                    left: entry.bbox.left,
                    top: entry.bbox.top,
                    width: entry.bbox.width,
                    height: entry.bbox.height,
                    angle: entry.bbox.angle || 0,
                  });
              if (bounds) bboxes.push({ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height });
            }
            if (bboxes.length === 0) return null;
            // UX: 2026-04-21 — three sources of bbox geometry, in priority:
            //   1. Live group-rotate drag → snapshot bbox + live angle.
            //   2. Persisted group rotation (from a prior group-rotate
            //      commit on this same selection) → persisted snapshot
            //      bbox + persisted angle + accumulated dx/dy. Keeps the
            //      frame tilted past pointerup, matching single-shape
            //      rotate behavior.
            //   3. Default → live union of member world AABBs.
            const persistedSig = persistedGroupTransform
              ? persistedGroupTransform.selectionSig
              : null;
            const liveSig = (() => {
              const a = Array.from(selectedIds || []).slice().sort((x, y) => x - y).join(',');
              const cArr = (effectiveSelectedCalloutIds instanceof Set)
                ? Array.from(effectiveSelectedCalloutIds).slice().sort()
                : [];
              return `${a}|${cArr.join(',')}`;
            })();
            const persistedActive = persistedGroupTransform
              && persistedSig === liveSig;

            // UX: 2026-04-21 v5 — the frame center must sit on the actual
            // rotation pivot, NOT the live AABB centroid. Rigid rotation
            // around a fixed pivot moves each shape's CENTER but keeps the
            // frame's center at the pivot (a point rotated around itself
            // stays put). Earlier v4 used the live AABB centroid, which
            // drifts off the pivot whenever shapes are asymmetric around
            // it: a rotated shape's axis-aligned box grows, so the union
            // midpoint slides relative to the true pivot and the frame
            // visibly detaches from the shapes. The snapshot bbox's center
            // IS the pivot (that's where we captured it at drag start), so
            // use that as the frame center. Accumulated post-rotate moves
            // are tracked in the persisted dx/dy (pivot shifts with the
            // group), and any in-progress move is handled by a translate
            // on the wrapping group.
            const liveUnion = (bboxes.length > 0) ? getGroupBBox(bboxes) : null;

            // Choose the bbox dimensions. Priority: live resize (scaled
            // snapshot dims), persisted snapshot (tilted frame post-rotate),
            // live rotate snapshot, fall back to live union.
            let bboxW;
            let bboxH;
            if (groupResizeLive) {
              bboxW = groupResizeLive.width;
              bboxH = groupResizeLive.height;
            } else if (persistedActive) {
              bboxW = persistedGroupTransform.snapshotBbox.width;
              bboxH = persistedGroupTransform.snapshotBbox.height;
            } else if (groupRotateLive) {
              bboxW = groupRotateLive.snapshotBbox.width;
              bboxH = groupRotateLive.snapshotBbox.height;
            } else {
              bboxW = liveUnion?.width || 0;
              bboxH = liveUnion?.height || 0;
            }

            // Frame center: live resize's computed new center when active,
            // else snapshot pivot + accumulated moves for persisted/active
            // rotation, else live union centroid.
            let centerX;
            let centerY;
            if (groupResizeLive) {
              centerX = groupResizeLive.centerX;
              centerY = groupResizeLive.centerY;
            } else if (persistedActive) {
              const src = persistedGroupTransform.snapshotBbox;
              centerX = src.left + src.width / 2 + (persistedGroupTransform.dx || 0);
              centerY = src.top + src.height / 2 + (persistedGroupTransform.dy || 0);
            } else if (groupRotateLive) {
              const src = groupRotateLive.snapshotBbox;
              centerX = src.left + src.width / 2;
              centerY = src.top + src.height / 2;
            } else if (liveUnion) {
              centerX = liveUnion.left + liveUnion.width / 2;
              centerY = liveUnion.top + liveUnion.height / 2;
            } else {
              centerX = 0;
              centerY = 0;
            }

            const groupBBox = {
              left: centerX - bboxW / 2,
              top: centerY - bboxH / 2,
              width: bboxW,
              height: bboxH,
            };

            // Rotation transform: spin the frame around its own center
            // (which IS the rotation pivot). That keeps the dashed box
            // perfectly aligned with the rigid shape rotation.
            const persAngle = persistedActive ? (persistedGroupTransform.angle || 0) : 0;
            const liveAngle = groupRotateLive
              ? (groupRotateLive.angle || 0)
              : (groupResizeLive ? 0 : 0);
            // During a live resize on a rotated group, the frame must keep
            // the persisted tilt. persAngle already carries that; the
            // liveAngle stays 0 because there's no in-flight rotation.
            const liveDx = (visualTransform?.id === 'group' && !groupRotateLive)
              ? (visualTransform.dx || 0)
              : 0;
            const liveDy = (visualTransform?.id === 'group' && !groupRotateLive)
              ? (visualTransform.dy || 0)
              : 0;
            const totalAngle = persAngle + liveAngle;

            let groupDragTransform;
            if (totalAngle && (liveDx || liveDy)) {
              groupDragTransform = `translate(${liveDx} ${liveDy}) rotate(${totalAngle}, ${centerX}, ${centerY})`;
            } else if (totalAngle) {
              groupDragTransform = `rotate(${totalAngle}, ${centerX}, ${centerY})`;
            } else if (liveDx || liveDy) {
              groupDragTransform = `translate(${liveDx} ${liveDy})`;
            } else {
              groupDragTransform = undefined;
            }
            // UX: Phase 19 follow-up — right-click inside the outer
            // dashed box should open a group context menu (cut/copy/
            // paste/delete/z-order all at once). The hit-test resolver
            // walks data attributes looking for annotations first, then
            // falls back to this marker so empty space inside the group
            // box dispatches a 'group' kind instead of 'page'.
            // Indices are serialized as CSV so the dispatcher can read
            // them without cross-boundary state sharing.
            const groupIndicesCsv = Array.from(selectedIds).join(',');
            // w53: the Survey Markers in the selection, for the group menu.
            const groupMarkerIdsCsv = Array.from(selectedSurveyMarkerIds).join(',');
            // Owner ruling 2026-09-28: is any selected member user-locked?
            const groupCalloutIdSet = new Set(
              selectedCalloutIds instanceof Set
                ? Array.from(selectedCalloutIds).map(String)
                : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds.map(String) : []),
            );
            const groupHasLockedMember = Array.from(selectedIds)
              .some((idx) => isUserLocked(annotations?.objects?.[idx]))
              || (Array.isArray(callouts) && callouts
                .some((c) => c && groupCalloutIdSet.has(String(c.id)) && isUserLocked(c)))
              || (surveyMarkerMembersRef.current || [])
                .some((member) => member?.locked && selectedSurveyMarkerIds.has(String(member.id)));
            // 2026-10-22 (owner ask: resize several marks at once, Drawboard /
            // tldraw method in utils/groupResize.js): the frame shows its
            // eight resize grabbers when every member can take a resize;
            // callouts and Survey Markers resize along. A locked member
            // keeps the frame move-only with its lock badge. An old-style arrow (a group of line + head)
            // draws from its children, which a group resize doesn't
            // rewrite, so it keeps the frame move-only too.
            const groupCanResize = !groupHasLockedMember
              && Array.from(selectedIds).every((idx) => canGroupResizeMember(annotations?.objects?.[idx]))
              && (groupCalloutIdSet.size > 0
                || selectedSurveyMarkerIds.size > 0
                || Array.from(selectedIds).some((idx) => canMoveAnnotation(annotations?.objects?.[idx])));
            const groupFrame = (
              <g
                key="group-selection-wrapper"
                transform={groupDragTransform}
                data-group-selection-bbox="true"
                data-group-selection-indices={groupIndicesCsv}
                data-group-selection-marker-ids={groupMarkerIdsCsv || undefined}
                // w56: the selected callouts, so a right-click ON one of them
                // opens this selection's menu (contextMenuDiagnostics).
                data-group-selection-callout-ids={Array.from(groupCalloutIdSet).join(',') || undefined}
              >
                <SVGSelectionOverlay
                  key="group-selection"
                  bbox={groupBBox}
                  inverseScale={inverseScale}
                  onHandleDrag={(e, handleId) => handleHandlePointerDown(e, handleId)}
                  isGroupSelection={false}
                  strokeOpacity={0.6}
                  // Drag-to-move starts from a member's pointerdown, not
                  // from the frame, so a move-only frame still moves.
                  moveOnly={!groupCanResize}
                  // Drawboard: the group turns with its rotate grabber. A
                  // callout has no turn of its own, so it keeps it hidden.
                  hideRotationHandle={!groupCanResize || groupCalloutIdSet.size > 0}
                  // Owner ruling 2026-09-28: a lock on the group frame when
                  // any selected member is locked (it stays put in a move).
                  locked={groupHasLockedMember}
                  // The frame turns in this wrapper, not in its bbox.
                  cursorRotationOffset={totalAngle}
                />
                {/* Invisible hit-test rect so the resolver's
                    getBoundingClientRect fallback has a concrete
                    element at the union bbox. pointer-events: none so
                    it never steals events from annotations underneath. */}
                <rect
                  x={groupBBox.left}
                  y={groupBBox.top}
                  width={groupBBox.width}
                  height={groupBBox.height}
                  fill="none"
                  stroke="none"
                  pointerEvents="none"
                  data-group-selection-hitbox="true"
                />
              </g>
            );
            // A lifted group move carries its frame along in the lift layer.
            if (liftedMarks.length && visualTransform?.id === 'group' && !totalAngle) {
              liftedGroupFrame = cloneElement(groupFrame, { transform: undefined });
              return null;
            }
            return groupFrame;
          })()}
        </>
      )}
      {/* 'box-drag-move': a finger's Move grip for a pick with no rotate
          handle. With one, the grip is drawn beside it (HandlePair.jsx). */}
      {boxDragMoveActive && boxDragKind === 'grip' && modifierMoveZone && (() => {
        // Anchor to the actual selection. The mouse zone includes a minimum
        // size and padding that would grow with the page during a pinch.
        const bounds = resolveModifierMoveZone(modifierMoveZone.markBoxes, { padScreenPx: 0, minScreenPx: 0 });
        const handleScale = clampInverseScale(inverseScale);
        const phoneLook = isPhoneLayout();
        const gripOptions = {
          inverseScale,
          handleScale,
          ...(phoneLook ? { sizePx: BOX_MOVE_GRIP_PHONE_PX, iconPx: BOX_MOVE_GRIP_PHONE_ICON_PX } : null),
        };
        const below = boxMoveGripPlacement(bounds, gripOptions);
        if (!below) return null;
        return (
          <LoneMoveGrip
            above={boxMoveGripPlacement(bounds, { ...gripOptions, above: true })}
            below={below}
            inverseScale={inverseScale}
            handleScale={handleScale}
          />
        );
      })()}
      {/* w58: Cmd / Ctrl move zone — on top of everything on the page; a
          press on a rotate grabber outside the marks is handed to it. */}
      {modifierMoveZone && modifierMoveActive && (
        <rect
          data-modifier-move-zone="true"
          x={modifierMoveZone.left}
          y={modifierMoveZone.top}
          width={modifierMoveZone.width}
          height={modifierMoveZone.height}
          transform={modifierMoveZone.angle
            ? `rotate(${modifierMoveZone.angle}, ${modifierMoveZone.cx}, ${modifierMoveZone.cy})`
            : undefined}
          fill="transparent"
          stroke="none"
          style={{ cursor: 'move', pointerEvents: 'all', touchAction: 'none' }}
          onPointerDown={handleModifierMoveZonePointerDown}
          onPointerMove={handleModifierMoveZonePointerMove}
        />
      )}
    </svg>
    <PageTintBox host={pageTintHost} pageNumber={pageNumber} width={width} height={height} boxRef={setPageTintBox} />
    {liftedMarks.length > 0 && (
      // The outer box clips at the page edge, like the page layer does. Snap
      // guides sit in a second, unmoved layer: redrawn every frame, they
      // would otherwise re-raster the dense page layer under them.
      // inert: no press or release ever lands on a lifted copy (its marks
      // set their own pointer-events, which pointerEvents: none can't undo).
      <div
        inert
        data-selection-gesture={isSelectionGestureActive(interactionState, surveyMarkerPreviewBounds?.dragMode) ? 'true' : undefined}
        style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          style={{ position: 'absolute', top: 0, left: 0, overflow: 'visible', pointerEvents: 'none', willChange: 'transform' }}
        >
          <SnapGuidesLayer guides={snapGuides} inverseScale={inverseScale} />
        </svg>
        <svg
          data-svg-annotation-lift={pageNumber}
          aria-hidden="true"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            overflow: 'visible',
            pointerEvents: 'none',
            willChange: 'transform',
            transform: liftTranslate(visualTransform, width, height),
          }}
        >
          {liftedMarks}
          {liftedGroupFrame}
        </svg>
      </div>
    )}
    {/* EDIT-12 (Phase 12 Plan 02): RotationInputField portals into the
        overlay div that hosts SVGAnnotationLayer. Sits as a sibling to the
        <svg> in the React tree so it can co-receive parent state updates,
        but renders into svgRef.current.parentElement (resolved at runtime
        because the ref isn't attached on the very first render — the
        component early-returns null when hostEl is null, so safe). */}
    <RotationInputField
      svgRef={svgRef}
      hostEl={svgRef.current?.parentElement || null}
      angle={rotationInputAngle}
      annotationIndex={rotationInputAnnotationIndex}
      isRotating={isRotating || isSurveyMarkerRotating}
      isVisible={showRotationInput && rotationInputAnnotationIndex !== null}
      shapeCenterViewBox={rotationInputCenterViewBox}
      onCommit={handleRotationInputCommit}
      onCancel={handleRotationInputCancel}
      onHoverChange={handleRotationInputHoverChange}
      onDismiss={dismissRotationInput}
    />
    {polyVertexMenu && typeof document !== 'undefined' && createPortal((() => {
      const menuObj = annotations?.objects?.[polyVertexMenu.annotationIndex];
      const canDelete = canRemovePolyVertex(menuObj);
      const menuLayout = polyVertexMenuLayout({ ...polyVertexMenu, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight });
      const edge = polyVertexMenu.edge;
      return (
        <div
          data-poly-vertex-menu="true"
          role="menu"
          className="hub-menu"
          onContextMenu={(e) => e.preventDefault()}
          style={{ left: menuLayout.left, top: menuLayout.top, zIndex: 10000, minWidth: menuLayout.width }}
        >
          {edge ? (
          <button
            type="button"
            role="menuitem"
            className="hub-menu__item"
            data-poly-vertex-insert="true"
            onClick={() => {
              const gate = polyPressGateRef.current;
              // The arming pen lifting onto the menu is not a choice, and a
              // menu inserts once however many clicks reach it.
              if (gate.pressLive() || !gate.consume(polyVertexMenu)) return;
              // Only into the mark that is still the selected poly.
              if (polyVertexMenu.annotationIndex !== selectedPolyIndex) { setPolyVertexMenu(null); return; }
              insertPolyVertexOnEdge(polyVertexMenu.annotationIndex, edge.segmentIndex, edge.t);
              setPolyVertexMenu(null);
            }}
            style={{ minHeight: menuLayout.rowHeight }}
          >
            Add point here
          </button>
          ) : (
          <button
            type="button"
            role="menuitem"
            className="hub-menu__item"
            data-poly-vertex-delete="true"
            disabled={!canDelete}
            {...layerTip(canDelete ? undefined : `A ${String(menuObj?.type || '').toLowerCase() === 'polygon' ? 'polygon needs at least 3' : 'polyline needs at least 2'} points`, 'right')}
            onClick={() => {
              const gate = polyPressGateRef.current;
              if (gate.pressLive() || !gate.consume(polyVertexMenu)) return;
              removeFocusablePolyVertex(polyVertexMenu.annotationIndex, polyVertexMenu.vertexIndex);
              setPolyVertexMenu(null);
            }}
            style={{ minHeight: menuLayout.rowHeight }}
          >
            Delete point
          </button>
          )}
        </div>
      );
    })(), document.body)}
    </MoveGripProvider>
  );
}, (prev, next) => {
  // zoomGeneration reaches the body through zoomGenerationSignal (below); a
  // change of it alone does not re-render the marks.
  for (const key in next) {
    if (key !== 'zoomGeneration' && !Object.is(prev[key], next[key])) return false;
  }
  for (const key in prev) {
    if (!(key in next)) return false;
  }
  return true;
});
SVGAnnotationLayerBody.displayName = 'SVGAnnotationLayerBody';

// Owner 2026-10-07 (smooth zoom on heavily marked drawings): every zoom
// gesture bumps zoomGeneration (CLAUDE.md invariant: the layer commits
// in-flight freehand work and drops a lasso before the page re-lays out). As
// a plain prop that bump re-rendered every mounted layer: on a phone with
// 36 marked drawings in view, one 1.2-1.8 s freeze at the first touch of each
// pinch. This thin wrapper keeps the same prop and hands the new value to
// the layer through a stable signal, so only the reaction runs.
function createZoomGenerationSignal(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const SVGAnnotationLayer = memo((props) => {
  const { zoomGeneration = 0 } = props;
  const signalRef = useRef(null);
  if (!signalRef.current) signalRef.current = createZoomGenerationSignal(zoomGeneration);
  useEffect(() => {
    signalRef.current.set(zoomGeneration);
  }, [zoomGeneration]);
  return <SVGAnnotationLayerBody {...props} zoomGenerationSignal={signalRef.current} />;
});

SVGAnnotationLayer.displayName = 'SVGAnnotationLayer';

export default SVGAnnotationLayer;
