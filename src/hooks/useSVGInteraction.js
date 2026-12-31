/**
 * useSVGInteraction
 *
 * Custom hook that manages SVG annotation selection state and returns
 * pointer event handlers for SVGAnnotationLayer.
 *
 * Phase 9 Plan 01: Click-to-select, hover feedback, deselect-on-empty-space.
 * Phase 9 Plan 02: Drag-to-move, resize-by-handle, rotation.
 * Phase 9 Plan 03: Multi-select group ops (group-move, group-delete), double-click edit trigger.
 */
import { clearOtherPageSelections } from '../utils/pageSelectionPresence.js';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, startTransition } from 'react';
import { flushSync } from 'react-dom';
import { screenToSVG, normalizeAngle, getInverseScale, inverseScaleFromWidth, clampInverseScale } from '../utils/svgTransformMath';

import { ARRANGE_SELECTION_EVENT, isNoopPlan, planAlign, planDistribute } from '../utils/alignMarks.js';
import { getAnnotationBBox, getAnnotationWorldAABB, getGroupBBox, getLineEndpoints, computeLineBboxCenter, isImportedPath, isAbsoluteCoordPath } from '../utils/svgBoundingBox';
import {
  applyPageAffineToInkObject,
  commitInkObjectMove,
  commitInkObjectResize,
  getExactInkResizeDimension,
  isAbsoluteInkGeometry,
  isCenterOriginInkGeometry,
  scaleInRotatedFrameAroundMatrix,
} from '../utils/inkGeometryTransform.js';
import { rebuildResizedPaperInk } from '../utils/selectionRestyle.js';
import { buildCaretAnchor } from '../utils/doubleTapEditEntry.js';
import { deepClone } from '../utils/deepClone.js';
import { clonePage } from '../utils/clonePage.js';
import { showToast } from '../utils/toast.js';
import { maxOf, minOf } from '../utils/arrayExtrema.js';
import { roundCommittedAnnotationsGeometry } from '../utils/annotationCommitRounding.js';
import { mergeDraggedMarksOntoPage } from '../utils/dragCommitMerge.js';
import {
  indexRemapper, rebasePageCopy, remapDragState, remapSelectedIndices, remapVisualTransform,
} from '../utils/selectionRemap.js';
import { trackHandleZoom, untrackHandleZoom } from '../utils/liveHandleZoom.js';
import { resizeCalloutBox } from '../utils/markBorderOutline.js';
import { toggleTapeRevealed } from '../utils/annotationCreationCommit.js';
// w59: one rule for where a moved mark lands (preview === save).
import {
  markIdOf,
  resolveMarkIndex,
  clampMoveDelta,
  isBeyondMoveThreshold,
  reportDroppedMove,
} from '../utils/moveCommit.js';
import { clampResizeEdge } from '../utils/pageEdgeRules.js';
// Phase 15 LINE-01/02/03 + ARROW-01/02/03 — midpoint drag mode + endpoint
// auto-revert on collinear geometry. Pure-math from lineGeometry, drag
// helpers from lineDragMath (unit-tested in tests/lineDragMath.test.mjs).
import { shouldSnapToLinear, getMidpoint } from '../utils/lineGeometry.js';
import { dimensionCaptionOffset, dimensionCaptionTurn, dimensionLeader, isDimensionMeasure, normalizeDimensionCaptionTurn, normalizeDimensionLeader } from '../utils/measure/dimensionLine.js';
import { movePolyVertexPoints } from '../utils/polyDraft.js';
import { insertSplineCorner, isBezierSpline, keepPivot, markBezierSpline, moveSplineCorner, moveSplineHandle, polySplineStep, splineSpanMidpoint, splineSpans } from '../utils/polySpline.js';
import { collectEndpointCandidates, resolveDrawSnap, drawSnapEventOptions, isCoarseSnapPointer } from '../utils/drawSnap.js';
import { getMarkGroup, markToolForAnnotation } from '../utils/markToolGroup.js';
// UX 2026-09-09: a cloud polygon/polyline vertex drag replays the approved
// studio's moveVertex(): only the dragged vertex's corner is re-fitted and the
// resulting per-vertex memory rides on the annotation (data.pdfCloudVertexState)
// so neighbouring crowns hold still during AND after the drag.
import {
  cloudVertexStateForPoints,
  moveCloudVertex,
  resolveAnnotationCloudSpec,
} from '../utils/pdfAnnotationAppearance.js';
import { cloudPolyEnginePoints } from '../utils/cloudAnnotationGeometry.js';
// UX 2026-09-09: cloud grabbers are drawn on the padded crown hull, not on the
// box the resize math writes to, so a cloud resize/rotate must preserve the
// grab-time pointer offset instead of snapping the edge to the cursor.
import { resizeGrabOffset, rotationGrabOffsetDeg } from '../utils/offsetPreservingResize.js';
import {
  isSnapFreeModifier,
  isAnnotationSnapFree,
  snapThreshold,
  shiftBox,
  unionBox,
  boxesTouch,
  snapFeatures,
  findSnapOffset,
  buildSnapGuides,
  snapMoveBox,
  sameSnapGuides,
  isSnappableMark,
  snapBoxForMark,
  snapRotationDegrees,
  lockAspectToBiggerMove,
  keepsProportions,
  calloutSnapBox,
  withSquareGuide,
} from '../utils/snapGuides.js';
import { createSquareSnapGate, snapToSquare, squareGuide } from '../utils/squareSnap.js';
// UX: 2026-04-20 — Group / Ungroup. Auto-expand-on-click reads each clicked
// annotation's / callout's groupId and, if present, expands selection to
// every member of that group on the page. Same helper module powers App's
// Group / Ungroup actions; storage model documented at the top of the file.
import { getAnnotationGroupId, getCalloutGroupId, findGroupMembers } from '../utils/annotationGroups.js';
import { shouldRevertEndpointCurve, applyMidpointToAnnotation, clearMidpointFromAnnotation, resolveMidpointHandlePosition, midpointForCurveHandle } from '../utils/lineDragMath.js';
// Phase 19 — AutoCAD Window + Crossing marquee selection.
// Pure math lives in marqueeSelection.js (unit-tested in
// tests/marqueeSelection.test.mjs). This hook owns the React state,
// pointer wiring, and Escape cancel plumbing.
import {
  MIN_DRAG_PX as MARQUEE_MIN_DRAG_PX,
  cycleMarqueeDirection,
  getMarqueeDirection,
  getMarqueeRect,
  resolveMarqueeHits,
  filterMarqueeHits,
} from '../utils/marqueeSelection.js';
import { holdAreaSelect } from '../utils/areaSelectHold.js';
import {
  getLassoPolygonValidation,
  getLassoModeFromTrail,
  getLassoPointerSamples,
  getLassoGestureIntent,
  isCtrlLassoPress,
  LASSO_SIMPLIFY_PX,
  resolveLassoHits,
  shouldSampleLassoPoint,
  simplifyLassoPoints,
} from '../utils/lassoSelection.js';
// Selection / delete gates. RULED 2026-09-28 owner: open editing + lock —
// any authenticated edit session may select ANY annotation (canSelect; the
// viewer role wall is ReadOnlyGate: body[data-readonly] CSS kills pointer
// events on this layer's SVG root and a capture-phase keydown listener
// swallows Delete/Backspace) and delete / move / restyle any of them with no
// confirmation (canModify), except user-locked marks, which stay selectable
// but refuse every change until their author or the document owner unlocks.
import { canModify, canSelect, isUserLocked } from '../lib/collab/permissionScope.js';
// Phase 15 UAT-3 Issue 3 (2026-04-17) — distance rules for callout-part drag.
// Values match combined-tools FabricPDFCanvas collision logic (reference at
// ~/Desktop/combined-tools/src/lib/calloutGeometry.ts). See isCalloutDragSafe
// helper below for rule set + rationale.
import { calculateCalloutConnection, calloutKneeAfter, calloutKneeFollows } from '../utils/calloutGeometry.js';
import { HANDLE_RADIUS } from '../utils/handleStyle.js';
import {
  beginAnnotationGesture,
  isAnnotationPreviewDiagEnabled,
  markAnnotationPointerRelease,
  markAnnotationPreviewFrame,
} from '../utils/annotationPreviewDiag.js';
import {
  isAnnotationTransformHandleLocked,
  isMovementLockedAnnotation,
  isTransformLockedAnnotation,
} from '../utils/annotationSelectionEligibility.js';
// w52 (2026-09-28) — "one annotation family": the move / orbit / pick rules
// every mark type shares live in one module so the paths can't drift again.
import {
  canMoveAnnotation,
  canOrbitCounter,
  filterSelectableCallouts,
  nudgeDeltaForKey,
  isArrowKey,
  isTypingTarget,
  clampNudgeDelta,
  getCalloutPageBox,
  nudgeCalloutPatch,
  buildNudgedPage,
  buildMovedPage,
  getNudgeBoxes,
  nudgePreviewTransform,
  isArrowOwningPopoverOpen,
  isNudgeKeyStillHeld,
  registerPendingNudgeFlush,
  NUDGE_IDLE_COMMIT_MS,
} from '../utils/annotationFamilyRules.js';
// w53 (2026-09-28) — Survey Markers join the family on the canvas: picked by
// marquee / lasso / Shift-click with marks, moved and nudged with them.
import {
  applySelectionOp,
  boxWorldBounds,
  resolveSurveyMarkerLassoHits,
  resolveSurveyMarkerMarqueeHits,
} from '../utils/surveyMarkerFamily.js';
import {
  finalizeTextMarkupHorizontalEdge,
  getTextMarkupRangeFixedOffset,
  getTextMarkupStackAtPoint,
  resizeTextMarkupHorizontalEdge,
} from '../utils/pdfTextMarkup.js';
import {
  MIN_RESIZE_PAGE_UNITS,
  buildPointsShapeResize,
  clampResizeScale,
  signedLineResizeScale,
} from '../utils/resizeMinimum.js';
import { placeCounterInResizeBox } from '../utils/counterGeometry.js';
import { resolveTextDoubleClick } from '../utils/selectModes.js';
import { useCrossPageMove } from './useCrossPageMove.js';
import { isCopyDragEvent, subscribeMoveModifier, getMoveModifierHeld } from '../utils/moveModifier.js';
import { isTextLikeAnnotation } from '../utils/toolPressRouting.js';
import { lockTextboxSizeAfterResize } from '../utils/annotationPreferences.js';
import { readSnapContent } from '../utils/annotationPreferences.js';
import { isFeatureOn } from '../featureFlags.js';
import { getMarkerShapePdfDocument } from '../survey/markerShapeProviders.js';
import { getPageSnapContentIndex } from '../survey/snapContentIndex.js';
import {
  groupResizeMinimumScale,
  handleAffectsX,
  handleAffectsY,
  isSideways,
  isTextMark,
  markNeedsUniformGroupScale,
  memberAxisScale,
  mirroredMemberAngle,
  mirroredPointerAngle,
  resolveGroupResizeScale,
  scaleCalloutForGroup,
  scaleMarkerBoundsForGroup,
  lineWorldPoints,
  packLineWorldPoints,
  scaledGroupFontSize,
  scaledGroupLineWidth,
  isGroupLineWidthKey,
  scaledTextBoxLength,
  textScalesFontFor,
} from '../utils/groupResize.js';
import { holdDragCursor } from '../reorder/dragCursor.js';
import { TEXT_PADDING } from '../utils/textEditCommit.js';
import { fitTextBoxToWords, growTextBoxToFit, isTextSideHandle, textBoxAfterResize } from '../utils/textBoxFit.js';
import { measureTextContentHeight } from '../utils/textContentMeasure.js';
import { markKindOf } from '../utils/markKind.js';

// Last inverse scale measured per page width (page units), shared by every
// page layer: pages of one set share a width and a zoom.
const lastInverseScaleByPageWidth = new Map();

// A page to edit; only the marks at `indices` are copied (clonePage.js).
const cloneAnnotations = clonePage;

// How a text box answers this grabber (textBoxFit.js, textBoxAfterResize).
const sideFit = (handleId) => ({ side: isTextSideHandle(handleId), fit: isFeatureOn('text-fit-height'), measure: measureTextContentHeight });

// Drawboard PDF Pro trial (t2-tools-deep.md bug 9): dragging a callout, or a
// box select across one, must not leave its words highlighted. The press
// starts the browser's text selection; it is dropped while the drag runs and
// at its end. A selection inside an editor being typed in is left alone.
const clearDragTextSelection = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (document.activeElement?.isContentEditable) return;
  const selection = window.getSelection?.();
  if (selection && selection.rangeCount > 0 && !selection.isCollapsed) selection.removeAllRanges();
};

// Drawboard rule 7: a mark picked less than this long before a double-click
// was picked BY that double-click's first click (it was not selected before).
const DOUBLE_CLICK_PICK_MS = 600;
// Drags of the pick's own grabbers (a move is dropActiveMoveDrag's).
const HANDLE_DRAG_MODES = new Set([
  'resize', 'rotate', 'group-resize', 'group-rotate', 'vertex', 'endpoint', 'midpoint',
  'leader', 'dim-caption', 'dim-caption-turn', 'text-markup-horizontal',
]);
// The curve math works in page units. Its snap band stays in screen pixels.
const STRAIGHTEN_SNAP_PX = 10;

const diagLog = (...args) => {
  if (!isAnnotationPreviewDiagEnabled()) return;
  console.log(...args);
};

const buildPreviewObjects = (updatedAnnotations, originals) => {
  const previewObjects = {};
  const sourceObjects = updatedAnnotations?.objects || [];
  for (const idx of Object.keys(originals || {})) {
    const numericIdx = Number(idx);
    if (sourceObjects[numericIdx]) {
      previewObjects[numericIdx] = sourceObjects[numericIdx];
    }
  }
  return previewObjects;
};

/**
 * Where the caret should land for the gesture that asked for edit mode, recorded
 * relative to the annotation's own on-screen box so it survives the scroll the
 * editor mount can cause. TextEditOverlay drops the caret there instead of
 * selecting the whole string (Drawboard parity, 2026-09-15). Null when the event
 * carries no usable coordinates (synthetic or keyboard-driven entry).
 *
 * The carrier below is the whole annotation — for a callout, arrow + knee +
 * text box. buildCaretAnchor narrows it to the box the editor covers
 * (caretAnchorHostFor), so a click on a letter is measured against the text
 * box and not against the arrow's reach.
 */
function readCaretAnchor(event) {
  return buildCaretAnchor({
    x: event?.clientX,
    y: event?.clientY,
    host: event?.target?.closest?.('[data-callout-id], [data-annotation-index]') || null,
  });
}

// w59 — drag-start facts a single-mark 'move' needs for BOTH its preview and
// its save (utils/moveCommit.js): the mark's id (to find it again at release
// even if the page list changed) and its drag-start box (for the one shared
// page clamp). Filled on the first pointermove; reset with the drag state.
function ensureMoveStart(ds, objects) {
  const startObject = objects?.[ds.annotationIndex];
  if (ds.markId === undefined) ds.markId = markIdOf(startObject);
  if (!ds.moveBoxes) ds.moveBoxes = startObject ? [getAnnotationBBox(startObject)] : [];
}

// Canvas audit chunk 2 — snap facts (ds.snapBox / snapTargets /
// resizeSnapTargets) are cached per drag. Some drag starts spread the old drag
// state, so the cache is keyed by the drag's own start point object and
// dropped when a new drag begins.
function resetSnapIfNewDrag(ds) {
  if (ds.snapKey === ds.startSVGPoint) return;
  ds.snapKey = ds.startSVGPoint;
  ds.snapBox = undefined;
  ds.snapTargets = undefined;
  ds.resizeSnapTargets = undefined;
  ds.squareGate = undefined;
}

// KAL-1061: the marks that settle on a square or circle (squareSnap.js): a
// Rectangle or Ellipse, a cloud border included. Not a link box or a note.
function isSquareSnapMark(obj) {
  const type = String(obj?.type || '').toLowerCase();
  return (type === 'rect' || type === 'ellipse' || type === 'circle')
    && ['rect', 'ellipse'].includes(markToolForAnnotation(obj)) && getMarkGroup(obj) === 'shape';
}

// w59 — the same for a group move: every movable member's id and the boxes
// of everything that moves (marks, callouts, Survey Markers), clamped as ONE
// rigid piece so the members never slide apart at a page edge.
function ensureGroupMoveStart(ds, { objects, callouts, pageWidth, pageHeight, markerBoxes }) {
  if (!ds.groupIds) {
    const ids = {};
    for (const idxStr of Object.keys(ds.groupOriginals || {})) {
      ids[idxStr] = markIdOf(objects?.[Number(idxStr)]);
    }
    ds.groupIds = ids;
  }
  if (!ds.groupBoxes) {
    const boxes = [];
    for (const idxStr of Object.keys(ds.groupOriginals || {})) {
      const obj = objects?.[Number(idxStr)];
      if (obj) boxes.push(getAnnotationBBox(obj));
    }
    for (const cid of Object.keys(ds.groupCalloutOriginals || {})) {
      const callout = (callouts || []).find((c) => c && String(c.id) === String(cid));
      const box = callout ? getCalloutPageBox(callout, pageWidth || 1, pageHeight || 1) : null;
      if (box) boxes.push(box);
    }
    for (const box of markerBoxes || []) if (box) boxes.push(box);
    ds.groupBoxes = boxes;
  }
}

/**
 * @param {object} options
 * @param {React.RefObject<SVGSVGElement>} options.svgRef - Ref to root <svg> element
 * @param {{ objects: Array }} options.annotations - Fabric.js JSON annotations
 * @param {number} options.pageWidth - Unscaled page width (viewBox width)
 * @param {number} options.pageHeight - Unscaled page height (viewBox height)
 * @param {Function} options.onSaveAnnotations - (updatedJSON, saveContext) => void
 * @param {Function} options.onRequestEditMode - (annotationIndex, annotationType, options?) => void
 *   options carries { caretAnchor } so the text editor can drop the caret
 *   where the double-click landed.
 * @param {Array} [options.callouts] - Phase 14 CALL-10 — array of React callouts
 *   (normalized 0-1 coords) from App.jsx. Used to look up the original callout
 *   by id for drag-start snapshots and whole-move delta math.
 * @param {Function} [options.onSelectedCalloutIdsChange] - Phase 14 CALL-10 —
 *   callback (ids: Set<string>) => void fired when a callout is clicked to
 *   select. Plan 14-03 Task 1 wires this to App.jsx setSelectedCalloutIds.
 * @param {Function} [options.onUpdateCalloutLive] - Phase 14 CALL-10 — live
 *   paint callback (calloutId, patch) => void fired on every pointermove
 *   during callout-part drag. NO undo checkpoint — matches Phase 12 optimistic
 *   rotation paint pattern.
 * @param {Function} [options.onUpdateCallout] - Phase 14 CALL-10 — commit
 *   callback (calloutId, patch) => void fired once on pointerup to capture
 *   the undo checkpoint (live paint already updated the store).
 */
// The copy cursor (arrow with a plus) over anything while a drop would copy.
function showCopyDragCursor(on) {
  if (typeof document === 'undefined') return;
  holdDragCursor(on === true ? 'copy' : null);
}

export function useSVGInteraction({
  svgRef,
  annotations,
  pageWidth,
  pageHeight,
  onSaveAnnotations,
  onRequestEditMode,
  callouts,
  onSelectedCalloutIdsChange,
  // UX 2026-04-20: current callout selection set (Set<string> or array).
  // Read at callout pointerdown so Shift-click can toggle this callout
  // in / out without wiping the rest. Previously the hook only called
  // onSelectedCalloutIdsChange with the new full Set, which meant
  // shift-click had no way to preserve existing callouts.
  selectedCalloutIds,
  onUpdateCalloutLive,
  onUpdateCallout,
  // Phase 19 — current tool. Marquee only activates when tool === 'select'.
  activeTool,
  selectionMode = 'rectangle',
  lassoTouchOperation = 'replace',
  lassoTouchMode = 'window',
  // Phase 35 Plan 03 — per-user delete authority. Threads the current Supabase
  // auth user id and the active document's owner id through to canModify at
  // every selection-resolve site (marquee post-filter + click hit-test gates).
  // Both are optional — when either is null/undefined the legacy behavior is
  // preserved (the click-hit gate returns true / the marquee filter returns
  // the input reference unchanged). This keeps boot-time renders and legacy
  // mount sites byte-identical until App.jsx threads the new props.
  viewerId,
  documentOwnerId,
  // Phase 35 Plan 04 — page number for the bulk-delete interceptor's
  // snapshot (so App.jsx's onUndo can restore on the right page). Optional;
  // when missing, deleteSelected still fires the existing onSaveAnnotations
  // unchanged. SVGAnnotationLayer already passes its own pageNumber prop
  // through but does not currently forward it into useSVGInteraction —
  // Plan 35-04 forwards it via SVGAnnotationLayer's prop pass-through.
  pageNumber,
  getSelectableAnnotationIndices,
  // Phase 35 Plan 04 — bulk-delete interceptor. Optional callback. When
  // App.jsx provides it, deleteSelected invokes it with
  // ({ candidateIds, snapshotObjects, pageNumber, runDelete }) BEFORE
  // firing the existing onSaveAnnotations. App.jsx decides modal vs
  // direct-fire and invokes runDelete (the existing delete code path) when
  // ready. When the prop is absent (e.g. boot, test harness without
  // App.jsx's mount), deleteSelected falls through to runDelete unconditionally
  // — preserves legacy behavior byte-identical.
  onRequestBulkDelete,
  // w52 (2026-09-28) — (calloutId) => boolean: is this callout both visible
  // in the current context (isAnnotationVisibleInContext) and interactive for
  // the active space (isInteractiveForActiveSpace)? The layer owns both rules
  // for shapes; callouts now pass through the same predicate for click,
  // double-click, group expand, marquee and lasso. Absent → every callout
  // passes (legacy mounts unchanged).
  isCalloutSelectable,
  // w52 — arrow-key nudge is live only while the layer says so (no inline
  // text editor open on this page). Default on.
  keyboardNudgeEnabled = true,
  // w53 (2026-09-28) — Survey Markers as family members on this page.
  // getSurveyMarkerMembers(): [{ id, box: { left, top, width, height, angle } }] —
  // the saved markers this page shows and lets the user pick (the layer
  // applies the same visibility / space rules it draws with).
  // selectedSurveyMarkerIds: Set<string> (the layer owns it);
  // onSelectedSurveyMarkerIdsChange(Set). A group drag or nudge previews
  // them through visualTransform.affectedMarkerIds. Moves commit through
  // onSaveAnnotations(…, { surveyMarkerFamily: { move } }) so marks and
  // markers are one save and ONE undo step. Absent → markers never join
  // (legacy mounts unchanged).
  getSurveyMarkerMembers = null,
  selectedSurveyMarkerIds = null,
  onSelectedSurveyMarkerIdsChange = null,
  // Owner after Test 46 (2026-10-06): a picked mark dragged 100 % off its page
  // onto another page moves there (utils/crossPageMove.js). The viewer saves
  // it: ({ toPage, marks: [{ id, object }] }) => true when moved. Absent ->
  // marks stay clamped to their page (legacy mounts unchanged).
  onMoveMarksToPage = null,
  documentId = null,
  // Copy-drag (Visio's Ctrl+drag, utils/moveModifier.js isCopyDragEvent): a
  // move let go with Ctrl / Cmd down copies instead. The viewer pastes the
  // copies: (selection, dx, dy) => true when copied. Absent -> always a move.
  onCopyDragDrop = null,
}) {
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [hoveredId, setHoveredId] = useState(null);
  // UX: Phase 19 follow-up — callouts now get a cursor-hover indicator
  // and participate in the multi-select hover-glow style. Separate from
  // hoveredId (annotations) because callout ids are strings and live in
  // App.jsx state, so mixing the two would require namespaced keys.
  const [hoveredCalloutId, setHoveredCalloutId] = useState(null);
  const calloutHoverByPointerRef = useRef(false);
  // Starts from the last value measured for pages this wide: pages mounting
  // during a pan then render their marks once, not once at 1 and again at the
  // measured value (perf: dense sheets, 2026-10-21).
  const [inverseScale, setInverseScale] = useState(() => lastInverseScaleByPageWidth.get(pageWidth) ?? 1);
  const [interactionState, setInteractionState] = useState('idle'); // 'idle' | 'dragging' | 'resizing' | 'rotating'
  // UX: Phase 15 UAT-3 (2026-04-18) — which callout part (if any) is being
  // actively dragged right now. Set at pointerdown, cleared at pointerup.
  // Consumed by SVGAnnotationLayer's callout chrome so the knee handle
  // tracks the user's cursor during 'knee' drag instead of snapping to
  // the renderer's auto-routed midpoint.
  const [activeCalloutDrag, setActiveCalloutDrag] = useState(null); // { id, partType } | null

  // Visual-only transform during drag (Plan 02 populates)
  const [visualTransform, setVisualTransform] = useState(null);

  // Canvas audit chunk 2: Drawboard-style alignment guides while a drag snaps
  // ({ lines, points } in page units, or null). Only set when it changes.
  const [snapGuides, setSnapGuidesState] = useState(null);
  const snapGuidesRef = useRef(null);
  const applySnapGuides = useCallback((next) => {
    const value = next || null;
    if (sameSnapGuides(snapGuidesRef.current, value)) return;
    snapGuidesRef.current = value;
    setSnapGuidesState(value);
  }, []);
  // Endpoint / corner drag snapping (drawSnap.js): Shift locks the segment
  // from `anchor` to the snap angle (Settings, 15° by default); the point locks onto another line end or
  // corner within 8 screen px unless Alt / the snapping preference is off.
  // Nightly 'snap-content': then onto the PDF's own line ends, midpoints and lines.
  const snapDraggedPoint = (ds, anchor, point, e) => {
    const contentIndex = isFeatureOn('snap-content') && !isSnapFreeModifier(e) && readSnapContent()
      ? getPageSnapContentIndex(getMarkerShapePdfDocument(), pageNumber)
      : null;
    const r = resolveDrawSnap(anchor, point, {
      ...drawSnapEventOptions(e, inverseScale),
      endpointSnap: !isAnnotationSnapFree(e),
      candidates: ds.snapEndpoints || [],
      contentSnap: contentIndex ? (p, tol, opts) => contentIndex.query(p.x, p.y, tol, opts) : null,
    });
    applySnapGuides(r.endpoint ? { lines: [], points: [], endpoint: r.endpoint } : null);
    return r.point;
  };

  // Mutable refs for drag state
  const dragStateRef = useRef({
    active: false,
    mode: null,      // 'move' | 'resize' | 'rotate' | 'text-markup-horizontal' | group/callout modes
    handleId: null,
    startSVGPoint: null,  // { x, y } in viewBox coords at drag start
    originalProps: null,  // { left, top, scaleX, scaleY, angle, width, height } snapshot
    annotationIndex: null,
    ctmInverse: null,     // cached CTM inverse for the entire drag
    anchorX: null,        // resize: opposite corner X
    anchorY: null,        // resize: opposite corner Y
    centerX: null,        // rotate: annotation center X
    centerY: null,        // rotate: annotation center Y
    currentResize: null,  // resize: { newScaleX, newScaleY, newLeft, newTop } during drag
    currentAngle: undefined, // rotate: current angle during drag
    originalTextMarkup: null,
    currentTextMarkup: null,
    fixedTextOffset: null,
    groupOriginals: null, // group-move: { [idx]: { left, top } } for all selected annotations
    // UX: 2026-04-20 — callout originals captured alongside annotation
    // originals when the multi-selection includes callouts. Live-painted
    // each frame via onUpdateCalloutLive so callouts ride the group-move
    // drag with the shapes; committed once on pointerup via
    // onUpdateCallout for a single undo entry per callout.
    groupCalloutOriginals: null,
    // UX: 2026-04-20 — Group rotate/resize state (set on group handle
    // pointerdown, read in pointermove + pointerup, reset on pointerup).
    groupMemberOriginals: null, // { [idx]: { objType, dataType, left, top, ... } }
    groupUnionOriginal: null,   // { left, top, right, bottom, cx, cy, width, height }
    groupStartAngle: 0,         // angle (deg) from union center to start pointer (rotate)
    lastGroupRotLogAt: 0,       // diag throttle timestamps (ms)
    lastGroupResLogAt: 0,
    // UX: Phase 14 CALL-10 — callout-part drag state. Populated only when
    // mode === 'callout-part'. See 14-CONTEXT.md Area 3 (Phase 14 drag MVP).
    // Four-place invariant: these fields are initialized here, SET at
    // pointerdown, READ at pointermove, and RESET at pointerup.
    partType: null,                 // 'arrowTip' | 'knee' | 'textBox' | 'whole'
    calloutId: null,
    originalCalloutPositions: null, // snapshot of arrowTip/knee/textBoxPosition at drag-start
    // UX: Phase 15 UAT-3 Issue 3 — tracks the most recent callout state that
    // passed all distance rules. When a frame's proposed positions violate a
    // rule (arrow entering textbox, knee too close to arrow, knee entering
    // textbox, etc.) we re-emit this safe snapshot so the visible handles
    // freeze in place rather than tunneling through the constraint. Updated
    // each safe frame; seeded from originalCalloutPositions at pointerdown.
    lastSafeCalloutPositions: null,
    diagGestureId: null,
  });
  const textMarkupCycleRef = useRef(null);
  const interactionStateRef = useRef('idle');

  // UX: Phase 19 — AutoCAD marquee state. Separate from dragStateRef so
  // the marquee rect can drive SVG render without racing annotation
  // drag / resize / rotate state. Shape when active:
  //   { startX, startY, endX, endY, shiftHeld, active, pointerId }
  // `active` flips true once the pointer crosses the 5 px min-drag
  // threshold (matches dormant reference at
  // PageAnnotationLayer.jsx:7411-7854). Sub-threshold releases fall
  // through to plain-click semantics — no rect ever drawn.
  const [marqueeState, setMarqueeState] = useState(null);
  const marqueeStateRef = useRef(null);
  const lassoStateRef = useRef(null);
  // While either is drawn, Space is theirs and not the page view's pan.
  const [areaSelectToken] = useState(() => ({}));
  const syncAreaSelectHold = useCallback(() => {
    holdAreaSelect(areaSelectToken, Boolean(marqueeStateRef.current || lassoStateRef.current));
  }, [areaSelectToken]);
  useEffect(() => () => holdAreaSelect(areaSelectToken, false), [areaSelectToken]);
  const applyMarqueeState = useCallback((next) => {
    marqueeStateRef.current = next;
    setMarqueeState(next);
    syncAreaSelectHold();
  }, [syncAreaSelectHold]);
  // The lasso trail stays in page/viewBox coordinates and never enters the
  // annotation model or history. Shape: { points, shiftHeld, pointerId }.
  const [lassoState, setLassoState] = useState(null);
  const [ctrlLassoOn] = useState(() => isFeatureOn('ctrl-lasso'));
  const applyLassoState = useCallback((next) => {
    lassoStateRef.current = next;
    setLassoState(next);
    syncAreaSelectHold();
  }, [syncAreaSelectHold]);

  const cancelLasso = useCallback((pointerId) => {
    const current = lassoStateRef.current;
    if (!current) return false;
    try { svgRef.current?.releasePointerCapture?.(pointerId ?? current.pointerId); } catch (_) { /* optional */ }
    applyLassoState(null);
    return true;
  }, [applyLassoState, svgRef]);

  const shouldHandoffLassoPointer = useCallback((pointerId) => {
    const current = lassoStateRef.current;
    return !!current && current.pointerId !== pointerId;
  }, []);

  const shouldIgnoreLassoPointer = useCallback((pointerId, pointerType) => {
    const current = lassoStateRef.current;
    return !!current
      && current.pointerId !== pointerId
      && current.pointerType === 'pen'
      && pointerType === 'touch';
  }, []);

  // A box select belongs to the pointer that began it. A finger's tap that
  // picked a mark (rule 3) arms one, and when the pick re-renders the page
  // the tap's release can land outside this layer and never end it; the next
  // finger then had its drag swallowed by that stale box (phone callout move,
  // 2026-10-26). A press from another pointer drops it, as the lasso hands
  // off above; a resting palm never drops a pen's box.
  const dropForeignMarquee = useCallback((e) => {
    const current = marqueeStateRef.current;
    if (!current || current.pointerId == null || current.pointerId === e.pointerId) return;
    if (current.pointerType === 'pen' && e.pointerType === 'touch') return;
    try { svgRef.current?.releasePointerCapture?.(current.pointerId); } catch (_) { /* optional */ }
    applyMarqueeState(null);
  }, [applyMarqueeState, svgRef]);

  // UX: when a drag commits (move or group-move with > 2px delta), stamp
  // this ref with `Date.now()`. The browser's native `dblclick` event fires
  // when two pointerdowns land on the same target within ~300-500ms — a
  // click-to-select followed by a click-and-drag-to-move hits that timing,
  // causing the drag's pointerup to emit a spurious dblclick that enters
  // edit mode. `handleAnnotationDoubleClick` consults this ref and bails
  // if a drag just ended within a 400ms window. Mirrors the 300ms
  // `editModeCooldownRef` pattern in App.jsx:26690.
  const justDraggedAtRef = useRef(0);
  const crossPageMove = useCrossPageMove({
    svgRef, pageNumber, documentId, onMoveMarksToPage, setVisualTransform, selectedCount: selectedIds?.size ?? 0,
  });
  const onCopyDragDropRef = useRef(onCopyDragDrop);
  onCopyDragDropRef.current = onCopyDragDrop;
  const startFamilyGroupMoveRef = useRef(null);
  // Copy-drag: is this move drag a copy right now (the key is read from each
  // pointer event, and from the key itself below)? A counter swung with
  // Shift first (orbitBase) only moves: its new pose is not saved yet.
  const resolveCopyDrag = useCallback((ds, e) => {
    const copy = !ds.orbitBase && typeof onCopyDragDropRef.current === 'function' && isCopyDragEvent(e);
    if (copy !== Boolean(ds.copyDrag)) {
      ds.copyDrag = copy;
      showCopyDragCursor(copy);
    }
    return copy;
  }, []);
  // Pressing or letting go of Ctrl / Cmd mid-drag flips the drop between copy
  // and move at once, before the pointer moves again (Visio).
  useEffect(() => subscribeMoveModifier(() => {
    const ds = dragStateRef.current;
    if (!ds?.active || (ds.mode !== 'move' && ds.mode !== 'group-move')) return;
    if (ds.orbitBase || typeof onCopyDragDropRef.current !== 'function') return;
    const copy = getMoveModifierHeld();
    if (copy === Boolean(ds.copyDrag)) return;
    ds.copyDrag = copy;
    showCopyDragCursor(copy);
    setVisualTransform((prev) => (prev ? { ...prev, copy } : prev));
  }), []);
  // Drawboard rule 7: the last two presses on marks ({ key, wasSelected, at,
  // pointerType }, newest first) and when each picked mark joined the
  // selection (key -> ms) — read by the double-click handler to tell text
  // that was selected BEFORE a double-click from text its first click picked.
  const pressLogRef = useRef([]);
  const pickedAtRef = useRef(new Map());
  useEffect(() => {
    const now = Date.now();
    const previous = pickedAtRef.current;
    const next = new Map();
    for (const index of selectedIds || []) next.set(`a:${index}`, previous.get(`a:${index}`) ?? now);
    const calloutIds = selectedCalloutIds instanceof Set ? selectedCalloutIds
      : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []);
    for (const id of calloutIds) next.set(`c:${id}`, previous.get(`c:${id}`) ?? now);
    pickedAtRef.current = next;
  }, [selectedIds, selectedCalloutIds]);

  // Keep interactionStateRef in sync
  useEffect(() => {
    interactionStateRef.current = interactionState;
  }, [interactionState]);

  // UX: 2026-04-21 — Persisted group rotation. After a group-rotate
  // commit, the multi-selection's outer dashed bbox should KEEP the
  // tilted angle (matching single-shape behavior — single shapes store
  // angle on obj.angle and the bbox renders tilted). Without this,
  // releasing the rotate handle made the bbox snap back to axis-aligned
  // because the renderer recomputes the bbox from the union of each
  // member's rotated world AABB.
  // Shape:
  //   {
  //     selectionSig: string,        // hash of selected ann + callout ids
  //     snapshotBbox: { left, top, width, height },  // un-rotated frame
  //     angle: number,               // accumulated rotation (deg)
  //     dx: number, dy: number,      // accumulated translation since snapshot
  //   }
  // Cleared whenever the selection set changes. Resize commits also
  // clear it (resize fundamentally re-shapes the frame; persisted
  // rotation no longer applies).
  const [persistedGroupTransform, setPersistedGroupTransform] = useState(null);
  const persistedGroupTransformRef = useRef(null);
  useEffect(() => { persistedGroupTransformRef.current = persistedGroupTransform; }, [persistedGroupTransform]);

  // UX: Phase 19 applies before shared deselection, regardless of listener
  // mount order. Answer synchronously from live refs and cancel only the band.
  useEffect(() => {
    const cancelGesture = (event) => {
      if (!marqueeStateRef.current && !lassoStateRef.current) return;
      event.detail.cancelled = true;
      applyMarqueeState(null);
      cancelLasso();
    };
    window.addEventListener('survey-cancel-selection-gesture', cancelGesture);
    return () => window.removeEventListener('survey-cancel-selection-gesture', cancelGesture);
  }, [applyMarqueeState, cancelLasso]);

  // UX: Phase 19 — Escape cancels an in-progress marquee without
  // changing the existing selection. Mirrors AutoCAD's behavior where
  // Esc mid-drag drops the rubber-band box silently. Listener is only
  // attached while a marquee is tracking, so it does not compete with
  // the Escape handler for text-edit or shape-edit modes.
  useEffect(() => {
    if (!marqueeState && !lassoState) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        applyMarqueeState(null);
        cancelLasso();
      } else if ((e.code === 'Space' || e.key === ' ') && lassoStateRef.current) {
        e.preventDefault();
        const current = lassoStateRef.current;
        const activeMode = current.modeOverride || current.mode || getLassoModeFromTrail(current.points) || 'window';
        // UX: Space matches rectangle selection: window/crossing only.
        const nextMode = activeMode === 'window' ? 'crossing' : 'window';
        applyLassoState({ ...current, modeOverride: nextMode });
      } else if ((e.code === 'Space' || e.key === ' ') && marqueeStateRef.current) {
        e.preventDefault();
        const current = marqueeStateRef.current;
        applyMarqueeState({
          ...current,
          modeOverride: cycleMarqueeDirection(getMarqueeDirection(current)),
        });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [marqueeState, lassoState, applyMarqueeState, applyLassoState, cancelLasso]);

  // PdfjsViewerContainer owns the mobile two-finger gesture and emits this
  // event before live pinch zoom starts. Drop the transient trail so the PDF
  // can take over without committing a selection.
  useEffect(() => {
    const onPinchStart = () => {
      cancelLasso();
      // Nor a box a finger had begun: left open, it ate the next Escape.
      if (marqueeStateRef.current) applyMarqueeState(null);
    };
    window.addEventListener('survey-pdfjs-pinch-start', onPinchStart);
    return () => window.removeEventListener('survey-pdfjs-pinch-start', onPinchStart);
  }, [cancelLasso, applyMarqueeState]);

  // UX: a tool switch ends the old gesture at once. This prevents a hotkey
  // from arming a second tool while the lasso still owns pointer capture.
  useEffect(() => {
    if (activeTool !== 'select' || selectionMode !== 'lasso') cancelLasso();
    // UX: rectangle drags must disappear on a tool switch just like lasso drags.
    if (activeTool !== 'select' || selectionMode !== 'rectangle') {
      const current = marqueeStateRef.current;
      try { svgRef.current?.releasePointerCapture?.(current?.pointerId); } catch (_) { /* optional */ }
      applyMarqueeState(null);
    }
  }, [activeTool, selectionMode, cancelLasso, applyMarqueeState, svgRef]);

  // ---------------------------------------------------------------------------
  // Inverse scale via ResizeObserver (container-aware, NOT zoom percentage)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !pageWidth) return;

    // The first measurement comes from the ResizeObserver's initial callback
    // below (its size needs no forced layout), not a clientWidth read on mount.
    // Both the first measurement and every retune use the ResizeObserver's
    // width, so they agree to the sub-pixel (a clientWidth read rounds, which
    // made the two disagree and re-render the layer) and never force a layout.
    let measured = false;
    let latestWidth = 0;

    // Owner 2026-10-07 (smooth zoom): a zoom commit resizes every mounted
    // page's svg at once, and this update re-renders each whole layer (every
    // mark, to retune a few hit pads). As a transition React renders it in
    // slices between frames instead of one long freeze (~1 s on a phone with
    // a set of marked drawings in view). The marks themselves never wait:
    // the viewBox scales them.
    //
    // Owner 2026-10-07 (phone: a pinch started right after the last one
    // stuttered while every layer re-rendered): the retune also waits while
    // the page is still moving (a pinch, glide or scroll — the viewer marks
    // its scroller data-pdfjs-moving) and runs once it is still, and a page
    // off screen retunes after the ones on screen. Only hit pads and handle
    // sizes wait; the marks are scaled by the viewBox, never by this.
    let waitTimer = 0;
    let stillChecks = 0;
    const apply = () => {
      waitTimer = 0;
      if (!svgEl.isConnected) return;
      const next = latestWidth > 0 ? inverseScaleFromWidth(latestWidth, pageWidth) : getInverseScale(svgEl, pageWidth);
      lastInverseScaleByPageWidth.set(pageWidth, next);
      startTransition(() => setInverseScale(next));
    };
    // Still means still for a moment: pinches often come one after another,
    // and a retune that starts just before the next one competes with it.
    const schedule = () => {
      if (waitTimer) clearTimeout(waitTimer);
      waitTimer = 0;
      if (svgEl.closest?.('[data-pdfjs-moving="true"]')) {
        stillChecks = 0;
        waitTimer = setTimeout(schedule, 120);
        return;
      }
      if (stillChecks < 2) {
        stillChecks += 1;
        waitTimer = setTimeout(schedule, 150);
        return;
      }
      stillChecks = 0;
      const rect = svgEl.getBoundingClientRect?.();
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const offScreen = rect && vh > 0 && (rect.bottom < -vh * 0.5 || rect.top > vh * 1.5 || rect.right < 0 || rect.left > vw);
      if (offScreen) {
        waitTimer = setTimeout(apply, 400);
        return;
      }
      apply();
    };
    const observer = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect?.width || 0;
      if (width > 0) latestWidth = width;
      if (!measured) {
        measured = true;
        if (width > 0) {
          const next = inverseScaleFromWidth(width, pageWidth);
          lastInverseScaleByPageWidth.set(pageWidth, next);
          setInverseScale(next);
          return;
        }
      }
      schedule();
    });

    observer.observe(svgEl);

    return () => {
      observer.disconnect();
      if (waitTimer) clearTimeout(waitTimer);
    };
  }, [svgRef, pageWidth]);

  // Grabbers keep one screen size during a pinch or wheel zoom, before the
  // retune above lands (utils/liveHandleZoom.js). Only while something here
  // is selected, so pages with no grabbers do no per-frame work.
  // A picked Survey Marker counts too: Locate on page zooms right after the
  // pick, and its grabbers were drawn at the old zoom until the retune landed
  // (91 px at 800 %, then 11 px).
  const showsGrabbers = selectedIds.size > 0
    || (selectedCalloutIds?.size ?? selectedCalloutIds?.length ?? 0) > 0
    || (selectedSurveyMarkerIds instanceof Set && selectedSurveyMarkerIds.size > 0);
  useLayoutEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !pageWidth || !showsGrabbers) return undefined;
    trackHandleZoom(svgEl, { pageWidth, renderedInverseScale: inverseScale });
    return undefined;
  }, [svgRef, pageWidth, inverseScale, showsGrabbers]);
  useLayoutEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !showsGrabbers) return undefined;
    return () => untrackHandleZoom(svgEl);
  }, [svgRef, showsGrabbers]);

  // UX: 2026-04-21 — Helper: stable string signature of the current multi-
  // selection. Used to detect when the user has changed selection so the
  // persisted group rotation can be cleared automatically. Sorting both
  // sides keeps the signature deterministic regardless of insertion order.
  const computeSelectionSig = useCallback((annIds, calIds) => {
    const a = (annIds instanceof Set ? Array.from(annIds) : Array.isArray(annIds) ? annIds : [])
      .slice().sort((x, y) => x - y).join(',');
    const c = (calIds instanceof Set ? Array.from(calIds) : Array.isArray(calIds) ? calIds : [])
      .slice().sort().join(',');
    return `${a}|${c}`;
  }, []);

  // UX: 2026-04-21 v2 — Keep persisted group rotation alive across empty
  // deselects so the user can click empty space, then click any group
  // member, and see the tilted bbox restored. Only clear when the new
  // selection is NON-EMPTY and DIFFERENT from the persisted one (a true
  // selection change to a different group). Empty selection is treated as
  // a transient state — don't drop the rotation just because the user
  // momentarily clicked the page background.
  useEffect(() => {
    const sig = computeSelectionSig(selectedIds, selectedCalloutIds);
    const persisted = persistedGroupTransformRef.current;
    if (!persisted) return;
    // Empty new selection — keep persisted (transient deselect).
    if (sig === '|') return;
    // Non-empty + matches persisted — keep (restored selection).
    if (persisted.selectionSig === sig) return;
    // Non-empty + differs from persisted — true selection change → clear.
    setPersistedGroupTransform(null);
  }, [selectedIds, selectedCalloutIds, computeSelectionSig]);

  // Phase 35 Plan 06 test seam — read-only mirror of selectedIds for e2e
  // assertion. Mirrors the per-page selection by resolving each index to the
  // stable annotation.id at write time (Sets of indices are unstable across
  // re-renders; ids stay stable). Production-stripped via the
  // import.meta.env.MODE check so the production bundle drops the seam via
  // Vite tree-shake. Colocated here because useSVGInteraction owns the
  // selectedIds state — bubbling it up to App.jsx via a callback prop would
  // be more code for the same observable surface.
  useEffect(() => {
    if (import.meta.env.MODE === 'production') return undefined;
    if (typeof window === 'undefined') return undefined;
    const ids = Array.from(selectedIds || []).map((idx) => {
      const obj = annotations?.objects?.[idx];
      return obj?.data?.id || obj?.id || null;
    }).filter(Boolean);
    window.__selectedAnnotationIds = ids;
    return undefined;
  }, [selectedIds, annotations]);

  // ---------------------------------------------------------------------------
  // Clear selection when annotations prop identity changes
  // (new page loaded or external edit) — but NOT during active drag
  // (endpoint drag does live commits which change annotations on every move).
  // Also preserve selection on post-commit updates: if every selected index
  // still points to a valid annotation, keep the selection. Drop it only when
  // the array shrinks past a selected index (deletion) or the page swaps.
  // ---------------------------------------------------------------------------
  //
  // w61 (2026-09-28): the selection follows the marks by id when the list
  // changes (utils/selectionRemap.js). Before, positions still in range were
  // kept, so another screen's delete / add / restack earlier in the list
  // slid the selection onto a neighbouring mark and the next Delete removed
  // a mark the user never picked. `selectionAnchorRef` remembers the list
  // the current selection was made on: a selection set in the same render as
  // a list change (paste, restack) was made for the new list and is trusted.
  // A layout effect, so the remapped selection is what paints (no frame
  // with handles on the neighbour, no key press acting on it) — including
  // during a drag (ids are stable across drag frames, so that is a no-op).
  // The functional update keeps a selection another layout effect set in the
  // same pass (SVGAnnotationLayer's pendingSelection: paste, Delete clears).
  const selectionAnchorRef = useRef({ selected: null, objects: null });
  useLayoutEffect(() => {
    const objects = annotations?.objects ?? null;
    const anchor = selectionAnchorRef.current;
    if (anchor.selected !== selectedIds) {
      selectionAnchorRef.current = { selected: selectedIds, objects };
      return;
    }
    if (anchor.objects === objects) return;
    const next = remapSelectedIndices(selectedIds, anchor.objects, objects);
    selectionAnchorRef.current = { selected: next, objects };
    if (next === selectedIds) return;
    const remappedFrom = selectedIds;
    setSelectedIds((prev) => (prev === remappedFrom ? next : prev));
  }, [annotations, selectedIds]);
  // A live drag follows its marks by id the same way (remapDragState): when
  // the list changes mid-drag (a delete on another screen, the store's
  // re-order after open), its positions would otherwise hand the drag and its
  // preview to a neighbour, and the dragged mark sat still or looked gone.
  const dragListRef = useRef(null);
  useLayoutEffect(() => {
    const objects = annotations?.objects ?? null;
    const previous = dragListRef.current;
    dragListRef.current = objects;
    const ds = dragStateRef.current;
    if (!ds?.active || !previous || !objects || previous === objects) return;
    const mapIndex = indexRemapper(previous, objects);
    const moved = remapDragState(ds, mapIndex);
    if (moved.currentAnnotations) moved.currentAnnotations = rebasePageCopy(moved.currentAnnotations, annotations);
    dragStateRef.current = moved;
    setVisualTransform((prev) => remapVisualTransform(prev, mapIndex));
  }, [annotations]);
  useEffect(() => {
    if (dragStateRef.current?.active) return;
    setHoveredId(null);
  }, [annotations]);

  // ---------------------------------------------------------------------------
  // Selection manipulation
  // ---------------------------------------------------------------------------
  // Latest group-selection helpers for selectAnnotation({ expandGroup: true })
  // without changing selectAnnotation's stable identity (SVGAnnotationLayer's
  // pendingSelection effect depends on it).
  const groupSelectContextRef = useRef(null);
  const selectAnnotation = useCallback((index, addToSelection = false, { expandGroup = false } = {}) => {
    const ctx = expandGroup ? groupSelectContextRef.current : null;
    const gid = ctx ? getAnnotationGroupId(ctx.annotations?.objects?.[index]) : null;
    if (gid) {
      const pageCallouts = filterSelectableCallouts(ctx.callouts, ctx.isCalloutSelectable);
      const members = findGroupMembers(ctx.annotations, pageCallouts, [gid]);
      const memberIndices = members.annotationIndices.filter((mi) => ctx.canSelectAnnotationByIndex(mi));
      if (memberIndices.length > 0 || members.calloutIds.length > 0) {
        setSelectedIds((prev) => {
          const next = addToSelection ? new Set(prev) : new Set();
          memberIndices.forEach((mi) => next.add(mi));
          return next;
        });
        if (typeof ctx.onSelectedCalloutIdsChange === 'function') {
          if (addToSelection) {
            const nextCallouts = new Set(ctx.selectedCalloutIds instanceof Set ? ctx.selectedCalloutIds : []);
            members.calloutIds.forEach((cid) => nextCallouts.add(cid));
            ctx.onSelectedCalloutIdsChange(nextCallouts);
          } else {
            ctx.onSelectedCalloutIdsChange(new Set(members.calloutIds));
          }
        }
        return;
      }
    }
    setSelectedIds((prev) => {
      if (addToSelection) {
        const next = new Set(prev);
        next.add(index);
        return next;
      }
      return new Set([index]);
    });
  }, []);

  const deselectAll = useCallback(() => {
    // Keep the same empty Set: a fresh one was a real update, so every page
    // layer that mounted while you scrolled (its clear-token layout effect
    // calls this) re-rendered for nothing (KAL-371 update-depth crash).
    setSelectedIds((prev) => (prev instanceof Set && prev.size === 0 ? prev : new Set()));
    setHoveredId(null);
  }, []);

  // w53: the Survey Markers of the family selection on this page.
  const selectedMarkerCount = selectedSurveyMarkerIds instanceof Set ? selectedSurveyMarkerIds.size : 0;
  const clearSelectedMarkers = useCallback(() => {
    if (typeof onSelectedSurveyMarkerIdsChange !== 'function') return;
    if (!(selectedSurveyMarkerIds instanceof Set) || selectedSurveyMarkerIds.size === 0) return;
    onSelectedSurveyMarkerIdsChange(new Set());
  }, [onSelectedSurveyMarkerIdsChange, selectedSurveyMarkerIds]);
  const updateSelectedMarkers = useCallback((hits, op) => {
    if (typeof onSelectedSurveyMarkerIdsChange !== 'function') return;
    if (op !== 'replace' && hits.length === 0) return;
    const next = applySelectionOp(selectedSurveyMarkerIds, hits, op);
    const prev = selectedSurveyMarkerIds instanceof Set ? selectedSurveyMarkerIds : new Set();
    if (next.size === prev.size && [...next].every((id) => prev.has(id))) return;
    onSelectedSurveyMarkerIdsChange(next);
  }, [onSelectedSurveyMarkerIdsChange, selectedSurveyMarkerIds]);
  // A group move's delta for the markers: the same pointer delta, held so
  // every moved marker stays on the page (marks clamp themselves one by one).
  const clampMarkerGroupDelta = useCallback((markerIds, dx, dy) => {
    if (!Array.isArray(markerIds) || markerIds.length === 0) return { dx, dy };
    const ids = new Set(markerIds);
    const boxes = (getSurveyMarkerMembers?.() || [])
      .filter((member) => member && ids.has(String(member.id)))
      .map((member) => boxWorldBounds(member.box))
      .filter(Boolean);
    return clampNudgeDelta(boxes, dx, dy, pageWidth, pageHeight);
  }, [getSurveyMarkerMembers, pageWidth, pageHeight]);
  // w59: the page boxes of the given Survey Markers (for a group move's one
  // shared clamp).
  const getGroupMarkerBoxes = useCallback((markerIds) => {
    if (!Array.isArray(markerIds) || markerIds.length === 0) return [];
    const ids = new Set(markerIds.map(String));
    return (getSurveyMarkerMembers?.() || [])
      .filter((member) => member && ids.has(String(member.id)))
      .map((member) => boxWorldBounds(member.box))
      .filter(Boolean);
  }, [getSurveyMarkerMembers]);
  // Ids of the selected markers this page shows (only those move).
  // `movableOnly`: leave out user-locked markers (owner ruling 2026-09-28 —
  // a locked mark stays put while the rest of the selection moves).
  const getGroupMarkerIds = useCallback((options = null) => {
    if (!(selectedSurveyMarkerIds instanceof Set) || selectedSurveyMarkerIds.size === 0) return [];
    const members = getSurveyMarkerMembers?.() || [];
    return members
      .filter((member) => member && selectedSurveyMarkerIds.has(String(member.id)))
      .filter((member) => !(options?.movableOnly && member.locked))
      .map((member) => String(member.id));
  }, [selectedSurveyMarkerIds, getSurveyMarkerMembers]);

  // ---------------------------------------------------------------------------
  // Canvas audit chunk 2 — snapping. The latest page facts live in a ref so
  // the helpers below stay stable (pointer handlers read them per frame).
  // ---------------------------------------------------------------------------
  const snapEnvRef = useRef(null);
  snapEnvRef.current = {
    annotations, callouts, isCalloutSelectable, getSelectableAnnotationIndices,
    getSurveyMarkerMembers, pageWidth, pageHeight, inverseScale,
  };
  // The part of the page on screen (page units). Like Drawboard, only marks
  // you can see pull a drag, so nothing snaps to a mark scrolled out of view.
  const getVisiblePageArea = useCallback(() => {
    const svg = svgRef.current;
    if (!svg?.getBoundingClientRect || typeof window === 'undefined') return null;
    const r = svg.getBoundingClientRect();
    const l = Math.max(r.left, 0);
    const t = Math.max(r.top, 0);
    const rr = Math.min(r.right, window.innerWidth || r.right);
    const b = Math.min(r.bottom, window.innerHeight || r.bottom);
    if (!(rr > l && b > t)) return null;
    const a = screenToSVG(svg, l, t);
    const z = screenToSVG(svg, rr, b);
    return { left: Math.min(a.x, z.x), top: Math.min(a.y, z.y), width: Math.abs(z.x - a.x), height: Math.abs(z.y - a.y) };
  }, [svgRef]);
  // Marks the user can see (hidden layers / other scopes left out); null =
  // no filter known, so every mark stays a snap target.
  const visibleSnapIndexSet = useCallback(() => {
    const env = snapEnvRef.current || {};
    if (typeof env.getSelectableAnnotationIndices !== 'function') return null;
    return new Set((env.getSelectableAnnotationIndices() || []).map(Number));
  }, []);
  // The other marks a drag can snap to (boxes in page units), gathered once
  // per drag. `indices` / `calloutIds` / `markerIds` = what is being dragged.
  const collectSnapTargets = useCallback(({ indices = [], calloutIds = [], markerIds = [] } = {}) => {
    const env = snapEnvRef.current || {};
    const skipIdx = new Set((indices || []).map(Number));
    const skipCallouts = new Set((calloutIds || []).map(String));
    const skipMarkers = new Set((markerIds || []).map(String));
    const visible = getVisiblePageArea();
    const targets = [];
    const push = (box) => {
      if (box && (!visible || boxesTouch(box, visible))) targets.push(box);
    };
    const objects = env.annotations?.objects || [];
    const indexList = typeof env.getSelectableAnnotationIndices === 'function'
      ? env.getSelectableAnnotationIndices()
      : objects.map((_, i) => i);
    for (const idx of indexList || []) {
      if (skipIdx.has(Number(idx))) continue;
      const obj = objects[idx];
      if (!isSnappableMark(obj)) continue;
      push(snapBoxForMark(obj, getAnnotationWorldAABB(obj)));
    }
    for (const callout of filterSelectableCallouts(env.callouts, env.isCalloutSelectable)) {
      if (skipCallouts.has(String(callout.id))) continue;
      push(calloutSnapBox(callout, env.pageWidth, env.pageHeight));
    }
    for (const member of env.getSurveyMarkerMembers?.() || []) {
      if (!member || skipMarkers.has(String(member.id))) continue;
      push(boxWorldBounds(member.box));
    }
    return targets;
  }, [getVisiblePageArea]);
  // A move of `box` by (dx, dy): the snapped delta, and the guides to show
  // for the delta that is really shown (`shownDelta`, after the page clamp).
  // `ds.snapBox` / `ds.snapTargets` are filled once per drag by the caller.
  const snapMoveDelta = useCallback((ds, dx, dy, e) => {
    if (!ds?.snapBox || isAnnotationSnapFree(e)) return { dx, dy };
    const env = snapEnvRef.current || {};
    const off = snapMoveBox(shiftBox(ds.snapBox, dx, dy), ds.snapTargets, snapThreshold(env.inverseScale));
    return { dx: dx + off.dx, dy: dy + off.dy };
  }, []);
  const showMoveGuides = useCallback((ds, shownDx, shownDy, e) => {
    if (!ds?.snapBox || isAnnotationSnapFree(e)) {
      applySnapGuides(null);
      return;
    }
    const box = shiftBox(ds.snapBox, shownDx, shownDy);
    applySnapGuides(buildSnapGuides(box, snapFeatures(box), ds.snapTargets));
  }, [applySnapGuides]);
  // Fill ds.snapBox / ds.snapTargets for a single-mark move (once per drag).
  // Ink, highlighter and text highlights never snap (snapGuides.js).
  const ensureSingleMoveSnap = useCallback((ds) => {
    resetSnapIfNewDrag(ds);
    if (ds.snapBox !== undefined) return;
    const obj = snapEnvRef.current?.annotations?.objects?.[ds.annotationIndex];
    ds.snapBox = isSnappableMark(obj) ? snapBoxForMark(obj, getAnnotationWorldAABB(obj)) : null;
    ds.snapTargets = ds.snapBox ? collectSnapTargets({ indices: [ds.annotationIndex] }) : [];
  }, [collectSnapTargets]);
  // The same for a group move: the selection snaps by its combined frame
  // (every member's on-page box, callouts and Survey Markers included).
  const ensureGroupMoveSnap = useCallback((ds) => {
    resetSnapIfNewDrag(ds);
    if (ds.snapBox !== undefined) return;
    const env = snapEnvRef.current || {};
    const objects = env.annotations?.objects || [];
    const boxes = [];
    const indices = Object.keys(ds.groupOriginals || {});
    for (const idxStr of indices) {
      const obj = objects[Number(idxStr)];
      if (obj) boxes.push(getAnnotationWorldAABB(obj));
    }
    const calloutIds = Object.keys(ds.groupCalloutOriginals || {});
    for (const cid of calloutIds) {
      const callout = (env.callouts || []).find((c) => c && String(c.id) === String(cid));
      const box = callout ? getCalloutPageBox(callout, env.pageWidth || 1, env.pageHeight || 1) : null;
      if (box) boxes.push(box);
    }
    const markerIds = Array.isArray(ds.groupMarkerIds) ? ds.groupMarkerIds : [];
    if (markerIds.length) {
      const ids = new Set(markerIds.map(String));
      for (const member of env.getSurveyMarkerMembers?.() || []) {
        if (member && ids.has(String(member.id))) {
          const box = boxWorldBounds(member.box);
          if (box) boxes.push(box);
        }
      }
    }
    ds.snapBox = unionBox(boxes);
    ds.snapTargets = ds.snapBox ? collectSnapTargets({ indices, calloutIds, markerIds }) : [];
  }, [collectSnapTargets]);

  // UX: 2026-04-20 — multi-index selection setter. Used by App.jsx via the
  // pendingSvgSelection.annotationIndices broadcast after Ungroup so the
  // freed members stay selected as a multi-selection. Replaces the entire
  // selection (not additive) to match the post-ungroup contract.
  const selectAnnotations = useCallback((indices) => {
    if (!Array.isArray(indices) && !(indices instanceof Set)) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(indices));
  }, []);

  const isSelected = useCallback((index) => {
    return selectedIds.has(index);
  }, [selectedIds]);

  // Click hit-test gate. RULED 2026-09-28 owner: open editing + lock —
  // canSelect passes every annotation (user-locked ones included) for an
  // authenticated edit session. Original authorship survives other people's
  // edits: the serializer treats meta.authorId as write-once-on-create
  // (annotationTypeSerializers.js).
  //
  // Boot guard: when either viewerId or documentOwnerId is missing (not yet
  // threaded, or the user signed out mid-session) the gate returns true so
  // legacy behavior is byte-identical. The gate engages once both resolve.
  const canSelectAnnotationByIndex = useCallback((index) => {
    const a = annotations?.objects?.[index];
    if (!a) return false;
    if (!viewerId || !documentOwnerId) return true;
    return canSelect({ annotation: a, viewerId, documentOwnerId });
  }, [annotations, viewerId, documentOwnerId]);
  groupSelectContextRef.current = {
    annotations,
    callouts,
    isCalloutSelectable,
    canSelectAnnotationByIndex,
    onSelectedCalloutIdsChange,
    selectedCalloutIds,
  };

  // ---------------------------------------------------------------------------
  // w52 (2026-09-28) — arrow-key nudge for the current selection
  // ---------------------------------------------------------------------------
  // UX: with any marks selected on this page (shapes, ink, counters, lines,
  // callouts, Survey Markers — the whole family), each arrow press moves the
  // selection one page unit; Shift moves ten (Acrobat / Drawboard / Figma
  // convention; page units, so the step is the same at every zoom).
  //
  // w57 (2026-09-28): a burst of presses — holding a key (auto-repeat) or
  // tapping it — is shown exactly like a drag: a render-time translate
  // (setVisualTransform, flagged `nudge`) with NO store write per press, and
  // ONE save + one undo step NUDGE_IDLE_COMMIT_MS after the last press (or on
  // blur / selection change / teardown). Before w57 every press saved a 'skip'
  // preview frame, i.e. one Supabase row per auto-repeat tick (~30 rows per
  // second of a held key). Other screens get the move from that one save via
  // the live overlay, the same moment they get a drag.
  //
  // Because the store holds the burst-start pose until the commit, any other
  // input first ends the burst: a pointerdown anywhere or any non-arrow key
  // commits it synchronously (flushSync) before this layer's own handlers and
  // every listener registered after it see that input, so a click, drag,
  // Delete or Copy acts on the nudged positions. The viewer's Undo / Redo key
  // handler runs earlier, so it calls flushPendingNudges() itself.
  //
  // Locked marks (text markup, imported highlights, movement-locked and
  // user-locked marks) stay put, exactly like a drag. Never hijacks keys when:
  // nothing movable is selected on this page (arrow keys keep scrolling /
  // turning pages), focus is in an input / text area / contentEditable editor
  // or a widget that owns arrow keys, the right-click menu is open, a
  // Cmd/Ctrl/Alt chord is held, the document is read-only, or a pointer
  // gesture is in progress.
  // Drawboard: K held during a group resize also scales line widths. K is
  // the Polyline tool's key, so while a group resize runs it is taken here
  // (capture phase) and never switches the tool.
  const groupResizeLineKeyRef = useRef(false);
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!isGroupLineWidthKey(e)) return;
      const ds = dragStateRef.current;
      if (!ds?.active || ds.mode !== 'group-resize') return;
      groupResizeLineKeyRef.current = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKeyUp = (e) => {
      if (e.key === 'k' || e.key === 'K') groupResizeLineKeyRef.current = false;
    };
    const onBlur = () => { groupResizeLineKeyRef.current = false; };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  const nudgeLatestRef = useRef({});
  nudgeLatestRef.current = {
    annotations,
    callouts,
    selectedIds,
    selectedCalloutIds,
    pageWidth,
    pageHeight,
    pageNumber,
    onSaveAnnotations,
    onUpdateCalloutLive,
    onUpdateCallout,
    isCalloutSelectable,
    getSurveyMarkerMembers,
    selectedSurveyMarkerIds,
  };
  const nudgeBurstRef = useRef(null);

  const commitNudgeBurst = useCallback(({ sync = false } = {}) => {
    const burst = nudgeBurstRef.current;
    if (!burst) return;
    nudgeBurstRef.current = null;
    if (burst.timer) clearTimeout(burst.timer);
    // The preview ends in the same render as the save (no flash back).
    const clearPreview = () => setVisualTransform((prev) => (prev?.nudge ? null : prev));
    if (burst.dx === 0 && burst.dy === 0) {
      clearPreview();
      return;
    }
    const calloutEntries = Object.entries(burst.calloutOriginals);
    // Callout poses go through the callout live path ('skip' frames: the
    // first one opens the page's gesture baseline).
    const writeCalloutPoses = () => {
      const latest = nudgeLatestRef.current;
      if (typeof latest.onUpdateCalloutLive !== 'function') return;
      for (const [calloutId, original] of calloutEntries) {
        latest.onUpdateCalloutLive(calloutId, nudgeCalloutPatch(original, burst.dx, burst.dy, latest.pageWidth || 0, latest.pageHeight || 0));
      }
    };
    // Shapes (and w53 Survey Markers, same save) with checkpointPolicy
    // 'normal': one undo step — covering the callout frames above when they
    // were written first.
    const saveShapesAndMarkers = () => {
      const latest = nudgeLatestRef.current;
      if (typeof latest.onSaveAnnotations !== 'function') return;
      const hasShapes = Object.keys(burst.startObjects).length > 0;
      const markerIds = Object.keys(burst.markerBoxes || {});
      const markerFamily = markerIds.length > 0
        ? { surveyMarkerFamily: { move: { ids: markerIds, dx: burst.dx, dy: burst.dy } } }
        : null;
      if (!hasShapes && !markerFamily) return;
      const merged = hasShapes
        ? buildNudgedPage(latest.annotations, burst.startObjects, burst.dx, burst.dy)
        : null;
      // Every nudged mark deleted meanwhile and no markers: nothing to save.
      if (!merged && !markerFamily) return;
      latest.onSaveAnnotations(merged ? merged.annotations : latest.annotations, {
        source: 'object:modified',
        action: 'nudge',
        checkpointPolicy: 'normal',
        ...(markerFamily || {}),
      });
    };
    // The commit-only callout signal: records the step when no save above
    // closed it already (a no-op otherwise).
    const closeCalloutSteps = () => {
      const latest = nudgeLatestRef.current;
      if (typeof latest.onUpdateCallout !== 'function') return;
      for (const [calloutId] of calloutEntries) latest.onUpdateCallout(calloutId, {});
    };
    // A tilted group frame (persisted group rotation) rides along, as it
    // does for a group drag.
    const moveTiltedFrame = () => {
      const latest = nudgeLatestRef.current;
      const sig = computeSelectionSig(latest.selectedIds, latest.selectedCalloutIds);
      const persisted = persistedGroupTransformRef.current;
      if (persisted && persisted.selectionSig === sig) {
        setPersistedGroupTransform({
          ...persisted,
          dx: (persisted.dx || 0) + burst.dx,
          dy: (persisted.dy || 0) + burst.dy,
        });
      }
    };
    if (sync) {
      // From a native listener or the idle timer: callouts first, RENDERED
      // (flushSync) so the shape save is built on a page that already holds
      // them — shapes + callouts + markers are then ONE undo step. The final
      // render also lands before the input that ended the burst reaches the
      // rest of the app, so its handlers read the moved marks.
      if (calloutEntries.length > 0) flushSync(writeCalloutPoses);
      flushSync(() => {
        clearPreview();
        saveShapesAndMarkers();
        closeCalloutSteps();
        moveTiltedFrame();
      });
      return;
    }
    // From an effect (selection change, teardown) no synchronous render is
    // possible: the group-drag release order — correct positions, though a
    // selection mixing shapes and callouts may take one undo step per part.
    clearPreview();
    saveShapesAndMarkers();
    for (const [calloutId, original] of calloutEntries) {
      const latest = nudgeLatestRef.current;
      latest.onUpdateCalloutLive?.(calloutId, nudgeCalloutPatch(original, burst.dx, burst.dy, latest.pageWidth || 0, latest.pageHeight || 0));
      latest.onUpdateCallout?.(calloutId, {});
    }
    moveTiltedFrame();
  }, [computeSelectionSig]);

  // A selection change ends the burst (commits what already moved).
  useEffect(() => {
    commitNudgeBurst();
  }, [selectedIds, selectedCalloutIds, selectedSurveyMarkerIds, commitNudgeBurst]);

  useEffect(() => {
    if (!keyboardNudgeEnabled) return undefined;

    // w57: the burst saves NUDGE_IDLE_COMMIT_MS after the last press — but
    // never while an arrow key is still held (a slow "delay until repeat"
    // setting leaves up to ~2 s before the first auto-repeat; one hold is one
    // undo step). isNudgeKeyStillHeld stops trusting a key whose release
    // never arrived.
    const scheduleIdleCommit = (burst) => {
      if (burst.timer) clearTimeout(burst.timer);
      burst.timer = setTimeout(() => {
        if (nudgeBurstRef.current !== burst) return;
        if (isNudgeKeyStillHeld(burst, Date.now())) {
          scheduleIdleCommit(burst);
          return;
        }
        commitNudgeBurst({ sync: true });
      }, NUDGE_IDLE_COMMIT_MS);
    };

    const startBurst = () => {
      const latest = nudgeLatestRef.current;
      const startObjects = {};
      for (const index of latest.selectedIds || []) {
        const object = latest.annotations?.objects?.[index];
        if (canMoveAnnotation(object)) startObjects[index] = deepClone(object);
      }
      const calloutOriginals = {};
      const selectedCallouts = latest.selectedCalloutIds instanceof Set
        ? Array.from(latest.selectedCalloutIds)
        : (Array.isArray(latest.selectedCalloutIds) ? latest.selectedCalloutIds : []);
      for (const calloutId of selectedCallouts) {
        const callout = (latest.callouts || []).find((c) => c && String(c.id) === String(calloutId));
        if (!callout) continue;
        // Only the page that holds the callout acts (the callout selection
        // set is shared by every page's layer).
        if (latest.pageNumber != null && callout.pageNumber != null
          && Number(callout.pageNumber) !== Number(latest.pageNumber)) continue;
        if (typeof latest.isCalloutSelectable === 'function' && !latest.isCalloutSelectable(callout.id)) continue;
        if (!canMoveAnnotation(callout)) continue;
        calloutOriginals[callout.id] = {
          arrowTip: { ...(callout.arrowTip || {}) },
          knee: { ...(callout.knee || {}) },
          textBoxPosition: { ...(callout.textBoxPosition || {}) },
          textBoxWidth: callout.textBoxWidth,
          textBoxHeight: callout.textBoxHeight,
        };
      }
      // w53: selected Survey Markers on this page nudge with the rest — but
      // only as part of a family selection; a lone marker keeps the layer's
      // own nudge (it also serves markers still being placed).
      const markerBoxes = {};
      const selectedMarkers = latest.selectedSurveyMarkerIds instanceof Set ? latest.selectedSurveyMarkerIds : null;
      const familySize = (latest.selectedIds?.size || 0) + selectedCallouts.length + (selectedMarkers?.size || 0);
      if (selectedMarkers && selectedMarkers.size > 0 && familySize > 1) {
        for (const member of latest.getSurveyMarkerMembers?.() || []) {
          if (member && !member.locked && selectedMarkers.has(String(member.id))) markerBoxes[String(member.id)] = member.box;
        }
      }
      if (Object.keys(startObjects).length === 0 && Object.keys(calloutOriginals).length === 0
        && Object.keys(markerBoxes).length === 0) {
        return null;
      }
      return {
        startObjects,
        calloutOriginals,
        markerBoxes,
        // One selected shape and nothing else: preview it like a single drag
        // (its handles follow); anything more previews like a group drag.
        singleShape: (latest.selectedIds?.size || 0) === 1 && selectedCallouts.length === 0
          && !(selectedMarkers?.size > 0),
        dx: 0,
        dy: 0,
        timer: null,
        keysDown: new Set(),
      };
    };

    const onKeyDown = (e) => {
      const delta = nudgeDeltaForKey(e);
      if (!delta) {
        // Any other key (Cmd+Z, Delete, Cmd+C, a tool key) ends the burst
        // first and renders it, so that key acts on the moved marks and Undo
        // mid-burst undoes the nudge (review 2026-09-28).
        if (nudgeBurstRef.current && !isArrowKey(e.key) && e.key !== 'Shift') commitNudgeBurst({ sync: true });
        return;
      }
      if (e.defaultPrevented) return;
      if (typeof document !== 'undefined') {
        if (isTypingTarget(document.activeElement)) return;
        if (isArrowOwningPopoverOpen(document)) return;
        if (document.body?.getAttribute('data-readonly') === 'true') return;
      }
      if (dragStateRef.current?.active || marqueeStateRef.current || lassoStateRef.current) return;
      let burst = nudgeBurstRef.current;
      if (!burst) {
        burst = startBurst();
        if (!burst) return; // nothing movable here — leave the key alone
        nudgeBurstRef.current = burst;
      }
      e.preventDefault();
      e.stopPropagation();
      burst.keysDown.add(e.key);
      burst.lastKeyDownAt = Date.now();
      scheduleIdleCommit(burst);

      const latest = nudgeLatestRef.current;
      const W = latest.pageWidth || 0;
      const H = latest.pageHeight || 0;
      const boxes = [
        ...getNudgeBoxes(burst.startObjects),
        ...Object.values(burst.calloutOriginals).map((c) => getCalloutPageBox(c, W, H)),
        ...Object.values(burst.markerBoxes || {}).map((box) => boxWorldBounds(box)).filter(Boolean),
      ];
      const next = clampNudgeDelta(boxes, burst.dx + delta.dx, burst.dy + delta.dy, W, H);
      if (next.dx === burst.dx && next.dy === burst.dy) return; // pinned at the page edge
      burst.dx = next.dx;
      burst.dy = next.dy;
      setVisualTransform(nudgePreviewTransform(burst));
    };

    // Releasing a key does NOT end the burst: tapping an arrow key several
    // times in a row is one move and one Undo step (verified live 2026-09-28 —
    // committing on every release made each tap its own step). The burst ends
    // NUDGE_IDLE_COMMIT_MS after the last press, on any other key or a
    // pointerdown, on blur, on a selection change, or when the layer unmounts.
    const onKeyUp = (e) => {
      const burst = nudgeBurstRef.current;
      if (!burst || !isArrowKey(e.key)) return;
      burst.keysDown.delete(e.key);
      // the idle gap counts from the release
      if (burst.keysDown.size === 0) scheduleIdleCommit(burst);
    };
    const onPointerDown = () => {
      if (nudgeBurstRef.current) commitNudgeBurst({ sync: true });
    };
    // Deferred a microtask: a window blur can fire synchronously inside a
    // React commit (focus moved by an effect), where flushSync must not run.
    const onBlur = () => queueMicrotask(() => commitNudgeBurst({ sync: true }));
    // Undo / Redo (PDFViewer's key handler runs before this layer's
    // listeners) saves a running burst first.
    const unregisterFlush = registerPendingNudgeFlush(() => {
      if (nudgeBurstRef.current) commitNudgeBurst({ sync: true });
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
      commitNudgeBurst();
    };
  }, [keyboardNudgeEnabled, commitNudgeBurst]);

  // Align / distribute the picked marks (Nightly flag 'align-marks'). The
  // mark menu fires ARRANGE_SELECTION_EVENT with { pageNumber, op, mode };
  // the layer of that page moves each picked shape, callout and Survey
  // Marker by its own delta in one save (one Undo step), the same commit
  // order as a keyboard nudge.
  useEffect(() => {
    const onArrange = (event) => {
      const detail = event?.detail || {};
      const latest = nudgeLatestRef.current;
      if (latest.pageNumber == null || Number(detail.pageNumber) !== Number(latest.pageNumber)) return;
      if (typeof document !== 'undefined' && document.body?.getAttribute('data-readonly') === 'true') return;
      if (dragStateRef.current?.active) return;
      // A running nudge lands first, so the plan reads the moved marks.
      if (nudgeBurstRef.current) commitNudgeBurst({ sync: true });
      const W = latest.pageWidth || 0;
      const H = latest.pageHeight || 0;
      const members = [];
      const startObjects = {};
      for (const index of latest.selectedIds || []) {
        const object = latest.annotations?.objects?.[index];
        if (!canMoveAnnotation(object)) continue;
        startObjects[index] = deepClone(object);
        members.push({ kind: 'shape', key: String(index), box: getAnnotationWorldAABB(object) });
      }
      const calloutOriginals = {};
      const selectedCallouts = latest.selectedCalloutIds instanceof Set
        ? Array.from(latest.selectedCalloutIds)
        : (Array.isArray(latest.selectedCalloutIds) ? latest.selectedCalloutIds : []);
      for (const calloutId of selectedCallouts) {
        const callout = (latest.callouts || []).find((c) => c && String(c.id) === String(calloutId));
        if (!callout) continue;
        if (callout.pageNumber != null && Number(callout.pageNumber) !== Number(latest.pageNumber)) continue;
        if (typeof latest.isCalloutSelectable === 'function' && !latest.isCalloutSelectable(callout.id)) continue;
        if (!canMoveAnnotation(callout)) continue;
        const original = {
          arrowTip: { ...(callout.arrowTip || {}) },
          knee: { ...(callout.knee || {}) },
          textBoxPosition: { ...(callout.textBoxPosition || {}) },
          textBoxWidth: callout.textBoxWidth,
          textBoxHeight: callout.textBoxHeight,
        };
        calloutOriginals[callout.id] = original;
        members.push({ kind: 'callout', key: String(callout.id), box: getCalloutPageBox(original, W, H) });
      }
      const selectedMarkers = latest.selectedSurveyMarkerIds instanceof Set ? latest.selectedSurveyMarkerIds : null;
      if (selectedMarkers && selectedMarkers.size > 0) {
        for (const member of latest.getSurveyMarkerMembers?.() || []) {
          if (!member || member.locked || !selectedMarkers.has(String(member.id))) continue;
          const world = boxWorldBounds(member.box);
          if (!world) continue;
          members.push({ kind: 'marker', key: String(member.id), box: world });
        }
      }
      const boxes = members.map((m) => m.box);
      // 'move': the properties panel's typed X / Y moves every picked mark
      // by the same step (Nightly 'properties-panel').
      // Held on the page like a drag or an arrow key (pageEdgeRules.js): X 99999
      // sent the mark where nobody could see or pick it again.
      const moves = detail.op === 'move'
        ? (() => {
          const step = clampMoveDelta(boxes, Number(detail.dx), Number(detail.dy), W, H);
          return boxes.map(() => ({ dx: step.dx, dy: step.dy }));
        })()
        : detail.op === 'distribute' ? planDistribute(boxes, detail.mode) : planAlign(boxes, detail.mode);
      if (isNoopPlan(moves)) return;
      const shapeMoves = {};
      const markerMoves = {};
      const calloutPatches = [];
      members.forEach((m, i) => {
        const move = moves[i];
        if (!move || (!move.dx && !move.dy)) return;
        if (m.kind === 'shape') shapeMoves[m.key] = move;
        else if (m.kind === 'callout') {
          calloutPatches.push([m.key, nudgeCalloutPatch(calloutOriginals[m.key], move.dx, move.dy, W, H)]);
        } else if (m.kind === 'marker') {
          markerMoves[m.key] = move;
        }
      });
      const markerPatch = Object.keys(markerMoves).length > 0
        ? { surveyMarkerFamily: { moves: markerMoves } }
        : null;
      // Callouts first, rendered, so the shape save is built on a page that
      // already holds them: shapes + callouts + markers are one Undo step.
      if (calloutPatches.length > 0 && typeof latest.onUpdateCalloutLive === 'function') {
        flushSync(() => {
          for (const [calloutId, patch] of calloutPatches) latest.onUpdateCalloutLive(calloutId, patch);
        });
      }
      flushSync(() => {
        const now = nudgeLatestRef.current;
        const merged = Object.keys(shapeMoves).length > 0
          ? buildMovedPage(now.annotations, startObjects, shapeMoves)
          : null;
        if ((merged || markerPatch) && typeof now.onSaveAnnotations === 'function') {
          now.onSaveAnnotations(merged ? merged.annotations : now.annotations, {
            source: 'object:modified',
            action: detail.op === 'distribute' ? 'distribute' : detail.op === 'move' ? 'move' : 'align',
            checkpointPolicy: 'normal',
            ...(markerPatch || {}),
          });
        }
        if (typeof now.onUpdateCallout === 'function') {
          for (const [calloutId] of calloutPatches) now.onUpdateCallout(calloutId, {});
        }
      });
    };
    window.addEventListener(ARRANGE_SELECTION_EVENT, onArrange);
    return () => window.removeEventListener(ARRANGE_SELECTION_EVENT, onArrange);
  }, [commitNudgeBurst]);

  // ---------------------------------------------------------------------------
  // Pointer event handlers
  // ---------------------------------------------------------------------------

  /**
   * Click on an annotation to select it.
   * Shift-click toggles in/out of selection (for multi-select in Plan 03).
   */
  // Drawboard rule 3 (owner 2026-10-02, utils/selectModes.js
  // resolveToolPress): under Select a press on a mark (or callout) that was
  // NOT selected picks it, and a drag from there is a box / lasso select — it
  // never moves a mark that was not already selected. keepOnClick: a release
  // without travel keeps the pick that press made.
  const beginAreaSelectFromMark = useCallback((e) => {
    const startPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
    if (selectionMode === 'lasso') {
      const intent = getLassoGestureIntent(e, lassoTouchOperation, lassoTouchMode);
      applyLassoState({
        points: [{
          x: Math.max(0, Math.min(pageWidth, startPoint.x)),
          y: Math.max(0, Math.min(pageHeight, startPoint.y)),
        }],
        ...intent,
        mode: null,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
        keepOnClick: true,
      });
    } else {
      applyMarqueeState({
        startX: startPoint.x,
        startY: startPoint.y,
        endX: startPoint.x,
        endY: startPoint.y,
        shiftHeld: false,
        altHeld: false,
        active: false,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
        keepOnClick: true,
      });
    }
    try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
    e.preventDefault?.();
  }, [svgRef, selectionMode, lassoTouchOperation, lassoTouchMode, applyLassoState, applyMarqueeState, pageWidth, pageHeight]);

  const handleAnnotationPointerDown = useCallback((e, index) => {
    e.stopPropagation();
    dropForeignMarquee(e);
    if (dragStateRef.current?.active && dragStateRef.current.annotationIndex === index) {
      return;
    }
    if (typeof window !== 'undefined' && window.__LINE_BBOX_DIAG) try {
      const obj = annotations?.objects?.[index];
      diagLog('[BboxScaleDiag] annotation-pointerdown ' + JSON.stringify({
        ts: new Date().toISOString(), annotationIndex: index,
        objType: obj?.type, objTool: obj?.tool,
        shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
        alreadySelected: selectedIds?.has?.(index),
        objSnapshot: obj ? { left: obj.left, top: obj.top, width: obj.width, height: obj.height, angle: obj.angle, scaleX: obj.scaleX, scaleY: obj.scaleY, x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2 } : null,
      }));
    } catch (err) { /* swallow log errors */ }

    // Per-user delete authority click hit-test gate (2026-07-17 locked
    // model): any authenticated contributor/owner may select any annotation
    // (see canSelectAnnotationByIndex). The early-return now only fires for
    // missing objects — kept as the single entry gate so any future
    // tightening happens in ONE place. Viewers never reach this handler
    // (ReadOnlyGate blocks pointer events at the SVG root).
    if (!canSelectAnnotationByIndex(index)) {
      return;
    }

    // Tape (beta 'tape-tool', Drawboard PDF): a click under Select shows or
    // covers what is under it, as under Pan. It never picks or moves the
    // tape (a box drawn round it picks it). A drag that wanders does nothing.
    if (annotations?.objects?.[index]?.data?.tape === true && !e.shiftKey && !selectedIds?.has?.(index)) {
      const startX = e.clientX;
      const startY = e.clientY;
      const page = annotations;
      const onTapeUp = (up) => {
        window.removeEventListener('pointerup', onTapeUp, true);
        if (Math.hypot(up.clientX - startX, up.clientY - startY) > 4) return;
        onSaveAnnotations?.(toggleTapeRevealed(page, index), {
          source: 'tape:reveal', action: 'modify', checkpointPolicy: 'normal',
        });
      };
      window.addEventListener('pointerup', onTapeUp, true);
      return;
    }

    // UX: Option/Alt always subtracts, without starting a move or replacing other marks.
    if (e.altKey) {
      setSelectedIds((previous) => {
        const next = new Set(previous);
        next.delete(index);
        return next;
      });
      return;
    }

    // UX 2026-04-20: Shift + pointerdown on a single-selected committed
    // counter enters orbit mode BEFORE the multi-select Shift-click toggle
    // branch below. Without this, Shift-click always took the toggle path
    // and the orbit drag never fired. A tiny-movement threshold in the
    // pointerup branch still lets a pure Shift-click act as a multi-select
    // toggle; anything past ~3 px commits as an orbit rotation.
    const _obj_precheck = annotations?.objects?.[index];
    // w52: orbit moves AND turns the counter, so it obeys the same locks as
    // the move + rotate handles. A locked counter falls through to the plain
    // Shift-click (add to selection) below.
    if (
      e.shiftKey
      && canOrbitCounter(_obj_precheck)
      && !(selectedIds.size > 1 && selectedIds.has(index))
    ) {
      const ctm = svgRef.current?.getScreenCTM();
      const ctmInverse = ctm ? ctm.inverse() : null;
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
      const radius = (_obj_precheck.radius || 14) * Math.abs(_obj_precheck.scaleX || 1);
      const bodyX = (_obj_precheck.left || 0) + radius;
      const bodyY = (_obj_precheck.top || 0) + radius;
      const pointerAngleDeg = _obj_precheck.data.pointerAngle != null ? _obj_precheck.data.pointerAngle : 225;
      const rad = (pointerAngleDeg * Math.PI) / 180;
      const tipExtension = radius * 0.5;
      const tipDistance = radius + tipExtension;
      const tipX = bodyX + Math.cos(rad) * tipDistance;
      const tipY = bodyY + Math.sin(rad) * tipDistance;
      try { e.target.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      dragStateRef.current = {
        active: true,
        mode: 'counter-orbit',
        handleId: null,
        startSVGPoint: svgPoint,
        originalProps: null,
        annotationIndex: index,
        ctmInverse,
        anchorX: tipX,
        anchorY: tipY,
        centerX: null,
        centerY: null,
        currentResize: null,
        currentAngle: undefined,
        groupOriginals: null,
        counterRadius: radius,
        counterTipDistance: tipDistance,
        startObjects: { [index]: deepClone(_obj_precheck) },
      };
      e.preventDefault();
      return;
    }

    if (e.shiftKey) {
      // Phase 35 Plan 03 — explicit per-user delete authority gate at the
      // Shift-click toggle add site. The handler-entry gate above already
      // covers this path; this redundant check is a defense-in-depth marker
      // that documents the boundary at the actual setSelectedIds call site
      // (CONTEXT.md AC #3: non-owner Shift-click on foreign mark must not
      // add the index to the selection set). canModify short-circuits to
      // true for the document owner so this branch is byte-identical for
      // owner-role sessions.
      if (!canSelectAnnotationByIndex(index)) {
        return;
      }
      // Toggle in selection set (multi-select, Plan 03)
      setSelectedIds((prev) => {
        const next = new Set(prev);
        // UX: Shift adds; only Alt removes, matching Text Select.
        next.add(index);
        return next;
      });
      return; // Don't initiate drag on shift-click toggle
    }

    const clickedTextMarkup = annotations?.objects?.[index];
    if (clickedTextMarkup?.data?.type === 'text-markup') {
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
      const pointCandidates = getTextMarkupStackAtPoint(annotations?.objects, svgPoint);
      const candidates = pointCandidates.includes(index) ? pointCandidates : [index];
      const rangeKey = candidates.join(',');
      const previous = textMarkupCycleRef.current;
      const samePoint = previous
        && previous.rangeKey === rangeKey
        && Math.hypot(Number(e.clientX) - previous.clientX, Number(e.clientY) - previous.clientY) <= 4;
      const currentPosition = samePoint
        ? Math.max(0, candidates.indexOf(previous.selectedIndex))
        : Math.max(0, candidates.indexOf(index));
      const targetIndex = samePoint && candidates.length > 1
        ? candidates[(currentPosition + 1) % candidates.length]
        : index;
      textMarkupCycleRef.current = {
        rangeKey,
        clientX: Number(e.clientX),
        clientY: Number(e.clientY),
        selectedIndex: targetIndex,
      };
      selectAnnotation(targetIndex, false);
      onSelectedCalloutIdsChange?.(new Set());
      clearSelectedMarkers();
      dragStateRef.current = { ...dragStateRef.current, active: false };
      setVisualTransform(null);
      e.preventDefault();
      return;
    }

    const wasAlreadySelected = selectedIds.has(index);
    // Drawboard rule 7: remember whether each press found its mark already
    // selected, so a double-click can tell "selected before" from "picked by
    // the first click of this double-click".
    pressLogRef.current = [
      { key: `a:${index}`, wasSelected: wasAlreadySelected, at: Date.now(), pointerType: e.pointerType || 'mouse' },
      pressLogRef.current[0],
    ].filter(Boolean);

    // UX: 2026-04-20 — Group auto-expand-on-click (Stage 1 of the Group /
    // Ungroup design). When a plain (non-Shift) click lands on an
    // annotation that carries data.groupId AND it isn't already part of
    // the current selection, replace the selection with EVERY member of
    // that group on this page (annotations + callouts). The existing
    // multi-select chrome (outer dashed blue box with handles + per-member
    // hover-glow) then paints automatically without any new render path.
    // Skipped when the clicked annotation is already in selectedIds —
    // that path is reserved for group-move drag (handled below).
    const _clickedObj = annotations?.objects?.[index];
    const _clickedGid = getAnnotationGroupId(_clickedObj);
    if (!wasAlreadySelected && _clickedGid) {
      // w52: only callouts the page shows and lets the user pick join.
      const pageCallouts = filterSelectableCallouts(callouts, isCalloutSelectable);
      const members = findGroupMembers(annotations, pageCallouts, [_clickedGid]);
      if (members.annotationIndices.length > 0 || members.calloutIds.length > 0) {
        // Per-user delete authority filter on group expand (2026-07-17
        // locked model): the gate now admits foreign-author members too —
        // contributors select and operate on everyone's marks. The filter is
        // kept (rather than deleted) so missing/stale indices still drop and
        // so any future re-tightening lives at the shared gate.
        const ownAnnotationIndices = members.annotationIndices.filter((mi) =>
          canSelectAnnotationByIndex(mi),
        );
        setSelectedIds(new Set(ownAnnotationIndices));
        if (typeof onSelectedCalloutIdsChange === 'function') {
          onSelectedCalloutIdsChange(new Set(members.calloutIds));
        }
        clearSelectedMarkers();
        return; // group selected — no drag, no further per-shape branches.
      }
    }

    // Select if not already selected
    if (!wasAlreadySelected) {
      selectAnnotation(index, false);
    }

    // UX: Phase 19 follow-up — plain click on a NEW annotation must
    // also clear any selected callouts. Without this, a user who had
    // a shape + a callout group-selected would click a new shape and
    // see the callout remain in the selection (outer dashed box
    // spanning shape + callout). Callout pointerdown already calls
    // deselectAll() to clear annotations; this is the symmetric side.
    // Skip when clicking an already-selected annotation — that's a
    // drag-to-move, not a selection switch (group move stays intact).
    if (!wasAlreadySelected && onSelectedCalloutIdsChange) {
      onSelectedCalloutIdsChange(new Set());
    }
    // w53: the same for Survey Markers in the selection.
    if (!wasAlreadySelected) clearSelectedMarkers();

    // Drawboard rule 3 (owner 2026-10-02, utils/selectModes.js
    // resolveToolPress): under Select a press on a mark that was NOT selected
    // picks it, but a drag from there is a box / lasso select — it never moves
    // a mark that was not already selected. Drag the selection to move it.
    // Copy-drag is the exception: Ctrl / Cmd + drag on any mark copies it
    // (Visio), picked or not.
    if (!wasAlreadySelected && activeTool === 'select' && svgRef.current
      && !(onCopyDragDrop && isCopyDragEvent(e))) {
      beginAreaSelectFromMark(e);
      return;
    }

    // Initiate drag-to-move
    const obj = annotations?.objects?.[index];
    if (obj) {
      // Text markup is a range anchored to PDF text. It can change via its
      // two endpoint handles, but a body drag must never move the quads.
      // A user-locked mark (owner ruling 2026-09-28) is selected but never
      // moves — the same early stop as a movement-locked import. Grabbing it
      // inside a bigger selection still drags the REST of the selection (the
      // group move below skips locked members), like any group drag.
      const lockedMemberStartsGroupMove = isUserLocked(obj)
        && selectedIds.has(index)
        && (selectedIds.size
          + ((selectedCalloutIds instanceof Set) ? selectedCalloutIds.size
            : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds.length : 0))
          + selectedMarkerCount) > 1;
      if (obj?.data?.type === 'text-markup' || isMovementLockedAnnotation(obj)
        || (isUserLocked(obj) && !lockedMemberStartsGroupMove)) {
        dragStateRef.current = { ...dragStateRef.current, active: false };
        setVisualTransform(null);
        e.preventDefault();
        return;
      }
      if (isTransformLockedAnnotation(obj)) {
        e.preventDefault();
        return;
      }
      if (e.pointerId != null) {
        try { e.target.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
      }
      const ctm = svgRef.current?.getScreenCTM();
      const ctmInverse = ctm ? ctm.inverse() : null;
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);

      // (Counter Shift-drag orbit branch is handled at the top of this
      // callback, before the multi-select toggle early-return.)

      // Group drag: when multiple annotations are selected and clicking
      // on one that's already selected, initiate group-move (Plan 03).
      // CRITICAL per RESEARCH.md Pitfall 6: record ALL selected annotations'
      // original positions so we compute position as original + totalDelta
      // (not current + frameDelta) to prevent floating-point drift.
      // UX: 2026-04-20 v2 — also count callouts in the multi-selection so
      // the group-move trigger fires when the user has shape+callout
      // selected (previously the gate ignored callouts and shape-only
      // selections of size 1 would fall through to single-shape drag).
      const calSize = (selectedCalloutIds instanceof Set)
        ? selectedCalloutIds.size
        : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds.length : 0);
      const totalSel = selectedIds.size + calSize + selectedMarkerCount;
      if (totalSel > 1 && selectedIds.has(index)) {
        const originals = {};
        for (const selIdx of selectedIds) {
          const selObj = annotations?.objects?.[selIdx];
          // w52: same movable test the single-mark drag uses — a mark
          // locked against movement (e.g. an imported highlight) stays put
          // in a group drag too.
          if (canMoveAnnotation(selObj)) {
            // Imported paths: use bbox position (from path data), not obj.left/top
            if (isImportedPath(selObj)) {
              const selBBox = getAnnotationBBox(selObj);
              originals[selIdx] = { left: selBBox.left, top: selBBox.top };
            } else {
              originals[selIdx] = { left: selObj.left ?? 0, top: selObj.top ?? 0 };
            }
          }
        }
        // UX: 2026-04-20 — callouts in the multi-selection ride the same
        // group-move drag. Capture their normalized {arrowTip, knee,
        // textBoxPosition} at start, then live-paint + commit per-callout
        // in pointermove + pointerup (callouts use the existing
        // onUpdateCalloutLive / onUpdateCallout pipeline rather than the
        // annotation save path).
        const calloutOriginals = {};
        const calIdsArr = (selectedCalloutIds instanceof Set)
          ? Array.from(selectedCalloutIds)
          : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []);
        for (const cid of calIdsArr) {
          const c = (callouts || []).find((cc) => cc && cc.id === cid);
          if (!c || isUserLocked(c)) continue;
          calloutOriginals[cid] = {
            arrowTip: { x: c.arrowTip?.x ?? 0, y: c.arrowTip?.y ?? 0 },
            knee: { x: c.knee?.x ?? 0, y: c.knee?.y ?? 0 },
            textBoxPosition: { x: c.textBoxPosition?.x ?? 0, y: c.textBoxPosition?.y ?? 0 },
          };
        }
        dragStateRef.current = {
          active: true,
          mode: 'group-move',
          handleId: null,
          startSVGPoint: svgPoint,
          originalProps: null,
          annotationIndex: index,
          ctmInverse,
          anchorX: null,
          anchorY: null,
          centerX: null,
          centerY: null,
          currentResize: null,
          currentAngle: undefined,
          groupOriginals: originals,
          // UX: 2026-04-20 — callout originals for group-move ride-along.
          groupCalloutOriginals: calloutOriginals,
          // w53: Survey Markers ride along too.
          groupMarkerIds: getGroupMarkerIds({ movableOnly: true }),
        };
      } else {
        // Single annotation drag
        // Imported paths: derive position/size from path data bbox
        const imported = isImportedPath(obj);
        const bbox = imported ? getAnnotationBBox(obj) : null;
        dragStateRef.current = {
          active: true,
          mode: 'move',
          handleId: null,
          startSVGPoint: svgPoint,
          originalProps: {
            left: imported ? bbox.left : (obj.left ?? 0),
            top: imported ? bbox.top : (obj.top ?? 0),
            scaleX: imported ? 1 : (obj.scaleX ?? 1),
            scaleY: imported ? 1 : (obj.scaleY ?? 1),
            angle: obj.angle ?? 0,
            width: imported ? bbox.width : (obj.width ?? 0),
            height: imported ? bbox.height : (obj.height ?? 0),
          },
          annotationIndex: index,
          ctmInverse,
          anchorX: null,
          anchorY: null,
          centerX: null,
          centerY: null,
          currentResize: null,
          currentAngle: undefined,
          groupOriginals: null,
        };
        // w59: the mark's id and box as of the press (preview === save).
        ensureMoveStart(dragStateRef.current, annotations?.objects);
      }
    }
  }, [selectedIds, selectAnnotation, annotations, svgRef, isCalloutSelectable, clearSelectedMarkers, getGroupMarkerIds, selectedMarkerCount, activeTool, beginAreaSelectFromMark, dropForeignMarquee]);

  /**
   * Hover enter: show blue outline preview.
   */
  const handleAnnotationPointerEnter = useCallback((e, index) => {
    if (e?.pointerType === 'touch') return; // a finger never hovers (SUITE-RULES)
    setHoveredId(index);
  }, []);

  /**
   * Hover leave: clear hover state (only if still matching to prevent race).
   */
  const handleAnnotationPointerLeave = useCallback((e, index) => {
    setHoveredId((prev) => (prev === index ? null : prev));
  }, []);

  /**
   * Phase 19 follow-up — callout hover enter / leave. Same contract as
   * the annotation handlers but keyed by callout id (string). Wired on
   * the outer data-callout-id group in SVGAnnotationLayer so the whole
   * callout (textbox + connector + handles) counts as one hover zone.
   */
  const handleCalloutPointerEnter = useCallback((id, e) => {
    // A finger never hovers. The grips it entered go when the callout is let
    // go, so no leave came and the glow stayed (KAL-1065).
    if (e?.pointerType === 'touch') return;
    calloutHoverByPointerRef.current = Boolean(e);
    setHoveredCalloutId(id);
  }, []);
  const handleCalloutPointerLeave = useCallback((id) => {
    setHoveredCalloutId((prev) => (prev === id ? null : prev));
  }, []);
  // The same with a mouse (KAL-1053): Escape right after a grip was dragged
  // takes the grip away from under the pointer, no leave comes, and the glow
  // stayed on. The next move off the callout ends it. Pan's own hover comes
  // with no pointer event and is ended by whoever set it.
  useEffect(() => {
    if (hoveredCalloutId == null || !calloutHoverByPointerRef.current) return undefined;
    const onMove = (e) => {
      const zone = e.target?.closest?.('[data-callout-hover-zone]')?.getAttribute('data-callout-hover-zone');
      if (e.buttons || zone === String(hoveredCalloutId)) return;
      handleCalloutPointerLeave(hoveredCalloutId);
    };
    window.addEventListener('pointermove', onMove, true);
    return () => window.removeEventListener('pointermove', onMove, true);
  }, [hoveredCalloutId, handleCalloutPointerLeave]);

  /**
   * Double-click: request edit mode (Phase 10/11 mounts Canvas for editing).
   *
   * Phase 14 CALL-10: extended to hit-test data-callout-id on the event target
   * chain and fire onRequestEditMode(calloutId, 'callout') BEFORE the
   * annotation double-click logic. Callers disambiguate by checking the
   * second arg === 'callout' and route to the FabricEditCanvas callout
   * adapter path (Plan 14-03 Task 3 in App.jsx).
   */
  const handleAnnotationDoubleClick = useCallback((e, index) => {
    // UX: suppress the browser's native dblclick when a drag just ended.
    // Repro: click polygon to select, then click-and-drag to move — the
    // two pointerdowns fall inside the browser's ~300-500ms dblclick
    // window, so pointerup fires dblclick and enters edit mode on the
    // dragged shape. For a polyline, `editType` falls through to
    // 'callout' in App.jsx:26717, FabricEditCanvas mounts with a broken
    // callout adapter, and every annotation appears to vanish until the
    // user clicks away to exit edit mode. 400ms is larger than the
    // browser's dblclick window so we catch the spurious dblclick, but
    // short enough that an intentional dblclick (deliberate, after the
    // user has stopped dragging for a moment) still works.
    if (Date.now() - justDraggedAtRef.current < 400) {
      e.stopPropagation();
      return;
    }
    // Drawboard rule 7 (utils/selectModes.js resolveTextDoubleClick): a mouse
    // double-click on text that was NOT selected before it began only picks
    // it (the first click did that); double-clicking selected text, or a
    // double-tap, opens the editor. Only text boxes and callouts follow this.
    {
      const dblCalloutId = e.target?.closest?.('[data-callout-id]')?.getAttribute?.('data-callout-id');
      const key = dblCalloutId != null ? `c:${dblCalloutId}` : `a:${index}`;
      const isText = dblCalloutId != null || isTextLikeAnnotation(annotations?.objects?.[index]);
      if (isText && !e.selectionDoublePress) {
        const pickedAt = pickedAtRef.current.get(key);
        const wasSelected = pickedAt != null && Date.now() - pickedAt > DOUBLE_CLICK_PICK_MS;
        const latest = pressLogRef.current[0];
        const pointerType = (latest && latest.key === key && Date.now() - latest.at < 1000 && latest.pointerType)
          || (e.nativeEvent?.sourceCapabilities?.firesTouchEvents ? 'touch' : 'mouse');
        if (resolveTextDoubleClick({ tool: activeTool, wasSelected, pointerType }) !== 'edit') {
          e.stopPropagation();
          return;
        }
      }
    }
    // UX: Phase 14 CALL-10 — callout double-click enters edit mode via
    // FabricEditCanvas + calloutEditAdapter (see Plan 14-03 Task 3 in App.jsx).
    // Uses event-delegation via data-callout-id (same pattern as v2.2 EDIT-13
    // rotation-handle delegation) so the hit-test works even when the
    // event target is a descendant of the callout <g>.
    const calloutEl = e.target?.closest?.('[data-callout-id]');
    if (calloutEl) {
      const calloutId = calloutEl.getAttribute('data-callout-id');
      if (typeof isCalloutSelectable === 'function' && calloutId && !isCalloutSelectable(calloutId)) {
        e.stopPropagation();
        return;
      }
      // A user-locked callout's text is not edited (owner ruling 2026-09-28).
      if (calloutId && isUserLocked((callouts || []).find((c) => c && String(c.id) === String(calloutId)))) {
        e.stopPropagation();
        return;
      }
      if (calloutId && onRequestEditMode) {
        e.stopPropagation();
        // UX: fire the dispatch with 'callout' type — App.jsx disambiguates
        // by checking type === 'callout' and routes to the calloutEditAdapter
        // pipeline via handleRequestCalloutEditMode.
        // The third arg carries the client point of the double-click so the
        // caret lands where the user clicked instead of selecting the whole
        // string (Drawboard parity, 2026-09-15).
        onRequestEditMode(calloutId, 'callout', { caretAnchor: readCaretAnchor(e) });
        return;
      }
    }
    e.stopPropagation();
    const annotation = annotations?.objects?.[index];
    // A user-locked mark's text is not edited either (owner ruling
    // 2026-09-28: unlock first).
    if (isTransformLockedAnnotation(annotation) || isUserLocked(annotation)) {
      e.preventDefault();
      return;
    }
    if (onRequestEditMode && annotation) {
      onRequestEditMode(index, annotation.type, { caretAnchor: readCaretAnchor(e) });
    }
  }, [onRequestEditMode, annotations, callouts, isCalloutSelectable, activeTool]);

  /**
   * Click on empty SVG background: deselect all.
   * Only fires when clicking the SVG element itself, not a child annotation.
   *
   * Phase 14 CALL-10: extended to hit-test data-callout-id and enter the
   * new 'callout-part' drag mode. Callout clicks take precedence over empty-
   * space deselection because callouts may render across the full SVG area
   * and the SVG root catches clicks anywhere inside them.
   */
  const handleSvgPointerDown = useCallback((e) => {
    dropForeignMarquee(e);
    const activeTextRangeDrag = dragStateRef.current;
    if (
      activeTextRangeDrag?.mode === 'text-markup-horizontal'
      && activeTextRangeDrag.active
      && activeTextRangeDrag.pointerId != null
      && e.pointerId !== activeTextRangeDrag.pointerId
    ) {
      e.preventDefault();
      return 'text-markup-secondary-pointer';
    }
    // UX: Phase 14 CALL-10 — callout hit-test via data-attribute delegation.
    // Same pattern as v2.2 Phase 13 rotation-handle delegation
    // (SVGAnnotationLayer.jsx:225-340). The data-callout-* namespace is
    // distinct from data-rotation-handle so they don't collide.
    const calloutEl = e.target?.closest?.('[data-callout-id]');
    if (calloutEl) {
      const calloutId = calloutEl.getAttribute('data-callout-id');
      // w52: a hidden or space-inert callout is never picked (the layer also
      // stops painting its hit zone; this is the defence in depth).
      if (typeof isCalloutSelectable === 'function' && !isCalloutSelectable(calloutId)) {
        return;
      }
      const partEl = e.target?.closest?.('[data-callout-part]');
      // UX: default to 'whole' if the click lands on the outer <g> without
      // an explicit part marker. Defensive — every visible callout child
      // emits data-callout-part per Plan 14-01's renderCallout contract.
      let partType = partEl ? partEl.getAttribute('data-callout-part') : 'whole';

      // UX: Phase 14 whole-move triggers — (1) connector-line drag = whole,
      // (2) Cmd/Ctrl + any part = whole. Matches combined-tools
      // FabricPDFCanvas.tsx:2569-2603 dispatch-on-partType pattern and the
      // 14-CONTEXT.md Area 3 drag MVP decision.
      if (partType === 'line1' || partType === 'line2') partType = 'whole';
      if (e.metaKey || e.ctrlKey) partType = 'whole';
      // UX: Phase 15 UAT-3 (2026-04-17) — callout textbox corner handles
      // route to a dedicated resize mode. Normalize the data-callout-part
      // values textBox-tl / tr / bl / br into a single 'textBoxResize' mode
      // with the corner id captured in dragStateRef.textBoxCorner.
      let textBoxCorner = null;
      if (partType && partType.startsWith('textBox-')) {
        textBoxCorner = partType.slice('textBox-'.length);
        partType = 'textBoxResize';
      }
      // UX: clicking the inline text foreignObject is a select action, not a
      // drag — route it to 'textBox' so drag grabs the box frame but a bare
      // click still selects the callout. (Double-click edit entry runs via
      // handleAnnotationDoubleClick, not this handler.)
      if (partType === 'text') partType = 'textBox';

      // Look up the original callout by id for the drag-start snapshot
      const calloutArr = Array.isArray(callouts) ? callouts : [];
      const callout = calloutArr.find((c) => c && c.id === calloutId);
      if (!callout) {
        // Callout id not in the prop array — defensive bail-out. Don't
        // deselect — the click still belongs to the callout even if the
        // data hasn't propagated yet.
        return;
      }

      // UX: 2026-04-20 — Group-move precedence check (FIRST inside the
      // callout branch, BEFORE any selection mutation). When the clicked
      // callout is already part of a multi-selection of size ≥ 2 and Shift
      // isn't held, route the click into group-move so every member rides
      // along. This must run BEFORE the Shift / non-Shift selection
      // branches below — otherwise the non-Shift else-branch's deselectAll
      // + onSelectedCalloutIdsChange(new Set([calloutId])) wipes the
      // multi-selection's other members and the outer dashed bbox vanishes
      // mid-drag (visible symptom: shapes appear to move but the callout
      // stays put because the chrome thinks it's a solo callout drag now).
      // UX: Alt subtracts callouts without moving the rest of the selection.
      if (e.altKey) {
        const next = new Set(selectedCalloutIds || []);
        next.delete(calloutId);
        onSelectedCalloutIdsChange?.(next);
        return;
      }
      const _calCount = (selectedCalloutIds instanceof Set)
        ? selectedCalloutIds.size
        : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds.length : 0);
      const _calAlreadyIn = (selectedCalloutIds instanceof Set)
        ? selectedCalloutIds.has(calloutId)
        : (Array.isArray(selectedCalloutIds) && selectedCalloutIds.indexOf(calloutId) >= 0);
      // Drawboard rule 7 (see pressLogRef).
      pressLogRef.current = [
        { key: `c:${calloutId}`, wasSelected: _calAlreadyIn, at: Date.now(), pointerType: e.pointerType || 'mouse' },
        pressLogRef.current[0],
      ].filter(Boolean);
      // Copy-drag (Visio): Ctrl / Cmd + drag on a callout that is not in a
      // bigger selection drags it as a group move, whose drop can copy it.
      const _calCopyDrag = !e.shiftKey && partType === 'whole' && !getCalloutGroupId(callout)
        && typeof onCopyDragDropRef.current === 'function' && isCopyDragEvent(e)
        && !(_calAlreadyIn && (selectedIds.size + _calCount + selectedMarkerCount) > 1);
      // Drawboard rule 3: the same for a callout that was not selected (a
      // grouped callout still picks its whole group below).
      if (!_calCopyDrag && !e.shiftKey && !_calAlreadyIn && activeTool === 'select' && !getCalloutGroupId(callout) && svgRef.current) {
        onSelectedCalloutIdsChange?.(new Set([calloutId]));
        deselectAll();
        clearSelectedMarkers();
        e.stopPropagation();
        beginAreaSelectFromMark(e);
        return;
      }
      if (!e.shiftKey && _calAlreadyIn && (selectedIds.size + _calCount + selectedMarkerCount) > 1) {
        const ctmA = svgRef.current?.getScreenCTM();
        const ctmInverseA = ctmA ? ctmA.inverse() : null;
        const svgPointA = screenToSVG(svgRef.current, e.clientX, e.clientY);

        const annotationOriginalsCO = {};
        for (const selIdx of selectedIds) {
          const selObj = annotations?.objects?.[selIdx];
          // w52: same movable test as the single-mark drag.
          if (!canMoveAnnotation(selObj)) continue;
          if (isImportedPath(selObj)) {
            const selBBox = getAnnotationBBox(selObj);
            annotationOriginalsCO[selIdx] = { left: selBBox.left, top: selBBox.top };
          } else {
            annotationOriginalsCO[selIdx] = { left: selObj.left ?? 0, top: selObj.top ?? 0 };
          }
        }
        const calloutOriginalsCO = {};
        const calIdsArrCO = (selectedCalloutIds instanceof Set)
          ? Array.from(selectedCalloutIds)
          : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []);
        for (const cid of calIdsArrCO) {
          const c = (callouts || []).find((cc) => cc && cc.id === cid);
          if (!c || isUserLocked(c)) continue;
          calloutOriginalsCO[cid] = {
            arrowTip: { x: c.arrowTip?.x ?? 0, y: c.arrowTip?.y ?? 0 },
            knee: { x: c.knee?.x ?? 0, y: c.knee?.y ?? 0 },
            textBoxPosition: { x: c.textBoxPosition?.x ?? 0, y: c.textBoxPosition?.y ?? 0 },
          };
        }
        dragStateRef.current = {
          ...dragStateRef.current,
          active: true,
          mode: 'group-move',
          handleId: null,
          startSVGPoint: svgPointA,
          originalProps: null,
          annotationIndex: null,
          ctmInverse: ctmInverseA,
          anchorX: null, anchorY: null, centerX: null, centerY: null,
          currentResize: null, currentAngle: undefined,
          groupOriginals: annotationOriginalsCO,
          groupCalloutOriginals: calloutOriginalsCO,
          groupMarkerIds: getGroupMarkerIds({ movableOnly: true }),
          // w59: never reuse a previous drag's facts (this start spreads the old state).
          groupIds: null,
          groupBoxes: null,
        };
        try {
          diagLog('[GroupTransformDiag] callout-pointerdown-group-move ' + JSON.stringify({
            ts: new Date().toISOString(),
            calloutId,
            selectedAnnotationIds: Array.from(selectedIds || []),
            selectedCalloutIds: calIdsArrCO,
            startPointerSVG: { x: svgPointA?.x, y: svgPointA?.y },
            calloutOriginalsKeys: Object.keys(calloutOriginalsCO),
          }));
        } catch (_) {}
        try { e.target.setPointerCapture?.(e.pointerId); } catch (_) {}
        e.stopPropagation();
        setInteractionState('dragging');
        return;
      }

      // UX 2026-04-20: respect Shift-click so shape + callout can be
      // multi-selected in EITHER order. Previously clicking any callout
      // wiped the shape selection and replaced the callout set with just
      // this one, making it impossible to start with a shape and add a
      // callout via Shift-click — you always had to start with the
      // callout. Shift held now: toggle this callout into the existing
      // callout set, keep shapes. No Shift: replace (previous behavior).
      if (e.shiftKey) {
        if (onSelectedCalloutIdsChange) {
          const nextCallouts = new Set(selectedCalloutIds || []);
          // UX: Shift only adds, matching annotation and Text Select clicks.
          nextCallouts.add(calloutId);
          onSelectedCalloutIdsChange(nextCallouts);
        }
      } else {
        // UX: 2026-04-20 — Group auto-expand-on-click for callouts (callout
        // half of the same Stage 1 behavior wired into the annotation
        // pointerdown handler above). Plain (non-Shift) click on a callout
        // that already has a groupId AND is not already in the current
        // callout selection replaces both selections with every member of
        // that group on this page (annotations + callouts). This is what
        // makes clicking any one member of a group light up the whole group
        // automatically — the existing multi-select chrome paints the rest.
        const _calGid = getCalloutGroupId(callout);
        const _alreadySel = (selectedCalloutIds instanceof Set)
          ? selectedCalloutIds.has(calloutId)
          : Array.isArray(selectedCalloutIds) && selectedCalloutIds.indexOf(calloutId) >= 0;
        if (_calGid && !_alreadySel) {
          const members = findGroupMembers(
            annotations,
            filterSelectableCallouts(callouts, isCalloutSelectable),
            [_calGid],
          );
          if (members.annotationIndices.length > 0 || members.calloutIds.length > 0) {
            setSelectedIds(new Set(members.annotationIndices));
            if (onSelectedCalloutIdsChange) {
              onSelectedCalloutIdsChange(new Set(members.calloutIds));
            }
            clearSelectedMarkers();
            // Skip the normal single-callout select path below; group is
            // already selected. Drag still arms because the rest of this
            // branch executes (callout-part dragstate, etc.).
          } else if (onSelectedCalloutIdsChange) {
            // Defensive: groupId set but no other members found (orphan).
            // Fall through to normal single-callout select.
            onSelectedCalloutIdsChange(new Set([calloutId]));
            deselectAll();
            clearSelectedMarkers();
          }
        } else {
          if (onSelectedCalloutIdsChange) {
            onSelectedCalloutIdsChange(new Set([calloutId]));
          }
          deselectAll();
          clearSelectedMarkers();
        }
      }

      // A user-locked callout (owner ruling 2026-09-28) is selected but no
      // part of it drags (body, knee, tip or text-box corners).
      if (isUserLocked(callout)) {
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (_calCopyDrag && startFamilyGroupMoveRef.current?.(e, { calloutIds: [calloutId] })) {
        e.stopPropagation();
        return;
      }

      // UX: cache ctm inverse + start pointer for the pointermove branch.
      // Mirrors handleAnnotationPointerDown's pattern.
      const ctm = svgRef.current?.getScreenCTM();
      const ctmInverse = ctm ? ctm.inverse() : null;
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);

      // Snapshot the callout's normalized coords for whole-move delta math.
      // Integer-clean copy (spread) so downstream pointermove math reads
      // the original positions, not a mutable reference into React state.
      //
      // UX: Phase 15 UAT-3 — snapshot also captures textBoxWidth/Height so
      // the distance-rule validator on pointermove can compute the textbox
      // rect without a callout array lookup (onUpdateCalloutLive has mutated
      // React state by then; lookups would drift).
      const originalSnapshot = {
        arrowTip: { ...callout.arrowTip },
        knee: { ...callout.knee },
        textBoxPosition: { ...callout.textBoxPosition },
        textBoxWidth: callout.textBoxWidth,
        textBoxHeight: callout.textBoxHeight,
        // UX: 2026-05-18 — capture fontSize so the distance-rule validator can
        // extend the textbox rect by the descender buffer (fontSize * 0.35)
        // the renderer adds. Without it the bottom edge the rules measure
        // against is shorter than the box the user sees.
        fontSize: callout.style?.fontSize,
        style: { fontSize: callout.style?.fontSize },
      };
      dragStateRef.current = {
        ...dragStateRef.current,
        active: true,
        mode: 'callout-part',
        // The app's own bend goes along with the box and the tip (calloutBend.js).
        kneeFollows: partType !== 'knee' && partType !== 'whole'
          && calloutKneeFollows(callout, pageWidth || 1, pageHeight || 1),
        partType,
        textBoxCorner,           // 'tl' | 'mt' | 'tr' | 'mr' | 'br' | 'mb' | 'bl' | 'ml' | null
        calloutId,
        startSVGPoint: svgPoint,
        ctmInverse,
        originalCalloutPositions: originalSnapshot,
        // cx/cy are the routed elbow in page units. Retain the original
        // snapshot for cancellation and preserve off-center finger presses.
        kneeOrigin: partType === 'knee' && partEl?.hasAttribute('cx') && partEl.hasAttribute('cy')
          ? { x: Number(partEl.getAttribute('cx')), y: Number(partEl.getAttribute('cy')) }
          : null,
        // UX: seed the last-safe snapshot with the drag-start positions so
        // the first frame that violates a rule rolls back to the known-good
        // starting state instead of an undefined fallback.
        lastSafeCalloutPositions: {
          arrowTip: { ...callout.arrowTip },
          knee: { ...callout.knee },
          textBoxPosition: { ...callout.textBoxPosition },
        },
      };
      try { e.target.setPointerCapture?.(e.pointerId); } catch (_) { /* pointer capture optional */ }
      e.stopPropagation();
      setInteractionState('dragging');
      setActiveCalloutDrag({ id: calloutId, partType });
      return;
    }

    // Not a callout — empty-space branch.
    //
    // UX: Phase 19 follow-up — when there is a multi-selection and the
    // empty-space click lands INSIDE the group union bbox, start a
    // group-move drag instead of arming a marquee. Users expect to be
    // able to grab the group from anywhere inside its outer dashed box,
    // not only by clicking a specific member. Shift-click on empty space
    // keeps marquee semantics (union-adding a new region). Clicks outside
    // the union bbox fall through to the marquee branch below.
    const groupMarkerIdsNow = getGroupMarkerIds();
    if (
      e.target === svgRef.current &&
      activeTool === 'select' &&
      !e.shiftKey &&
      (selectedIds.size + groupMarkerIdsNow.length) > 1 &&
      annotations?.objects
    ) {
      const bboxes = [];
      for (const selIdx of selectedIds) {
        const selObj = annotations.objects[selIdx];
        if (selObj) bboxes.push(getAnnotationBBox(selObj));
      }
      // w53: selected Survey Markers widen the grab area like any member.
      for (const member of getSurveyMarkerMembers?.() || []) {
        if (!member || !groupMarkerIdsNow.includes(String(member.id))) continue;
        const bounds = boxWorldBounds(member.box);
        if (bounds) bboxes.push({ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height });
      }
      if (bboxes.length > 0) {
        const groupBBox = getGroupBBox(bboxes);
        const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
        const insideGroup =
          svgPoint.x >= groupBBox.left &&
          svgPoint.x <= groupBBox.left + groupBBox.width &&
          svgPoint.y >= groupBBox.top &&
          svgPoint.y <= groupBBox.top + groupBBox.height;
        if (insideGroup) {
          const ctm = svgRef.current?.getScreenCTM();
          const ctmInverse = ctm ? ctm.inverse() : null;
          const originals = {};
          for (const selIdx of selectedIds) {
            const selObj = annotations.objects[selIdx];
            // w52: same movable test as the single-mark drag (this path had
            // no lock check at all).
            if (!canMoveAnnotation(selObj)) continue;
            if (isImportedPath(selObj)) {
              const selBBox = getAnnotationBBox(selObj);
              originals[selIdx] = { left: selBBox.left, top: selBBox.top };
            } else {
              originals[selIdx] = { left: selObj.left ?? 0, top: selObj.top ?? 0 };
            }
          }
          dragStateRef.current = {
            active: true,
            mode: 'group-move',
            handleId: null,
            startSVGPoint: svgPoint,
            originalProps: null,
            annotationIndex: null,
            ctmInverse,
            anchorX: null,
            anchorY: null,
            centerX: null,
            centerY: null,
            currentResize: null,
            currentAngle: undefined,
            groupOriginals: originals,
            groupMarkerIds: getGroupMarkerIds({ movableOnly: true }),
          };
          try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* pointer capture optional */ }
          setInteractionState('dragging');
          e.stopPropagation();
          return;
        }
      }
    }

    // UX: Lasso starts only on bare page space. Marks, callouts, group move
    // zones, and resize handles keep the same hit paths as Rectangle Select,
    // so a lasso-made selection stays safe and fully editable.
    // Nightly 'ctrl-lasso' (Drawboard PDF Pro): under Box Select, Ctrl (Cmd
    // on a Mac) held as a mouse drag starts on bare page draws a lasso for
    // that one drag.
    const ctrlLasso = selectionMode !== 'lasso' && isCtrlLassoPress(e, ctrlLassoOn);
    // Ctrl / Cmd under Pan selects on bare page as Select would, box or lasso
    // (the layer is armed for that press, useSelectionGrabHandoff copyPress;
    // owner 2026-11-14).
    const boxesUnderPan = activeTool === 'pan' && isCopyDragEvent(e) && !e.shiftKey;
    if (e.target === svgRef.current && (activeTool === 'select' || boxesUnderPan) && (selectionMode === 'lasso' || ctrlLasso)) {
      if (e.button != null && e.button !== 0) return;
      const current = lassoStateRef.current;
      if (current && current.pointerId !== e.pointerId) {
        if (current.pointerType === 'pen' && (e.pointerType || 'mouse') === 'touch') {
          e.preventDefault();
          return 'pen-owned';
        }
        cancelLasso();
        return 'pinch-handoff';
      }
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
      const intent = getLassoGestureIntent(e, lassoTouchOperation, lassoTouchMode);
      applyLassoState({
        points: [{
          x: Math.max(0, Math.min(pageWidth, svgPoint.x)),
          y: Math.max(0, Math.min(pageHeight, svgPoint.y)),
        }],
        ...intent,
        mode: null,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
      });
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      e.preventDefault();
      return 'lasso-started';
    }

    // UX: Phase 19 — AutoCAD marquee. When the Select tool is active and
    // the click originated on the SVG root itself (truly empty space),
    // start tracking a potential marquee. The rect is NOT drawn until the
    // pointer crosses the 5 px min-drag threshold in handlePointerMove, so
    // sub-threshold clicks still behave like plain empty-space clicks and
    // fall through to the existing deselect-on-release path. Shift is
    // captured here so the release handler can decide replace vs union.
    if (e.target === svgRef.current && (activeTool === 'select' || boxesUnderPan)) {
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
      applyMarqueeState({
        startX: svgPoint.x,
        startY: svgPoint.y,
        endX: svgPoint.x,
        endY: svgPoint.y,
        shiftHeld: !!e.shiftKey,
        // UX: Phase 19 follow-up — Alt held while dragging the marquee
        // removes hits from the current selection (subtract mode). If
        // both Shift and Alt are held, Alt wins; the release handler
        // below decides replace vs union vs subtract.
        altHeld: !!e.altKey,
        active: false,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
      });
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* pointer capture optional */ }
      // Intentionally no deselectAll() here. If the user releases under
      // the threshold, handlePointerUp runs the click-style deselect.
      return;
    }

    // Not select tool (or tool didn't match) — existing deselect behavior.
    if (e.target === svgRef.current) {
      deselectAll();
      clearSelectedMarkers();
    }
  }, [svgRef, deselectAll, callouts, onSelectedCalloutIdsChange, selectedCalloutIds, activeTool, selectionMode, ctrlLassoOn, lassoTouchOperation, lassoTouchMode, applyMarqueeState, applyLassoState, cancelLasso, pageWidth, pageHeight, selectedIds, annotations, isCalloutSelectable, clearSelectedMarkers, getGroupMarkerIds, getSurveyMarkerMembers, selectedMarkerCount, beginAreaSelectFromMark, dropForeignMarquee]);

  /** The select box with its far corner at this pointer, kept on the page. */
  const marqueeAt = useCallback((mq, e) => {
    const pt = screenToSVG(svgRef.current, e.clientX, e.clientY);
    const endX = Math.max(0, Math.min(pageWidth, pt.x));
    const endY = Math.max(0, Math.min(pageHeight, pt.y));
    return {
      ...mq,
      endX,
      endY,
      active: mq.active
        || Math.abs(endX - mq.startX) >= MARQUEE_MIN_DRAG_PX
        || Math.abs(endY - mq.startY) >= MARQUEE_MIN_DRAG_PX,
    };
  }, [svgRef, pageWidth, pageHeight]);

  /**
   * Pointer move on root SVG: update visual transform during drag.
   * Uses CACHED ctmInverse from drag start (per RESEARCH.md Pitfall 1).
   */
  const handlePointerMove = useCallback((e) => {
    const lasso = lassoStateRef.current;
    if (lasso) {
      if (e.pointerId !== lasso.pointerId) return;
      const sourceEvents = getLassoPointerSamples(e);
      const nextPoints = [...lasso.points];
      for (const sourceEvent of sourceEvents) {
        const raw = screenToSVG(svgRef.current, sourceEvent.clientX, sourceEvent.clientY);
        const point = {
          x: Math.max(0, Math.min(pageWidth, raw.x)),
          y: Math.max(0, Math.min(pageHeight, raw.y)),
        };
        if (shouldSampleLassoPoint(nextPoints.at(-1), point, inverseScale)) nextPoints.push(point);
        if (nextPoints.length >= 2048) break;
      }
      if (nextPoints.length === lasso.points.length) return;
      applyLassoState({
        ...lasso,
        points: nextPoints,
        mode: lasso.mode || getLassoModeFromTrail(nextPoints),
      });
      e.preventDefault();
      return;
    }
    // UX: Phase 19 — marquee update path. When a marquee is tracking,
    // update the end point, clamp to the page's viewBox (so the rect
    // can't escape the page), and flip `active` once we cross the 5 px
    // min-drag threshold. Short-circuits before annotation drag math.
    const mq = marqueeStateRef.current;
    if (mq && (mq.pointerId == null || mq.pointerId === e.pointerId)) {
      const next = marqueeAt(mq, e);
      if (next.active) clearDragTextSelection();
      applyMarqueeState(next);
      return;
    }

    const ds = dragStateRef.current;
    if (!ds.active) return;
    if (ds.mode === 'text-markup-horizontal' && e.pointerId !== ds.pointerId) return;

    // KAL-75 (G4): locked/read-only documents — a drag gesture must never
    // mutate geometry. Disarm in place: pointer-up then takes its non-drag
    // (click-style) path and commits nothing. Selection itself stays live
    // (copy is a read affordance).
    if (document.body.getAttribute('data-readonly') === 'true') {
      dragStateRef.current.active = false;
      return;
    }
    if (!ds.diagGestureId) {
      const targetObj = annotations?.objects?.[ds.annotationIndex];
      ds.diagGestureId = beginAnnotationGesture({
        surface: 'SVGAnnotationLayer',
        tool: activeTool || targetObj?.tool || targetObj?.data?.type || targetObj?.type || null,
        type: targetObj?.data?.type || targetObj?.type || (ds.calloutId ? 'callout' : 'annotation'),
        action: ds.mode,
        annotationId: ds.calloutId || targetObj?.id || targetObj?.data?.id || ds.annotationIndex,
        pointerDown: true,
      });
    }
    markAnnotationPreviewFrame(ds.diagGestureId, {
      action: ds.mode,
      handleId: ds.handleId || null,
      partType: ds.partType || null,
    });

    // Convert current pointer position to SVG coords using CACHED ctmInverse
    const pt = new DOMPoint(e.clientX, e.clientY);
    const svgPoint = ds.ctmInverse
      ? pt.matrixTransform(ds.ctmInverse)
      : screenToSVG(svgRef.current, e.clientX, e.clientY);

    if (ds.mode === 'move') {
      const dx = svgPoint.x - ds.startSVGPoint.x;
      const dy = svgPoint.y - ds.startSVGPoint.y;
      // UX 2026-04-20: mid-drag Shift on a counter swaps to orbit mode,
      // matching the creation-time "slide → Shift-twist → slide" pattern.
      // Commit the accumulated move as a 'skip' checkpoint so the counter
      // snaps to the dragged-to spot (no visible jump) and compute the tip
      // from the new body center as the orbit anchor.
      const mvObj = annotations?.objects?.[ds.annotationIndex];
      if (e.shiftKey && canOrbitCounter(mvObj)) {
        const radius = (mvObj.radius || 14) * Math.abs(mvObj.scaleX || 1);
        const newLeft = (ds.originalProps?.left ?? mvObj.left ?? 0) + dx;
        const newTop = (ds.originalProps?.top ?? mvObj.top ?? 0) + dy;
        const bodyX = newLeft + radius;
        const bodyY = newTop + radius;
        const pointerAngleDeg = mvObj.data.pointerAngle != null ? mvObj.data.pointerAngle : 225;
        const rad = (pointerAngleDeg * Math.PI) / 180;
        const tipExtension = radius * 0.5;
        const tipDistance = radius + tipExtension;
        const tipX = bodyX + Math.cos(rad) * tipDistance;
        const tipY = bodyY + Math.sin(rad) * tipDistance;
        const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
        const targetObj = updatedAnnotations.objects?.[ds.annotationIndex];
        if (targetObj) {
          targetObj.left = newLeft;
          targetObj.top = newTop;
          ds.currentAnnotations = updatedAnnotations;
          setVisualTransform({
            id: ds.annotationIndex,
            dx: 0,
            dy: 0,
            previewObjects: { [ds.annotationIndex]: targetObj },
          });
        }
        ds.mode = 'counter-orbit';
        ds.startObjects = { [ds.annotationIndex]: deepClone(mvObj) };
        ds.anchorX = tipX;
        ds.anchorY = tipY;
        ds.counterRadius = radius;
        ds.counterTipDistance = tipDistance;
        setVisualTransform(null);
        setInteractionState('rotating');
        return;
      }
      // Visual-only update via state (no annotation data mutation during drag).
      // w59: the preview shows the SAME page-clamped delta the release saves
      // (utils/moveCommit.js), so the mark never jumps when it is let go.
      ensureMoveStart(ds, annotations?.objects);
      // Canvas audit chunk 2: edges / centres pull to other marks within
      // 6 screen px (Alt = free); the release saves the same snapped delta.
      ensureSingleMoveSnap(ds);
      const copyDrag = resolveCopyDrag(ds, e);
      // Owner after Test 46: a mark that may change pages follows the pointer
      // off its page (clipped) and jumps to the next page once fully off.
      if (crossPageMove.preview(ds, e, annotations?.objects, ds.orbitBase ? null : (pdx, pdy, away) => {
        if (away) {
          applySnapGuides(null);
          return { dx: pdx, dy: pdy };
        }
        const snapped = snapMoveDelta(ds, pdx, pdy, e);
        showMoveGuides(ds, snapped.dx, snapped.dy, e);
        return snapped;
      }, copyDrag)) {
        setInteractionState('dragging');
        return;
      }
      const snappedMove = ds.orbitBase ? { dx, dy } : snapMoveDelta(ds, dx, dy, e);
      const shown = clampMoveDelta(ds.moveBoxes, snappedMove.dx, snappedMove.dy, pageWidth, pageHeight);
      if (ds.orbitBase) applySnapGuides(null);
      else showMoveGuides(ds, shown.dx, shown.dy, e);
      if (ds.orbitBase) {
        // After a Shift-orbit the stored counter is still the pre-orbit one:
        // draw the orbited pose moved by the same delta the release saves.
        setVisualTransform({
          id: ds.annotationIndex,
          dx: 0,
          dy: 0,
          previewObjects: {
            [ds.annotationIndex]: {
              ...ds.orbitBase,
              left: (ds.orbitBase.left ?? 0) + shown.dx,
              top: (ds.orbitBase.top ?? 0) + shown.dy,
            },
          },
        });
      } else {
        // copy: the mark is also drawn where it stays (SVGAnnotationLayer).
        setVisualTransform({ id: ds.annotationIndex, dx: shown.dx, dy: shown.dy, copy: copyDrag });
      }
      setInteractionState('dragging');
    } else if (ds.mode === 'counter-orbit') {
      // UX 2026-04-20: releasing Shift mid-orbit swaps back to move mode.
      // Commit the current orbit pose as 'skip' so obj.left/top reflect
      // the swung body, then start a fresh move drag from here — no jump.
      if (!e.shiftKey) {
        const orbObj = ds.currentAnnotations?.objects?.[ds.annotationIndex]
          || annotations?.objects?.[ds.annotationIndex];
        if (orbObj?.data?.type === 'counter') {
          ds.mode = 'move';
          // w59: the move restarts from the orbited pose — its box for the
          // page clamp, and the pose itself so the preview draws what the
          // release saves (the orbit is not in the store yet).
          ds.moveBoxes = [getAnnotationBBox(orbObj)];
          ds.orbitBase = deepClone(orbObj);
          ds.startSVGPoint = { x: svgPoint.x, y: svgPoint.y };
          ds.originalProps = {
            left: orbObj.left ?? 0,
            top: orbObj.top ?? 0,
            scaleX: orbObj.scaleX ?? 1,
            scaleY: orbObj.scaleY ?? 1,
            angle: orbObj.angle ?? 0,
            width: orbObj.width ?? 0,
            height: orbObj.height ?? 0,
          };
          setVisualTransform({ id: ds.annotationIndex, dx: 0, dy: 0 });
          setInteractionState('dragging');
          return;
        }
      }
      // Shift is still held — run the orbit math.
      const odx = svgPoint.x - ds.anchorX;
      const ody = svgPoint.y - ds.anchorY;
      const odist = Math.hypot(odx, ody);
      if (odist < 0.001) {
        setInteractionState('rotating');
        return;
      }
      const dirX = odx / odist;
      const dirY = ody / odist;
      const newBodyX = ds.anchorX + ds.counterTipDistance * dirX;
      const newBodyY = ds.anchorY + ds.counterTipDistance * dirY;
      const newAngleDeg = ((Math.atan2(-dirY, -dirX) * 180 / Math.PI) + 360) % 360;
      const updatedAnnotations = cloneAnnotations(ds.currentAnnotations || annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects?.[ds.annotationIndex];
      if (targetObj) {
        targetObj.left = newBodyX - ds.counterRadius;
        targetObj.top = newBodyY - ds.counterRadius;
        targetObj.data = { ...(targetObj.data || {}), pointerAngle: newAngleDeg };
        ds.currentAnnotations = updatedAnnotations;
        setVisualTransform({
          id: ds.annotationIndex,
          dx: 0,
          dy: 0,
          previewObjects: { [ds.annotationIndex]: targetObj },
        });
      }
      setInteractionState('rotating');
    } else if (ds.mode === 'group-move') {
      // Group drag: compute totalDelta from start (not frameDelta) to prevent drift.
      // w59: clamped as one rigid piece — the preview shows exactly the delta
      // the release saves (utils/moveCommit.js).
      ensureGroupMoveStart(ds, {
        objects: annotations?.objects,
        callouts,
        pageWidth,
        pageHeight,
        markerBoxes: getGroupMarkerBoxes(ds.groupMarkerIds),
      });
      // Canvas audit chunk 2: the selection snaps as one by its combined frame.
      ensureGroupMoveSnap(ds);
      const copyDrag = resolveCopyDrag(ds, e);
      if (crossPageMove.preview(ds, e, annotations?.objects, (pdx, pdy, away) => {
        if (away) {
          applySnapGuides(null);
          return { dx: pdx, dy: pdy };
        }
        const snapped = snapMoveDelta(ds, pdx, pdy, e);
        showMoveGuides(ds, snapped.dx, snapped.dy, e);
        return snapped;
      }, copyDrag)) {
        setInteractionState('dragging');
        return;
      }
      const snappedGroup = snapMoveDelta(ds, svgPoint.x - ds.startSVGPoint.x, svgPoint.y - ds.startSVGPoint.y, e);
      const { dx, dy } = clampMoveDelta(
        ds.groupBoxes,
        snappedGroup.dx,
        snappedGroup.dy,
        pageWidth,
        pageHeight,
      );
      showMoveGuides(ds, dx, dy, e);
      // UX: 2026-04-20 v2 — callouts now ride the same render-time
      // translate as annotations via affectedCalloutIds. This kills the
      // visible lag where callouts trailed behind shapes because their
      // setCallouts-driven live updates had to round-trip through App.jsx
      // every frame. Now the renderer wraps each affected callout in a
      // translate transform synchronously, identical to annotations.
      // Commit happens once on pointerup.
      const affectedCalloutIdsSet = ds.groupCalloutOriginals
        ? new Set(Object.keys(ds.groupCalloutOriginals))
        : null;
      setVisualTransform({
        id: 'group', // special sentinel for group drag
        dx, dy,
        copy: copyDrag,
        affectedIds: new Set(Object.keys(ds.groupOriginals).map(Number)),
        affectedCalloutIds: affectedCalloutIdsSet,
        // w53: Survey Markers in the selection ride the same translate
        // (held on the page).
        affectedMarkerIds: Array.isArray(ds.groupMarkerIds) && ds.groupMarkerIds.length
          ? new Set(ds.groupMarkerIds)
          : null,
        // w59: the markers ride the same (already clamped) delta.
        markerDelta: Array.isArray(ds.groupMarkerIds) && ds.groupMarkerIds.length
          ? { dx, dy }
          : null,
      });
      // Throttled diag — same 120ms cadence as group rotate/resize.
      const nowMs3 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const lastLog3 = ds.lastGroupMoveLogAt || 0;
      if (!lastLog3 || nowMs3 - lastLog3 >= 120) {
        ds.lastGroupMoveLogAt = nowMs3;
        try {
          diagLog('[GroupTransformDiag] move ' + JSON.stringify({
            ts: new Date().toISOString(),
            pointerSVG: { x: svgPoint.x, y: svgPoint.y },
            pageDelta: { x: dx, y: dy },
            annotationIds: Object.keys(ds.groupOriginals || {}),
            calloutIds: ds.groupCalloutOriginals ? Object.keys(ds.groupCalloutOriginals) : [],
          }));
        } catch (_) {}
      }
      setInteractionState('dragging');
    } else if (ds.mode === 'group-rotate' && ds.groupMemberOriginals && ds.groupUnionOriginal) {
      // UX: 2026-04-20 — Group rotation. Each member's CENTER orbits around
      // the union bbox center by the live deltaAngle, AND each member's own
      // angle picks up the same delta so the whole group rotates as a rigid
      // frame. Counter pin: data.pointerAngle also picks up the delta so
      // the nub rotates with the group exactly like a regular shape (per
      // user spec 2026-04-20). Lines: endpoints + curvature midpoint
      // rotated around the same pivot.
      const cur = normalizeAngle(Math.atan2(svgPoint.y - ds.centerY, svgPoint.x - ds.centerX));
      let delta = cur - (ds.groupStartAngle || 0);
      // Canvas audit chunk 3: the same feel as one mark — the group's turn
      // (from where the drag began) pulls to quarter turns within 4°; Shift
      // = hard 15° steps; Alt = free.
      delta = snapRotationDegrees(delta, { shift: e.shiftKey, free: isSnapFreeModifier(e) });
      const rad = (delta * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const pivotX = ds.centerX;
      const pivotY = ds.centerY;

      const updatedAnnotations = cloneAnnotations(annotations, Object.keys(ds.groupMemberOriginals));
      for (const idxStr of Object.keys(ds.groupMemberOriginals)) {
        const idx = Number(idxStr);
        const orig = ds.groupMemberOriginals[idxStr];
        const target = updatedAnnotations.objects?.[idx];
        if (!target || !orig) continue;
        const objType = orig.objType;

        // Helper: rotate a single point around (pivotX, pivotY) by delta.
        const rotPt = (x, y) => {
          const dx_ = x - pivotX;
          const dy_ = y - pivotY;
          return { x: pivotX + dx_ * cos - dy_ * sin, y: pivotY + dx_ * sin + dy_ * cos };
        };

        if (objType === 'line') {
          // Turn the line's drawn ends and bend (lineWorldPoints), then
          // write them back in the drawn-line form with no turn of its own.
          if (orig.linePoints) {
            const { p1, p2, mid } = orig.linePoints;
            Object.assign(target, packLineWorldPoints(rotPt(p1.x, p1.y), rotPt(p2.x, p2.y)));
            if (mid) {
              const m = rotPt(mid.x, mid.y);
              target.data = { ...(target.data || {}), midpoint: { x: m.x, y: m.y } };
            }
          }
        } else if (orig.dataType === 'counter') {
          // Counter pin: bubble center is at (left + radius, top + radius).
          const r = (orig.radius || 14) * Math.abs(orig.scaleX || 1);
          const ctrX = orig.left + r;
          const ctrY = orig.top + r;
          const newCtr = rotPt(ctrX, ctrY);
          target.left = newCtr.x - r;
          target.top = newCtr.y - r;
          // Nub rotates with the group — add delta to data.pointerAngle.
          // pointerAngle is in 3-o'clock-based degrees (0 = right, 90 = down).
          // Group delta is in same units, just add and normalize.
          const basePa = orig.pointerAngle != null ? orig.pointerAngle : 225;
          target.data = { ...(target.data || {}), pointerAngle: ((basePa + delta) % 360 + 360) % 360 };
        } else {
          // Generic shape (rect, ellipse, circle, text, image, polygon,
          // imported path, etc.): orbit each shape's RENDERER rotation
          // pivot around the union center by delta, then translate the
          // shape by (newPivot - origPivot). The renderer rotation pivot
          // (captured as rotPivotX/Y) is what the shape spins around when
          // obj.angle changes, so making the orbit math use that exact
          // point keeps the rigid-frame motion clean for already-rotated
          // shapes (where the visible AABB center and the renderer pivot
          // differ). obj.angle picks up the delta the same way a single-
          // shape rotate would.
          const newPiv = rotPt(orig.rotPivotX, orig.rotPivotY);
          const dx = newPiv.x - orig.rotPivotX;
          const dy = newPiv.y - orig.rotPivotY;
          target.left = orig.left + dx;
          target.top = orig.top + dy;
          target.angle = ((orig.angle || 0) + delta);
        }
      }

      // Survey Markers turn with the group: each box's centre orbits the
      // pivot and its own angle takes the same turn.
      const markerPreviews = {};
      for (const [id, bounds] of Object.entries(ds.groupMarkerResizeOriginals || {})) {
        const cx = bounds.x + bounds.width / 2 - pivotX;
        const cy = bounds.y + bounds.height / 2 - pivotY;
        const turned = ((((bounds.angle || 0) + delta) % 360) + 540) % 360 - 180;
        markerPreviews[id] = {
          ...bounds,
          x: pivotX + cx * cos - cy * sin - bounds.width / 2,
          y: pivotY + cx * sin + cy * cos - bounds.height / 2,
          angle: turned === -180 ? 180 : turned,
        };
      }
      ds.currentMarkerBounds = markerPreviews;

      ds.currentAnnotations = updatedAnnotations;
      ds.currentAngle = delta;
      // UX: 2026-04-20 v2 — broadcast group-rotate state so the multi-
      // select chrome can render its outer dashed bbox as a RIGID FRAME
      // rotating with the shapes. Without this, the bbox kept being
      // recomputed each render from the union of member world AABBs —
      // which grows as shapes rotate — making the bbox stretch instead
      // of rotate. Now the renderer reads visualTransform.groupRotate
      // and applies a single rotate transform to the snapshot bbox
      // (same trick as single-shape rotate via SVGSelectionOverlay).
      setVisualTransform({
        id: 'group',
        dx: 0, dy: 0,
        groupRotate: {
          angle: delta,
          pivotX,
          pivotY,
          snapshotBbox: ds.groupUnionOriginal,
        },
        previewObjects: buildPreviewObjects(updatedAnnotations, ds.groupMemberOriginals),
        ...(Object.keys(markerPreviews).length > 0 ? { markerPreviews } : {}),
      });
      setInteractionState('rotating');

      // Throttled diag — 120ms cadence so user gets a few snapshots per drag
      // without flooding the log buffer.
      const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const lastLog = ds.lastGroupRotLogAt || 0;
      if (!lastLog || nowMs - lastLog >= 120) {
        ds.lastGroupRotLogAt = nowMs;
        try {
          diagLog('[GroupTransformDiag] rotate-move ' + JSON.stringify({
            ts: new Date().toISOString(),
            pointerSVG: { x: svgPoint.x, y: svgPoint.y },
            currentAngleDeg: cur,
            startAngleDeg: ds.groupStartAngle,
            deltaDeg: delta,
            pivot: { x: pivotX, y: pivotY },
            shiftSnap: !!e.shiftKey,
            memberSnapshots: Object.keys(ds.groupMemberOriginals).reduce((acc, idxStr) => {
              const idx = Number(idxStr);
              const t = updatedAnnotations.objects?.[idx];
              if (!t) return acc;
              acc[idx] = {
                left: t.left, top: t.top, angle: t.angle,
                x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2,
                pointerAngle: t.data?.pointerAngle,
              };
              return acc;
            }, {}),
          }));
        } catch (_) {}
      }
    } else if (ds.mode === 'group-resize' && ds.groupMemberOriginals && ds.groupUnionOriginal) {
      // UX: 2026-04-20 — Group resize. Anchor at the opposite corner/edge
      // from the dragged handle. Compute (sx, sy) by comparing the live
      // pointer-to-anchor distance against the original handle-to-anchor
      // distance along each axis. Each member's center scales relative to
      // the anchor, and each member's geometry (width/height/scale) scales
      // by the same factor so the layout stays consistent — exactly like
      // each shape had its own bbox getting the same stretch.
      //
      // UX: 2026-04-21 v7 — When the group has a persisted rotation, do
      // all scale math in the ROTATED FRAME'S LOCAL axes, not the world
      // axes. Otherwise dragging the tilted "middle-right" handle would
      // scale the shapes along world X, which visually looks like the
      // group gets dragged sideways while stretching. We rotate the
      // pointer + anchor + each shape's captured center into the frame's
      // local (un-rotated) space, compute the scale there, then rotate
      // the resulting center back to world. Shape scaleX/Y multipliers
      // ride along as before — correct when each shape rotated with the
      // group, imperfect but tolerable when a member had its own pre-
      // rotation relative to the group.
      const persist = ds.groupResizePersist || null;
      const hasPersistRot = !!(persist && persist.angle);
      const rad = hasPersistRot ? (persist.angle * Math.PI) / 180 : 0;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const toLocal = (px, py) => {
        if (!hasPersistRot) return { x: px, y: py };
        const dx = px - persist.pivotX;
        const dy = py - persist.pivotY;
        return {
          x: persist.pivotX + dx * cosR + dy * sinR,
          y: persist.pivotY - dx * sinR + dy * cosR,
        };
      };
      const toWorld = (lx, ly) => {
        if (!hasPersistRot) return { x: lx, y: ly };
        const dx = lx - persist.pivotX;
        const dy = ly - persist.pivotY;
        return {
          x: persist.pivotX + dx * cosR - dy * sinR,
          y: persist.pivotY + dx * sinR + dy * cosR,
        };
      };

      const u = ds.groupUnionOriginal;
      // Drawboard: Alt grows the frame from its centre, like one mark.
      const fromCentre = !!e.altKey;
      const ax = fromCentre ? u.cx : ds.anchorX;
      const ay = fromCentre ? u.cy : ds.anchorY;

      // Reference frame for computing sx/sy. When a persisted rotation
      // exists, the "original handle" + "anchor" live on the tilted frame
      // in world coords; their LOCAL positions are the un-rotated frame's
      // edges. Compute in local so the ratio is axis-aligned in that
      // frame.
      const anchorLocal = toLocal(ax, ay);
      const pointerLocal = toLocal(svgPoint.x, svgPoint.y);

      // Original handle position relative to anchor along each local axis.
      // For a persisted-rotation resize, rebuild the un-rotated frame's
      // edges from the captured snapshot (centered on pivot, snap dims).
      let origHx;
      let origHy;
      if (hasPersistRot) {
        const halfW = persist.snapW / 2;
        const halfH = persist.snapH / 2;
        const handleOffset = {
          tl: { x: -halfW, y: -halfH }, tr: { x: halfW, y: -halfH },
          bl: { x: -halfW, y: halfH },  br: { x: halfW, y: halfH },
          ml: { x: -halfW, y: 0 },      mr: { x: halfW, y: 0 },
          mt: { x: 0, y: -halfH },      mb: { x: 0, y: halfH },
        }[ds.handleId] || { x: halfW, y: 0 };
        origHx = persist.pivotX + handleOffset.x;
        origHy = persist.pivotY + handleOffset.y;
      } else {
        // Un-rotated path: original handle lives at the world-axis edge.
        const handleWorld = {
          tl: { x: u.left, y: u.top },     tr: { x: u.right, y: u.top },
          bl: { x: u.left, y: u.bottom },  br: { x: u.right, y: u.bottom },
          ml: { x: u.left, y: (u.top + u.bottom) / 2 },
          mr: { x: u.right, y: (u.top + u.bottom) / 2 },
          mt: { x: (u.left + u.right) / 2, y: u.top },
          mb: { x: (u.left + u.right) / 2, y: u.bottom },
        }[ds.handleId] || { x: u.right, y: (u.top + u.bottom) / 2 };
        origHx = handleWorld.x;
        origHy = handleWorld.y;
      }
      const origDx = (origHx - anchorLocal.x) || 1;
      const origDy = (origHy - anchorLocal.y) || 1;
      // Affected axes per handle ID.
      const affectsX = handleAffectsX(ds.handleId);
      const affectsY = handleAffectsY(ds.handleId);
      const keepProportions = e.shiftKey || !!ds.groupResizeKeepsProportions;
      // Live pointer offsets in LOCAL coords (sign preserves drag direction).
      let liveDx = pointerLocal.x - anchorLocal.x;
      let liveDy = pointerLocal.y - anchorLocal.y;
      // Canvas audit chunk 2: an upright group's dragged edge(s) pull to
      // other marks' edges within 6 screen px (not with Shift or Alt).
      const groupResizeSnapOn = !hasPersistRot && !keepProportions && !e.altKey;
      if (groupResizeSnapOn) {
        resetSnapIfNewDrag(ds);
        if (ds.resizeSnapTargets === undefined) {
          ds.resizeSnapTargets = collectSnapTargets({ indices: Object.keys(ds.groupMemberOriginals) });
        }
        const off = findSnapOffset({
          x: affectsX ? [{ kind: 'edge', value: anchorLocal.x + liveDx }] : [],
          y: affectsY ? [{ kind: 'edge', value: anchorLocal.y + liveDy }] : [],
        }, ds.resizeSnapTargets, snapThreshold(inverseScale));
        liveDx += off.dx;
        liveDy += off.dy;
      }
      // Drawboard rules + tldraw's tilted-mark rule (utils/groupResize.js):
      // an edge scales one axis; Shift, a photo, text (not from a side) or a
      // mark tilted off a right angle keeps the proportions, following the
      // bigger move. Past the fixed side the group flips (owner 2026-11-03:
      // every mark flips), and no member gets thinner than 4 page units (or
      // its own size) on the way through.
      const { sx, sy } = resolveGroupResizeScale({
        handleId: ds.handleId,
        sx: origDx === 0 ? 1 : liveDx / origDx,
        sy: origDy === 0 ? 1 : liveDy / origDy,
        keepProportions,
        minScaleX: ds.groupResizeMinScale?.minScaleX || 0,
        minScaleY: ds.groupResizeMinScale?.minScaleY || 0,
      });

      // Helper: take a WORLD point (wx, wy), rotate into local frame, scale
      // around the LOCAL anchor by (sx, sy), then rotate back to world.
      // For un-rotated groups this collapses to the pre-v7 world-axis math.
      const scalePoint = (wx, wy) => {
        const loc = toLocal(wx, wy);
        const scaledX = anchorLocal.x + (loc.x - anchorLocal.x) * sx;
        const scaledY = anchorLocal.y + (loc.y - anchorLocal.y) * sy;
        return toWorld(scaledX, scaledY);
      };
      const transformedOrigin = scalePoint(0, 0);
      const transformedUnitX = scalePoint(1, 0);
      const transformedUnitY = scalePoint(0, 1);
      const groupPageMatrix = [
        transformedUnitX.x - transformedOrigin.x,
        transformedUnitX.y - transformedOrigin.y,
        transformedUnitY.x - transformedOrigin.x,
        transformedUnitY.y - transformedOrigin.y,
        transformedOrigin.x,
        transformedOrigin.y,
      ];

      const scaleLineWidths = groupResizeLineKeyRef.current;
      const updatedAnnotations = cloneAnnotations(annotations, Object.keys(ds.groupMemberOriginals));
      for (const idxStr of Object.keys(ds.groupMemberOriginals)) {
        const idx = Number(idxStr);
        const orig = ds.groupMemberOriginals[idxStr];
        const target = updatedAnnotations.objects?.[idx];
        if (!target || !orig) continue;
        const objType = orig.objType;

        if (objType === 'path' && Array.isArray(target.path)) {
          const sourcePath = annotations?.objects?.[idx] || target;
          Object.assign(
            target,
            rebuildResizedPaperInk(
              applyPageAffineToInkObject(
                sourcePath,
                groupPageMatrix,
              ),
              sourcePath,
            ),
          );
        } else if (objType === 'line') {
          // Scale the line's drawn ends and bend (lineWorldPoints), then
          // write them back in the drawn-line form with no turn of its own.
          if (orig.linePoints) {
            const { p1, p2, mid } = orig.linePoints;
            Object.assign(target, packLineWorldPoints(scalePoint(p1.x, p1.y), scalePoint(p2.x, p2.y)));
            if (mid) {
              const mp = scalePoint(mid.x, mid.y);
              target.data = { ...(target.data || {}), midpoint: { x: mp.x, y: mp.y } };
            }
          }
        } else if (orig.dataType === 'counter') {
          // Counter pin: scale center position; scale radius by uniform avg
          // (counter is circular, so non-uniform scale would break the
          // bubble). Nub direction unchanged.
          const r = (orig.radius || 14) * Math.abs(orig.scaleX || 1);
          const ctrX = orig.left + r;
          const ctrY = orig.top + r;
          const newCtr = scalePoint(ctrX, ctrY);
          const radScale = Math.max(0.05, (Math.abs(sx) + Math.abs(sy)) / 2);
          const newR = (orig.radius || 14) * Math.abs(orig.scaleX || 1) * radScale;
          target.left = newCtr.x - newR;
          target.top = newCtr.y - newR;
          target.scaleX = 1;
          target.scaleY = 1;
          target.radius = newR;
          // A flipped group mirrors the pin's nub; its number stays upright.
          if (sx < 0 || sy < 0) {
            target.data = {
              ...(target.data || {}),
              pointerAngle: mirroredPointerAngle(orig.pointerAngle, sx, sy, hasPersistRot ? persist.angle : 0),
            };
          }
        } else {
          // Scale the shape's VISIBLE CENTER in world, then place the
          // origin from it.
          //
          // These renderers place `left/top` at the UNROTATED
          // top-left and turn the shape about its own centre, so the
          // centre-from-origin offset is unrotated too and grows by the
          // mark's own axis scales. A mark turned 90 / 270 takes the frame's
          // scales swapped; any other tilt only ever sees a uniform scale
          // (groupResize.js), so it never shears.
          //
          // A flipped group (a negative scale) keeps |scale| on each mark
          // and mirrors it instead: a points shape's points flip in its own
          // box, and a mark turns the other way (mirroredMemberAngle). Text,
          // photos and stamps stay the right way round.
          const signedAxis = memberAxisScale(orig.angle, sx, sy);
          const axis = { x: Math.abs(signedAxis.x), y: Math.abs(signedAxis.y) };
          const newVisible = scalePoint(orig.aabbCenterX, orig.aabbCenterY);
          target.left = newVisible.x - (orig.aabbCenterX - orig.left) * axis.x;
          target.top = newVisible.y - (orig.aabbCenterY - orig.top) * axis.y;
          if (sx < 0 || sy < 0) {
            const frameAngle = hasPersistRot ? persist.angle : 0;
            target.angle = mirroredMemberAngle(orig.angle, sx, sy, frameAngle);
            if ((objType === 'polygon' || objType === 'polyline') && Array.isArray(target.points)) {
              // Which of its own axes the points flip on: the frame's
              // scales seen from the shape's turn inside the frame.
              const flipAxis = memberAxisScale((orig.angle || 0) - frameAngle, sx, sy);
              const mirrored = buildPointsShapeResize(
                { ...target, scaleX: 1, scaleY: 1 },
                { scaleX: flipAxis.x < 0 ? -1 : 1, scaleY: flipAxis.y < 0 ? -1 : 1, left: 0, top: 0 },
                { pointsLocalMinX: 0, pointsPathOffsetX: 0, pointsLocalMinY: 0, pointsPathOffsetY: 0 },
              );
              target.points = mirrored.points;
              target.data = mirrored.data;
            }
          }
          if (orig.isText) {
            // Text reflows instead of stretching: the box takes the scale.
            // From a corner / top / bottom the font scales with the frame
            // (Drawboard) and so does the box inside its fixed padding; from
            // a side only the width changes and the words rewrap.
            const boxW = (orig.width || 0) * Math.abs(orig.scaleX || 1);
            const boxH = (orig.height || 0) * Math.abs(orig.scaleY || 1);
            const scalesFont = orig.fontSize != null && textScalesFontFor(ds.handleId);
            const newW = scalesFont ? scaledTextBoxLength(boxW, axis.x, TEXT_PADDING) : boxW * axis.x;
            const newH = scalesFont ? scaledTextBoxLength(boxH, axis.y, TEXT_PADDING) : boxH * axis.y;
            target.width = newW;
            if (orig.height) target.height = newH;
            target.scaleX = 1;
            target.scaleY = 1;
            // The box turns about its own centre, so it sits centred on the
            // scaled centre.
            target.left = newVisible.x - newW / 2;
            if (orig.height) target.top = newVisible.y - newH / 2;
            if (scalesFont) {
              target.fontSize = Math.round(scaledGroupFontSize(orig.fontSize, axis.x, axis.y) * 10) / 10;
            } else if (orig.height) {
              // Drawboard: words rewrapped by a side drag grow the box
              // downward so no line is cut off (textBoxFit.js).
              Object.assign(target, (isFeatureOn('text-fit-height') && markKindOf(target) !== 'stamp' ? fitTextBoxToWords : growTextBoxToFit)(target, measureTextContentHeight(target)));
            }
          } else {
            target.scaleX = (orig.scaleX || 1) * axis.x;
            target.scaleY = (orig.scaleY || 1) * axis.y;
          }
        }
        // Drawboard: hold K to scale line widths with the frame too. A pen
        // stroke's width already scales with its ink transform above.
        if (scaleLineWidths && objType !== 'path' && orig.strokeWidth > 0) {
          target.strokeWidth = scaledGroupLineWidth(orig.strokeWidth, sx, sy);
        }
      }

      // Callouts and Survey Markers ride along (groupResize.js); their live
      // look comes from the previews below, the store changes on release.
      const calloutPreviews = {};
      for (const [cid, orig] of Object.entries(ds.groupCalloutResizeOriginals || {})) {
        calloutPreviews[cid] = scaleCalloutForGroup(
          orig, scalePoint, sx, sy, ds.handleId,
          { width: pageWidth || 1, height: pageHeight || 1 }, TEXT_PADDING,
        );
        if (scaleLineWidths && orig.style?.lineThickness > 0) {
          const patch = calloutPreviews[cid];
          patch.style = {
            ...(patch.style || orig.style),
            lineThickness: scaledGroupLineWidth(orig.style.lineThickness, sx, sy),
          };
        }
      }
      const markerPreviews = {};
      for (const [id, bounds] of Object.entries(ds.groupMarkerResizeOriginals || {})) {
        markerPreviews[id] = scaleMarkerBoundsForGroup(bounds, scalePoint, sx, sy);
      }
      const familyPreviews = {
        ...(Object.keys(calloutPreviews).length > 0 ? { calloutPreviews } : {}),
        ...(Object.keys(markerPreviews).length > 0 ? { markerPreviews } : {}),
      };
      ds.currentCalloutPatches = calloutPreviews;
      ds.currentMarkerBounds = markerPreviews;

      ds.currentAnnotations = updatedAnnotations;
      ds.currentResize = { sx, sy, ax, ay };

      // UX: 2026-04-21 v7 — broadcast groupResize so the renderer can
      // redraw the outer dashed frame (a) with the current scaled
      // dimensions and (b) at the correct new center, while keeping the
      // persisted rotation angle applied. Without this, during a resize
      // on a rotated group the frame would stay stuck at the pre-resize
      // snapshot (because we deliberately DON'T clear persisted rotation
      // on resize start — the user wants the tilt to hold).
      if (hasPersistRot) {
        const newCenterLocalX = anchorLocal.x + (persist.pivotX - anchorLocal.x) * sx;
        const newCenterLocalY = anchorLocal.y + (persist.pivotY - anchorLocal.y) * sy;
        const newCenterWorld = toWorld(newCenterLocalX, newCenterLocalY);
        setVisualTransform({
          id: 'group',
          dx: 0, dy: 0,
          groupResize: {
            angle: persist.angle,
            pivotX: persist.pivotX,
            pivotY: persist.pivotY,
            centerX: newCenterWorld.x,
            centerY: newCenterWorld.y,
            width: Math.abs(persist.snapW * sx),
            height: Math.abs(persist.snapH * sy),
          },
          previewObjects: buildPreviewObjects(updatedAnnotations, ds.groupMemberOriginals),
          ...familyPreviews,
        });
      } else {
        setVisualTransform({
          id: 'group',
          dx: 0,
          dy: 0,
          previewObjects: buildPreviewObjects(updatedAnnotations, ds.groupMemberOriginals),
          ...familyPreviews,
        });
      }
      if (groupResizeSnapOn) {
        const edgeX = anchorLocal.x + origDx * sx;
        const edgeY = anchorLocal.y + origDy * sy;
        const xs = affectsX ? [anchorLocal.x, edgeX] : [u.left, u.right];
        const ys = affectsY ? [anchorLocal.y, edgeY] : [u.top, u.bottom];
        const box = {
          left: Math.min(...xs), top: Math.min(...ys),
          width: Math.abs(xs[1] - xs[0]), height: Math.abs(ys[1] - ys[0]),
        };
        applySnapGuides(buildSnapGuides(box, {
          x: affectsX ? [{ kind: 'edge', value: edgeX }] : [],
          y: affectsY ? [{ kind: 'edge', value: edgeY }] : [],
        }, ds.resizeSnapTargets));
      } else {
        applySnapGuides(null);
      }

      setInteractionState('resizing');

      const nowMs2 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const lastLog2 = ds.lastGroupResLogAt || 0;
      if (!lastLog2 || nowMs2 - lastLog2 >= 120) {
        ds.lastGroupResLogAt = nowMs2;
        try {
          // Compute live frame corners (where the outer dashed box is
          // drawing) and live shape visible centers (where Fabric will
          // paint each shape) so a post-mortem log can tell us whether
          // shape and frame drift apart mid-drag or only at commit.
          const frameCenter = hasPersistRot ? (() => {
            const ncLX = anchorLocal.x + (persist.pivotX - anchorLocal.x) * sx;
            const ncLY = anchorLocal.y + (persist.pivotY - anchorLocal.y) * sy;
            return toWorld(ncLX, ncLY);
          })() : null;
          diagLog('[GroupTransformDiag] resize-move ' + JSON.stringify({
            ts: new Date().toISOString(),
            handleId: ds.handleId,
            hasPersistRot,
            persistAngle: hasPersistRot ? persist.angle : null,
            persistPivot: hasPersistRot ? { x: persist.pivotX, y: persist.pivotY } : null,
            anchor: { x: ax, y: ay },
            anchorLocal: hasPersistRot ? anchorLocal : null,
            pointerSVG: { x: svgPoint.x, y: svgPoint.y },
            pointerLocal: hasPersistRot ? pointerLocal : null,
            scaleFactors: { sx, sy },
            shiftUniform: !!(e.shiftKey && affectsX && affectsY),
            frameCenter,
            frameDims: hasPersistRot ? { w: Math.abs(persist.snapW * sx), h: Math.abs(persist.snapH * sy) } : null,
            memberSnapshots: Object.keys(ds.groupMemberOriginals).reduce((acc, idxStr) => {
              const idx = Number(idxStr);
              const orig = ds.groupMemberOriginals[idxStr];
              const t = updatedAnnotations.objects?.[idx];
              if (!t) return acc;
              const visCx = t.left + ((orig?.aabbWidth || 0) * (t.scaleX || 1)) / 2;
              const visCy = t.top + ((orig?.aabbHeight || 0) * (t.scaleY || 1)) / 2;
              acc[idx] = {
                type: t.type, angle: t.angle,
                left: t.left, top: t.top,
                scaleX: t.scaleX, scaleY: t.scaleY,
                x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2,
                radius: t.radius,
                estVisibleCenter: { x: visCx, y: visCy },
                origLeft: orig?.left, origTop: orig?.top,
                origAabbCenterX: orig?.aabbCenterX, origAabbCenterY: orig?.aabbCenterY,
              };
              return acc;
            }, {}),
          }));
        } catch (_) {}
      }
    } else if (ds.mode === 'vertex') {
      // UX 2026-04-20: polygon / polyline per-vertex drag. Invert the
      // polygon's transform chain (translate → rotate → scale → pathOffset)
      // so the pointer's world position maps back to the local-space point
      // we store in obj.points. Only the one point being dragged is
      // rewritten; the others stay frozen at their captured values.
      const { left, top, angle, scaleX, scaleY, pathOffsetX, pathOffsetY } = ds.originalProps;
      const pxs = ds.originalPoints.map((p) => p.x);
      const pys = ds.originalPoints.map((p) => p.y);
      // Linear, not a spread: point lists are unbounded (see arrayExtrema.js).
      const oldRawCx = (minOf(pxs) + maxOf(pxs)) / 2;
      const oldRawCy = (minOf(pys) + maxOf(pys)) / 2;
      const oldRotCx = scaleX * (oldRawCx - pathOffsetX);
      const oldRotCy = scaleY * (oldRawCy - pathOffsetY);
      const rad = (angle * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const toLocal = (point) => {
        // Step 1: subtract translate(left, top)
        const w1x = point.x - left;
        const w1y = point.y - top;
        // Step 2: un-rotate around old rotation center by -angle
        const ox = w1x - oldRotCx;
        const oy = w1y - oldRotCy;
        const w2x = oldRotCx + ox * cosA + oy * sinA;
        const w2y = oldRotCy - ox * sinA + oy * cosA;
        // Step 3: un-scale, then Step 4: re-apply pathOffset
        return { x: w2x / (scaleX || 1) + pathOffsetX, y: w2y / (scaleY || 1) + pathOffsetY };
      };
      // The corner moves BY the pointer's travel, not TO the pointer: a press
      // anywhere on the grab pad (up to 16 px / 22 pt off the dot) no longer
      // makes the corner jump under the cursor on the first move (Drawboard).
      if (!ds.startLocal) ds.startLocal = toLocal(ds.startSVGPoint);
      const pointerLocal = toLocal(svgPoint);
      const grabbed = ds.curveHandle ? ds.curveHandle.start : ds.originalPoints[ds.vertexIndex];
      let localX = grabbed.x + pointerLocal.x - ds.startLocal.x;
      let localY = grabbed.y + pointerLocal.y - ds.startLocal.y;
      // A curve handle goes where the pointer takes it: Shift is already
      // down to show it, so no angle snap.
      if (!ds.curveHandle) {
        // Snap in page space: forward-map local -> world, snap, map back.
        const toWorld = (p) => {
          const ox = scaleX * (p.x - pathOffsetX) - oldRotCx;
          const oy = scaleY * (p.y - pathOffsetY) - oldRotCy;
          return { x: left + oldRotCx + ox * cosA - oy * sinA, y: top + oldRotCy + ox * sinA + oy * cosA };
        };
        const pts = ds.originalPoints;
        const vi = ds.vertexIndex;
        const gap = ds.splineStep || 1;
        const neighbour = vi > 0 ? pts[vi - gap] : (ds.isPolygon ? pts[pts.length - 1] : pts[gap]);
        const snapped = snapDraggedPoint(ds, neighbour ? toWorld(neighbour) : null, toWorld({ x: localX, y: localY }), e);
        const back = toLocal(snapped);
        localX = back.x;
        localY = back.y;
      }

      // One definition of "move a single vertex", shared with the polygon /
      // polyline draft module: the dragged point is replaced, every other
      // point is copied through byte-for-byte so no neighbour drifts.
      // A curved polyline moves the clicked corner and draws its curve again.
      const newPoints = ds.curveHandle
        ? moveSplineHandle(ds.originalPoints, ds.splineStep, ds.curveHandle.span, ds.curveHandle.which, { x: localX, y: localY }, !!e.altKey)
        : ds.splineStep
          ? moveSplineCorner(ds.originalPoints, ds.splineStep, ds.vertexIndex, { x: localX, y: localY }, ds.splineBezier)
          : movePolyVertexPoints(ds.originalPoints, ds.vertexIndex, { x: localX, y: localY });

      // UX 2026-04-20: keep the world rotation pivot anchored when a vertex
      // moves on a ROTATED polygon. The renderer re-derives rotCenter from
      // obj.points on every render, so moving one vertex shifts the shape's
      // bbox centroid — which pulls the rotation pivot with it and drifts
      // the un-moved vertices. Compensate obj.left / obj.top so the world
      // rotation pivot stays fixed: delta_t = R(angle)*delta_rc - delta_rc.
      // At angle=0 this reduces to no shift (R is identity). For rotated
      // shapes it cancels out the pivot drift.
      const nxs = newPoints.map((p) => p.x);
      const nys = newPoints.map((p) => p.y);
      const newRawCx = (minOf(nxs) + maxOf(nxs)) / 2;
      const newRawCy = (minOf(nys) + maxOf(nys)) / 2;
      const newRotCx = scaleX * (newRawCx - pathOffsetX);
      const newRotCy = scaleY * (newRawCy - pathOffsetY);
      const drcX = newRotCx - oldRotCx;
      const drcY = newRotCy - oldRotCy;
      const rotatedDrcX = drcX * cosA - drcY * sinA;
      const rotatedDrcY = drcX * sinA + drcY * cosA;
      const newLeft = left + rotatedDrcX - drcX;
      const newTop = top + rotatedDrcY - drcY;

      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      targetObj.points = newPoints;
      targetObj.left = newLeft;
      targetObj.top = newTop;
      // Bent by hand: corner edits now keep these handles (polySpline.js).
      if (ds.curveHandle) targetObj.data = markBezierSpline(targetObj.data);
      // Cloud parity: the engine sees this vertex at (local - pathOffset) *
      // scale (cloudPolyEnginePoints), so hand moveVertex the same number and
      // carry the studio's per-vertex arrays on the object for every renderer.
      if (ds.cloudVertexEdit) {
        const edit = ds.cloudVertexEdit;
        const moved = moveCloudVertex(edit.kind, edit.enginePoints, edit.state, ds.vertexIndex, {
          x: (localX - pathOffsetX) * (scaleX || 1),
          y: (localY - pathOffsetY) * (scaleY || 1),
        });
        targetObj.data = { ...(targetObj.data || {}), pdfCloudVertexState: moved.state };
      }
      ds.currentAnnotations = updatedAnnotations;
      setVisualTransform({
        id: ds.annotationIndex,
        dx: 0,
        dy: 0,
        previewObjects: { [ds.annotationIndex]: targetObj },
      });
      setInteractionState('dragging');
    } else if (ds.mode === 'endpoint') {
      // UX 2026-04-20: rotation + bbox-center-pivot endpoint drag with
      // Δ-pivot compensation so the non-dragged endpoint AND the curve
      // midpoint stay pinned in world even on a rotated curved line.
      //
      // Naming convention (every position is 2D):
      //   L*  = LOCAL (un-rotated) stored coords.
      //   W*  = WORLD (rendered) coords = rotate(L*, pivot, angle).
      //   pivotOld = curve-inclusive bbox center of the ORIGINAL shape.
      //   pivotNaive = same bbox formula applied to the naive new local
      //                points (before compensation); it drifts off
      //                pivotOld when endpoints change, and that drift
      //                is what rotates the un-dragged points off their
      //                world positions on a rotated curved line.
      //   shift = (R - I) · (pivotNaive - pivotOld): the in-place
      //           translation applied to ALL three local control
      //           points so that, after the bbox recomputes a second
      //           time and the renderer rotates around THAT new
      //           pivot, every un-dragged point renders back at its
      //           pre-drag world position. Formal derivation:
      //   rotate(p + shift, pivotNaive + shift, angle)
      //     = (pivotNaive + shift) + R·(p - pivotNaive)
      //     = pivotOld + R·(p - pivotOld)  [target world]
      //   solving for shift yields shift = (R - I)·(pivotNaive - pivotOld),
      //   matching the polygon-vertex compensation pattern.
      const ep = ds.originalEndpoints;
      const movingP1 = ds.handleId === 'p1';
      const endpointAngle = ds.originalProps?.angle || 0;
      const epRad = (endpointAngle * Math.PI) / 180;
      const epCosA = Math.cos(epRad);
      const epSinA = Math.sin(epRad);
      const pivotOld = computeLineBboxCenter(
        { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
        ds.originalMidpoint || null,
      );
      const rotAround = (px, py, cx, cy, cA, sA) => ({
        x: cx + (px - cx) * cA - (py - cy) * sA,
        y: cy + (px - cx) * sA + (py - cy) * cA,
      });
      // Old world positions of both endpoints (around pivotOld).
      const W1old = rotAround(ep.x1, ep.y1, pivotOld.x, pivotOld.y, epCosA, epSinA);
      const W2old = rotAround(ep.x2, ep.y2, pivotOld.x, pivotOld.y, epCosA, epSinA);
      const WMold = ds.originalMidpoint
        ? rotAround(ds.originalMidpoint.x, ds.originalMidpoint.y, pivotOld.x, pivotOld.y, epCosA, epSinA)
        : null;
      // UX 2026-10-22 (owner): the bend handle stays still while an end moves.
      // The handle is drawn at the curve's peak, not at the stored t = 0.5
      // point, so pinning the stored point let the peak slide along the curve
      // (onto the other end's handle on a lopsided bend). Pin the peak instead
      // and solve the stored point from it for the new ends.
      const oldHandle = ds.originalMidpoint
        ? resolveMidpointHandlePosition({ x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }, ds.originalMidpoint)
        : null;
      const WHold = oldHandle
        ? rotAround(oldHandle.x, oldHandle.y, pivotOld.x, pivotOld.y, epCosA, epSinA)
        : null;
      // Target world positions: dragged endpoint follows pointer; the
      // other endpoint + the curve midpoint stay exactly where the
      // user last saw them.
      const dxW_ep = svgPoint.x - ds.startSVGPoint.x;
      const dyW_ep = svgPoint.y - ds.startSVGPoint.y;
      let W1target = movingP1 ? { x: W1old.x + dxW_ep, y: W1old.y + dyW_ep } : W1old;
      let W2target = movingP1 ? W2old : { x: W2old.x + dxW_ep, y: W2old.y + dyW_ep };
      if (movingP1) W1target = snapDraggedPoint(ds, W2old, W1target, e);
      else W2target = snapDraggedPoint(ds, W1old, W2target, e);
      // w63: an end dragged onto (or through) the other end passes freely,
      // but a line is never shorter than 4 page units (or its own starting
      // length) — dropping one end on the other no longer leaves a zero-length
      // line you cannot see or grab. The moving end is pushed out along the
      // line's direction, so the preview is exactly what is saved.
      {
        const fixedW = movingP1 ? W2target : W1target;
        const movingW = movingP1 ? W1target : W2target;
        const startLen = Math.hypot(W2old.x - W1old.x, W2old.y - W1old.y);
        const minLen = Math.min(MIN_RESIZE_PAGE_UNITS, startLen);
        const vx = movingW.x - fixedW.x;
        const vy = movingW.y - fixedW.y;
        const len = Math.hypot(vx, vy);
        if (minLen > 0 && len < minLen) {
          const origMoving = movingP1 ? W1old : W2old;
          const origFixed = movingP1 ? W2old : W1old;
          const ux = len > 1e-9 ? vx / len : (origMoving.x - origFixed.x) / startLen;
          const uy = len > 1e-9 ? vy / len : (origMoving.y - origFixed.y) / startLen;
          const pushed = { x: fixedW.x + ux * minLen, y: fixedW.y + uy * minLen };
          if (movingP1) W1target = pushed; else W2target = pushed;
        }
      }
      // Step 1: un-rotate targets around pivotOld to get NAIVE local
      // coords (before the pivot has re-landed on the new bbox center).
      const naiveP1 = rotAround(W1target.x, W1target.y, pivotOld.x, pivotOld.y, epCosA, -epSinA);
      const naiveP2 = rotAround(W2target.x, W2target.y, pivotOld.x, pivotOld.y, epCosA, -epSinA);
      const naiveHandle = WHold
        ? rotAround(WHold.x, WHold.y, pivotOld.x, pivotOld.y, epCosA, -epSinA)
        : null;
      const naiveMid = naiveHandle ? midpointForCurveHandle(naiveP1, naiveP2, naiveHandle) : null;
      // Step 2: compute the new bbox center of the naive shape (this
      // is where the RENDERER will actually rotate around after the
      // live-save).
      const pivotNaive = computeLineBboxCenter(
        { x1: naiveP1.x, y1: naiveP1.y, x2: naiveP2.x, y2: naiveP2.y },
        naiveMid,
      );
      // Step 3: compensation shift = (R - I) · Δ where Δ = pivotNaive - pivotOld.
      const dX = pivotNaive.x - pivotOld.x;
      const dY = pivotNaive.y - pivotOld.y;
      const shiftX = (epCosA - 1) * dX - epSinA * dY;
      const shiftY = epSinA * dX + (epCosA - 1) * dY;
      // Step 4: apply shift to all three local control points.
      const finalP1 = { x: naiveP1.x + shiftX, y: naiveP1.y + shiftY };
      const finalP2 = { x: naiveP2.x + shiftX, y: naiveP2.y + shiftY };
      const finalMid = naiveMid ? { x: naiveMid.x + shiftX, y: naiveMid.y + shiftY } : null;
      // Step 5: pack new endpoints into Fabric convention (bbox of the
      // straight chord, x1..y2 as offsets from bbox center). Curve
      // extrema are NOT baked into obj.width/height here — the
      // renderer uses obj.data.midpoint alongside endpoints; getLineBBox
      // re-derives the curve-inclusive bbox from the stored midpoint on
      // every read. Keeping obj.width/height as the chord bbox matches
      // the storage shape for a straight line.
      const minX = Math.min(finalP1.x, finalP2.x);
      const minY = Math.min(finalP1.y, finalP2.y);
      const maxX = Math.max(finalP1.x, finalP2.x);
      const maxY = Math.max(finalP1.y, finalP2.y);
      const newWidth = maxX - minX;
      const newHeight = maxY - minY;
      const newCenterX = minX + newWidth / 2;
      const newCenterY = minY + newHeight / 2;
      const endpointData = {
        left: minX,
        top: minY,
        width: newWidth,
        height: newHeight,
        x1: finalP1.x - newCenterX,
        y1: finalP1.y - newCenterY,
        x2: finalP2.x - newCenterX,
        y2: finalP2.y - newCenterY,
      };
      ds.currentEndpoint = endpointData;

      // UX 2026-04-20 diag: throttled endpoint-move log so the user can
      // share a log when the non-moving endpoint looks like it drifts.
      const epNowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const epLastLog = dragStateRef.current.lastEndpointLogAt || 0;
      if (typeof window !== 'undefined' && window.__LINE_BBOX_DIAG && (!epLastLog || epNowMs - epLastLog >= 120)) {
        dragStateRef.current.lastEndpointLogAt = epNowMs;
        try {
          const payload = {
            ts: new Date().toISOString(),
            handleId: ds.handleId,
            annotationIndex: ds.annotationIndex,
            angleDeg: endpointAngle,
            startPointerSVG: ds.startSVGPoint,
            pointerSVG: { x: svgPoint.x, y: svgPoint.y },
            pointerDelta: { dx: dxW_ep, dy: dyW_ep },
            oldLocalEndpoints: { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
            oldWorldEndpoints: { W1: W1old, W2: W2old, WM: WMold },
            targetWorld: { W1: W1target, W2: W2target, WM: WMold },
            pivotOld,
            naivePoints: { p1: naiveP1, p2: naiveP2, mid: naiveMid },
            pivotNaive,
            pivotDelta: { dx: dX, dy: dY },
            compensationShift: { sx: shiftX, sy: shiftY },
            finalLocalPoints: { p1: finalP1, p2: finalP2, mid: finalMid },
            previewEndpointData: endpointData,
          };
          diagLog('[BboxScaleDiag] endpoint-move ' + JSON.stringify(payload));
        } catch (err) { console.warn('[BboxScaleDiag] endpoint-move log failed', err); }
      }

      ds.currentEndpoint = { ...endpointData, midpoint: finalMid };
      setVisualTransform({
        id: ds.annotationIndex,
        dx: 0,
        dy: 0,
        lineEdit: { ...endpointData, midpoint: finalMid, hasMidpoint: !!finalMid },
      });
      setInteractionState('dragging');
    } else if (ds.mode === 'dim-caption') {
      const rad = ((ds.originalProps?.angle || 0) * Math.PI) / 180;
      const wdx = svgPoint.x - ds.startSVGPoint.x;
      const wdy = svgPoint.y - ds.startSVGPoint.y;
      const round2 = (n) => Math.round(n * 100) / 100;
      const offset = {
        x: round2(ds.originalCaptionOffset.x + wdx * Math.cos(rad) + wdy * Math.sin(rad)),
        y: round2(ds.originalCaptionOffset.y - wdx * Math.sin(rad) + wdy * Math.cos(rad)),
      };
      ds.currentCaptionOffset = offset;
      setVisualTransform({ id: ds.annotationIndex, dx: 0, dy: 0, lineEdit: { dimCaptionOffset: offset } });
      setInteractionState('dragging');
    } else if (ds.mode === 'dim-caption-turn') {
      // The pointer's angle round the caption's centre, from where the drag
      // began. Shift steps 15°; near level it rests at the line's own angle.
      const now = (Math.atan2(svgPoint.y - ds.centre.y, svgPoint.x - ds.centre.x) * 180) / Math.PI;
      let turn = normalizeDimensionCaptionTurn(ds.originalCaptionTurn + now - ds.startAngle);
      if (e.shiftKey) turn = normalizeDimensionCaptionTurn(Math.round(turn / 15) * 15);
      else if (Math.abs(turn) < 3) turn = 0;
      ds.currentCaptionTurn = turn;
      setVisualTransform({ id: ds.annotationIndex, dx: 0, dy: 0, lineEdit: { dimCaptionTurn: turn } });
      setInteractionState('dragging');
    } else if (ds.mode === 'leader') {
      // The world drag turned into the line's own frame (the mark may be
      // turned), then its part along the line's left normal.
      const rad = ((ds.originalProps?.angle || 0) * Math.PI) / 180;
      const wdx = svgPoint.x - ds.startSVGPoint.x;
      const wdy = svgPoint.y - ds.startSVGPoint.y;
      const ldx = wdx * Math.cos(rad) + wdy * Math.sin(rad);
      const ldy = -wdx * Math.sin(rad) + wdy * Math.cos(rad);
      const ep = ds.originalEndpoints;
      const len = Math.hypot(ep.x2 - ep.x1, ep.y2 - ep.y1);
      if (len > 1e-6) {
        const nx = (ep.y2 - ep.y1) / len;
        const ny = -(ep.x2 - ep.x1) / len;
        const leader = normalizeDimensionLeader(ds.originalLeader + ldx * nx + ldy * ny);
        if (leader != null) {
          ds.currentLeader = leader;
          setVisualTransform({ id: ds.annotationIndex, dx: 0, dy: 0, lineEdit: { dimLeader: leader } });
          setInteractionState('dragging');
        }
      }
    } else if (ds.mode === 'midpoint') {
      // Phase 15 LINE-01 / ARROW-01 — live-paint curve peak drag.
      // Snap-to-straight happens LIVE during drag (not on pointerup) so the
      // user sees the line go straight as soon as the handle enters the 10px
      // threshold zone. Dragging back out re-curves it instantly.
      // Endpoint drags keep their snap-on-release-only behavior since the user
      // may be passing through collinear on the way to a new position.
      //
      // UX 2026-04-20: bbox-center pivot + Δ-compensation. Moving only
      // the midpoint changes the curve extrema → changes the bbox
      // center → moves the renderer's rotation pivot → would drag the
      // endpoints off their world positions on a rotated curved line.
      // Apply the same (R - I) · (pivotNaive - pivotOld) shift used
      // by the endpoint-drag branch so the endpoints stay pinned in
      // world while only the midpoint's visible position tracks the
      // pointer. Snap-to-straight fires when the grabbed peak is
      // within 10 px of the chord.
      const mpAngle = ds.originalProps?.angle || 0;
      const mpRad = (mpAngle * Math.PI) / 180;
      const mpCosA = Math.cos(mpRad);
      const mpSinA = Math.sin(mpRad);
      const ep = ds.originalEndpoints;
      const pivotOldM = computeLineBboxCenter(
        { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
        ds.originalMidpoint || null,
      );
      const rotAroundM = (px, py, cx, cy, cA, sA) => ({
        x: cx + (px - cx) * cA - (py - cy) * sA,
        y: cy + (px - cx) * sA + (py - cy) * cA,
      });
      // Move the displayed peak, then solve its stored through-point.
      const W1oldM = rotAroundM(ep.x1, ep.y1, pivotOldM.x, pivotOldM.y, mpCosA, mpSinA);
      const W2oldM = rotAroundM(ep.x2, ep.y2, pivotOldM.x, pivotOldM.y, mpCosA, mpSinA);
      const oldHandleM = resolveMidpointHandlePosition({ x: ep.x1, y: ep.y1 }, { x: ep.x2, y: ep.y2 }, ds.originalMidpoint);
      const WMoldM = rotAroundM(oldHandleM.x, oldHandleM.y, pivotOldM.x, pivotOldM.y, mpCosA, mpSinA);
      // Preserve the grab offset while keeping both endpoints pinned.
      const mpDxW = svgPoint.x - ds.startSVGPoint.x;
      const mpDyW = svgPoint.y - ds.startSVGPoint.y;
      const WMtarget = { x: WMoldM.x + mpDxW, y: WMoldM.y + mpDyW };
      // Step 1: un-rotate around pivotOldM to get naive local points.
      const naiveP1M = rotAroundM(W1oldM.x, W1oldM.y, pivotOldM.x, pivotOldM.y, mpCosA, -mpSinA);
      const naiveP2M = rotAroundM(W2oldM.x, W2oldM.y, pivotOldM.x, pivotOldM.y, mpCosA, -mpSinA);
      const naiveHandleM = rotAroundM(WMtarget.x, WMtarget.y, pivotOldM.x, pivotOldM.y, mpCosA, -mpSinA);
      const snappedToLinear = shouldSnapToLinear(naiveHandleM, naiveP1M, naiveP2M, STRAIGHTEN_SNAP_PX * inverseScale);
      const naiveMidM = snappedToLinear ? naiveHandleM : midpointForCurveHandle(naiveP1M, naiveP2M, naiveHandleM);
      // Step 2: naive new bbox center.
      const pivotNaiveM = computeLineBboxCenter(
        { x1: naiveP1M.x, y1: naiveP1M.y, x2: naiveP2M.x, y2: naiveP2M.y },
        snappedToLinear ? null : naiveMidM,
      );
      // Step 3: compensation shift.
      const dXm = pivotNaiveM.x - pivotOldM.x;
      const dYm = pivotNaiveM.y - pivotOldM.y;
      const shiftXm = (mpCosA - 1) * dXm - mpSinA * dYm;
      const shiftYm = mpSinA * dXm + (mpCosA - 1) * dYm;
      // Step 4: apply shift to all three local points.
      const finalP1M = { x: naiveP1M.x + shiftXm, y: naiveP1M.y + shiftYm };
      const finalP2M = { x: naiveP2M.x + shiftXm, y: naiveP2M.y + shiftYm };
      const finalMidM = { x: naiveMidM.x + shiftXm, y: naiveMidM.y + shiftYm };
      // Pack endpoints into Fabric convention.
      const minXm = Math.min(finalP1M.x, finalP2M.x);
      const minYm = Math.min(finalP1M.y, finalP2M.y);
      const maxXm = Math.max(finalP1M.x, finalP2M.x);
      const maxYm = Math.max(finalP1M.y, finalP2M.y);
      const newWm = maxXm - minXm;
      const newHm = maxYm - minYm;
      const newCxM = minXm + newWm / 2;
      const newCyM = minYm + newHm / 2;
      const midpointData = {
        left: minXm,
        top: minYm,
        width: newWm,
        height: newHm,
        x1: finalP1M.x - newCxM,
        y1: finalP1M.y - newCyM,
        x2: finalP2M.x - newCxM,
        y2: finalP2M.y - newCyM,
      };
      // Live snap uses the grabbed peak's distance from the chord.
      ds.currentMidpoint = { ...midpointData, midpoint: snappedToLinear ? null : finalMidM };
      setVisualTransform({
        id: ds.annotationIndex,
        dx: 0,
        dy: 0,
        lineEdit: {
          ...midpointData,
          midpoint: snappedToLinear ? null : finalMidM,
          hasMidpoint: !snappedToLinear,
        },
      });
      setInteractionState('dragging');
    } else if (ds.mode === 'text-markup-horizontal') {
      const preview = resizeTextMarkupHorizontalEdge(
        ds.originalTextMarkup,
        ds.handleId,
        svgPoint,
        pageWidth,
        pageHeight,
        ds.fixedTextOffset,
      );
      ds.currentTextMarkup = preview;
      setVisualTransform({
        id: ds.annotationIndex,
        previewObjects: { [ds.annotationIndex]: preview },
      });
      setInteractionState('resizing');
    } else if (ds.mode === 'resize') {
      // Determine which axes this handle affects
      const affectsX = !['mt', 'mb'].includes(ds.handleId);
      const affectsY = !['ml', 'mr'].includes(ds.handleId);

      // Bug #8: SIGNED scale, per-handle direction. The original code used
      // `Math.abs(svgPoint.x - anchorX)` which collapsed the drag direction
      // and prevented flipping — dragging a handle past its opposite would
      // just bounce back instead of mirroring the shape as Fabric edit mode
      // does. We now compute a signed delta from the handle's "growth"
      // direction (left-handles grow when dragging LEFT, right-handles grow
      // when dragging RIGHT) and allow scale to go negative, which represents
      // the flipped state.
      const isLeftHandle = ['tl', 'ml', 'bl'].includes(ds.handleId);
      const isTopHandle = ['tl', 'mt', 'tr'].includes(ds.handleId);

      // UX 2026-04-20: rotation-aware resize. For rotated shapes the pointer
      // must be projected into the shape's LOCAL (un-rotated) frame before
      // computing the scale, otherwise dragging a side handle on a tilted
      // shape stretches it along the world X/Y axis instead of along the
      // shape's own tilted axis — visible as the shape skidding sideways as
      // it grows. Un-rotate the pointer around the shape's original center
      // by -angle, then feed the local pointer into the same signed-scale
      // math. angle=0 reduces to the pre-existing world-aligned behavior.
      const origAngleDeg = ds.originalProps.angle || 0;
      const origAngleRad = (origAngleDeg * Math.PI) / 180;
      const cosA = Math.cos(origAngleRad);
      const sinA = Math.sin(origAngleRad);
      // Canvas audit chunk 3 (Drawboard): Alt grows the mark from its centre
      // — the opposite side moves out by the same amount. A counter keeps its
      // own uniform, anchored resize.
      const resizeObj = annotations?.objects?.[ds.annotationIndex];
      const resizeIsCounter = !!(ds.originalProps?.isCounterPin || resizeObj?.data?.type === 'counter');
      const fromCentre = !!e.altKey && !resizeIsCounter;
      // World anchor: stored anchor is in local (un-rotated) frame; rotate it
      // around the shape's center by angle to get its rendered position.
      const anchorLocalDx = fromCentre ? 0 : ds.anchorX - ds.centerX;
      const anchorLocalDy = fromCentre ? 0 : ds.anchorY - ds.centerY;
      const worldAnchorX = ds.centerX + anchorLocalDx * cosA - anchorLocalDy * sinA;
      const worldAnchorY = ds.centerY + anchorLocalDx * sinA + anchorLocalDy * cosA;
      // Canvas audit chunk 2 (Drawboard): the dragged edge(s) of an upright
      // mark pull to other marks' edges within 6 screen px. Not with Shift
      // (proportions win), Alt (free), a counter, a tilted mark, ink, or a
      // photo's corner (it keeps its proportions).
      const resizeAngleMod = ((origAngleDeg % 360) + 360) % 360;
      const resizeSnapOn = !e.shiftKey && !isAnnotationSnapFree(e) && !resizeIsCounter
        && (resizeAngleMod < 0.01 || resizeAngleMod > 359.99)
        && isSnappableMark(resizeObj)
        && !(keepsProportions(resizeObj) && affectsX && affectsY);
      let resizePtrX = svgPoint.x;
      let resizePtrY = svgPoint.y;
      let resizeEdgeHeld = null;
      resetSnapIfNewDrag(ds);
      if (resizeSnapOn) {
        if (ds.resizeSnapTargets === undefined) {
          ds.resizeSnapTargets = collectSnapTargets({ indices: [ds.annotationIndex] });
        }
        const gox = ds.resizeGrabOffset?.dx || 0;
        const goy = ds.resizeGrabOffset?.dy || 0;
        const off = findSnapOffset({
          x: affectsX ? [{ kind: 'edge', value: svgPoint.x + (isLeftHandle ? gox : -gox) }] : [],
          y: affectsY ? [{ kind: 'edge', value: svgPoint.y + (isTopHandle ? goy : -goy) }] : [],
        }, ds.resizeSnapTargets, snapThreshold(inverseScale));
        resizePtrX += off.dx;
        resizePtrY += off.dy;
        resizeEdgeHeld = off;
      }
      // Owner 2026-11-02 (copy Drawboard, utils/pageEdgeRules.js): the dragged
      // side of an upright mark stops at the page edge. The side sits at the
      // pointer plus its grab offset (same as the snap above). A tilted mark
      // and a counter keep their free resize.
      const resizeStartBox = ds.resizeStartBox;
      if (resizeStartBox && !resizeIsCounter && (resizeAngleMod < 0.01 || resizeAngleMod > 359.99)) {
        const gox = ds.resizeGrabOffset?.dx || 0;
        const goy = ds.resizeGrabOffset?.dy || 0;
        if (affectsX) {
          const side = isLeftHandle ? gox : -gox;
          resizePtrX = clampResizeEdge(resizePtrX + side, {
            pageSize: pageWidth,
            startLow: resizeStartBox.left,
            startHigh: resizeStartBox.left + resizeStartBox.width,
            centre: fromCentre ? ds.centerX : null,
          }) - side;
        }
        if (affectsY) {
          const side = isTopHandle ? goy : -goy;
          resizePtrY = clampResizeEdge(resizePtrY + side, {
            pageSize: pageHeight,
            startLow: resizeStartBox.top,
            startHigh: resizeStartBox.top + resizeStartBox.height,
            centre: fromCentre ? ds.centerY : null,
          }) - side;
        }
      }
      // Un-rotate pointer relative to world anchor, into shape's local frame.
      const ptrDxWorld = resizePtrX - worldAnchorX;
      const ptrDyWorld = resizePtrY - worldAnchorY;
      const ptrDxLocal = ptrDxWorld * cosA + ptrDyWorld * sinA;
      const ptrDyLocal = -ptrDxWorld * sinA + ptrDyWorld * cosA;

      let newScaleX = ds.originalProps.scaleX;
      let newScaleY = ds.originalProps.scaleY;

      // UX 2026-09-09: offset-preserving resize. `grabOffset` is the distance
      // between the pointer at grab time and the edge this formula writes —
      // zero for a handle drawn on the box itself, the crown-hull overhang for
      // a cloud grabber drawn on the padded frame. Subtracting it turns the
      // resize into a pure delta: the dragged edge keeps its grab offset from
      // the cursor, so a +25 pointer move grows the box by exactly +25 and the
      // cloud never snaps outward on grab.
      const grabOffsetDx = ds.resizeGrabOffset?.dx || 0;
      const grabOffsetDy = ds.resizeGrabOffset?.dy || 0;
      // From the centre the pointer sets HALF the size, so the size doubles.
      const centreFactor = fromCentre ? 2 : 1;
      if (affectsX && ds.originalProps.width !== 0) {
        const signedLocalDx = (isLeftHandle ? -ptrDxLocal : ptrDxLocal) - grabOffsetDx;
        newScaleX = (centreFactor * signedLocalDx) / ds.originalProps.width;
      }
      if (affectsY && ds.originalProps.height !== 0) {
        const signedLocalDy = (isTopHandle ? -ptrDyLocal : ptrDyLocal) - grabOffsetDy;
        newScaleY = (centreFactor * signedLocalDy) / ds.originalProps.height;
      }

      // Shift-lock aspect ratio (per CONTEXT.md: free resize default, Shift
      // locks). Canvas audit chunk 3 (Drawboard): follow the BIGGER of the two
      // moves so the corner stays under the pointer on that axis (the old
      // average let it slide away). Per-axis sign is kept so a diagonal drag
      // through the anchor still flips on the axis that crossed (an edge
      // grabber scales the other axis with it). Photos and stamps keep their
      // proportions on a corner drag even without Shift.
      if (e.shiftKey || (keepsProportions(resizeObj) && affectsX && affectsY)) {
        const locked = lockAspectToBiggerMove(newScaleX, newScaleY, ds.originalProps.scaleX, ds.originalProps.scaleY);
        newScaleX = locked.scaleX;
        newScaleY = locked.scaleY;
      }

      const objForFlip = annotations?.objects?.[ds.annotationIndex];
      const isCounterResize = !!(ds.originalProps?.isCounterPin || objForFlip?.data?.type === 'counter');
      if (isCounterResize) {
        const uniformScale = affectsX && affectsY
          ? Math.max(Math.abs(newScaleX), Math.abs(newScaleY))
          : affectsX
            ? Math.abs(newScaleX)
            : Math.abs(newScaleY);
        // w63: the preview stops where the save stops — a 4-unit radius (the
        // commit's own floor) — instead of shrinking to 10 % and then
        // jumping back up on release.
        const counterBaseR = ds.originalProps?.counterBaseRadius || objForFlip?.radius || 14;
        const safeUniformScale = Math.max(4 / counterBaseR, uniformScale || 1);
        // Owner 2026-11-03: a grabber dragged past the opposite side flips
        // the pin over to the other side (placeCounterInResizeBox).
        newScaleX = (affectsX && newScaleX < 0 ? -1 : 1) * safeUniformScale;
        newScaleY = (affectsY && newScaleY < 0 ? -1 : 1) * safeUniformScale;
      }

      // Paths use a page-affine resize and therefore preserve signed scale
      // exactly, including flips. The authored commands remain byte-stable;
      // only the object's transform changes. Other orientation-sensitive
      // types retain the historical positive-scale behavior.
      const typeForFlip = String(objForFlip?.type || '').toLowerCase();
      const isExactPathResize = typeForFlip === 'path';
      // w63 (Acrobat / Figma / Drawboard): dragging a grabber past the
      // opposite side FLIPS the mark — it mirrors and keeps growing on the
      // other side of the fixed corner. Owner 2026-11-03: every mark does
      // this. Rect, ellipse, cloud, polygon / polyline, line / arrow (box
      // mode) and pen / highlighter ink mirror. A text box, a photo or stamp
      // and a counter pass through the same way, but their words and pictures
      // stay the right way round (the save keeps |scale|). Every mark keeps at
      // least MIN_RESIZE_PAGE_UNITS (4) on each axis — or its own starting
      // size, if it was already thinner — so a drag that ends on the
      // opposite corner never leaves an unfindable dot.
      const isPointsResize = !!ds.originalProps.isPointsShape;
      const isTextResize = typeForFlip === 'textbox' || typeForFlip === 'i-text' || typeForFlip === 'text';
      // An old-style arrow (type 'group': a line child plus a head) draws from
      // its children's ends, which a box resize does not rewrite, so it still
      // stops at the floor (re-drawn arrows are lines and flip).
      const supportsFlip = !isCounterResize && typeForFlip !== 'group';
      if (!isCounterResize) {
        // A text box keeps room for at least one character at its font size.
        const textFloor = isTextResize
          ? Math.max(MIN_RESIZE_PAGE_UNITS, Number(objForFlip?.fontSize) || 0)
          : MIN_RESIZE_PAGE_UNITS;
        if (affectsX) {
          newScaleX = clampResizeScale(newScaleX, {
            rawSize: ds.originalProps.width,
            startScale: ds.originalProps.scaleX,
            allowFlip: supportsFlip,
            minSize: textFloor,
          });
        }
        if (affectsY) {
          newScaleY = clampResizeScale(newScaleY, {
            rawSize: ds.originalProps.height,
            startScale: ds.originalProps.scaleY,
            allowFlip: supportsFlip,
            minSize: textFloor,
          });
        }
      }

      // KAL-1061: a Rectangle or Ellipse whose sides come close settles on a
      // square or circle, at any turn, and lets go as the pull goes on.
      let resizeSquare = false;
      if (!e.shiftKey && !isAnnotationSnapFree(e) && isSquareSnapMark(resizeObj)) {
        const rawW = ds.originalProps.width;
        const rawH = ds.originalProps.height;
        const pointer = { unitsPerPx: inverseScale, coarse: isCoarseSnapPointer(e) };
        ds.squareGate ??= createSquareSnapGate({
          width: rawW * ds.originalProps.scaleX,
          height: rawH * ds.originalProps.scaleY,
          corner: affectsX && affectsY,
          ...pointer,
        });
        const askedW = Math.abs(rawW * newScaleX);
        const askedH = Math.abs(rawH * newScaleY);
        // An upright mark stays on the page (a tilted one resizes freely).
        const upright = resizeAngleMod < 0.01 || resizeAngleMod > 359.99;
        const room = (anchor, pageSize, growsLow, asked) => {
          if (!upright || !(pageSize > 0)) return Infinity;
          const free = fromCentre ? 2 * Math.min(anchor, pageSize - anchor) : growsLow ? anchor : pageSize - anchor;
          return Math.max(free, asked);
        };
        const settled = snapToSquare({
          width: askedW,
          height: askedH,
          affectsX,
          affectsY,
          heldX: !!resizeEdgeHeld?.snappedX,
          heldY: !!resizeEdgeHeld?.snappedY,
          maxWidth: room(worldAnchorX, pageWidth, isLeftHandle !== (newScaleX < 0), askedW),
          maxHeight: room(worldAnchorY, pageHeight, isTopHandle !== (newScaleY < 0), askedH),
          gate: ds.squareGate,
          ...pointer,
        });
        if (settled.square) {
          resizeSquare = true;
          newScaleX = (newScaleX < 0 ? -settled.width : settled.width) / rawW;
          newScaleY = (newScaleY < 0 ? -settled.height : settled.height) / rawH;
        }
      }

      // UX 2026-04-20: unified newLeft/newTop formula that pins the WORLD
      // anchor (the rendered position of the opposite handle) in place at
      // every rotation angle. Compute the new center by adding a locally-
      // directed center-from-anchor offset, rotated into world, to the world
      // anchor. Then newLeft/newTop derive from the center minus new half-
      // dims. At angle=0 this reduces to the prior axis-aligned formula
      // (verified per handle for positive + flipped scale cases). Renderers
      // (renderRect/renderEllipse) still `Math.abs()` the scale and rotate
      // around (newLeft + newWidth/2, newTop + newHeight/2), so a flipped
      // rect/circle at any angle still lands at the right pivot.
      const newWidth = ds.originalProps.width * Math.abs(newScaleX);
      const newHeight = ds.originalProps.height * Math.abs(newScaleY);
      let offsetFromAnchorX = 0;
      let offsetFromAnchorY = 0;
      if (affectsX && !fromCentre) {
        // Left-handle drag: right edge is the anchor, so the center sits to
        // the LEFT of the anchor in local frame (-newWidth/2). Right-handle
        // drag: left edge is the anchor, center sits to the RIGHT (+newWidth/2).
        offsetFromAnchorX = isLeftHandle ? -newWidth / 2 : +newWidth / 2;
        // Flipped scale mirrors the shape across the anchor, so the center
        // jumps to the other side.
        if (newScaleX < 0) offsetFromAnchorX = -offsetFromAnchorX;
      }
      if (affectsY && !fromCentre) {
        offsetFromAnchorY = isTopHandle ? -newHeight / 2 : +newHeight / 2;
        if (newScaleY < 0) offsetFromAnchorY = -offsetFromAnchorY;
      }
      // Rotate the local center-from-anchor offset into world frame, then
      // land the new center relative to the fixed world anchor.
      const worldOffsetX = offsetFromAnchorX * cosA - offsetFromAnchorY * sinA;
      const worldOffsetY = offsetFromAnchorX * sinA + offsetFromAnchorY * cosA;
      const newCenterX = worldAnchorX + worldOffsetX;
      const newCenterY = worldAnchorY + worldOffsetY;
      const newLeft = newCenterX - newWidth / 2;
      const newTop = newCenterY - newHeight / 2;
      const pathResizePageMatrix = typeForFlip === 'path'
        ? scaleInRotatedFrameAroundMatrix(
            newScaleX,
            newScaleY,
            origAngleDeg,
            worldAnchorX,
            worldAnchorY,
          )
        : null;

      let resizeCommitLeft = newLeft;
      let resizeCommitTop = newTop;
      let counterNewRadius = null;
      let counterPointerAngle = null;
      if (isCounterResize) {
        const baseRadius = ds.originalProps?.counterBaseRadius || objForFlip?.radius || 14;
        counterNewRadius = baseRadius * Math.abs(newScaleX);
        // The resize box is turned to the nub (box angle = pointer + 90); the
        // bubble sits in its lower part, or its upper part once flipped.
        const placed = placeCounterInResizeBox({
          centerX: newCenterX,
          centerY: newCenterY,
          radius: counterNewRadius,
          boxAngleDeg: origAngleDeg,
          pointerAngle: objForFlip?.data?.pointerAngle,
          flipY: affectsY && newScaleY < 0,
        });
        resizeCommitLeft = placed.left;
        resizeCommitTop = placed.top;
        counterPointerAngle = placed.pointerAngle;
      }

      // Store resize state for commit on pointerup. `anchorX/Y` = the point
      // the mark scales about in its local frame (its centre for Alt).
      const resizeAnchorX = fromCentre ? ds.centerX : ds.anchorX;
      const resizeAnchorY = fromCentre ? ds.centerY : ds.anchorY;
      dragStateRef.current.currentResize = {
        newScaleX,
        newScaleY,
        newLeft: resizeCommitLeft,
        newTop: resizeCommitTop,
        counterNewRadius,
        counterPointerAngle,
        pathResizePageMatrix,
        anchorX: resizeAnchorX,
        anchorY: resizeAnchorY,
      };
      setInteractionState('resizing');
      const squareLine = resizeSquare
        ? squareGuide({ left: newLeft, top: newTop, width: newWidth, height: newHeight, angle: origAngleDeg }, ds.handleId, (newScaleX < 0) !== (newScaleY < 0))
        : null;
      if (resizeSnapOn) {
        // Guides for the edge(s) really being dragged (upright mark, so the
        // fixed side sits on the world anchor).
        const finalBox = { left: newLeft, top: newTop, width: newWidth, height: newHeight };
        const movingX = Math.abs(newLeft - worldAnchorX) < 1e-6 ? newLeft + newWidth : newLeft;
        const movingY = Math.abs(newTop - worldAnchorY) < 1e-6 ? newTop + newHeight : newTop;
        applySnapGuides(withSquareGuide(buildSnapGuides(finalBox, {
          x: affectsX ? [{ kind: 'edge', value: movingX }] : [],
          y: affectsY ? [{ kind: 'edge', value: movingY }] : [],
        }, ds.resizeSnapTargets), squareLine));
      } else {
        applySnapGuides(withSquareGuide(null, squareLine));
      }

      // UX 2026-04-19 diag: throttle-logged pointermove during resize so
      // future-Claude can see scale deltas vs pointer position over time
      // without flooding the console. Logs first tick + every ~120ms.
      const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const lastLog = dragStateRef.current.lastMoveLogAt || 0;
      if (!lastLog || nowMs - lastLog >= 120) {
        dragStateRef.current.lastMoveLogAt = nowMs;
        try {
          const curObj = annotations?.objects?.[ds.annotationIndex];
          const movePayload = {
            ts: new Date().toISOString(),
            handleId: ds.handleId,
            annotationIndex: ds.annotationIndex,
            pointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
            pointerDelta: { dx: (svgPoint?.x || 0) - (ds.startSVGPoint?.x || 0), dy: (svgPoint?.y || 0) - (ds.startSVGPoint?.y || 0) },
            computedScale: { newScaleX, newScaleY },
            computedPos: { newLeft: resizeCommitLeft, newTop: resizeCommitTop },
            originalProps: ds.originalProps,
            anchor: { x: ds.anchorX, y: ds.anchorY },
            liveBboxGuess: curObj ? getAnnotationBBox({ ...curObj, scaleX: newScaleX, scaleY: newScaleY, left: newLeft, top: newTop }) : null,
            curObjSnapshot: curObj ? {
              objType: curObj.type, tool: curObj.tool,
              left: curObj.left, top: curObj.top,
              width: curObj.width, height: curObj.height,
              scaleX: curObj.scaleX, scaleY: curObj.scaleY,
              x1: curObj.x1, y1: curObj.y1, x2: curObj.x2, y2: curObj.y2,
            } : null,
          };
          diagLog('[BboxScaleDiag] move ' + JSON.stringify(movePayload));
        } catch (err) { console.warn('[BboxScaleDiag] move log failed', err); }
      }

      // UX: polygon/polyline live preview. SVGAnnotationLayer re-renders the
      // shape by applying these `left`/`top` values through the renderer's
      // transform chain `translate(left, top) scale(sx, sy) translate(-pathOffset)`
      // — i.e. OBJECT-space. The resize formula above produced `newLeft`/`newTop`
      // in visible-bbox space (since originalProps.left was set to bbox.left at
      // pointer-down). Translate here so the live preview tracks the cursor
      // instead of drifting off the page.
      let visualLeft = newLeft;
      let visualTop = newTop;
      if (isCounterResize && objForFlip) {
        // Paint the pin exactly as it will be saved (size, place, nub).
        setVisualTransform({
          id: ds.annotationIndex,
          dx: 0,
          dy: 0,
          previewObjects: {
            [ds.annotationIndex]: {
              ...objForFlip,
              radius: counterNewRadius,
              scaleX: 1,
              scaleY: 1,
              left: resizeCommitLeft,
              top: resizeCommitTop,
              data: { ...(objForFlip.data || {}), pointerAngle: counterPointerAngle },
            },
          },
        });
        return;
      }
      if (isTextResize && objForFlip) {
        // Paint the box exactly as it will be saved.
        setVisualTransform({
          id: ds.annotationIndex,
          dx: 0,
          dy: 0,
          previewObjects: {
            [ds.annotationIndex]: {
              ...objForFlip,
              ...textBoxAfterResize(objForFlip, { scaleX: newScaleX, scaleY: newScaleY, left: newLeft, top: newTop }, ds.originalProps, sideFit(ds.handleId)),
            },
          },
        });
        return;
      }
      if (ds.originalProps.isPointsShape) {
        // w63: a points shape shows (and saves) its flip by mirroring its
        // points, through the SAME builder the pointer-up commit uses, so the
        // preview is exactly what gets saved.
        const pointsSource = annotations?.objects?.[ds.annotationIndex];
        if (pointsSource && (newScaleX < 0 || newScaleY < 0)) {
          setVisualTransform({
            id: ds.annotationIndex,
            dx: 0,
            dy: 0,
            previewObjects: {
              [ds.annotationIndex]: buildPointsShapeResize(
                pointsSource,
                { scaleX: newScaleX, scaleY: newScaleY, left: newLeft, top: newTop },
                ds.originalProps,
              ),
            },
          });
          return;
        }
        const sxAbs = Math.abs(newScaleX);
        const syAbs = Math.abs(newScaleY);
        visualLeft = newLeft - sxAbs * (ds.originalProps.pointsLocalMinX - ds.originalProps.pointsPathOffsetX);
        visualTop = newTop - syAbs * (ds.originalProps.pointsLocalMinY - ds.originalProps.pointsPathOffsetY);
      }
      setVisualTransform({
        id: ds.annotationIndex,
        dx: 0, dy: 0,
        resize: {
          scaleX: newScaleX,
          scaleY: newScaleY,
          left: visualLeft,
          top: visualTop,
          anchorX: resizeAnchorX,
          anchorY: resizeAnchorY,
          pageMatrix: pathResizePageMatrix,
        },
      });
    } else if (ds.mode === 'rotate') {
      // Compute angle from center of annotation to current pointer position
      const dx = svgPoint.x - ds.centerX;
      const dy = svgPoint.y - ds.centerY;
      const radians = Math.atan2(dy, dx);
      // UX 2026-09-09: offset-preserving rotation, same contract as the resize
      // grab offset above. A cloud's rotation handle hangs off the padded
      // crown frame, whose horizontal midpoint need not sit over the shape's
      // rotation pivot, so the raw pointer bearing would snap the cloud on
      // grab. `rotateGrabOffsetDeg` is 0 for every shape whose handle already
      // sits on its own bbox, leaving their behaviour untouched.
      let newAngle = normalizeAngle(radians) - (ds.rotateGrabOffsetDeg || 0);
      newAngle = ((newAngle % 360) + 360) % 360;

      // Canvas audit chunk 3 (Drawboard): whole degrees, pulled to 0 / 90 /
      // 180 / 270 within 4°; Shift = hard snap-angle steps (Settings, 15° by default; was a soft 45° snap
      // that only caught within 3°); Alt = free.
      newAngle = snapRotationDegrees(newAngle, { shift: e.shiftKey, free: isSnapFreeModifier(e) });
      newAngle = ((newAngle % 360) + 360) % 360;

      // UX 2026-04-20: counters don't rotate their bubble or number — the
      // rotation handle and angle pill drive the nub direction only. Map
      // the handle's Fabric-convention angle (0 = up, 90 = right) to the
      // nub's 3-o'clock-based pointerAngle (0 = right, 90 = down). The
      // -90° offset ties "handle at top" → "nub points up" so the first
      // pointermove doesn't snap the pin 90° away from the cursor.
      const rotObj = annotations?.objects?.[ds.annotationIndex];
      if (rotObj?.data?.type === 'counter') {
        const counterPointerAngle = ((newAngle - 90) % 360 + 360) % 360;
        dragStateRef.current.currentAngle = counterPointerAngle;
        setVisualTransform({
          id: ds.annotationIndex,
          dx: 0,
          dy: 0,
          counterPointerAngle,
        });
        setInteractionState('rotating');
        return;
      }

      // Delta from original angle — the wrapper <g> already renders the committed angle,
      // so the visual transform must only apply the change to avoid double-rotation.
      const deltaAngle = newAngle - (ds.originalProps.angle || 0);

      dragStateRef.current.currentAngle = newAngle;
      setInteractionState('rotating');
      setVisualTransform({
        id: ds.annotationIndex,
        dx: 0, dy: 0,
        rotate: { angle: newAngle, deltaAngle, cx: ds.centerX, cy: ds.centerY },
      });

      // UX 2026-04-19 diag: throttled rotate move log — lets future-Claude
      // compare how rect/circle rotate (renderer honors obj.angle) against
      // how line/arrow rotate (renderer ignores obj.angle) so the asymmetry
      // shows up directly in the transcript. 120ms throttle mirrors resize.
      const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const lastLog = dragStateRef.current.lastRotateLogAt || 0;
      if (!lastLog || nowMs - lastLog >= 120) {
        dragStateRef.current.lastRotateLogAt = nowMs;
        try {
          const curObj = annotations?.objects?.[ds.annotationIndex];
          const rotPayload = {
            ts: new Date().toISOString(),
            handleId: ds.handleId,
            annotationIndex: ds.annotationIndex,
            pointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
            center: { x: ds.centerX, y: ds.centerY },
            newAngleDeg: newAngle,
            deltaAngleDeg: deltaAngle,
            originalAngleDeg: ds.originalProps.angle || 0,
            visualTransformApplied: { angle: newAngle, deltaAngle, cx: ds.centerX, cy: ds.centerY },
            curObjSnapshot: curObj ? {
              objType: curObj.type, tool: curObj.tool,
              left: curObj.left, top: curObj.top,
              width: curObj.width, height: curObj.height,
              scaleX: curObj.scaleX, scaleY: curObj.scaleY,
              angle: curObj.angle,
              x1: curObj.x1, y1: curObj.y1, x2: curObj.x2, y2: curObj.y2,
              radius: curObj.radius, rx: curObj.rx, ry: curObj.ry,
              points: Array.isArray(curObj.points) ? curObj.points.length : undefined,
            } : null,
          };
          diagLog('[BboxScaleDiag] rotate-move ' + JSON.stringify(rotPayload));
        } catch (err) { console.warn('[BboxScaleDiag] rotate-move log failed', err); }
      }
    } else if (ds.mode === 'callout-part') {
      clearDragTextSelection();
      // UX: Phase 14 CALL-10 — per-drag update of one or more callout
      // positions. Uses cached ctmInverse for consistent screen→page
      // conversion. Delta math is integer-clean: capture the original
      // normalized coords at pointerdown, apply delta-in-page-coords /
      // pageSize each frame. See 14-CONTEXT.md Area 3 drag MVP.
      let dxPage = svgPoint.x - ds.startSVGPoint.x;
      let dyPage = svgPoint.y - ds.startSVGPoint.y;
      // UX: normalize delta by page dimensions so the callout's stored
      // 0-1 coords stay in page-relative space regardless of zoom level.
      const W = pageWidth || 1;
      const H = pageHeight || 1;
      // Canvas audit chunk 2: moving a callout (its text box, or the whole
      // thing) snaps its text box to other marks. The arrow tip and the knee
      // point at the drawing, so they follow the pointer freely.
      if (ds.partType === 'textBox' || ds.partType === 'whole') {
        resetSnapIfNewDrag(ds);
        if (ds.snapBox === undefined) {
          ds.snapBox = ds.originalCalloutPositions
            ? calloutSnapBox(ds.originalCalloutPositions, W, H)
            : null;
          ds.snapTargets = ds.snapBox ? collectSnapTargets({ calloutIds: [ds.calloutId] }) : [];
        }
        const snappedCallout = snapMoveDelta(ds, dxPage, dyPage, e);
        dxPage = snappedCallout.dx;
        dyPage = snappedCallout.dy;
      }
      const dxNorm = dxPage / W;
      const dyNorm = dyPage / H;

      const original = ds.originalCalloutPositions;
      if (!original) return;

      // UX: Phase 15 UAT-3 Issue 3 — compute the FULL proposed callout state
      // (all three positions) for every partType so the distance-rule
      // validator sees a consistent world. Non-dragged positions stay at
      // their drag-start values; 'whole' translates everything together.
      const proposed = {
        arrowTip: { ...original.arrowTip },
        knee: { ...original.knee },
        textBoxPosition: { ...original.textBoxPosition },
      };
      switch (ds.partType) {
        case 'arrowTip':
          proposed.arrowTip = {
            x: original.arrowTip.x + dxNorm,
            y: original.arrowTip.y + dyNorm,
          };
          break;
        case 'knee':
          proposed.knee = {
            x: ds.kneeOrigin ? (ds.kneeOrigin.x + dxPage) / W : original.knee.x + dxNorm,
            y: ds.kneeOrigin ? (ds.kneeOrigin.y + dyPage) / H : original.knee.y + dyNorm,
          };
          break;
        case 'textBox':
          proposed.textBoxPosition = {
            x: original.textBoxPosition.x + dxNorm,
            y: original.textBoxPosition.y + dyNorm,
          };
          break;
        case 'whole': {
          // w59: a whole-callout move keeps the callout on the page with the
          // same rigid rule as marks, the arrow-key nudge and group moves
          // (utils/moveCommit.js). It used to follow the pointer off the
          // page, where it could no longer be picked.
          const wholeBox = getCalloutPageBox(original, W, H);
          const kept = clampMoveDelta(wholeBox ? [wholeBox] : [], dxPage, dyPage, W, H);
          const keptX = kept.dx / W;
          const keptY = kept.dy / H;
          proposed.arrowTip = {
            x: original.arrowTip.x + keptX,
            y: original.arrowTip.y + keptY,
          };
          proposed.knee = {
            x: original.knee.x + keptX,
            y: original.knee.y + keptY,
          };
          proposed.textBoxPosition = {
            x: original.textBoxPosition.x + keptX,
            y: original.textBoxPosition.y + keptY,
          };
          break;
        }
        case 'textBoxResize': {
          // UX: Phase 15 UAT-3 (2026-04-17) — corner-drag resize of the
          // callout textbox. Fixed-anchor math: the corner OPPOSITE the
          // grabbed corner stays put, the grabbed corner follows the
          // pointer. New rect dims fall out of that. Minimum size floor
          // (20px on each axis) matches the renderCallout min textBox dims.
          // Owner Test 45 (2026-10-06): eight grabbers, rectangle-style - a
          // corner moves both of its edges, an edge grabber only its own
          // (utils/markBorderOutline.js resizeCalloutBox).
          const resizePatch = resizeCalloutBox(
            {
              position: original.textBoxPosition,
              width: original.textBoxWidth || 0,
              height: original.textBoxHeight || 0,
            },
            ds.textBoxCorner || 'br',
            dxNorm,
            dyNorm,
            20 / W,
            20 / H,
          );
          if (ds.kneeFollows) resizePatch.knee = calloutKneeAfter(original, { ...original, ...resizePatch }, W, H);
          ds.currentCalloutPatch = resizePatch;
          setVisualTransform({
            id: 'callout',
            calloutPreviews: { [ds.calloutId]: resizePatch },
          });
          setInteractionState('dragging');
          return;
        }
        default:
          return;
      }
      if (ds.kneeFollows) proposed.knee = calloutKneeAfter(original, { ...original, ...proposed }, W, H);
      if ((ds.partType === 'textBox' || ds.partType === 'whole') && ds.snapBox && !isAnnotationSnapFree(e)) {
        const shownBox = calloutSnapBox({ ...original, textBoxPosition: proposed.textBoxPosition }, W, H);
        applySnapGuides(shownBox ? buildSnapGuides(shownBox, snapFeatures(shownBox), ds.snapTargets) : null);
      } else {
        applySnapGuides(null);
      }

      // UX: Phase 15 UAT-3 (2026-04-17) — free-drag model. During a drag
      // the user sees raw pointer-follow on the handle they grabbed — no
      // mid-drag pin, no mid-drag reroute. The combined-tools reference
      // behaves the same way: cheap, responsive drag while the mouse is
      // down, discipline on release. Each frame we also validate the
      // proposed positions against the four distance rules and stash the
      // most recent rule-compliant snapshot in lastSafeCalloutPositions —
      // handlePointerUp uses it to roll back if the drop-point itself fails
      // the rule check.
      const atPx = { x: proposed.arrowTip.x * W, y: proposed.arrowTip.y * H };
      const kneePx = { x: proposed.knee.x * W, y: proposed.knee.y * H };
      const boxLeftPx = proposed.textBoxPosition.x * W;
      const boxTopPx = proposed.textBoxPosition.y * H;
      const boxWPx = (original.textBoxWidth || 0) * W;
      const boxHPx = (original.textBoxHeight || 0) * H;
      // UX: 2026-05-18 — extend the rule rect's bottom by the descender buffer
      // the renderer adds (fontSize * 0.35) so the validator measures against
      // the box the user actually sees (matches renderCallout + calloutGeometry).
      const calloutDescBuffer = Number(original.fontSize || 12) * 0.35;
      const boxRightPx = boxLeftPx + boxWPx;
      const boxBottomPx = boxTopPx + boxHPx + calloutDescBuffer;

      const distPointToRect = (p, l, t, r, b) => {
        const dx = Math.max(0, Math.max(l - p.x, p.x - r));
        const dy = Math.max(0, Math.max(t - p.y, p.y - b));
        return Math.sqrt(dx * dx + dy * dy);
      };
      const pointInsideRect = (p, l, t, r, b) =>
        p.x >= l && p.x <= r && p.y >= t && p.y <= b;

      // 'whole' drag preserves all relative distances by construction, so
      // its proposed frame is trivially safe — always refresh lastSafe.
      const arrowToBoxDist = distPointToRect(atPx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);
      const arrowInsideBox = pointInsideRect(atPx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);
      const kneeToArrowDist = Math.hypot(kneePx.x - atPx.x, kneePx.y - atPx.y);
      const kneeToBoxDist = distPointToRect(kneePx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);
      const kneeInsideBox = pointInsideRect(kneePx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);

      // UX: Phase 15 UAT-3 (2026-04-18) — Liang-Barsky segment-through-rect
      // check used by the knee-drag rule set. Returns true when the
      // knee→arrow segment cuts through the textbox interior.
      const segmentCrossesRect = (p1, p2, l, t, r, b) => {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        let t0 = 0, t1 = 1;
        const pp = [-dx, dx, -dy, dy];
        const qq = [p1.x - l, r - p1.x, p1.y - t, b - p1.y];
        for (let i = 0; i < 4; i++) {
          if (pp[i] === 0) {
            if (qq[i] < 0) return false;
          } else {
            const rr = qq[i] / pp[i];
            if (pp[i] < 0) {
              if (rr > t1) return false;
              if (rr > t0) t0 = rr;
            } else {
              if (rr < t0) return false;
              if (rr < t1) t1 = rr;
            }
          }
        }
        return t0 < t1 && t1 > 0.0001 && t0 < 0.9999;
      };

      // Collision distances must match the handle the user actually sees.
      // Handles render at HANDLE_RADIUS * clampInverseScale(inverseScale)
      // in page units (the clamp is the zoom-out balloon fix), so the rule uses
      // that same clamped effective radius — a static radius only lines up at
      // 100% zoom and otherwise leaves a gap that can never be closed.
      const effHandleR = HANDLE_RADIUS * clampInverseScale(inverseScale);
      const minHandleToBox = effHandleR;        // handle edge meets the border
      const minHandleToHandle = effHandleR * 2; // two handle circles edge-to-edge
      // Knee / arrow handles must also clear the four textbox CORNER handles.
      // Those handle circles sit on the box corners and stick out past the
      // border, so the box-border distance alone misses them (user report
      // 2026-05-18: knee/arrow handles still collide with corner handles).
      const frameBoxCorners = [
        { x: boxLeftPx, y: boxTopPx }, { x: boxRightPx, y: boxTopPx },
        { x: boxLeftPx, y: boxBottomPx }, { x: boxRightPx, y: boxBottomPx },
      ];
      const frameClearsCorners = (p) =>
        frameBoxCorners.every((c) => Math.hypot(p.x - c.x, p.y - c.y) >= minHandleToHandle);
      let frameSafe;
      if (ds.partType === 'whole') {
        frameSafe = true;
      } else if (ds.kneeFollows) {
        // The bend is always put right, so only the tip has rules to meet.
        frameSafe = !arrowInsideBox && arrowToBoxDist >= minHandleToBox && frameClearsCorners(atPx);
      } else if (
        ds.partType === 'knee'
        || ds.partType === 'textBox'
        || ds.partType === 'textBoxResize'
      ) {
        // UX: 2026-05-18 — knee / textbox / resize drags count as "safe" only
        // when nothing overlaps: knee and arrow stay outside the box, each
        // handle circle may touch the border but not cross it, the two handle
        // circles may touch but not overlap, and line2 doesn't cut the box.
        // Unsafe frames do not advance lastSafe.
        frameSafe = !kneeInsideBox
          && !arrowInsideBox
          && kneeToBoxDist >= minHandleToBox
          && arrowToBoxDist >= minHandleToBox
          && kneeToArrowDist >= minHandleToHandle
          && frameClearsCorners(kneePx)
          && frameClearsCorners(atPx)
          && !segmentCrossesRect(kneePx, atPx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);
      } else {
        // Arrow drag. The knee stays put, so an arrow position that makes the
        // knee→arrow line cut through the textbox is rejected here — the arrow
        // shows red and snaps back; the user moves the knee aside instead.
        frameSafe = !arrowInsideBox
          && arrowToBoxDist >= minHandleToBox
          && kneeToArrowDist >= minHandleToHandle
          && !kneeInsideBox
          && kneeToBoxDist >= minHandleToBox
          && frameClearsCorners(kneePx)
          && frameClearsCorners(atPx)
          && !segmentCrossesRect(kneePx, atPx, boxLeftPx, boxTopPx, boxRightPx, boxBottomPx);
      }
      if (frameSafe) {
        ds.lastSafeCalloutPositions = {
          arrowTip: { ...proposed.arrowTip },
          knee: { ...proposed.knee },
          textBoxPosition: { ...proposed.textBoxPosition },
        };
      }

      // Emit the raw proposed patch every frame — handle follows pointer
      // 1:1. Release-time rollback happens in handlePointerUp.
      let patch;
      switch (ds.partType) {
        case 'arrowTip':
          patch = { arrowTip: proposed.arrowTip };
          if (ds.kneeFollows) patch.knee = proposed.knee;
          break;
        case 'knee':
          patch = { knee: proposed.knee };
          break;
        case 'textBox':
          patch = { textBoxPosition: proposed.textBoxPosition };
          if (ds.kneeFollows) patch.knee = proposed.knee;
          break;
        case 'whole':
          patch = {
            arrowTip: proposed.arrowTip,
            knee: proposed.knee,
            textBoxPosition: proposed.textBoxPosition,
          };
          break;
        default:
          return;
      }

      if (patch && ds.calloutId) {
        ds.currentCalloutPatch = patch;
        setVisualTransform({
          id: 'callout',
          calloutPreviews: { [ds.calloutId]: patch },
          // UX: 2026-05-18 — surface this frame's rule check so the renderer
          // can paint the dragged handle's ring red when the current spot
          // would be rejected on release. `frameSafe` is the same predicate
          // the release-time rollback uses; red === "this won't be accepted".
          calloutDragInvalid: !frameSafe,
        });
      }
      setInteractionState('dragging');
    }
  }, [svgRef, annotations, onSaveAnnotations, pageWidth, pageHeight, onUpdateCalloutLive, applyMarqueeState, applyLassoState, inverseScale, clampMarkerGroupDelta, callouts, getGroupMarkerBoxes, applySnapGuides, collectSnapTargets, snapMoveDelta, showMoveGuides, ensureSingleMoveSnap, resolveCopyDrag, ensureGroupMoveSnap, marqueeAt]);

  /**
   * Pointer up on root SVG: commit drag changes to annotation data.
   */
  const handlePointerUp = useCallback((e) => {
    applySnapGuides(null);
    const lasso = lassoStateRef.current;
    if (lasso) {
      if (e.pointerId !== lasso.pointerId) return;
      const raw = screenToSVG(svgRef.current, e.clientX, e.clientY);
      const finalPoint = {
        x: Math.max(0, Math.min(pageWidth, raw.x)),
        y: Math.max(0, Math.min(pageHeight, raw.y)),
      };
      const sampled = shouldSampleLassoPoint(lasso.points.at(-1), finalPoint, inverseScale, 0.5)
        ? [...lasso.points, finalPoint]
        : lasso.points;
      const simplified = simplifyLassoPoints(sampled, LASSO_SIMPLIFY_PX * inverseScale);
      const mode = lasso.modeOverride || lasso.mode || getLassoModeFromTrail(sampled) || 'window';
      const validation = mode === 'fence'
        ? { polygon: simplified.filter((point, index, list) => (
            Number.isFinite(point?.x) && Number.isFinite(point?.y)
            && (index === 0 || point.x !== list[index - 1]?.x || point.y !== list[index - 1]?.y)
          )), issue: null }
        : getLassoPolygonValidation(simplified);
      const polygon = validation.polygon?.length >= (mode === 'fence' ? 2 : 3) ? validation.polygon : null;
      cancelLasso(e.pointerId);
      if (!polygon) {
        if (validation.issue === 'self-intersection') return;
        // keepOnClick: the lasso began on a mark it just picked (rule 3).
        if (!lasso.shiftHeld && !lasso.keepOnClick) {
          deselectAll();
          onSelectedCalloutIdsChange?.(new Set());
          clearSelectedMarkers();
          clearOtherPageSelections(pageNumber, documentId);
        }
        return;
      }
      // w53: Survey Markers the lasso caught (same window / crossing rule).
      const lassoMarkerHits = resolveSurveyMarkerLassoHits(getSurveyMarkerMembers?.() || [], polygon, mode);
      updateSelectedMarkers(lassoMarkerHits, lasso.altHeld ? 'subtract' : (lasso.shiftHeld ? 'add' : 'replace'));
      const rawHits = resolveLassoHits({
        lassoPolygon: polygon,
        mode,
        annotations,
        // w52: hidden / space-inert callouts are never caught.
        callouts: filterSelectableCallouts(callouts, isCalloutSelectable),
        pageWidth,
        pageHeight,
        pageNumber,
        selectableAnnotationIndices: typeof getSelectableAnnotationIndices === 'function'
          ? getSelectableAnnotationIndices()
          : undefined,
      });
      const annotationIndices = filterMarqueeHits(
        rawHits.annotationIndices,
        annotations,
        viewerId,
        documentOwnerId,
      );
      if (lasso.altHeld) {
        if (annotationIndices.length) {
          setSelectedIds((previous) => {
            const next = new Set(previous);
            annotationIndices.forEach((index) => next.delete(index));
            return next;
          });
        }
        if (rawHits.calloutIds.length && onSelectedCalloutIdsChange) {
          const nextCallouts = new Set(
            selectedCalloutIds instanceof Set ? selectedCalloutIds : selectedCalloutIds || [],
          );
          rawHits.calloutIds.forEach((id) => nextCallouts.delete(id));
          onSelectedCalloutIdsChange(nextCallouts);
        }
      } else if (lasso.shiftHeld) {
        if (annotationIndices.length) {
          setSelectedIds((previous) => new Set([...previous, ...annotationIndices]));
        }
        if (rawHits.calloutIds.length && onSelectedCalloutIdsChange) {
          onSelectedCalloutIdsChange(new Set([
            ...(selectedCalloutIds instanceof Set ? selectedCalloutIds : selectedCalloutIds || []),
            ...rawHits.calloutIds,
          ]));
        }
      } else {
        // Also when it caught nothing: a pick on another page goes, as here.
        clearOtherPageSelections(pageNumber, documentId);
        setSelectedIds(new Set(annotationIndices));
        onSelectedCalloutIdsChange?.(new Set(rawHits.calloutIds));
      }
      return;
    }
    // UX: Phase 19 — marquee release path. Runs BEFORE annotation drag
    // release so the marquee owns pointerup whenever it's tracking.
    //   - Sub-threshold release (no `active` flag set): treat as empty-
    //     space click; deselect on unmodified click, no-op with Shift.
    //   - Above-threshold release: resolve hits, apply selection per
    //     modifier rules, clear marquee state.
    const tracked = marqueeStateRef.current;
    if (tracked && (tracked.pointerId == null || tracked.pointerId === e.pointerId)) {
      // A slow phone lifts the finger at the end spot with no move before it:
      // the box still ends where the finger left the page.
      const mq = marqueeAt(tracked, e);
      const wasActive = mq.active;
      if (wasActive) clearDragTextSelection();
      applyMarqueeState(null);
      try { svgRef.current?.releasePointerCapture?.(mq.pointerId ?? e.pointerId); } catch (_) { /* optional */ }

      if (!wasActive) {
        // keepOnClick: the marquee began on a mark it just picked (rule 3).
        if (!mq.shiftHeld && !mq.keepOnClick) {
          deselectAll();
          if (onSelectedCalloutIdsChange) onSelectedCalloutIdsChange(new Set());
          clearSelectedMarkers();
          clearOtherPageSelections(pageNumber, documentId);
        }
        return;
      }

      const marqueeRect = getMarqueeRect(mq);
      const direction = getMarqueeDirection(mq);
      // w53: Survey Markers the marquee caught (same window / crossing rule).
      const marqueeMarkerHits = resolveSurveyMarkerMarqueeHits(getSurveyMarkerMembers?.() || [], marqueeRect, direction);
      updateSelectedMarkers(marqueeMarkerHits, mq.altHeld ? 'subtract' : (mq.shiftHeld ? 'add' : 'replace'));
      const rawHits = resolveMarqueeHits({
        marqueeRect,
        direction,
        annotations,
        // w52: hidden / space-inert callouts are never caught.
        callouts: filterSelectableCallouts(callouts, isCalloutSelectable),
        pageWidth,
        pageHeight,
        pageNumber,
        selectableAnnotationIndices: typeof getSelectableAnnotationIndices === 'function'
          ? getSelectableAnnotationIndices()
          : undefined,
        onCandidateDiagnostic: (entry) => {
          if (typeof window === 'undefined') return;
          if (!window.__marqueeHitDiagnostics) window.__marqueeHitDiagnostics = [];
          const obj = entry?.obj || null;
          window.__marqueeHitDiagnostics.push({
            at: new Date().toISOString(),
            pageNumber,
            index: entry?.index,
            included: entry?.included,
            reason: entry?.reason,
            bbox: entry?.bbox || null,
            id: obj?.id || null,
            fabricId: obj?.data?.fabricId || null,
            annotationId: obj?.annotationId || obj?.data?.annotationId || null,
            type: obj?.type || null,
            tool: obj?.tool || null,
            dataType: obj?.data?.type || null,
            fill: obj?.fill ?? null,
            stroke: obj?.stroke ?? null,
            strokeWidth: obj?.strokeWidth ?? null,
            opacity: obj?.opacity ?? null,
            visible: obj?.visible ?? null,
            moduleId: obj?.moduleId || null,
            regionId: obj?.regionId || null,
            spaceId: obj?.spaceId || null,
          });
        },
      });
      // Phase 35 Plan 03 — owner-aware marquee post-filter. CONTEXT.md AC #1:
      // a non-owner marquee across mixed-author content only catches the
      // viewer's own annotations — foreign-author marks are dropped before
      // selection state updates. Owner-mode is a same-reference passthrough
      // inside filterMarqueeHits (canModify short-circuits to true for the
      // document owner), so the owner hot path stays React-memoization-clean.
      // Callout hits are not filtered here — callout ownership semantics live
      // in App.jsx's callout pipeline; the marquee passes the raw callout ids
      // through unchanged for now.
      const annotationIndices = filterMarqueeHits(
        rawHits.annotationIndices,
        annotations,
        viewerId,
        documentOwnerId,
      );
      const calloutIds = rawHits.calloutIds;

      if (mq.altHeld) {
        // Subtract: remove marquee hits from the existing selection.
        // Alt wins over Shift if both held. Empty result is a no-op.
        // Phase 35 Plan 03 — defense-in-depth gate at the Alt subtract site.
        // annotationIndices is already filtered by filterMarqueeHits above,
        // so for the document owner this is a same-reference passthrough.
        // Each remaining hit is re-checked through the click-hit gate so a
        // stale annotation lookup (e.g. annotation deleted between marquee
        // resolve and pointerup commit) cannot leave a foreign-author index
        // in the subtract set. CONTEXT.md AC: collaborator alt-marquee never
        // touches foreign-author selection state.
        const ownAltHits = annotationIndices.filter((i) => canSelectAnnotationByIndex(i));
        if (ownAltHits.length > 0) {
          setSelectedIds((prev) => {
            const nextSet = new Set(prev);
            for (const i of ownAltHits) nextSet.delete(i);
            return nextSet;
          });
        }
        if (calloutIds.length > 0 && onSelectedCalloutIdsChange) {
          const nextCallouts = new Set(selectedCalloutIds instanceof Set ? selectedCalloutIds : selectedCalloutIds || []);
          calloutIds.forEach((id) => nextCallouts.delete(id));
          onSelectedCalloutIdsChange(nextCallouts);
        }
      } else if (mq.shiftHeld) {
        // Union: add marquee hits to the existing selection. Empty result
        // + Shift held is a no-op per 19-CONTEXT.md acceptance criteria.
        if (annotationIndices.length > 0) {
          setSelectedIds((prev) => {
            const nextSet = new Set(prev);
            for (const i of annotationIndices) nextSet.add(i);
            return nextSet;
          });
        }
        if (calloutIds.length > 0 && onSelectedCalloutIdsChange) {
          // Added to the callouts already picked, as the lasso does.
          onSelectedCalloutIdsChange(new Set([
            ...(selectedCalloutIds instanceof Set ? selectedCalloutIds : selectedCalloutIds || []),
            ...calloutIds,
          ]));
        }
      } else {
        // Replace: marquee hits become the entire selection, including
        // the "clear everything" case when the result is empty. A pick on
        // another page goes too, as it does on a click there.
        clearOtherPageSelections(pageNumber, documentId);
        setSelectedIds(new Set(annotationIndices));
        if (onSelectedCalloutIdsChange) {
          onSelectedCalloutIdsChange(new Set(calloutIds));
        }
      }
      return;
    }

    const ds = dragStateRef.current;
    if (!ds.active) return;
    if (ds.mode === 'text-markup-horizontal' && e.pointerId !== ds.pointerId) return;
    // A resize or turn left behind (a second finger turned the gesture into a
    // pinch and its release never came here) whose mark is gone: drop it
    // rather than commit onto nothing (R5 K1c: a later draw threw on
    // obj.type). A move finds its mark by id below, so it is not dropped here.
    if ((ds.mode === 'resize' || ds.mode === 'rotate')
      && ds.annotationIndex != null && !annotations?.objects?.[ds.annotationIndex]) {
      try { e.target?.releasePointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      dragStateRef.current = { ...ds, active: false, mode: null, currentResize: null, currentAngle: undefined };
      setVisualTransform(null);
      setInteractionState('idle');
      return;
    }
    markAnnotationPointerRelease(ds.diagGestureId, {
      action: ds.mode,
      handleId: ds.handleId || null,
      partType: ds.partType || null,
    });

    // Owner after Test 46: let go over another page -> the marks move there
    // (one save, one undo step — PDFViewer handleMoveMarksToPage).
    // Copy-drag: Ctrl / Cmd down at let-go -> the marks stay and a copy lands
    // where they were dragged to (one paste, one Undo step, the copy picked).
    const moveDrag = ds.mode === 'move' || ds.mode === 'group-move';
    const copyDrop = moveDrag && !ds.orbitBase
      && typeof onCopyDragDropRef.current === 'function' && isCopyDragEvent(e);
    // A copy let go over another page lands there (the viewer pastes it on
    // that page; the originals stay).
    const crossPageCopied = copyDrop && (() => {
      const landing = crossPageMove.land(ds, e);
      if (!landing) return false;
      const indices = landing.indices
        .map((index, k) => resolveMarkIndex(annotations?.objects, index, landing.ids[k] ?? null))
        .filter((index) => index >= 0);
      if (indices.length === 0) return false;
      onCopyDragDropRef.current({ indices }, landing.dx, landing.dy, landing.toPage);
      return true;
    })();
    const crossPageDropped = crossPageCopied || (!copyDrop && moveDrag && crossPageMove.drop(ds, e));
    if (crossPageDropped) {
      try { e.target?.releasePointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      justDraggedAtRef.current = Date.now();
    } else if (ds.mode === 'move') {
      const pt = new DOMPoint(e.clientX, e.clientY);
      const svgPoint = ds.ctmInverse
        ? pt.matrixTransform(ds.ctmInverse)
        : screenToSVG(svgRef.current, e.clientX, e.clientY);

      const dx = svgPoint.x - ds.startSVGPoint.x;
      const dy = svgPoint.y - ds.startSVGPoint.y;

      // Only commit a real drag, not a click (w59: 2 screen px at high zoom,
      // never more than 2 page units — utils/moveCommit.js).
      // A Shift-orbit that turned back into a move always saves (its pose is
      // on screen even if the move part was tiny).
      if (isBeyondMoveThreshold(dx, dy, inverseScale, e.pointerType) || ds.orbitBase) {
        // w59: the drag-start facts the preview used (a drag released with
        // no pointermove in between fills them here).
        ensureMoveStart(ds, annotations?.objects);
        // w59: find the mark by id — a collaborator's add / delete during
        // the drag must not make the save miss it (or move another mark).
        const moveIndex = resolveMarkIndex(annotations?.objects, ds.annotationIndex, ds.markId);
        const obj = moveIndex >= 0 ? annotations?.objects?.[moveIndex] : null;
        // w59: the SAME page clamp the preview showed (one rigid rule shared
        // with the arrow-key nudge: never further off the page, a mark that
        // already hangs over an edge is never yanked back in). The old
        // per-release constrainToPage disagreed with the unclamped preview,
        // so a mark let go past the edge visibly snapped back.
        // Canvas audit chunk 2: the same snapped delta the preview showed.
        ensureSingleMoveSnap(ds);
        const snappedRelease = ds.orbitBase ? { dx, dy } : snapMoveDelta(ds, dx, dy, e);
        const { dx: actualDx, dy: actualDy } = clampMoveDelta(ds.moveBoxes, snappedRelease.dx, snappedRelease.dy, pageWidth, pageHeight);
        if (!obj) {
          reportDroppedMove({ reason: 'mark-gone', mode: 'move', id: ds.markId, dx, dy, pageNumber });
        } else if (actualDx === 0 && actualDy === 0 && !ds.orbitBase) {
          reportDroppedMove({
            reason: 'held-at-page-edge', mode: 'move', type: obj?.data?.type || obj?.type, id: ds.markId, dx, dy, pageNumber,
          });
        }
        if (obj && copyDrop && (actualDx !== 0 || actualDy !== 0)) {
          onCopyDragDropRef.current({ indices: [moveIndex] }, actualDx, actualDy);
          justDraggedAtRef.current = Date.now();
        } else if (obj && (actualDx !== 0 || actualDy !== 0 || ds.orbitBase)) {
          // Deep clone annotations and apply position update
          const updatedAnnotations = cloneAnnotations(annotations, [moveIndex]);
          const targetObj = updatedAnnotations.objects[moveIndex];

          // Absolute-coord path (user-drawn from FabricDrawingCanvas which
          // leaves left/top at zero + omits pathOffset): translate the path
          // data itself so the SVG renderer and Fabric eraser canvas agree
          // on position. Imported paths that have been normalized (Chunk 2)
          // now carry left/top as their world position with path data in
          // LOCAL coords starting at (0, 0) — those must NOT hit this
          // branch, or first-touch rebakes them back to world coords and
          // zeroes left/top, which then breaks every subsequent
          // resize/rotate. Requiring left/top to be null-or-zero keeps the
          // old behavior for internal live-drawn strokes while letting
          // normalized imports take the standard translate branch.
          const isAbsolutePath = isAbsoluteInkGeometry(obj);

          if (isAbsolutePath) {
            Object.assign(
              targetObj,
              commitInkObjectMove(
                targetObj,
                actualDx,
                actualDy,
              ),
            );
          } else {
            // Standard types (rect/circle/ellipse/line/text): accumulate delta
            // onto originalProps.left/top. Equivalent to the previous
            // `targetObj.left = constrained.left` for all these types since
            // bbox.left === obj.left for rect/circle/ellipse/line/text.
            targetObj.left = ds.originalProps.left + actualDx;
            targetObj.top = ds.originalProps.top + actualDy;
            // w59: a Shift-orbit before this move turned the counter's
            // pointer too — keep it (the preview showed it).
            if (ds.orbitBase?.data && targetObj.data) {
              targetObj.data = { ...targetObj.data, pointerAngle: ds.orbitBase.data.pointerAngle };
            }
            // UX 2026-04-20: the line's curve midpoint (obj.data.midpoint)
            // is stored in ABSOLUTE page coords, not as an offset from
            // obj.left/top like the endpoints are. A plain-move drag
            // translates obj.left/top (moving the endpoints with them)
            // but leaves an absolute-coord midpoint anchored to its
            // original world position — the curve reshapes on release
            // because the midpoint's offset from the new endpoint
            // midpoint is now different from what the user saw mid-drag.
            // Translate the midpoint by the same delta to keep the
            // bezier rigid.
            if (String(targetObj.type || '').toLowerCase() === 'line' && targetObj.data?.midpoint) {
              targetObj.data = {
                ...targetObj.data,
                midpoint: {
                  x: targetObj.data.midpoint.x + actualDx,
                  y: targetObj.data.midpoint.y + actualDy,
                },
              };
            }
          }

          // Save through existing pipeline (2 decimals, exactly like a
          // creation commit — see annotationCommitRounding).
          roundCommittedAnnotationsGeometry(updatedAnnotations, [moveIndex]);
          // A save the lock guard puts back shows the lock notice and logs
          // its own [MoveDiag] line (PDFViewer handleSaveAnnotations).
          onSaveAnnotations(updatedAnnotations, {
            source: 'object:modified',
            action: 'move',
            checkpointPolicy: 'normal',
          });

          // UX: the browser will emit a native `dblclick` if this pointerup
          // closes a click sequence that matches the double-click timing
          // window (click-to-select → click-drag-to-move fits it). Stamp
          // the drag-end time so `handleAnnotationDoubleClick` can suppress
          // that spurious dblclick and prevent the "everything vanishes"
          // edit-mode entry bug (see justDraggedAtRef declaration).
          justDraggedAtRef.current = Date.now();
        }
      }
    } else if (ds.mode === 'counter-orbit') {
      // UX 2026-04-20: if the pointer barely moved, treat this as a plain
      // Shift-click (multi-select toggle), not a rotation. Pointermove has
      // only been live-saving with 'skip' checkpoints so no undo entry
      // exists yet — bailing out here leaves the annotation state pristine.
      const pt = new DOMPoint(e.clientX, e.clientY);
      const endPoint = ds.ctmInverse
        ? pt.matrixTransform(ds.ctmInverse)
        : screenToSVG(svgRef.current, e.clientX, e.clientY);
      const moveDx = endPoint.x - ds.startSVGPoint.x;
      const moveDy = endPoint.y - ds.startSVGPoint.y;
      const movedFar = (moveDx * moveDx + moveDy * moveDy) > 9; // ~3px threshold
      if (movedFar) {
        // Per-field sync (2026-09-24): the orbit's page copy was taken when it
        // started; save the page as it is NOW with only this counter's own
        // change, so a collaborator's edit made meanwhile is not put back.
        const merged = ds.currentAnnotations
          ? mergeDraggedMarksOntoPage(annotations, ds.currentAnnotations, ds.startObjects)
          : null;
        if (merged) {
          onSaveAnnotations(merged.annotations, {
            source: 'counter:orbit-commit',
            action: 'counter-rotate',
            checkpointPolicy: 'normal',
          });
        }
        justDraggedAtRef.current = Date.now();
      } else {
        // Phase 35 Plan 03 — per-user delete authority gate at the
        // counter-orbit Shift-click toggle alternate path. The handler-entry
        // gate in handleAnnotationPointerDown already covered the click that
        // initiated this drag, but the dragstate persists across the move so
        // the toggle commit needs an explicit re-check at pointerup. AC #3:
        // a sub-threshold release on a foreign-author counter must NOT add
        // the index to the selection set. Owner-mode short-circuits inside
        // canModify so this is byte-identical for owner sessions.
        if (!canSelectAnnotationByIndex(ds.annotationIndex)) {
          return;
        }
        // Treat as Shift-click selection toggle.
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(ds.annotationIndex)) next.delete(ds.annotationIndex);
          else next.add(ds.annotationIndex);
          return next;
        });
      }
    } else if (ds.mode === 'vertex') {
      // Per-field sync (2026-09-24): ds.currentAnnotations is a copy of the
      // whole page taken at the last move frame. Saving it would put back
      // anything a collaborator changed since (another mark, this mark's
      // colour, a mark they added or deleted). Save the page as it is NOW
      // with only the dragged corner's geometry written onto this mark.
      const merged = ds.currentAnnotations
        ? mergeDraggedMarksOntoPage(annotations, ds.currentAnnotations, ds.startObjects)
        : null;
      if (merged) {
        roundCommittedAnnotationsGeometry(merged.annotations, merged.indexes);
        onSaveAnnotations(merged.annotations, {
          source: 'object:modified',
          action: ds.insertedVertex ? 'vertex-add' : 'vertex-move',
          checkpointPolicy: 'normal',
        });
      }
    } else if (ds.mode === 'endpoint' && ds.currentEndpoint) {
      // Pointermove is preview-only for lines/arrows; commit the real
      // annotation once here so sync + undo see one change per drag.
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      const { midpoint, ...endpointData } = ds.currentEndpoint;
      Object.assign(targetObj, endpointData);
      const newEpC = getLineEndpoints(targetObj);
      if (midpoint) {
        const newStart = { x: newEpC.x1, y: newEpC.y1 };
        const newEnd = { x: newEpC.x2, y: newEpC.y2 };
        if (shouldRevertEndpointCurve(midpoint, newStart, newEnd, STRAIGHTEN_SNAP_PX * inverseScale)) {
          clearMidpointFromAnnotation(targetObj);
        } else {
          applyMidpointToAnnotation(targetObj, midpoint);
        }
      }
      roundCommittedAnnotationsGeometry(updatedAnnotations, [ds.annotationIndex]);
      onSaveAnnotations(updatedAnnotations, {
        source: 'object:modified',
        action: 'endpoint-move',
        checkpointPolicy: 'normal',
      });
    } else if (ds.mode === 'dim-caption' && ds.currentCaptionOffset
      && (ds.currentCaptionOffset.x !== ds.originalCaptionOffset.x || ds.currentCaptionOffset.y !== ds.originalCaptionOffset.y)) {
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      if (isDimensionMeasure(targetObj)) {
        const dim = { ...targetObj.data.measure.dim };
        // Dropped back within 1 pt of the line's own spot: back on the line.
        if (Math.hypot(ds.currentCaptionOffset.x, ds.currentCaptionOffset.y) < 1) delete dim.captionOffset;
        else dim.captionOffset = ds.currentCaptionOffset;
        targetObj.data.measure.dim = dim;
        onSaveAnnotations(updatedAnnotations, {
          source: 'object:modified',
          action: 'caption-move',
          checkpointPolicy: 'normal',
        });
      }
    } else if (ds.mode === 'dim-caption-turn' && ds.currentCaptionTurn != null && ds.currentCaptionTurn !== ds.originalCaptionTurn) {
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      if (isDimensionMeasure(targetObj)) {
        const dim = { ...targetObj.data.measure.dim };
        if (ds.currentCaptionTurn) dim.captionTurn = ds.currentCaptionTurn;
        else delete dim.captionTurn;
        targetObj.data.measure.dim = dim;
        onSaveAnnotations(updatedAnnotations, {
          source: 'object:modified',
          action: 'caption-rotate',
          checkpointPolicy: 'normal',
        });
      }
    } else if (ds.mode === 'leader' && ds.currentLeader != null && ds.currentLeader !== ds.originalLeader) {
      // One undo step; the mark keeps everything else as it is now.
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      if (isDimensionMeasure(targetObj)) {
        targetObj.data.measure.dim = { ...targetObj.data.measure.dim, leader: ds.currentLeader };
        onSaveAnnotations(updatedAnnotations, {
          source: 'object:modified',
          action: 'leader-move',
          checkpointPolicy: 'normal',
        });
      }
    } else if (ds.mode === 'midpoint' && ds.currentMidpoint) {
      // Phase 15 LINE-02 / ARROW-02 — silent snap-to-straight at pointerup.
      // If the user released the midpoint within 10px of the baseline, clear
      // data.midpoint so the line re-enters the straight <line> render branch.
      // No visual indicator during drag (combined-tools behavior, 15-UI-SPEC §E).
      // Checkpoint policy 'normal' so this drag produces one undo entry.
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const targetObj = updatedAnnotations.objects[ds.annotationIndex];
      const { midpoint, ...midpointData } = ds.currentMidpoint;
      Object.assign(targetObj, midpointData);
      if (!midpoint) {
        clearMidpointFromAnnotation(targetObj);
      } else {
        applyMidpointToAnnotation(targetObj, midpoint);
      }
      roundCommittedAnnotationsGeometry(updatedAnnotations, [ds.annotationIndex]);
      onSaveAnnotations(updatedAnnotations, {
        source: 'object:modified',
        action: 'midpoint-move',
        checkpointPolicy: 'normal',
      });
    } else if ((ds.mode === 'group-rotate' || ds.mode === 'group-resize')
               && ds.groupMemberOriginals) {
      // A group resize's callouts are written FIRST and rendered (flushSync),
      // so the page save below is built on a page that already holds them and
      // closes ONE undo step for marks, callouts and Survey Markers together
      // (same order as the group move). Each callout patch lands on the
      // callout as it is now; its style keeps any change made meanwhile.
      const calloutPatchEntries = ds.mode === 'group-resize'
        ? Object.entries(ds.currentCalloutPatches || {})
        : [];
      if (calloutPatchEntries.length > 0 && typeof onUpdateCalloutLive === 'function') {
        flushSync(() => {
          for (const [cid, patch] of calloutPatchEntries) {
            const current = (callouts || []).find((c) => c && c.id === cid);
            // Only the style fields the resize changed land on the
            // callout's style as it is now.
            const startStyle = ds.groupCalloutResizeOriginals?.[cid]?.style || {};
            const styleChange = {};
            for (const key of ['fontSize', 'lineThickness']) {
              const next = patch.style?.[key];
              if (next != null && next !== startStyle[key]) styleChange[key] = next;
            }
            onUpdateCalloutLive(cid, patch.style
              ? { ...patch, style: { ...(current?.style || {}), ...styleChange } }
              : patch);
          }
        });
      }
      const markerBoundsEntries = Object.entries(ds.currentMarkerBounds || {});
      const baseAnnotations = calloutPatchEntries.length > 0
        ? (nudgeLatestRef.current.annotations || annotations)
        : annotations;
      // Per-field sync (2026-09-24): only the members' own changes, written
      // onto the page as it is now (see the vertex branch above).
      const merged = ds.currentAnnotations
        ? mergeDraggedMarksOntoPage(baseAnnotations, ds.currentAnnotations, ds.startObjects)
        : null;
      if (merged || calloutPatchEntries.length > 0 || markerBoundsEntries.length > 0) {
        const pageToSave = merged ? merged.annotations : cloneAnnotations(baseAnnotations);
        if (merged) {
          roundCommittedAnnotationsGeometry(merged.annotations, merged.indexes);
          // KAL-397: a text box resized with the group keeps its new size.
          if (ds.mode === 'group-resize') {
            for (const i of merged.indexes || []) lockTextboxSizeAfterResize(merged.annotations?.objects?.[i]);
          }
        }
        onSaveAnnotations(pageToSave, {
          source: 'object:modified',
          action: ds.mode,
          checkpointPolicy: 'normal',
          ...(markerBoundsEntries.length > 0
            ? { surveyMarkerFamily: { bounds: Object.fromEntries(markerBoundsEntries) } }
            : {}),
        });
      }
      // Closes the callout step when no save above closed it (a no-op
      // otherwise), as the group move does.
      if (typeof onUpdateCallout === 'function') {
        for (const [cid] of calloutPatchEntries) onUpdateCallout(cid, {});
      }
      // UX: 2026-04-21 v11 — PowerPoint approach for rotate too: the
      // tilted frame is a live-preview during the drag, but on pointerup
      // the outer dashed box snaps back to axis-aligned around the (now
      // individually rotated) shapes. Shapes keep their own `angle`
      // values; only the group-level tilt state is cleared. This matches
      // the resize behavior — the group bbox is always axis-aligned at
      // rest.
      if (ds.mode === 'group-rotate') {
        setPersistedGroupTransform(null);
        setVisualTransform(null);
      } else if (ds.mode === 'group-resize') {
        // UX: 2026-04-21 v11 — PowerPoint approach: after resize, the
        // group stays axis-aligned. Shapes keep their individual angles
        // intact. If the user wants a tilt back, they rotate again.
        setPersistedGroupTransform(null);
        setVisualTransform(null);
      }
      try {
        diagLog('[GroupTransformDiag] commit ' + JSON.stringify({
          ts: new Date().toISOString(),
          mode: ds.mode,
          handleId: ds.handleId,
          finalAngleDeg: ds.currentAngle,
          finalScale: ds.currentResize,
          memberFinal: Object.keys(ds.groupMemberOriginals).reduce((acc, idxStr) => {
            const idx = Number(idxStr);
            const t = (ds.currentAnnotations || annotations)?.objects?.[idx];
            if (!t) return acc;
            acc[idx] = {
              type: t.type, dataType: t.data?.type,
              left: t.left, top: t.top, angle: t.angle,
              scaleX: t.scaleX, scaleY: t.scaleY, radius: t.radius,
              x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2,
              pointerAngle: t.data?.pointerAngle,
              midpoint: t.data?.midpoint,
            };
            return acc;
          }, {}),
        }));
      } catch (_) {}
      // UX: see move-branch comment — same spurious-dblclick guard.
      justDraggedAtRef.current = Date.now();
    } else if (ds.mode === 'group-move' && ds.groupOriginals) {
      // Group drag commit: apply totalDelta from ORIGINAL positions (prevents drift)
      const pt = new DOMPoint(e.clientX, e.clientY);
      const svgPoint = ds.ctmInverse
        ? pt.matrixTransform(ds.ctmInverse)
        : screenToSVG(svgRef.current, e.clientX, e.clientY);

      const rawGroupDx = svgPoint.x - ds.startSVGPoint.x;
      const rawGroupDy = svgPoint.y - ds.startSVGPoint.y;
      // w59: the same rigid page clamp the preview showed, for every member
      // (marks, callouts, Survey Markers) — utils/moveCommit.js.
      ensureGroupMoveStart(ds, {
        objects: annotations?.objects,
        callouts,
        pageWidth,
        pageHeight,
        markerBoxes: getGroupMarkerBoxes(ds.groupMarkerIds),
      });
      const groupBeyond = isBeyondMoveThreshold(rawGroupDx, rawGroupDy, inverseScale, e.pointerType);
      // Canvas audit chunk 2: the same snapped delta the preview showed.
      ensureGroupMoveSnap(ds);
      const snappedGroupRelease = groupBeyond ? snapMoveDelta(ds, rawGroupDx, rawGroupDy, e) : null;
      const { dx, dy } = groupBeyond
        ? clampMoveDelta(ds.groupBoxes, snappedGroupRelease.dx, snappedGroupRelease.dy, pageWidth, pageHeight)
        : { dx: 0, dy: 0 };
      if (groupBeyond && dx === 0 && dy === 0) {
        reportDroppedMove({ reason: 'held-at-page-edge', mode: 'group-move', dx: rawGroupDx, dy: rawGroupDy, pageNumber });
      }
      // Copy-drag: exactly what the drag carried (locked members stayed put,
      // so they are not copied either) is pasted by the same delta.
      const groupCopied = copyDrop && (dx !== 0 || dy !== 0) && (() => {
        const indices = Object.keys(ds.groupOriginals)
          .map((idxStr) => resolveMarkIndex(annotations?.objects, Number(idxStr), ds.groupIds?.[idxStr] ?? null))
          .filter((idx) => idx >= 0);
        onCopyDragDropRef.current({
          indices,
          calloutIds: Object.keys(ds.groupCalloutOriginals || {}),
          markerIds: Array.isArray(ds.groupMarkerIds) ? ds.groupMarkerIds : [],
        }, dx, dy);
        justDraggedAtRef.current = Date.now();
        return true;
      })();

      // TEST-PLAN item 55 (2026-10-06): the selected callouts are written
      // FIRST and rendered (flushSync), so the page save below is built on a
      // page that already holds them and closes ONE undo step for the whole
      // selection — marks, callouts and Survey Markers — as the arrow-key
      // nudge does (commitNudgeBurst). Writing them after the save made a
      // second step: one Undo put the shapes back and left the callouts moved.
      const groupCalloutEntries = !groupCopied && (dx !== 0 || dy !== 0) && ds.groupCalloutOriginals
        ? Object.entries(ds.groupCalloutOriginals)
        : [];
      if (groupCalloutEntries.length > 0 && typeof onUpdateCalloutLive === 'function') {
        const W = pageWidth || 1;
        const H = pageHeight || 1;
        const dxNorm = dx / W;
        const dyNorm = dy / H;
        flushSync(() => {
          for (const [cid, orig] of groupCalloutEntries) {
            onUpdateCalloutLive(cid, {
              arrowTip: { x: orig.arrowTip.x + dxNorm, y: orig.arrowTip.y + dyNorm },
              knee: { x: orig.knee.x + dxNorm, y: orig.knee.y + dyNorm },
              textBoxPosition: { x: orig.textBoxPosition.x + dxNorm, y: orig.textBoxPosition.y + dyNorm },
            });
          }
        });
      }
      if (!groupCopied && (dx !== 0 || dy !== 0)) {
        const updatedAnnotations = cloneAnnotations(groupCalloutEntries.length > 0
          ? (nudgeLatestRef.current.annotations || annotations)
          : annotations);
        const movedIndexes = [];
        let missing = 0;

        for (const [idxStr, orig] of Object.entries(ds.groupOriginals)) {
          // w59: find each member by id (the page list may have changed).
          const idx = resolveMarkIndex(updatedAnnotations.objects, Number(idxStr), ds.groupIds?.[idxStr] ?? null);
          const obj = idx >= 0 ? deepClone(updatedAnnotations.objects[idx]) : null;
          if (!obj) { missing += 1; continue; }
          updatedAnnotations.objects[idx] = obj;
          movedIndexes.push(idx);
          // w59: one rigid delta for the whole selection (was a separate
          // constrainToPage per member, so members slid apart at an edge).
          const actualDx = dx;
          const actualDy = dy;

          // Same dual-convention handling as the single-move branch above —
          // require left/top be null-or-zero so normalized imported paths
          // (world-positioned, local path data) take the standard
          // translate-by-delta branch instead of being rebaked.
          const isAbsolutePath = isAbsoluteInkGeometry(obj);

          if (isAbsolutePath) {
            Object.assign(
              obj,
              commitInkObjectMove(
                obj,
                actualDx,
                actualDy,
              ),
            );
          } else {
            obj.left = orig.left + actualDx;
            obj.top = orig.top + actualDy;
            // UX 2026-04-20: mirror the single-move branch — a
            // multi-select drag of a curved line/arrow must translate
            // its absolute-coord midpoint alongside the endpoints so
            // the bezier stays rigid on release.
            if (String(obj.type || '').toLowerCase() === 'line' && obj.data?.midpoint) {
              obj.data = {
                ...obj.data,
                midpoint: {
                  x: obj.data.midpoint.x + actualDx,
                  y: obj.data.midpoint.y + actualDy,
                },
              };
            }
          }
        }

        roundCommittedAnnotationsGeometry(updatedAnnotations, movedIndexes);
        if (missing > 0) {
          reportDroppedMove({
            reason: `${missing}-member(s)-gone`, mode: 'group-move', dx, dy, pageNumber,
          });
        }
        // w53: the selected Survey Markers move by the same delta in the SAME
        // save (one undo step for the whole selection). w59: the one rigid
        // delta above already keeps the markers on the page, so this marker
        // clamp is a no-op kept as a second guard (it can only narrow).
        const groupMarkerIds = Array.isArray(ds.groupMarkerIds) ? ds.groupMarkerIds : [];
        const markerDelta = clampMarkerGroupDelta(groupMarkerIds, dx, dy);
        onSaveAnnotations(updatedAnnotations, {
          source: 'object:modified',
          action: 'group-move',
          checkpointPolicy: 'normal',
          ...(groupMarkerIds.length > 0
            ? { surveyMarkerFamily: { move: { ids: groupMarkerIds, dx: markerDelta.dx, dy: markerDelta.dy } } }
            : {}),
        });

        // UX: see move-branch comment — same spurious-dblclick guard.
        justDraggedAtRef.current = Date.now();
        // UX: 2026-04-21 — if persisted group rotation is active for this
        // selection, accumulate the move delta into its dx/dy so the
        // tilted bbox shifts along with the shapes instead of staying
        // anchored at its original spot.
        const sigMove = computeSelectionSig(selectedIds, selectedCalloutIds);
        const prevMove = persistedGroupTransformRef.current;
        if (prevMove && prevMove.selectionSig === sigMove) {
          setPersistedGroupTransform({
            ...prevMove,
            dx: (prevMove.dx || 0) + dx,
            dy: (prevMove.dy || 0) + dy,
          });
        }
      }
      // UX: 2026-04-20 v2 — callout commit for group-move. Live drag uses
      // render-time translate via affectedCalloutIds (no setCallouts
      // round-trip per frame); the release wrote each callout's new pose
      // above, before the page save (w59: the SAME clamped delta as the rest
      // of the selection). onUpdateCallout closes the callout step when no
      // save above closed it already (a no-op otherwise).
      if (typeof onUpdateCallout === 'function') {
        for (const [cid] of groupCalloutEntries) onUpdateCallout(cid, {});
      }
    } else if (ds.mode === 'text-markup-horizontal') {
      const releasePoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
      const finalizedTextMarkup = finalizeTextMarkupHorizontalEdge(
        ds.originalTextMarkup,
        ds.currentTextMarkup,
        ds.handleId,
        releasePoint,
        pageWidth,
        pageHeight,
        ds.fixedTextOffset,
      );
      if (finalizedTextMarkup !== ds.originalTextMarkup) {
        const updatedAnnotations = cloneAnnotations(annotations);
        const committedTextMarkup = deepClone(finalizedTextMarkup);
        const textRangeHandleCrossed = committedTextMarkup._textRangeHandleCrossed === true;
        delete committedTextMarkup._textRangeDragHandle;
        delete committedTextMarkup._textRangeHandleCrossed;
        committedTextMarkup.data.textRangeHandleCrossed = textRangeHandleCrossed;
        updatedAnnotations.objects[ds.annotationIndex] = committedTextMarkup;
        onSaveAnnotations(updatedAnnotations, {
          source: 'text-markup:range-resize',
          action: 'text-range-resize',
          checkpointPolicy: 'normal',
          annotationIndex: ds.annotationIndex,
          annotationId: committedTextMarkup?.data?.id || committedTextMarkup?.id || null,
        });
      }
    } else if (ds.mode === 'resize' && ds.currentResize) {
      const {
        newScaleX,
        newScaleY,
        newLeft,
        newTop,
        counterNewRadius,
        pathResizePageMatrix,
      } = ds.currentResize;

      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const obj = updatedAnnotations.objects[ds.annotationIndex];

      if (
        String(obj?.type || '').toLowerCase() === 'path'
        && Array.isArray(pathResizePageMatrix)
      ) {
        Object.assign(obj, rebuildResizedPaperInk(applyPageAffineToInkObject(obj, pathResizePageMatrix), obj));
      } else if (isAbsoluteInkGeometry(obj) || isCenterOriginInkGeometry(obj)) {
        // Page-space ink is first represented through object transform fields
        // (center origin + scale) so Q/C curves and parallel eraser/export
        // carriers remain byte-stable. Native paper ink then rebuilds its
        // outline from the moved centreline at its original width (KAL-812).
        Object.assign(
          obj,
          rebuildResizedPaperInk(
            commitInkObjectResize(
              obj,
              {
                scaleX: newScaleX,
                scaleY: newScaleY,
                visibleLeft: newLeft,
                visibleTop: newTop,
              },
            ),
            obj,
          ),
        );
      } else {
        const objType = String(obj.type || '').toLowerCase();
        if (objType === 'line') {
          // UX 2026-04-19 / 20: line / arrow resize commit with
          // bbox-center-pivot Δ-compensation. Works for both
          // Fabric-native lines (x1/x2 = offsets from bbox center)
          // and PDF-imported lines (x1/x2 = absolute page coords,
          // obj.left/width both zero). getLineEndpoints resolves to
          // absolute endpoints for either convention. Three steps:
          //   1. Scale endpoints + stored midpoint around the LOCAL
          //      anchor in pre-rotation frame → naive new points.
          //   2. Compute Δ = naive curve-inclusive bbox center -
          //      original, and derive (R - I)·Δ shift. At angle=0
          //      this collapses to zero; at any other angle it
          //      compensates for the pivot drift so the WORLD
          //      anchor (the edge the user pulled AGAINST) stays
          //      pinned — matches the rectangle-style anchor pin.
          //   3. Shift all three points by the compensation, pack
          //      back into Fabric convention (bbox of chord +
          //      offset-from-center endpoints + absolute midpoint).
          const ep = getLineEndpoints(obj);
          // Signed: a grabber dragged past the opposite side mirrors the line.
          const sx = signedLineResizeScale(newScaleX);
          const sy = signedLineResizeScale(newScaleY);
          // Canvas audit chunk 3: the scale origin the preview used (the
          // mark's centre for an Alt resize).
          const lax = ds.currentResize.anchorX ?? ds.anchorX;
          const lay = ds.currentResize.anchorY ?? ds.anchorY;
          const naiveP1 = { x: lax + (ep.x1 - lax) * sx, y: lay + (ep.y1 - lay) * sy };
          const naiveP2 = { x: lax + (ep.x2 - lax) * sx, y: lay + (ep.y2 - lay) * sy };
          const oldMidR = obj?.data?.midpoint || null;
          const naiveMidR = oldMidR
            ? { x: lax + (oldMidR.x - lax) * sx, y: lay + (oldMidR.y - lay) * sy }
            : null;
          const pivotOldR = computeLineBboxCenter(
            { x1: ep.x1, y1: ep.y1, x2: ep.x2, y2: ep.y2 },
            oldMidR,
          );
          const pivotNaiveR = computeLineBboxCenter(
            { x1: naiveP1.x, y1: naiveP1.y, x2: naiveP2.x, y2: naiveP2.y },
            naiveMidR,
          );
          const angleRadR = ((obj.angle ?? 0) * Math.PI) / 180;
          const cosR = Math.cos(angleRadR);
          const sinR = Math.sin(angleRadR);
          const dXR = pivotNaiveR.x - pivotOldR.x;
          const dYR = pivotNaiveR.y - pivotOldR.y;
          const shiftXR = (cosR - 1) * dXR - sinR * dYR;
          const shiftYR = sinR * dXR + (cosR - 1) * dYR;
          const finalP1R = { x: naiveP1.x + shiftXR, y: naiveP1.y + shiftYR };
          const finalP2R = { x: naiveP2.x + shiftXR, y: naiveP2.y + shiftYR };
          const finalMidR = naiveMidR
            ? { x: naiveMidR.x + shiftXR, y: naiveMidR.y + shiftYR }
            : null;
          const newBoxLeft = Math.min(finalP1R.x, finalP2R.x);
          const newBoxTop = Math.min(finalP1R.y, finalP2R.y);
          const newBoxW = Math.max(1, Math.abs(finalP2R.x - finalP1R.x));
          const newBoxH = Math.max(1, Math.abs(finalP2R.y - finalP1R.y));
          const newCx = newBoxLeft + newBoxW / 2;
          const newCy = newBoxTop + newBoxH / 2;
          obj.left = newBoxLeft;
          obj.top = newBoxTop;
          obj.width = newBoxW;
          obj.height = newBoxH;
          obj.x1 = finalP1R.x - newCx;
          obj.y1 = finalP1R.y - newCy;
          obj.x2 = finalP2R.x - newCx;
          obj.y2 = finalP2R.y - newCy;
          obj.scaleX = 1;
          obj.scaleY = 1;
          if (finalMidR) {
            obj.data = { ...obj.data, midpoint: finalMidR };
          }
        } else if (obj?.data?.type === 'counter') {
          obj.radius = Math.max(4, counterNewRadius || (obj.radius || 14) * Math.abs(newScaleX));
          obj.scaleX = 1;
          obj.scaleY = 1;
          obj.left = newLeft;
          obj.top = newTop;
          if (ds.currentResize.counterPointerAngle != null) {
            obj.data = { ...(obj.data || {}), pointerAngle: ds.currentResize.counterPointerAngle };
          }
        } else if (objType === 'textbox' || objType === 'i-text' || objType === 'text') {
          // Text: absorb scale into width/height so text reflows instead of stretching.
          // Honor the user's chosen size — do NOT re-tighten to fit current text.
          // If the user resized the box oversized, that was deliberate. KAL-397:
          // the box's auto-fit mark (Settings -> Annotations -> "Fit text boxes
          // to their text") is cleared here, so a later re-edit keeps this size.
          // Owner 2026-11-03: a grabber dragged past the opposite side moves
          // the box over to that side (newLeft / newTop already sit there),
          // but the words stay the right way round, so only |scale| is kept.
          // Drawboard: words rewrapped by a side drag grow the box downward
          // so no line is cut off, and shrink it back (textBoxFit.js).
          Object.assign(obj, textBoxAfterResize(obj, { scaleX: newScaleX, scaleY: newScaleY, left: newLeft, top: newTop }, ds.originalProps, sideFit(ds.handleId)));
          lockTextboxSizeAfterResize(obj);
        } else if (ds.originalProps.isPointsShape) {
          // UX: polygon/polyline. `newLeft`/`newTop` are in visible-bbox space
          // (the resize formula used bbox.left/top as the reference). Convert
          // back to object-space so obj.left/top — through the SVG transform
          // chain `translate(obj.left, obj.top) scale(sx, sy) translate(-pathOffset)`
          // — lands the visible bbox at the target position. Derivation:
          //   visibleLeft = obj.left + sx*(localMinX - pathOffsetX)
          //   ⇒ obj.left = visibleLeft - sx*(localMinX - pathOffsetX)
          // w63: a flip (negative scale) is saved as mirrored points with a
          // positive scale — the same builder the live preview used.
          Object.assign(obj, buildPointsShapeResize(
            obj,
            { scaleX: newScaleX, scaleY: newScaleY, left: newLeft, top: newTop },
            ds.originalProps,
          ));
        } else {
          // Bug #8: normalize flip to positive scale on commit. For rect/
          // circle/ellipse a mirrored shape is visually identical to a non-
          // flipped shape at a different (x, y), and `newLeft`/`newTop`
          // already point to the visible top-left corner (the handler
          // normalized them above). Storing |scale| keeps the JSON clean —
          // renderers and bbox math all Math.abs anyway, so we just drop
          // the sign at commit instead of letting negative scale leak into
          // persisted annotations.
          obj.scaleX = Math.abs(newScaleX);
          obj.scaleY = Math.abs(newScaleY);
          obj.left = newLeft;
          obj.top = newTop;
        }
      }

      // UX 2026-09-09 (export round-trip): a resize commit used to store raw
      // float results (scaleX 1.3846070545520617). Positions, lengths and
      // angles round exactly like a creation commit so a metadata-stripped PDF
      // round trip rebuilds the same shape — and, for a revision cloud, the
      // same crowns. Invisible at 1/100 pt.
      //
      // UX 2026-09-10 (round 4): SCALE is deliberately NOT on that 2-decimal
      // grid. One 0.01 step of scaleX is rawWidth/100 PAGE UNITS, so rounding
      // it there moved the committed box up to rawSize * 0.005 away from the
      // preview the user just watched track their cursor — the shape visibly
      // nudged on release. Scales round on the 1e-6 grid instead; the round
      // trip was never relying on them (proved on 648 raw-scale cloud
      // exports). See annotationCommitRounding.
      roundCommittedAnnotationsGeometry(updatedAnnotations, [ds.annotationIndex]);
      onSaveAnnotations(updatedAnnotations, {
        source: 'object:modified',
        action: 'scale',
        checkpointPolicy: 'normal',
      });
      // UX 2026-04-19 diag: final state on resize commit — what actually
      // got saved vs what the handler computed. Pair with the [start] and
      // [move] logs above to reconstruct the full drag in one transcript.
      try {
        const committedObj = updatedAnnotations.objects[ds.annotationIndex];
        const commitPayload = {
          ts: new Date().toISOString(),
          handleId: ds.handleId,
          annotationIndex: ds.annotationIndex,
          finalScale: { newScaleX, newScaleY },
          finalPos: { newLeft, newTop },
          committedObj: {
            type: committedObj?.type, tool: committedObj?.tool,
            left: committedObj?.left, top: committedObj?.top,
            width: committedObj?.width, height: committedObj?.height,
            scaleX: committedObj?.scaleX, scaleY: committedObj?.scaleY,
            angle: committedObj?.angle,
            x1: committedObj?.x1, y1: committedObj?.y1, x2: committedObj?.x2, y2: committedObj?.y2,
            radius: committedObj?.radius, rx: committedObj?.rx, ry: committedObj?.ry,
            points: Array.isArray(committedObj?.points) ? committedObj.points.length : undefined,
            data: committedObj?.data,
          },
          committedBbox: committedObj ? getAnnotationBBox(committedObj) : null,
          originalPropsAtStart: ds.originalProps,
        };
        diagLog('[BboxScaleDiag] commit resize ' + JSON.stringify(commitPayload));
      } catch (err) { console.warn('[BboxScaleDiag] commit log failed', err); }
    } else if (ds.mode === 'rotate' && ds.currentAngle !== undefined) {
      const updatedAnnotations = cloneAnnotations(annotations, [ds.annotationIndex]);
      const rotObj = updatedAnnotations.objects[ds.annotationIndex];
      const rotObjType = String(rotObj?.type || '').toLowerCase();
      // Counter handle rotation previews through visualTransform during
      // pointermove; commit the final pointerAngle once on release.
      if (rotObj?.data?.type === 'counter') {
        rotObj.data = { ...(rotObj.data || {}), pointerAngle: ds.currentAngle };
        onSaveAnnotations(updatedAnnotations, {
          source: 'counter:handle-rotate-commit',
          action: 'counter-rotate',
          checkpointPolicy: 'normal',
        });
        justDraggedAtRef.current = Date.now();
        dragStateRef.current.active = false;
        dragStateRef.current.mode = null;
        setVisualTransform(null);
        setInteractionState('idle');
        return;
      }
      // UX 2026-04-20: every rotatable shape keeps its tilted frame after
      // release, matching the polygon/polyline behavior the user asked for.
      // That means we must NOT bake rotation into the shape's geometry on
      // commit — store obj.angle and let the renderer + selection overlay
      // read it as a live rotation. The line-specific endpoint-bake branch
      // that used to live here was reverted on 2026-04-20 after the user
      // called out that it snapped the selection frame back to vertical.
      rotObj.angle = ds.currentAngle;

      roundCommittedAnnotationsGeometry(updatedAnnotations, [ds.annotationIndex]);
      onSaveAnnotations(updatedAnnotations, {
        source: 'object:modified',
        action: 'rotate',
        checkpointPolicy: 'normal',
      });
      // UX 2026-04-19 diag: rotate commit snapshot. Shows whether the
      // commit stored the new angle on obj.angle (rect / circle / ellipse
      // path) or baked it into endpoints (line path). Pair with the [start]
      // and [rotate-move] entries to see the full rotation transcript.
      try {
        const committedRot = updatedAnnotations.objects[ds.annotationIndex];
        const rotCommitPayload = {
          ts: new Date().toISOString(),
          handleId: ds.handleId,
          annotationIndex: ds.annotationIndex,
          committedAngleDeg: ds.currentAngle,
          committedObj: {
            type: committedRot?.type, tool: committedRot?.tool,
            left: committedRot?.left, top: committedRot?.top,
            width: committedRot?.width, height: committedRot?.height,
            scaleX: committedRot?.scaleX, scaleY: committedRot?.scaleY,
            angle: committedRot?.angle,
            x1: committedRot?.x1, y1: committedRot?.y1, x2: committedRot?.x2, y2: committedRot?.y2,
            radius: committedRot?.radius, rx: committedRot?.rx, ry: committedRot?.ry,
            points: Array.isArray(committedRot?.points) ? committedRot.points.length : undefined,
            data: committedRot?.data,
          },
          committedBbox: committedRot ? getAnnotationBBox(committedRot) : null,
          originalPropsAtStart: ds.originalProps,
          center: { x: ds.centerX, y: ds.centerY },
        };
        diagLog('[BboxScaleDiag] commit rotate ' + JSON.stringify(rotCommitPayload));
      } catch (err) { console.warn('[BboxScaleDiag] rotate commit log failed', err); }
    } else if (ds.mode === 'callout-part' && ds.calloutId) {
      clearDragTextSelection();
      // UX: Phase 14 CALL-10 — commit the callout drag. The live-paint
      // branch in handlePointerMove already wrote the final state to the
      // React store via onUpdateCalloutLive; pointerup just captures the
      // undo checkpoint via onUpdateCallout (which calls addHistoryCheckpoint
      // and does NOT mutate state). One undo entry per drag, matching the
      // Phase 9 per-action undo convention.
      //
      // Phase 15 UAT-3 (2026-04-17) — release-time rollback. During drag
      // the handle follows the pointer freely (no mid-drag pin, matching
      // combined-tools). Here we check the final-drop state against the
      // distance rules. If the drop position fails ANY rule we re-emit
      // lastSafeCalloutPositions (the most recent rule-compliant frame
      // captured during the drag) so the callout visibly snaps back to
      // the last good spot. 'whole' drags are trivially safe and skip
      // the check.
      const commitCalloutPatch = ds.currentCalloutPatch || null;
      let finalCalloutPatch = commitCalloutPatch;
      const currentCalloutFromPreview = (() => {
        const calloutArr = Array.isArray(callouts) ? callouts : [];
        const base = calloutArr.find((c) => c && c.id === ds.calloutId);
        return base && commitCalloutPatch ? { ...base, ...commitCalloutPatch } : base;
      })();

      if (ds.lastSafeCalloutPositions && ds.partType !== 'whole') {
        const W = pageWidth || 1;
        const H = pageHeight || 1;
        const last = ds.lastSafeCalloutPositions;
        const original = ds.originalCalloutPositions;
        const current = currentCalloutFromPreview;
        if (current && original) {
          const at = { x: (current.arrowTip?.x ?? 0) * W, y: (current.arrowTip?.y ?? 0) * H };
          const kn = { x: (current.knee?.x ?? 0) * W, y: (current.knee?.y ?? 0) * H };
          const bl = (current.textBoxPosition?.x ?? 0) * W;
          const bt = (current.textBoxPosition?.y ?? 0) * H;
          // UX: resize drag mutates width/height during the drag — read
          // the current dims from React state so the release-time rect
          // matches what the user sees. Position-only drags leave dims
          // untouched, so the original falls through cleanly.
          const bw = ((current.textBoxWidth ?? original.textBoxWidth) || 0) * W;
          const bh = ((current.textBoxHeight ?? original.textBoxHeight) || 0) * H;
          // UX: 2026-05-18 — extend the rect bottom by the renderer's descender
          // buffer (fontSize * 0.35) so the release rules measure against the
          // box the user sees, not the shorter stored rect.
          const calloutDescBuffer = Number(
            current.style?.fontSize ?? original.fontSize ?? 12
          ) * 0.35;
          const br = bl + bw;
          const bb = bt + bh + calloutDescBuffer;
          const pointInsideRect = (p, l, t, r, b) =>
            p.x >= l && p.x <= r && p.y >= t && p.y <= b;
          // UX: Phase 15 UAT-3 (2026-04-18) — segment-rect intersection via
          // Liang-Barsky. Returns true when the open line segment p1→p2
          // cuts through the interior of the rect. Endpoints exactly on
          // the border don't count (line naturally ends there).
          const segmentCrossesRect = (p1, p2, l, t, r, b) => {
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            let t0 = 0, t1 = 1;
            const pp = [-dx, dx, -dy, dy];
            const qq = [p1.x - l, r - p1.x, p1.y - t, b - p1.y];
            for (let i = 0; i < 4; i++) {
              if (pp[i] === 0) {
                if (qq[i] < 0) return false;
              } else {
                const rr = qq[i] / pp[i];
                if (pp[i] < 0) {
                  if (rr > t1) return false;
                  if (rr > t0) t0 = rr;
                } else {
                  if (rr < t0) return false;
                  if (rr < t1) t1 = rr;
                }
              }
            }
            return t0 < t1 && t1 > 0.0001 && t0 < 0.9999;
          };

          // Same zoom-aware (clamped) effective handle radius the live drag check uses.
          const effHandleR = HANDLE_RADIUS * clampInverseScale(inverseScale);
          const minHandleToBox = effHandleR;
          const minHandleToHandle = effHandleR * 2;
          // Knee / arrow handles must also clear the four textbox corner
          // handle circles (which stick out past the border).
          const dropBoxCorners = [
            { x: bl, y: bt }, { x: br, y: bt }, { x: bl, y: bb }, { x: br, y: bb },
          ];
          const dropClearsCorners = (p) =>
            dropBoxCorners.every((c) => Math.hypot(p.x - c.x, p.y - c.y) >= minHandleToHandle);
          let dropSafe = true;
          if (ds.kneeFollows) {
            const gap = Math.hypot(Math.max(0, bl - at.x, at.x - br), Math.max(0, bt - at.y, at.y - bb));
            dropSafe = gap > 0 && gap >= minHandleToBox && dropClearsCorners(at);
          } else if (ds.partType === 'knee' || ds.partType === 'textBox' || ds.partType === 'textBoxResize') {
            // UX: free drag during mouse-down, release checks the final spot.
            // Invalid if the knee or arrow lands inside the textbox, OR the
            // knee→arrow line cuts through the textbox, OR any handle touches
            // another handle / the textbox border. Line1 starts on the
            // textbox edge by construction so it can't cross.
            // 2026-05-18 — handle-collision rules added: the knee handle and
            // arrow handle must each clear the border, and clear each other,
            // by distances derived from the handle radius (calloutGeometry
            // HANDLE_RADIUS). Knee drags previously enforced no gap at all, so
            // the knee handle could be dropped flush against the border or
            // the arrow. On an invalid release we roll back to the pre-drag
            // snapshot: knee, arrow, textbox, both lines all return together.
            const kneeInside = pointInsideRect(kn, bl, bt, br, bb);
            const arrowInside = pointInsideRect(at, bl, bt, br, bb);
            const line2Cuts = segmentCrossesRect(kn, at, bl, bt, br, bb);
            const dRectUp = (pp, l, t, r, b) => {
              const ddx = Math.max(0, Math.max(l - pp.x, pp.x - r));
              const ddy = Math.max(0, Math.max(t - pp.y, pp.y - b));
              return Math.sqrt(ddx * ddx + ddy * ddy);
            };
            const kneeToBox = dRectUp(kn, bl, bt, br, bb);
            const arrowToBox = dRectUp(at, bl, bt, br, bb);
            const kneeToArrow = Math.hypot(kn.x - at.x, kn.y - at.y);
            dropSafe = !kneeInside && !arrowInside && !line2Cuts
              && kneeToBox >= minHandleToBox
              && arrowToBox >= minHandleToBox
              && kneeToArrow >= minHandleToHandle
              && dropClearsCorners(kn)
              && dropClearsCorners(at);
          } else {
            // Fallback: prior distance-rule set for arrow drag. Replaced
            // per partType as we tackle each in turn.
            const outside = (p, l, t, r, b) => !pointInsideRect(p, l, t, r, b);
            const dRect = (pp, l, t, r, b) => {
              const ddx = Math.max(0, Math.max(l - pp.x, pp.x - r));
              const ddy = Math.max(0, Math.max(t - pp.y, pp.y - b));
              return Math.sqrt(ddx * ddx + ddy * ddy);
            };
            dropSafe =
              outside(at, bl, bt, br, bb)
              && dRect(at, bl, bt, br, bb) >= minHandleToBox
              && Math.hypot(kn.x - at.x, kn.y - at.y) >= minHandleToHandle
              && outside(kn, bl, bt, br, bb)
              && dRect(kn, bl, bt, br, bb) >= minHandleToBox
              && dropClearsCorners(at)
              && dropClearsCorners(kn)
              // 2026-05-18 — knee stays put on an arrow drag; reject an arrow
              // drop that leaves the knee→arrow line cutting through the box.
              && !segmentCrossesRect(kn, at, bl, bt, br, bb);
          }
          if (!dropSafe) {
            // UX: Phase 15 UAT-3 (2026-04-18) — rollback target is the
            // pre-drag snapshot (the callout's state BEFORE the user
            // clicked the handle), not an intermediate safe frame from
            // the drag. Matches user intent: invalid drop → return to
            // where we started this drag.
            finalCalloutPatch = {
              arrowTip: original.arrowTip,
              knee: original.knee,
              textBoxPosition: original.textBoxPosition,
              // UX: resize drags also mutate width/height — restore both
              // so the textbox returns to its pre-drag size, not just
              // its pre-drag position.
              textBoxWidth: original.textBoxWidth,
              textBoxHeight: original.textBoxHeight,
            };
          } else {
            if (!ds.kneeFollows && (
              ds.partType === 'arrowTip'
              || ds.partType === 'textBox'
              || ds.partType === 'textBoxResize'
            )) {
              // UX: Phase 15 UAT-3 (2026-04-18) — when the final state is
              // valid but required auto-routing (stored knee sits inside
              // the new textbox, or the stored knee→arrow line crosses
              // the new textbox), persist the routed midpoint as the new
              // stored knee so a subsequent click on the visible knee
              // grabs where the user sees it — not where it used to be.
              const conn = calculateCalloutConnection(
                bl, bt, bw, bh, kn, at, 0
              );
              const routedX = conn.effectiveKnee.x;
              const routedY = conn.effectiveKnee.y;
              const drift = Math.hypot(routedX - kn.x, routedY - kn.y);
              if (drift > 0.5) {
                finalCalloutPatch = {
                  ...(finalCalloutPatch || {}),
                  knee: { x: routedX / W, y: routedY / H },
                };
              }
            }
          }
        }
      }
      const hasFinalCalloutPatch = finalCalloutPatch
        && typeof finalCalloutPatch === 'object'
        && Object.keys(finalCalloutPatch).length > 0;
      if (onUpdateCallout && hasFinalCalloutPatch) {
        onUpdateCallout(ds.calloutId, finalCalloutPatch || {});
      }
      try { e.target?.releasePointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      setActiveCalloutDrag(null);
    }

    crossPageMove.end(ds);
    if (ds.copyDrag) showCopyDragCursor(false);
    // Reset drag state
    dragStateRef.current = {
      active: false, mode: null, handleId: null, startSVGPoint: null,
      originalProps: null, annotationIndex: null, ctmInverse: null,
      anchorX: null, anchorY: null, centerX: null, centerY: null,
      currentResize: null, currentAngle: undefined, groupOriginals: null,
      originalEndpoints: null, currentEndpoint: null,
      // UX: 2026-04-20 — Group transform fields. Same four-place invariant:
      // declared at top, set on group handle pointerdown, read in
      // pointermove + pointerup, reset here for clean next-drag.
      groupMemberOriginals: null, groupUnionOriginal: null,
      groupStartAngle: 0, lastGroupRotLogAt: 0, lastGroupResLogAt: 0,
      groupCalloutOriginals: null,
      // UX: Phase 14 CALL-10 — four-place invariant: reset callout-part
      // fields alongside the rest of the drag state so the next drag
      // starts with a clean slate. Miss one and the drag gets stuck.
      partType: null, calloutId: null, originalCalloutPositions: null, kneeFollows: false,
      lastSafeCalloutPositions: null, textBoxCorner: null, currentCalloutPatch: null,
      // Phase 15 LINE-01/02/03 — four-place invariant for the 'midpoint'
      // drag mode. originalMidpoint is SET at pointerdown (both 'midpoint'
      // AND 'endpoint' dispatch branches set it), READ at pointermove AND
      // pointerup (both modes), and RESET here. Miss this reset and a
      // subsequent straight-line drag would re-apply a stale midpoint.
      originalMidpoint: null, currentMidpoint: null,
      // measure-plus leader drag: set at pointerdown, read at move and up.
      originalLeader: null, currentLeader: null,
      originalCaptionOffset: null, currentCaptionOffset: null,
      // UX 2026-04-20: vertex-drag fields (polygon/polyline per-point drag).
      // Reset alongside the rest so the next drag starts clean.
      originalPoints: null, vertexIndex: null, insertedVertex: false,
      originalTextMarkup: null, currentTextMarkup: null, fixedTextOffset: null,
      currentAnnotations: null,
      diagGestureId: null,
      // w59: move / group-move drag-start facts (preview === save).
      markId: undefined, moveBoxes: null, groupIds: null, groupBoxes: null, orbitBase: null,
    };
    setVisualTransform(null);
    setInteractionState('idle');
  }, [annotations, pageWidth, pageHeight, onSaveAnnotations, svgRef, onUpdateCallout, onUpdateCalloutLive, callouts, applyMarqueeState, cancelLasso, deselectAll, onSelectedCalloutIdsChange, selectedCalloutIds, activeTool, viewerId, documentOwnerId, pageNumber, getSelectableAnnotationIndices, inverseScale, isCalloutSelectable, getSurveyMarkerMembers, updateSelectedMarkers, clearSelectedMarkers, clampMarkerGroupDelta, getGroupMarkerBoxes, applySnapGuides, snapMoveDelta, ensureSingleMoveSnap, ensureGroupMoveSnap, marqueeAt]);

  // A move that will not be saved leaves nothing on screen: the mark goes
  // back to where it is stored at once (Escape, a lost pointer, a long-press
  // menu), instead of staying where the pointer left it until a later redraw
  // snaps it back.
  const dropActiveMoveDrag = useCallback(() => {
    const ds = dragStateRef.current;
    if (!ds?.active || (ds.mode !== 'move' && ds.mode !== 'group-move')) return false;
    crossPageMove.end(ds);
    if (ds.copyDrag) showCopyDragCursor(false);
    dragStateRef.current = { ...ds, active: false, mode: null, crossPage: undefined, copyDrag: false };
    justDraggedAtRef.current = Date.now();
    setVisualTransform(null);
    setInteractionState('idle');
    return true;
  }, [crossPageMove]);

  // The same for a grabber: Escape mid-resize, mid-turn or while a corner, a
  // line's end or its bend moves puts the mark back. Every one of these draws
  // its preview through visualTransform and saves only on release.
  const dropActiveHandleDrag = useCallback(() => {
    const ds = dragStateRef.current;
    if (!ds?.active || !HANDLE_DRAG_MODES.has(ds.mode)) return false;
    dragStateRef.current = {
      ...ds,
      active: false,
      mode: null,
      currentResize: null,
      currentAngle: undefined,
      currentAnnotations: null,
      originalTextMarkup: null,
      currentTextMarkup: null,
      fixedTextOffset: null,
    };
    if (ds.persistedGroupBefore) setPersistedGroupTransform(ds.persistedGroupBefore);
    justDraggedAtRef.current = Date.now();
    setVisualTransform(null);
    setInteractionState('idle');
    return true;
  }, []);

  const handlePointerCancel = useCallback((e) => {
    applySnapGuides(null);
    const ds = dragStateRef.current;
    // The browser took the pointer (a system gesture, a touch it turned into
    // a scroll): the move is not saved, so its preview must not stay behind.
    if (dropActiveMoveDrag()) return;
    // A resize or turn the browser took (a second finger became a pinch) is
    // not saved either; nothing of it may linger for a later release (R5 K1c).
    if (ds.active && (ds.mode === 'resize' || ds.mode === 'rotate')) {
      if (ds.pointerId != null && e.pointerId != null && ds.pointerId !== e.pointerId) return;
      dragStateRef.current = { ...ds, active: false, mode: null, currentResize: null, currentAngle: undefined };
      setVisualTransform(null);
      setInteractionState('idle');
      return;
    }
    if (!ds.active || ds.mode !== 'text-markup-horizontal') return;
    if (ds.pointerId != null && e.pointerId != null && ds.pointerId !== e.pointerId) return;
    try { e.target?.releasePointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
    dragStateRef.current = {
      ...ds,
      active: false,
      mode: null,
      originalTextMarkup: null,
      currentTextMarkup: null,
      fixedTextOffset: null,
    };
    setVisualTransform(null);
    setInteractionState('idle');
  }, [applySnapGuides, dropActiveMoveDrag]);

  // Two fingers zoom: the pinch keeps the first finger's release from this
  // layer, so a move, resize or turn that finger had begun ends here, unsaved.
  useEffect(() => {
    const onPinchStart = () => { if (!dropActiveHandleDrag()) handlePointerCancel({}); };
    window.addEventListener('survey-pdfjs-pinch-start', onPinchStart);
    return () => window.removeEventListener('survey-pdfjs-pinch-start', onPinchStart);
  }, [handlePointerCancel, dropActiveHandleDrag]);

  // Canvas audit chunk 2: a guide never outlives its drag (Escape, a lost
  // pointer, a cross-page hand-off all end in 'idle').
  useEffect(() => {
    if (interactionState === 'idle') applySnapGuides(null);
  }, [interactionState, applySnapGuides]);

  // L1 (docs/GESTURE-CONTRACT.md): a finger or pen held still on the selected
  // mark opens its menu, and that press is not a move. Without this the move
  // kept following the finger under the open menu and was never saved.
  useEffect(() => {
    window.addEventListener('survey-long-press', dropActiveMoveDrag);
    return () => window.removeEventListener('survey-long-press', dropActiveMoveDrag);
  }, [dropActiveMoveDrag]);

  useEffect(() => {
    if (interactionState === 'idle') return undefined;
    // The viewer's Escape asks live gestures to cancel first, so the pick stays;
    // the key listener covers tools where the viewer does not listen.
    const onCancelGesture = (event) => {
      if (dropActiveHandleDrag() && event?.detail) event.detail.cancelled = true;
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && dropActiveHandleDrag()) event.preventDefault();
    };
    window.addEventListener('survey-cancel-selection-gesture', onCancelGesture);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('survey-cancel-selection-gesture', onCancelGesture);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [interactionState, dropActiveHandleDrag]);

  // Owner after Test 46 (2026-10-06): Escape mid-drag puts a moving mark back
  // where it started (nothing is saved, the pick stays). And a mark carried
  // over another page keeps answering to this page even if the browser hands
  // the pointer to the other page (lost capture).
  useEffect(() => {
    if (interactionState !== 'dragging') return undefined;
    const activeMoveDrag = () => {
      const ds = dragStateRef.current;
      return ds?.active && (ds.mode === 'move' || ds.mode === 'group-move') ? ds : null;
    };
    const cancelMoveDrag = dropActiveMoveDrag;
    // The viewer's Escape asks live gestures to cancel first (its seam); the
    // key listener covers tools where the viewer does not listen.
    const onCancelGesture = (event) => {
      if (cancelMoveDrag() && event?.detail) event.detail.cancelled = true;
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (cancelMoveDrag()) event.preventDefault();
    };
    const onWindowPointer = (event) => {
      const ds = activeMoveDrag();
      if (!ds?.crossPage || svgRef.current?.contains(event.target)) return;
      if (event.type === 'pointermove') handlePointerMove(event);
      else handlePointerUp(event);
    };
    window.addEventListener('survey-cancel-selection-gesture', onCancelGesture);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointermove', onWindowPointer, true);
    window.addEventListener('pointerup', onWindowPointer, true);
    return () => {
      window.removeEventListener('survey-cancel-selection-gesture', onCancelGesture);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', onWindowPointer, true);
      window.removeEventListener('pointerup', onWindowPointer, true);
    };
  }, [interactionState, handlePointerMove, handlePointerUp, dropActiveMoveDrag, svgRef]);

  // Pointer capture normally sends the release back to this page's SVG. At
  // low zoom, a drag can cross into a sibling page before the browser grants
  // or retains capture. A text-range handle also rerenders during its drag,
  // which can drop capture held by that handle. Observe the window in capture
  // phase so the page that started either gesture owns its matching release.
  useEffect(() => {
    const onInteractionWindowPointerUp = (e) => {
      const current = lassoStateRef.current;
      if (current?.pointerId === e.pointerId) {
        handlePointerUp(e);
        return;
      }
      const activeTextRangeDrag = dragStateRef.current;
      if (
        activeTextRangeDrag?.active
        && activeTextRangeDrag.mode === 'text-markup-horizontal'
        && activeTextRangeDrag.pointerId === e.pointerId
      ) {
        handlePointerUp(e);
      }
    };
    const onInteractionWindowPointerCancel = (e) => {
      const current = lassoStateRef.current;
      if (current?.pointerId === e.pointerId) cancelLasso(e.pointerId);
      const activeTextRangeDrag = dragStateRef.current;
      if (
        activeTextRangeDrag?.active
        && activeTextRangeDrag.mode === 'text-markup-horizontal'
        && activeTextRangeDrag.pointerId === e.pointerId
      ) {
        handlePointerCancel(e);
      }
    };
    window.addEventListener('pointerup', onInteractionWindowPointerUp, true);
    window.addEventListener('pointercancel', onInteractionWindowPointerCancel, true);
    return () => {
      window.removeEventListener('pointerup', onInteractionWindowPointerUp, true);
      window.removeEventListener('pointercancel', onInteractionWindowPointerCancel, true);
    };
  }, [handlePointerUp, handlePointerCancel, cancelLasso]);

  /**
   * Handle pointer down on a selection handle (resize/rotate).
   * Sets up drag state for resize (corner/edge handles) or rotation (mtr handle).
   */
  const handleHandlePointerDown = useCallback((e, handleId) => {
    e.stopPropagation();
    dropForeignMarquee(e);
    const activeTextRangeDrag = dragStateRef.current;
    if (
      activeTextRangeDrag?.mode === 'text-markup-horizontal'
      && activeTextRangeDrag.active
      && activeTextRangeDrag.pointerId != null
      && e.pointerId !== activeTextRangeDrag.pointerId
    ) {
      e.preventDefault();
      return;
    }
    // KAL-75 (G4): locked/read-only documents — resize/rotate handles are a
    // pure transform surface; never arm the gesture. (Whole-shape move is
    // guarded in handlePointerMove, which all drag modes flow through.)
    if (document.body.getAttribute('data-readonly') === 'true') return;
    // #1655: a Shift-click on the rotate handle when an unselected mark sits
    // directly underneath means "add that mark to the selection", not a 0-deg
    // rotate. Over empty space or the selected mark itself, Shift-drag still
    // snaps rotation to 15°.
    if (
      e.shiftKey
      && handleId === 'mtr'
      && svgRef.current
      && typeof document !== 'undefined'
      && typeof document.elementsFromPoint === 'function'
    ) {
      const under = document.elementsFromPoint(e.clientX, e.clientY);
      for (const el of under) {
        if (!svgRef.current.contains(el)) continue;
        const markEl = el.closest?.('[data-annotation-index]');
        if (!markEl || !svgRef.current.contains(markEl)) continue;
        const idx = Number.parseInt(markEl.getAttribute('data-annotation-index'), 10);
        if (Number.isInteger(idx) && !selectedIds?.has?.(idx) && canSelectAnnotationByIndex(idx)) {
          handleAnnotationPointerDown(e, idx);
          return;
        }
      }
    }
    // Capture on the page's own SVG, not on the grabber. A grabber can leave
    // the DOM mid-drag: a frame dragged through itself (owner 2026-11-03,
    // every mark flips) passes through thin, where the small-frame tier hides
    // edge grabbers. A captured node that unmounts drops the capture, and a
    // release off the page then never ended the drag.
    try {
      (svgRef.current || e.target).setPointerCapture(e.pointerId);
    } catch (_) {
      try { e.target.setPointerCapture(e.pointerId); } catch (__) { /* optional */ }
    }

    // UX: 2026-04-20 — Group transform branch. When 2+ items are selected
    // (annotations + callouts combined), the multi-selection's outer dashed
    // bbox owns the rotate handle ('mtr') and the 8 resize handles. Drag
    // here = transform the WHOLE group as one rigid frame:
    //   - Rotation pivots every member around the union bbox center.
    //   - Resize anchors at the opposite corner/edge and scales every
    //     member's position + size by the same factor.
    //   - Per-shape special cases:
    //       Counter pin  — bubble center orbits AND data.pointerAngle
    //                      rotates with the group, so the nub follows like
    //                      a regular shape (per user spec 2026-04-20).
    //       Line/arrow   — endpoints + curvature midpoint rotate or scale
    //                      around the same pivot/anchor as everything else.
    //       Callout      — should NEVER reach here because the moveOnly
    //                      branch in SVGSelectionOverlay hides every handle
    //                      whenever a callout is in the multi-selection.
    //                      Defensive guard below short-circuits anyway.
    // Live commits use checkpointPolicy: 'skip' so each frame writes to the
    // store without spamming the undo stack; pointerup commits with 'normal'
    // for one undo entry per drag (matches counter-orbit pattern).
    const groupCalloutIdList = selectedCalloutIds instanceof Set ? Array.from(selectedCalloutIds)
      : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []);
    const groupMarkerIdList = getGroupMarkerIds();
    const selSize = (selectedIds?.size || 0) + groupCalloutIdList.length + groupMarkerIdList.length;
    if (selSize > 1 && (handleId === 'mtr' || ['tl','tr','bl','br','mt','mb','ml','mr'].includes(handleId))) {
      // A callout has no turn of its own, so a selection holding one only
      // resizes (the layer hides its rotate grabber).
      if (handleId === 'mtr' && groupCalloutIdList.length > 0) return;

      const ctm = svgRef.current?.getScreenCTM();
      const ctmInverse = ctm ? ctm.inverse() : null;
      const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);

      // Snapshot every selected annotation's geometry. We capture LOTS so
      // the move handler can replay deterministic transforms from a known
      // baseline (matches Pitfall 6 from the original group-move research).
      //
      // UX: 2026-04-20 v3 — for each member capture BOTH:
      //   (a) `worldAABB` — axis-aligned wrap that already includes the
      //       member's existing rotation. Sum these to get the union outer
      //       frame center, which is the orbit pivot for every member.
      //   (b) `rotPivotX/Y` — the member's OWN rotation center. This is
      //       what the renderer spins the shape around when obj.angle
      //       changes, so it must be the point we orbit AND the point we
      //       translate the shape by. Computed via getAnnotationBBox (per-
      //       shape-aware local bbox) for most types, with a counter-pin
      //       override to the bubble center.
      //
      // Earlier v2 used the worldAABB center as the per-member rotation
      // pivot — that was wrong for already-rotated polygons because the
      // worldAABB center sits where the polygon LOOKS centered visually,
      // not where the renderer actually rotates around. Using the local
      // bbox center now fixes the "shape spins around its own center while
      // also orbiting" visual: orbit point = renderer's actual pivot.
      const memberOriginals = {};
      const memberWorldAABBs = [];
      for (const idx of selectedIds) {
        const obj = annotations?.objects?.[idx];
        if (!obj) continue;
        let aabb = null;
        try { aabb = getAnnotationWorldAABB(obj); } catch { aabb = null; }
        if (!aabb) {
          try { aabb = getAnnotationBBox(obj); } catch { aabb = null; }
        }
        // w52: a mark locked against movement (imported highlight, text
        // markup) keeps its place in a group rotate / resize exactly as in a
        // group move — it still counts toward the frame, it just never moves.
        if (!canMoveAnnotation(obj)) {
          if (aabb) memberWorldAABBs.push(aabb);
          continue;
        }
        // Local bbox center = renderer's rotation pivot for this shape.
        let localBBox = null;
        try { localBBox = getAnnotationBBox(obj); } catch { localBBox = null; }
        let rotPivotX = localBBox ? localBBox.left + localBBox.width / 2 : (obj.left || 0);
        let rotPivotY = localBBox ? localBBox.top + localBBox.height / 2 : (obj.top || 0);
        // Counter pin: renderer rotates around the bubble center, not the
        // local bbox center (which sits offset toward the nub side).
        if (obj?.data?.type === 'counter') {
          const cr = (obj.radius || 14) * Math.abs(obj.scaleX || 1);
          rotPivotX = (obj.left || 0) + cr;
          rotPivotY = (obj.top || 0) + cr;
        }
        memberOriginals[idx] = {
          objType: String(obj.type || '').toLowerCase(),
          dataType: obj?.data?.type || null,
          left: typeof obj.left === 'number' ? obj.left : 0,
          top: typeof obj.top === 'number' ? obj.top : 0,
          width: typeof obj.width === 'number' ? obj.width : 0,
          height: typeof obj.height === 'number' ? obj.height : 0,
          scaleX: typeof obj.scaleX === 'number' ? obj.scaleX : 1,
          scaleY: typeof obj.scaleY === 'number' ? obj.scaleY : 1,
          angle: typeof obj.angle === 'number' ? obj.angle : 0,
          radius: typeof obj.radius === 'number' ? obj.radius : null,
          rx: typeof obj.rx === 'number' ? obj.rx : null,
          ry: typeof obj.ry === 'number' ? obj.ry : null,
          x1: typeof obj.x1 === 'number' ? obj.x1 : null,
          y1: typeof obj.y1 === 'number' ? obj.y1 : null,
          x2: typeof obj.x2 === 'number' ? obj.x2 : null,
          y2: typeof obj.y2 === 'number' ? obj.y2 : null,
          midpoint: obj?.data?.midpoint ? { x: obj.data.midpoint.x, y: obj.data.midpoint.y } : null,
          linePoints: String(obj.type || '').toLowerCase() === 'line' ? lineWorldPoints(obj) : null,
          pointerAngle: typeof obj?.data?.pointerAngle === 'number' ? obj.data.pointerAngle : null,
          // Member's renderer rotation pivot — used by group-rotate as
          // both the orbit point (orbit it around union center by delta)
          // AND the translation reference (move shape so its pivot lands
          // at the orbited location). For non-rotated shapes this equals
          // the worldAABB center; for already-rotated shapes they differ
          // and the local-bbox version is the correct one.
          rotPivotX, rotPivotY,
          // World AABB center — used by group-resize as the orbit-around
          // point for the visible bbox center (resize translates the
          // visible center, not the rotation pivot).
          aabbCenterX: aabb ? aabb.left + aabb.width / 2 : rotPivotX,
          aabbCenterY: aabb ? aabb.top + aabb.height / 2 : rotPivotY,
          aabbLeft: aabb ? aabb.left : (obj.left || 0),
          aabbTop: aabb ? aabb.top : (obj.top || 0),
          aabbWidth: aabb ? aabb.width : (obj.width || 0),
          aabbHeight: aabb ? aabb.height : (obj.height || 0),
          fontSize: typeof obj.fontSize === 'number' ? obj.fontSize : null,
          strokeWidth: typeof obj.strokeWidth === 'number' ? obj.strokeWidth : null,
          isText: isTextMark(obj),
          // Group resize: a tilted mark, a photo or (from a corner / top /
          // bottom grabber) text keeps the whole frame's proportions.
          needsUniformGroupScale: markNeedsUniformGroupScale(obj, handleId),
        };
        if (aabb) memberWorldAABBs.push(aabb);
      }

      // 2026-10-22: callouts and Survey Markers resize with the group too
      // (groupResize.js). A callout's text box acts like a text mark; a
      // marker's box like a rectangle. Locked ones keep the frame move-only
      // (SVGAnnotationLayer), so every one here may change.
      const calloutResizeOriginals = {};
      const markerResizeOriginals = {};
      {
        const W = pageWidth || 1;
        const H = pageHeight || 1;
        for (const cid of groupCalloutIdList) {
          const c = (callouts || []).find((cc) => cc && cc.id === cid);
          if (!c || isUserLocked(c) || !c.arrowTip || !c.knee || !c.textBoxPosition) continue;
          if (Number.isFinite(Number(c.pageNumber)) && Number(c.pageNumber) !== Number(pageNumber)) continue;
          const pageBox = getCalloutPageBox(c, W, H);
          if (pageBox) memberWorldAABBs.push(pageBox);
          calloutResizeOriginals[cid] = {
            tip: { x: c.arrowTip.x * W, y: c.arrowTip.y * H },
            knee: { x: c.knee.x * W, y: c.knee.y * H },
            box: {
              left: c.textBoxPosition.x * W,
              top: c.textBoxPosition.y * H,
              width: (Number(c.textBoxWidth) || 0) * W,
              height: (Number(c.textBoxHeight) || 0) * H,
            },
            fontSize: Number(c.style?.fontSize) || 12,
            style: c.style || {},
          };
        }
        const markerIds = new Set(getGroupMarkerIds({ movableOnly: true }));
        for (const member of (getSurveyMarkerMembers?.() || [])) {
          if (!member || !markerIds.has(String(member.id)) || !member.box) continue;
          const bounds = boxWorldBounds(member.box);
          if (bounds) memberWorldAABBs.push(bounds);
          markerResizeOriginals[member.id] = {
            x: member.box.left,
            y: member.box.top,
            width: member.box.width,
            height: member.box.height,
            angle: member.box.angle || 0,
          };
        }
      }

      if (memberWorldAABBs.length === 0) return;
      const unionLeft = Math.min(...memberWorldAABBs.map((b) => b.left));
      const unionTop = Math.min(...memberWorldAABBs.map((b) => b.top));
      const unionRight = Math.max(...memberWorldAABBs.map((b) => b.left + b.width));
      const unionBottom = Math.max(...memberWorldAABBs.map((b) => b.top + b.height));
      const unionCx = (unionLeft + unionRight) / 2;
      const unionCy = (unionTop + unionBottom) / 2;
      const unionW = Math.max(1, unionRight - unionLeft);
      const unionH = Math.max(1, unionBottom - unionTop);

      // For resize: anchor = opposite corner/edge from the dragged handle.
      const anchorMap = {
        tl: { x: unionRight, y: unionBottom },
        tr: { x: unionLeft,  y: unionBottom },
        bl: { x: unionRight, y: unionTop    },
        br: { x: unionLeft,  y: unionTop    },
        mt: { x: unionCx,    y: unionBottom },
        mb: { x: unionCx,    y: unionTop    },
        ml: { x: unionRight, y: unionCy     },
        mr: { x: unionLeft,  y: unionCy     },
        mtr:{ x: unionCx,    y: unionCy     },
      };

      const isRotate = handleId === 'mtr';

      // UX: 2026-04-21 v6 — SECOND-ROTATION pivot lock. On subsequent
      // rotations of the same group, re-use the persisted frame center as
      // the rotation pivot instead of recomputing from the current world
      // AABB union. Rotated shapes have bigger axis-aligned boxes, so the
      // union center drifts away from the original group pivot after the
      // first rotation — spinning the shapes around that drifted point
      // breaks the rigid-frame illusion (shapes walk off the bbox on every
      // subsequent rotation). Lock to the original pivot (shifted by any
      // persisted group-moves) so every rotation of the same group uses
      // the same axis, just like a single-shape rotate keeps the same
      // pivot no matter how many times you spin it.
      let pivotCx = unionCx;
      let pivotCy = unionCy;
      let lockedFrameW = unionW;
      let lockedFrameH = unionH;
      let pivotSource = 'unionAABB';
      const selSig = computeSelectionSig(selectedIds, selectedCalloutIds);
      const persPrev = persistedGroupTransformRef.current;
      if (isRotate && persPrev && persPrev.selectionSig === selSig && persPrev.snapshotBbox) {
        const s = persPrev.snapshotBbox;
        pivotCx = s.left + s.width / 2 + (persPrev.dx || 0);
        pivotCy = s.top + s.height / 2 + (persPrev.dy || 0);
        lockedFrameW = s.width;
        lockedFrameH = s.height;
        pivotSource = 'persistedSnapshotCenter';
      }

      const startAngle = isRotate
        ? normalizeAngle(Math.atan2(svgPoint.y - pivotCy, svgPoint.x - pivotCx))
        : 0;

      dragStateRef.current = {
        active: true,
        mode: isRotate ? 'group-rotate' : 'group-resize',
        handleId,
        startSVGPoint: svgPoint,
        annotationIndex: null,
        ctmInverse,
        anchorX: anchorMap[handleId]?.x ?? unionCx,
        anchorY: anchorMap[handleId]?.y ?? unionCy,
        centerX: isRotate ? pivotCx : unionCx,
        centerY: isRotate ? pivotCy : unionCy,
        currentResize: null,
        currentAngle: undefined,
        groupOriginals: null,
        // Group-specific snapshot. For rotation we broadcast the persisted
        // frozen frame so the outer dashed box stays the same un-rotated
        // frame across N rotations; resize uses the actual current union
        // AABB since it reshapes the frame anyway.
        groupMemberOriginals: memberOriginals,
        startObjects: Object.fromEntries(Object.keys(memberOriginals).map((idx) => (
          [idx, deepClone(annotations?.objects?.[Number(idx)])]
        ))),
        groupUnionOriginal: isRotate
          ? {
              left: pivotCx - lockedFrameW / 2,
              top: pivotCy - lockedFrameH / 2,
              right: pivotCx + lockedFrameW / 2,
              bottom: pivotCy + lockedFrameH / 2,
              cx: pivotCx, cy: pivotCy,
              width: lockedFrameW, height: lockedFrameH,
            }
          : {
              left: unionLeft, top: unionTop, right: unionRight, bottom: unionBottom,
              cx: unionCx, cy: unionCy, width: unionW, height: unionH,
            },
        groupStartAngle: startAngle,
        pivotSource,
        groupCalloutResizeOriginals: calloutResizeOriginals,
        groupMarkerResizeOriginals: markerResizeOriginals,
        groupResizeKeepsProportions: !isRotate && (
          Object.values(memberOriginals).some((member) => member.needsUniformGroupScale)
          || (Object.keys(calloutResizeOriginals).length > 0 && textScalesFontFor(handleId))
          || Object.values(markerResizeOriginals).some((bounds) => markNeedsUniformGroupScale({ type: 'rect', angle: bounds.angle }, handleId))
        ),
        groupResizeMinScale: isRotate ? null : groupResizeMinimumScale([
          ...Object.values(memberOriginals).map((member) => ({ width: member.aabbWidth, height: member.aabbHeight })),
          ...Object.values(calloutResizeOriginals).map((callout) => callout.box),
          // The floor works on the page's axes: a marker turned 90° has its
          // own width along the page's height.
          ...Object.values(markerResizeOriginals).map((bounds) => (isSideways(bounds.angle)
            ? { width: bounds.height, height: bounds.width }
            : bounds)),
        ]),
      };

      try {
        diagLog('[GroupTransformDiag] start ' + JSON.stringify({
          ts: new Date().toISOString(),
          mode: isRotate ? 'group-rotate' : 'group-resize',
          handleId,
          startPointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
          unionBbox: { left: unionLeft, top: unionTop, right: unionRight, bottom: unionBottom, width: unionW, height: unionH, cx: unionCx, cy: unionCy },
          pivotUsed: { x: dragStateRef.current.centerX, y: dragStateRef.current.centerY, source: pivotSource },
          lockedFrame: isRotate ? { w: lockedFrameW, h: lockedFrameH, left: pivotCx - lockedFrameW / 2, top: pivotCy - lockedFrameH / 2 } : null,
          persistedPrev: persPrev ? {
            selectionSig: persPrev.selectionSig, matches: persPrev.selectionSig === selSig,
            angle: persPrev.angle, dx: persPrev.dx, dy: persPrev.dy,
            snapshotBbox: persPrev.snapshotBbox,
          } : null,
          anchor: { x: anchorMap[handleId]?.x, y: anchorMap[handleId]?.y },
          startAngleDeg: isRotate ? startAngle : null,
          memberCount: Object.keys(memberOriginals).length,
          memberOriginals,
        }));
      } catch (err) { console.warn('[GroupTransformDiag] start log failed', err); }
      // UX: 2026-04-21 v11 — PowerPoint approach: when resize starts on
      // any group (tilted or not), drop the persisted group tilt so the
      // outer frame snaps to a clean axis-aligned rectangle for the
      // whole drag. World-axis scaling is unambiguous — no shear in
      // spacing, no weird tilted handle math. Shapes keep their own
      // individual rotations intact (those live on each shape's own
      // `angle` and aren't touched). After release, the frame stays
      // axis-aligned; if the user wants a tilt back, they rotate again.
      if (!isRotate) {
        dragStateRef.current.persistedGroupBefore = persPrev || null;
        setPersistedGroupTransform(null);
        groupResizeLineKeyRef.current = false;
      }
      setInteractionState(isRotate ? 'rotating' : 'resizing');
      return;
    }

    const selectedIndex = Array.from(selectedIds)[0]; // Single-select resize only
    if (selectedIndex === undefined) return;
    let obj = annotations?.objects?.[selectedIndex];
    if (!obj) return;

    if (isUserLocked(obj) || isAnnotationTransformHandleLocked(obj, handleId)) return;
    const beforeVertexInsert = obj;
    const insertion = typeof handleId === 'string' && handleId.startsWith('insert-vertex-');
    if (insertion) {
      const segmentIndex = Number(handleId.slice('insert-vertex-'.length));
      const count = obj.points?.length || 0;
      const closed = String(obj.type).toLowerCase() === 'polygon';
      // On a curved polyline the "+" names the span between two clicked
      // corners; the new corner lands on the curve halfway along it.
      const splineStep = polySplineStep(obj);
      const sides = splineStep ? (count - 1) / splineStep : count - (closed ? 0 : 1);
      if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= sides) return;
      obj = deepClone(obj);
      if (splineStep) {
        // The new curve's box can differ from the old one; keepPivot holds a
        // turned line's corners where they were (Codex review on #1214).
        obj = keepPivot(obj, obj.points, insertSplineCorner(obj.points, splineStep, segmentIndex, splineSpanMidpoint(obj.points, splineStep, segmentIndex), isBezierSpline(obj)));
        handleId = `vertex-${(segmentIndex + 1) * splineStep}`;
      } else {
        const from = obj.points[segmentIndex];
        const to = obj.points[(segmentIndex + 1) % count];
        obj.points.splice(segmentIndex + 1, 0, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
        handleId = `vertex-${segmentIndex + 1}`;
      }
      if (obj.data?.pdfCloudVertexState) delete obj.data.pdfCloudVertexState;
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch { /* optional */ }
    }

    const ctm = svgRef.current?.getScreenCTM();
    const ctmInverse = ctm ? ctm.inverse() : null;
    const svgPoint = screenToSVG(svgRef.current, e.clientX, e.clientY);
    let bbox = getAnnotationBBox(obj);
    const isCounterPin = obj?.data?.type === 'counter';
    let counterBaseRadius = null;
    let counterBaseTipExtension = null;
    if (isCounterPin) {
      counterBaseRadius = (obj.radius || 14) * Math.abs(obj.scaleX || 1);
      const bodyX = (obj.left || 0) + counterBaseRadius;
      const bodyY = (obj.top || 0) + counterBaseRadius;
      counterBaseTipExtension = counterBaseRadius * 0.5;
      const pointerAngleDeg = obj.data?.pointerAngle != null ? obj.data.pointerAngle : 225;
      bbox = {
        left: bodyX - counterBaseRadius,
        top: bodyY - counterBaseRadius - counterBaseTipExtension,
        width: 2 * counterBaseRadius,
        height: 2 * counterBaseRadius + counterBaseTipExtension,
        angle: ((pointerAngleDeg + 90) % 360 + 360) % 360,
      };
    }

    if (obj?.data?.type === 'text-markup' && ['ml', 'mr'].includes(handleId)) {
      // The handle node rerenders on every range preview. Move capture to the
      // stable page SVG so pointerup cannot stay attached to a removed node.
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      dragStateRef.current = {
        active: true,
        mode: 'text-markup-horizontal',
        handleId,
        startSVGPoint: svgPoint,
        annotationIndex: selectedIndex,
        ctmInverse,
        pointerId: e.pointerId,
        originalTextMarkup: deepClone(obj),
        currentTextMarkup: null,
        fixedTextOffset: getTextMarkupRangeFixedOffset(obj, handleId),
      };
      setInteractionState('resizing');
      return;
    }

    // measure-plus: the leader grabber on a dimension line. The drag moves the
    // line off its two points along their normal; past the points it flips
    // to the other side (a negative leader).
    // measure-plus: a dimension line's caption, dragged anywhere (it keeps an
    // elbow leader back to the line). The offset is kept in the line's frame.
    if (handleId === 'dim-caption') {
      if (!isDimensionMeasure(obj)) return;
      dragStateRef.current = {
        active: true,
        mode: 'dim-caption',
        handleId: 'dim-caption',
        startSVGPoint: svgPoint,
        originalCaptionOffset: dimensionCaptionOffset(obj) || { x: 0, y: 0 },
        currentCaptionOffset: null,
        annotationIndex: selectedIndex,
        ctmInverse,
        originalProps: { angle: obj.angle || 0 },
      };
      return;
    }
    // measure-plus: the circle above a dimension caption turns the caption.
    if (handleId === 'dim-caption-turn') {
      if (!isDimensionMeasure(obj)) return;
      const cx = Number(e.currentTarget?.dataset?.centreX);
      const cy = Number(e.currentTarget?.dataset?.centreY);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      dragStateRef.current = {
        active: true,
        mode: 'dim-caption-turn',
        handleId: 'dim-caption-turn',
        startSVGPoint: svgPoint,
        centre: { x: cx, y: cy },
        startAngle: (Math.atan2(svgPoint.y - cy, svgPoint.x - cx) * 180) / Math.PI,
        originalCaptionTurn: dimensionCaptionTurn(obj),
        currentCaptionTurn: null,
        annotationIndex: selectedIndex,
        ctmInverse,
        pointerId: e.pointerId,
        originalProps: { angle: obj.angle || 0 },
      };
      return;
    }
    if (handleId === 'leader') {
      if (!isDimensionMeasure(obj)) return;
      dragStateRef.current = {
        active: true,
        mode: 'leader',
        handleId: 'leader',
        startSVGPoint: svgPoint,
        originalEndpoints: getLineEndpoints(obj),
        originalLeader: dimensionLeader(obj),
        currentLeader: null,
        annotationIndex: selectedIndex,
        ctmInverse,
        originalProps: { angle: obj.angle || 0 },
      };
      return;
    }

    // Phase 15 LINE-01 / ARROW-01 — midpoint curvature drag.
    // Capture the stored through-point, or chord centre if straight.
    // Pointermove places the visible peak and solves the through-point.
    // The handle snaps to the chord centre inside the 10px straight zone.
    if (handleId === 'midpoint') {
      // A fast drag outruns the grabber node, and a node that re-renders or
      // unmounts mid-drag drops its capture; hold it on the stable page SVG
      // so every move lands and the handle stays under the pointer.
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      const ep = getLineEndpoints(obj);
      const start = { x: ep.x1, y: ep.y1 };
      const end = { x: ep.x2, y: ep.y2 };
      const originalMidpoint = obj.data?.midpoint
        ? { x: obj.data.midpoint.x, y: obj.data.midpoint.y }
        : getMidpoint(start, end);
      dragStateRef.current = {
        active: true,
        mode: 'midpoint',
        handleId: 'midpoint',
        startSVGPoint: svgPoint,
        originalEndpoints: ep,
        originalMidpoint,
        currentMidpoint: null,
        annotationIndex: selectedIndex,
        ctmInverse,
        // UX 2026-04-20: capture rotation so pointermove can un-rotate the
        // world drag delta into local frame before adding it to the local-
        // coord midpoint (stored in obj.data.midpoint).
        originalProps: { angle: obj.angle || 0 },
      };
      if (typeof window !== 'undefined' && window.__LINE_BBOX_DIAG) try {
        diagLog('[BboxScaleDiag] start ' + JSON.stringify({
          ts: new Date().toISOString(), mode: 'midpoint', handleId, annotationIndex: selectedIndex,
          objType: obj.type, objTool: obj.tool, startPointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
          originalEndpoints: ep, originalMidpoint,
          objSnapshot: { left: obj.left, top: obj.top, width: obj.width, height: obj.height, x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2, angle: obj.angle, data: obj.data },
        }));
      } catch (err) { console.warn('[BboxScaleDiag] midpoint start log failed', err); }
      return;
    }

    // Polygon / polyline per-vertex drag: handleId is `vertex-N`. Captures
    // the shape's full transform chain so pointermove can map world pointer
    // coords back into the shape's local-points frame and rewrite just the
    // one point being dragged. All other points stay where they were.
    // A curve handle (Shift on a picked curved polyline, as in Takeoff) rides
    // the same drag: `curve-handle-<span>-c1|c2` bends one span by hand.
    const curveHandleMatch = typeof handleId === 'string' ? /^curve-handle-(\d+)-(c1|c2)$/.exec(handleId) : null;
    if (typeof handleId === 'string' && (handleId.startsWith('vertex-') || curveHandleMatch)) {
      const handleStep = curveHandleMatch ? polySplineStep(obj) : 0;
      const curveHandle = curveHandleMatch && handleStep
        ? (() => {
            const span = Number(curveHandleMatch[1]);
            const which = curveHandleMatch[2];
            const at = splineSpans(obj.points, handleStep)[span]?.[which];
            return at ? { span, which, start: at } : null;
          })()
        : null;
      if (curveHandleMatch && !curveHandle) return;
      const vertexIndex = curveHandle
        ? (curveHandle.which === 'c1' ? curveHandle.span : curveHandle.span + 1) * handleStep
        : parseInt(handleId.slice('vertex-'.length), 10);
      if (Number.isFinite(vertexIndex) && Array.isArray(obj.points) && obj.points[vertexIndex]) {
        // Capture on the page SVG, as for the bend handle above.
        try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
        // Cloud parity: snapshot the studio shape at drag start (its stored
        // per-vertex memory when it has one, else a fresh makeShape fit) in the
        // engine frame, so every move can replay moveVertex() from it.
        const splineStep = polySplineStep(obj);
        const cloudSpec = splineStep ? null : resolveAnnotationCloudSpec(obj);
        const cloudVertexEdit = cloudSpec && (cloudSpec.kind === 'polygon' || cloudSpec.kind === 'polyline')
          ? (() => {
              const enginePoints = cloudPolyEnginePoints(obj);
              const scaleXAbs = Math.abs(Number(obj.scaleX ?? 1) || 1);
              const scaleYAbs = Math.abs(Number(obj.scaleY ?? 1) || 1);
              return {
                kind: cloudSpec.kind,
                enginePoints,
                state: cloudSpec.vertexState
                  || cloudVertexStateForPoints(cloudSpec.kind, enginePoints, scaleXAbs, scaleYAbs),
              };
            })()
          : null;
        dragStateRef.current = {
          active: true,
          mode: 'vertex',
          handleId,
          startSVGPoint: svgPoint,
          annotationIndex: selectedIndex,
          ctmInverse,
          vertexIndex,
          splineStep,
          splineBezier: isBezierSpline(obj),
          curveHandle,
          cloudVertexEdit,
          // Per-field sync (2026-09-24): the release writes only this mark's
          // own change (drag start → last frame) onto the page as it is then.
          startObjects: { [selectedIndex]: deepClone(beforeVertexInsert) },
          insertedVertex: insertion,
          currentAnnotations: insertion ? { ...annotations, objects: annotations.objects.map((mark, index) => index === selectedIndex ? obj : mark) } : null,
          // Snapshot the full transform chain so the move handler can invert
          // it on each tick. We copy obj.points so we don't mutate the real
          // annotation until pointerup.
          originalPoints: obj.points.map((p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 })),
          isPolygon: String(obj.type || '').toLowerCase() === 'polygon',
          snapEndpoints: collectEndpointCandidates(annotations?.objects, { own: { index: selectedIndex, skip: new Set([vertexIndex]) }, include: visibleSnapIndexSet() }),
          originalProps: {
            left: obj.left ?? 0,
            top: obj.top ?? 0,
            angle: obj.angle ?? 0,
            scaleX: obj.scaleX ?? 1,
            scaleY: obj.scaleY ?? 1,
            pathOffsetX: obj.pathOffset?.x || 0,
            pathOffsetY: obj.pathOffset?.y || 0,
          },
        };
        // The new corner shows (with its own grabber) from the press, not
        // only once the pointer moves.
        if (insertion) {
          setVisualTransform({ id: selectedIndex, dx: 0, dy: 0, previewObjects: { [selectedIndex]: obj } });
          setInteractionState('dragging');
        }
      }
      return;
    }

    // Line/arrow endpoint drag: p1 or p2
    if (handleId === 'p1' || handleId === 'p2') {
      // Capture on the page SVG, as for the bend handle above.
      try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      const ep = getLineEndpoints(obj);
      if (typeof window !== 'undefined' && window.__LINE_BBOX_DIAG) try {
        diagLog('[BboxScaleDiag] start ' + JSON.stringify({
          ts: new Date().toISOString(), mode: 'endpoint', handleId, annotationIndex: selectedIndex,
          objType: obj.type, objTool: obj.tool, startPointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
          originalEndpoints: ep,
          objSnapshot: { left: obj.left, top: obj.top, width: obj.width, height: obj.height, x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2, angle: obj.angle, data: obj.data },
        }));
      } catch (err) { console.warn('[BboxScaleDiag] endpoint start log failed', err); }
      dragStateRef.current = {
        active: true,
        mode: 'endpoint',
        handleId,
        startSVGPoint: svgPoint,
        snapEndpoints: collectEndpointCandidates(annotations?.objects, { excludeIndex: selectedIndex, include: visibleSnapIndexSet() }),
        originalProps: {
          left: obj.left ?? 0,
          top: obj.top ?? 0,
          width: obj.width ?? 0,
          height: obj.height ?? 0,
          x1: obj.x1 ?? 0,
          y1: obj.y1 ?? 0,
          x2: obj.x2 ?? 0,
          y2: obj.y2 ?? 0,
          // UX 2026-04-20: capture obj.angle so the pointermove branch can
          // rotate the endpoints forward to world, apply the drag delta
          // there, then un-rotate back. Without this, rotated-line endpoint
          // drags fell back to straight-line math and drifted the non-
          // moving endpoint.
          angle: obj.angle || 0,
        },
        originalEndpoints: ep,
        // Phase 15 LINE-03 / ARROW-03 — capture the current data.midpoint at
        // drag-start so the pointermove branch can re-apply it defensively on
        // every tick (belt-and-suspenders — see the pointermove branch for
        // the full Pitfall-2 comment). Null when the line was straight at
        // drag-start; the preserve-write then no-ops.
        originalMidpoint: obj.data?.midpoint
          ? { x: obj.data.midpoint.x, y: obj.data.midpoint.y }
          : null,
        annotationIndex: selectedIndex,
        ctmInverse,
        currentEndpoint: null,
        currentMidpoint: null,
      };
      return;
    }

    const mode = handleId === 'mtr' ? 'rotate' : 'resize';
    // UX 2026-04-20: bbox center is the universal rotation pivot for
    // every shape type — rect/ellipse/textbox/line alike. For lines the
    // bbox is curve-inclusive (getLineBBox wraps endpoints + bezier
    // extrema with a 10-px minimum), so this center equals the
    // renderer's pivot + the overlay's pivot. Match = no jump on
    // rotation commit, handles stay flush with the visible shape, and
    // the rotation-aware resize math projects anchors to the correct
    // world positions.
    let cx = bbox.left + bbox.width / 2;
    let cy = bbox.top + bbox.height / 2;
    let rotationCx = cx;
    let rotationCy = cy;

    // UX 2026-04-20: counters rotate around the bubble center (not the
    // bbox center, which is offset toward the nub side). The visible pin
    // pivots in place while the nub swings.
    if (isCounterPin) {
      rotationCx = (obj.left || 0) + counterBaseRadius;
      rotationCy = (obj.top || 0) + counterBaseRadius;
    }

    // Anchor: opposite corner/edge from the dragged handle
    const anchorMap = {
      tl: { x: bbox.left + bbox.width, y: bbox.top + bbox.height },
      tr: { x: bbox.left, y: bbox.top + bbox.height },
      bl: { x: bbox.left + bbox.width, y: bbox.top },
      br: { x: bbox.left, y: bbox.top },
      mt: { x: cx, y: bbox.top + bbox.height },
      mb: { x: cx, y: bbox.top },
      ml: { x: bbox.left + bbox.width, y: cy },
      mr: { x: bbox.left, y: cy },
      mtr: { x: cx, y: cy }, // not used for rotation, but set for completeness
    };
    const anchor = anchorMap[handleId] || { x: cx, y: cy };

    // Imported paths: derive position/size from bbox
    const imported = isImportedPath(obj);
    const absolutePath = isAbsoluteCoordPath(obj);

    // UX: polygon/polyline are treated like imported paths for resize purposes.
    // Fabric doesn't reliably populate obj.width/height after a JSON round-trip
    // (it computes them at construct-time but drops them during persistence),
    // so rawWidth/height falls through to 0 and the resize formula's
    // `originalProps.width !== 0` guard silently skips all scale updates —
    // the visible symptom is the "resize handle does nothing" no-op bug.
    // Also, obj.left for polygon is NOT the visible-bbox top-left; the SVG
    // transform chain is `translate(obj.left, obj.top) scale(sx, sy)
    // translate(-pathOffsetX, -pathOffsetY)`, so the visible bbox sits at
    // `obj.left + sx*(minX - pathOffsetX)`. We scan the points once here to
    // capture (a) the unscaled bbox size and (b) the local-space min corner
    // + pathOffset so the commit branch can translate back to object-space.
    const objType = String(obj.type || '').toLowerCase();
    const isInkPath = objType === 'path' && Array.isArray(obj.path) && obj.path.length > 0;
    const isPointsShape = (objType === 'polygon' || objType === 'polyline')
      && Array.isArray(obj.points) && obj.points.length > 0;
    let pointsLocalMinX = 0, pointsLocalMinY = 0;
    let pointsPathOffsetX = 0, pointsPathOffsetY = 0;
    if (isPointsShape) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of obj.points) {
        const px = typeof p?.x === 'number' ? p.x : 0;
        const py = typeof p?.y === 'number' ? p.y : 0;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      pointsLocalMinX = minX;
      pointsLocalMinY = minY;
      pointsPathOffsetX = obj.pathOffset?.x ?? 0;
      pointsPathOffsetY = obj.pathOffset?.y ?? 0;
    }

    // Raw unscaled dimensions — the value that, multiplied by newScaleX, gives
    // the new rendered width. Must match how the SVG renderer treats "raw" for
    // each type: rect/text use obj.width, circle uses radius*2, ellipse uses
    // rx*2. Without this, circle/ellipse fall through to obj.width ?? 0 and
    // the resize math collapses the shape to its anchor corner on first drag.
    let rawWidth, rawHeight;
    // UX 2026-04-19: PDF-imported lines arrive with obj.width=0 / height=0
    // and x1..y2 already in absolute page coordinates, so the generic
    // `obj.width ?? 0` raw-dims fallback produced rawWidth=0 and the resize
    // formula's `width !== 0` guard silently skipped every scale update —
    // visible symptom: the line jumps to the anchor because newLeft uses
    // the raw width as its zero factor. Always use the computed visible
    // bbox for line/arrow so scale math actually runs.
    const objTypeForRaw = String(obj.type || '').toLowerCase();
    if (objTypeForRaw === 'line') {
      rawWidth = Math.max(1, bbox.width || 0);
      rawHeight = Math.max(1, bbox.height || 0);
    } else if (isInkPath) {
      // The path bbox already includes its existing scale/flip/skew in the
      // pre-rotation frame. Resize handles apply a new page affine to that
      // visible hull, then QR-decompose it back into object fields.
      rawWidth = getExactInkResizeDimension(bbox.width);
      rawHeight = getExactInkResizeDimension(bbox.height);
    } else if (imported || absolutePath) {
      rawWidth = bbox.width;
      rawHeight = bbox.height;
    } else if (isPointsShape) {
      // Points-based shapes: bbox is already scaled (see getPointsBBox), so
      // divide out the current scale to get the unscaled raw dimensions. If
      // scale is zero for any reason, fall back to the points-scan delta.
      const curSx = Math.abs(obj.scaleX ?? 1) || 1;
      const curSy = Math.abs(obj.scaleY ?? 1) || 1;
      rawWidth = bbox.width / curSx;
      rawHeight = bbox.height / curSy;
    } else {
      const type = objType;
      if (isCounterPin) {
        rawWidth = bbox.width;
        rawHeight = bbox.height;
      } else if (type === 'circle') {
        rawWidth = (obj.radius ?? 0) * 2;
        rawHeight = (obj.radius ?? 0) * 2;
      } else if (type === 'ellipse') {
        rawWidth = (obj.rx ?? 0) * 2;
        rawHeight = (obj.ry ?? 0) * 2;
      } else {
        rawWidth = obj.width ?? 0;
        rawHeight = obj.height ?? 0;
      }
    }

    // UX 2026-09-09 (Drawboard PDF): a revision cloud draws its eight resize
    // grabbers — and hangs its rotation handle — off the padded crown hull,
    // several page units outside the box the transform math writes to. Capture
    // the grab-time pointer offset so the drag is offset-preserving instead of
    // snapping that box onto the cursor. Every other shape's handles already
    // sit on their own bbox, so they keep a zero offset and behave as before.
    const cloudGrabShape = !!resolveAnnotationCloudSpec(obj);
    const resizeGrabOffsetValue = (cloudGrabShape && mode === 'resize' && svgPoint)
      ? resizeGrabOffset({
        handleId,
        pointerX: svgPoint.x,
        pointerY: svgPoint.y,
        anchorX: anchor.x,
        anchorY: anchor.y,
        centerX: rotationCx,
        centerY: rotationCy,
        angleDeg: obj.angle ?? 0,
        width: rawWidth,
        height: rawHeight,
        scaleX: (imported || absolutePath || isInkPath) ? 1 : (obj.scaleX ?? 1),
        scaleY: (imported || absolutePath || isInkPath) ? 1 : (obj.scaleY ?? 1),
      })
      : null;
    // KAL-968 (owner 2026-12-21, Drawboard): the rotate grabber hangs BELOW
    // the frame now, so every shape keeps the grab-time offset - grabbing
    // the grabber never flips the mark to the pointer's bearing. A counter
    // pin's turn reads its nub's own bearing and stays as it was.
    const rotateGrabOffsetValue = (!isCounterPin && mode === 'rotate' && svgPoint)
      ? rotationGrabOffsetDeg({
        pointerAngleDeg: normalizeAngle(Math.atan2(svgPoint.y - rotationCy, svgPoint.x - rotationCx)),
        originalAngleDeg: obj.angle ?? 0,
      })
      : 0;

    dragStateRef.current = {
      active: true,
      mode,
      handleId,
      startSVGPoint: svgPoint,
      resizeGrabOffset: resizeGrabOffsetValue,
      rotateGrabOffsetDeg: rotateGrabOffsetValue,
      // The mark's box at grab time: a side already past the page edge may
      // stay there (pageEdgeRules.clampResizeEdge).
      resizeStartBox: mode === 'resize' && bbox ? { left: bbox.left, top: bbox.top, width: bbox.width, height: bbox.height } : null,
      originalProps: {
        // Imported + points-based + line shapes: use visible-bbox left/top so
        // the resize formula (which produces a new left/top in visible-space)
        // has a matching reference point. Commit branch translates back to
        // object-space for polygon/polyline. For line, commit rewrites
        // endpoints directly, so visible-bbox left/top is what we want.
        left: (imported || absolutePath || isInkPath || isPointsShape || objTypeForRaw === 'line') ? bbox.left : (obj.left ?? 0),
        top: (imported || absolutePath || isInkPath || isPointsShape || objTypeForRaw === 'line') ? bbox.top : (obj.top ?? 0),
        scaleX: (imported || absolutePath || isInkPath) ? 1 : (obj.scaleX ?? 1),
        scaleY: (imported || absolutePath || isInkPath) ? 1 : (obj.scaleY ?? 1),
        angle: isCounterPin ? (bbox.angle ?? 0) : (obj.angle ?? 0),
        width: rawWidth,
        height: rawHeight,
        isCounterPin,
        counterBaseRadius,
        counterBaseTipExtension,
        // Points-based shapes need these at commit time to convert the
        // visible-space newLeft/newTop back to object-space obj.left/top.
        isPointsShape,
        isInkPath,
        pointsLocalMinX,
        pointsLocalMinY,
        pointsPathOffsetX,
        pointsPathOffsetY,
      },
      annotationIndex: selectedIndex,
      ctmInverse,
      anchorX: anchor.x,
      anchorY: anchor.y,
      centerX: rotationCx,
      centerY: rotationCy,
      currentResize: null,
      currentAngle: undefined,
    };
    // UX 2026-04-19 diag: full state dump on resize/rotate start. Lets
    // future-Claude see (a) which handle was grabbed, (b) the exact shape
    // JSON at start, (c) the anchor + center + raw dims used for the scale
    // formula. Used together with the pointermove and commit logs below.
    try {
      // UX 2026-04-19: serialize with JSON.stringify so the browser's
      // "Save as" console export captures the real values (plain console.log
      // writes "{…}" for object refs, which made the first log pass
      // useless). 2-space indent keeps the file human-readable.
      const startPayload = {
        ts: new Date().toISOString(),
        mode,
        handleId,
        annotationIndex: selectedIndex,
        objType: obj.type,
        objTool: obj.tool,
        isCounter: obj.data?.type === 'counter',
        isImportedPath: imported,
        isPointsShape,
        bboxAtStart: { left: bbox.left, top: bbox.top, width: bbox.width, height: bbox.height, angle: bbox.angle },
        startPointerSVG: { x: svgPoint?.x, y: svgPoint?.y },
        anchor,
        center: { x: rotationCx, y: rotationCy },
        rawWidth,
        rawHeight,
        objSnapshot: {
          left: obj.left, top: obj.top,
          width: obj.width, height: obj.height,
          scaleX: obj.scaleX, scaleY: obj.scaleY,
          angle: obj.angle,
          radius: obj.radius, rx: obj.rx, ry: obj.ry,
          x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2,
          points: Array.isArray(obj.points) ? obj.points.length : undefined,
          pathLen: Array.isArray(obj.path) ? obj.path.length : undefined,
          pathOffset: obj.pathOffset,
          data: obj.data,
        },
      };
      diagLog('[BboxScaleDiag] start ' + JSON.stringify(startPayload));
    } catch (err) { console.warn('[BboxScaleDiag] start log failed', err); }
  }, [selectedIds, annotations, svgRef, selectedCalloutIds, callouts, getGroupMarkerIds, getSurveyMarkerMembers, pageWidth, pageHeight, pageNumber, dropForeignMarquee, canSelectAnnotationByIndex, handleAnnotationPointerDown]);

  // ---------------------------------------------------------------------------
  // Group delete (Plan 03): remove all selected annotations
  //
  // Phase 35 Plan 04 per-user delete authority — the parent (App.jsx) can
  // intercept the bulk-delete fire by providing an onRequestBulkDelete prop.
  // When provided, deleteSelected:
  //   1. Captures a closure-bound snapshot of the deleted objects + the
  //      current page number at request time (so an Undo click 5-6 seconds
  //      later restores exactly what was deleted regardless of state changes
  //      in the interim — modal/toast keeps the user from making competing
  //      edits during that window).
  //   2. Builds runDelete as a closure capturing indicesToDelete + the
  //      same snapshot (saveContext fields propagate snapshot/count/page so
  //      App.jsx's handleSaveAnnotations can layer the single-delete toast
  //      and onUndo restoration cleanly).
  //   3. Calls onRequestBulkDelete({ candidateIds, snapshotObjects,
  //      pageNumber, runDelete }). The parent (App.jsx) builds the
  //      BulkDeletePlan in scope of viewerId/documentOwnerId, decides
  //      modal vs direct-fire, and invokes runDelete when ready.
  //
  // When onRequestBulkDelete is absent, deleteSelected runs runDelete
  // unconditionally — legacy behavior byte-identical for boot-time and test
  // harnesses that don't mount App.jsx.
  // ---------------------------------------------------------------------------
  const deleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;

    // RULED 2026-09-28 owner: open editing + lock. Delete-time gate: every
    // selected mark is deleted — own or someone else's, no confirmation —
    // except user-locked ones (canModify refuses them; they stay selected
    // and on the page). Selection admits locked marks (canSelect), so this
    // filter is the wall for Delete.
    const indicesToDelete = Array.from(selectedIds)
      .filter((idx) => {
        const obj = annotations?.objects?.[idx];
        if (!obj) return false;
        // A user lock holds even in the boot window below.
        if (isUserLocked(obj)) return false;
        // Boot guard: mirror canSelectAnnotationByIndex's permissive
        // behavior during the brief window where viewerId / documentOwnerId
        // aren't resolved yet.
        if (!viewerId || !documentOwnerId) return true;
        return canModify({ annotation: obj, viewerId, documentOwnerId });
      })
      .sort((a, b) => b - a);

    if (indicesToDelete.length === 0) {
      // The pick stays, so the next key still means the mark.
      showToast('That annotation is locked. Unlock it first.', 'info');
      return;
    }
    // w53: selected Survey Markers go with the marks, in the same save (one
    // undo step).
    const markerIdsToDelete = getGroupMarkerIds();

    // Capture snapshot at request time — closure over CURRENT state. The
    // bulk-delete planner reads from snapshotObjects (NOT from a ref in
    // App.jsx) which dodges the stale-closure bug from prior revisions
    // (Plan 35-04 frontmatter checker I13).
    const snapshotObjects = indicesToDelete
      .map((idx) => {
        const obj = annotations?.objects?.[idx];
        return obj ? deepClone(obj) : null;
      })
      .filter(Boolean);

    // Build runDelete closure — this is the existing delete code path,
    // with three new saveContext fields so App.jsx's handleSaveAnnotations
    // can layer the single-delete toast (deletedCount===1) and the
    // bulk-delete onUndo restoration (deletedSnapshot + deletedPageNumber).
    const runDelete = () => {
      const updatedAnnotations = cloneAnnotations(annotations);
      for (const idx of indicesToDelete) {
        updatedAnnotations.objects.splice(idx, 1);
      }
      onSaveAnnotations(updatedAnnotations, {
        source: 'object:modified',
        action: 'delete',
        deletedCount: snapshotObjects.length,
        deletedSnapshot: snapshotObjects,
        deletedPageNumber: pageNumber,
        checkpointPolicy: 'normal',
        ...(markerIdsToDelete.length > 0
          ? { surveyMarkerFamily: { deletes: markerIdsToDelete } }
          : {}),
      });
      deselectAll();
      if (markerIdsToDelete.length > 0) clearSelectedMarkers();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('betasafe:clear-text-markup-selection'));
      }
    };

    // Phase 35 Plan 04: route through the parent's bulk-delete planner when
    // it provides one. When absent (legacy / boot / test harness), fall
    // through to runDelete unconditionally — preserves prior behavior.
    if (typeof onRequestBulkDelete !== 'function') {
      runDelete();
      return;
    }

    // Build candidate ids from the snapshot so the parent receives a
    // fully-resolved id list (consistent between what the modal shows and
    // what runDelete will actually remove). Parent owns viewerId +
    // documentOwnerId — it builds the BulkDeletePlan and decides modal vs
    // direct-fire.
    const candidateIds = snapshotObjects.map((o) => o?.id).filter(Boolean);
    // The bulk-delete planner is keyed by stable annotation id; legacy /
    // not-yet-synced marks may have none. When EVERY snapshot lacks an id the
    // delete fires directly (the lock filter above already ran).
    if (candidateIds.length === 0) {
      runDelete();
      return;
    }
    onRequestBulkDelete({
      candidateIds,
      snapshotObjects,
      pageNumber,
      runDelete,
    });
  }, [selectedIds, annotations, onSaveAnnotations, deselectAll, onRequestBulkDelete, pageNumber, viewerId, documentOwnerId, getGroupMarkerIds, clearSelectedMarkers]);

  // ---------------------------------------------------------------------------
  // EDIT-12 Gap 1 fix (Plan 12-03): optimistic rotation paint
  //
  // The RotationInputField commit path (typed value on Enter, ±1° Arrow nudge,
  // blur commit) calls onSaveAnnotations directly, which routes through
  // App.jsx:handleSaveAnnotations — a heavy pipeline (history fingerprinting,
  // deep compare, reducer, renumberCounters) that takes multiple frames
  // before React re-renders the shape at the new angle. During that window
  // the user sees the old angle and perceives a visible lag.
  //
  // Drag-rotate avoids this by painting the new angle via a cheap SVG
  // <g transform="rotate(delta, cx, cy)"> wrapper driven by visualTransform.rotate
  // (see handlePointerMove rotate branch at ~line 469) BEFORE onSaveAnnotations
  // fires on pointerup. By the time the heavy pipeline runs, the user has
  // already seen the final frame.
  //
  // This helper exposes the same optimistic-paint pattern to the typed-commit
  // path. SVGAnnotationLayer.handleRotationInputCommit calls this FIRST (cheap,
  // synchronous visualTransform set), then calls onSaveAnnotations (heavy,
  // runs on subsequent frames). Cleanup happens in the consumer via a
  // useEffect that clears visualTransform when the persisted annotation
  // angle catches up to the optimistic angle — same pattern as the drag-end
  // cleanup at line 654 (`setVisualTransform(null)`), just triggered by
  // prop change instead of pointerup.
  //
  // The helper does NOT set interactionState to 'rotating' — that's
  // reserved for active drag and would break cursor/grace-timer semantics
  // in the parent. Optimistic paint is a one-shot visual override, not a
  // drag session.
  //
  // SIDE EFFECT (drag-wins invariant — read before refactoring):
  // Setting visualTransform.rotate causes SVGAnnotationLayer.jsx:319's
  // derived `isRotating = !!(visualTransform?.rotate)` to become true, which
  // makes RotationInputField.jsx:312-320's drag-wins sync useEffect overwrite
  // `input.value = String(Math.round(angle))`. This is currently a no-op
  // because `liveRotationAngle` (SVGAnnotationLayer.jsx:330) reads from
  // `visualTransform.rotate.angle`, so the overwrite value equals the
  // committed value. Do NOT decouple `liveRotationAngle` from
  // `visualTransform.rotate` without revisiting RotationInputField's sync
  // useEffect at lines 312-320 — the no-op becomes a destructive overwrite
  // the moment those two values diverge.
  // ---------------------------------------------------------------------------
  const applyOptimisticRotation = useCallback((annotationIndex, newAngle) => {
    if (annotationIndex === null || annotationIndex === undefined) return;
    const obj = annotations?.objects?.[annotationIndex];
    if (!obj) return;
    const bbox = getAnnotationBBox(obj);
    const cx = bbox.left + bbox.width / 2;
    const cy = bbox.top + bbox.height / 2;
    const originalAngle = obj.angle || 0;
    const deltaAngle = newAngle - originalAngle;
    // UX: same payload shape as the drag-rotate path at handlePointerMove
    // line ~469. The renderer at SVGAnnotationLayer.jsx:755-760 reads
    // `rotate.deltaAngle` for the wrapper <g> and the selection overlay
    // at lines 1103-1105 reads `rotate.angle` for bbox.angle. Both must
    // be present or the paint is inconsistent.
    setVisualTransform({
      id: annotationIndex,
      dx: 0,
      dy: 0,
      rotate: { angle: newAngle, deltaAngle, cx, cy },
    });
  }, [annotations]);

  // Clear the optimistic visualTransform that `applyOptimisticRotation` set
  // (called by the consumer after the persisted annotation angle catches up
  // to the optimistic angle, or on cancel). Exported because React state
  // setters inside the hook are not otherwise reachable from the parent.
  const clearOptimisticRotation = useCallback(() => {
    setVisualTransform(null);
  }, []);

  // w53: a drag that starts ON a selected Survey Marker of a family selection
  // moves the whole selection — marks, callouts and markers — exactly like a
  // drag started on a selected mark (same originals, same commit, one step).
  // `only` ({ calloutIds, markerIds }) drags just those instead: a lone
  // callout or Survey Marker copy-dragged with Ctrl / Cmd rides this group
  // move, whose drop can copy (its own drag cannot).
  const startFamilyGroupMove = useCallback((e, only = null) => {
    const svgEl = svgRef.current;
    if (!svgEl) return false;
    const ctm = svgEl.getScreenCTM?.();
    const ctmInverse = ctm ? ctm.inverse() : null;
    const svgPoint = screenToSVG(svgEl, e.clientX, e.clientY);
    const originals = {};
    for (const selIdx of (only ? [] : selectedIds)) {
      const selObj = annotations?.objects?.[selIdx];
      if (!canMoveAnnotation(selObj)) continue;
      if (isImportedPath(selObj)) {
        const selBBox = getAnnotationBBox(selObj);
        originals[selIdx] = { left: selBBox.left, top: selBBox.top };
      } else {
        originals[selIdx] = { left: selObj.left ?? 0, top: selObj.top ?? 0 };
      }
    }
    const calloutOriginals = {};
    const calIds = only ? (only.calloutIds || []) : ((selectedCalloutIds instanceof Set)
      ? Array.from(selectedCalloutIds)
      : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []));
    for (const cid of calIds) {
      const c = (callouts || []).find((cc) => cc && cc.id === cid);
      if (!c || isUserLocked(c)) continue;
      if (typeof isCalloutSelectable === 'function' && !isCalloutSelectable(c.id)) continue;
      calloutOriginals[cid] = {
        arrowTip: { x: c.arrowTip?.x ?? 0, y: c.arrowTip?.y ?? 0 },
        knee: { x: c.knee?.x ?? 0, y: c.knee?.y ?? 0 },
        textBoxPosition: { x: c.textBoxPosition?.x ?? 0, y: c.textBoxPosition?.y ?? 0 },
      };
    }
    dragStateRef.current = {
      ...dragStateRef.current,
      active: true,
      mode: 'group-move',
      handleId: null,
      startSVGPoint: svgPoint,
      originalProps: null,
      annotationIndex: null,
      ctmInverse,
      anchorX: null, anchorY: null, centerX: null, centerY: null,
      currentResize: null, currentAngle: undefined,
      groupOriginals: originals,
      groupCalloutOriginals: calloutOriginals,
      groupMarkerIds: only ? (only.markerIds || []).map(String) : getGroupMarkerIds({ movableOnly: true }),
      // w59: never reuse a previous drag's facts (this start spreads the old state).
      groupIds: null,
      groupBoxes: null,
    };
    try { svgEl.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
    setInteractionState('dragging');
    return true;
  }, [annotations, callouts, getGroupMarkerIds, isCalloutSelectable, selectedCalloutIds, selectedIds, svgRef]);
  // The callout press handler is declared above this one.
  startFamilyGroupMoveRef.current = startFamilyGroupMove;

  // w58 (owner 2026-09-28): Cmd (Mac) / Ctrl (Windows) + press inside the
  // selection box moves the selection, wherever in the box the press lands —
  // see src/utils/moveModifier.js for the full rule. Each case arms the SAME
  // drag the plain body drag arms, so the move previews, clamps, syncs and
  // undoes exactly like one:
  //   - several members          -> the group move (locked members stay put)
  //   - one mark                 -> the single-mark 'move'
  //   - one callout              -> the whole-callout move
  //   - one Survey Marker        -> not handled here; the layer runs its own
  //                                 marker drag (returns 'survey-marker').
  // Pointer capture goes on the page <svg> itself, so the drag survives the
  // move zone unmounting when the key is let go mid-drag.
  // Returns true when a move was armed, 'survey-marker' for the layer's case,
  // false when nothing may move.
  const startModifierMove = useCallback((e) => {
    const svgEl = svgRef.current;
    if (!svgEl) return false;
    const calIds = (selectedCalloutIds instanceof Set)
      ? Array.from(selectedCalloutIds)
      : (Array.isArray(selectedCalloutIds) ? selectedCalloutIds : []);
    const total = selectedIds.size + calIds.length + selectedMarkerCount;
    if (total === 0) return false;
    if (total > 1) return startFamilyGroupMove(e);
    // Copy-drag: a lone callout or Survey Marker rides the group move, whose
    // drop copies while the key is still down (let go first and it moves).
    if (selectedIds.size === 0 && typeof onCopyDragDropRef.current === 'function' && isCopyDragEvent(e)) {
      if (selectedMarkerCount === 1) {
        const markerIds = getGroupMarkerIds({ movableOnly: true });
        return markerIds.length === 1 ? startFamilyGroupMove(e, { markerIds }) : false;
      }
      const callout = (callouts || []).find((c) => c && c.id === calIds[0]);
      if (!callout || isUserLocked(callout)) return false;
      if (typeof isCalloutSelectable === 'function' && !isCalloutSelectable(callout.id)) return false;
      return startFamilyGroupMove(e, { calloutIds: [callout.id] });
    }
    if (selectedMarkerCount === 1) return 'survey-marker';

    const ctm = svgEl.getScreenCTM?.();
    const ctmInverse = ctm ? ctm.inverse() : null;
    const svgPoint = screenToSVG(svgEl, e.clientX, e.clientY);

    if (selectedIds.size === 1) {
      const index = selectedIds.values().next().value;
      const obj = annotations?.objects?.[index];
      // Same stop as the body drag: text markup, movement-locked imports and
      // user-locked marks never move.
      if (!canMoveAnnotation(obj)) return false;
      const imported = isImportedPath(obj);
      const bbox = imported ? getAnnotationBBox(obj) : null;
      dragStateRef.current = {
        active: true,
        mode: 'move',
        handleId: null,
        startSVGPoint: svgPoint,
        originalProps: {
          left: imported ? bbox.left : (obj.left ?? 0),
          top: imported ? bbox.top : (obj.top ?? 0),
          scaleX: imported ? 1 : (obj.scaleX ?? 1),
          scaleY: imported ? 1 : (obj.scaleY ?? 1),
          angle: obj.angle ?? 0,
          width: imported ? bbox.width : (obj.width ?? 0),
          height: imported ? bbox.height : (obj.height ?? 0),
        },
        annotationIndex: index,
        ctmInverse,
        anchorX: null,
        anchorY: null,
        centerX: null,
        centerY: null,
        currentResize: null,
        currentAngle: undefined,
        groupOriginals: null,
      };
      // w59: the mark's id and box as of the press (preview === save).
      ensureMoveStart(dragStateRef.current, annotations?.objects);
      try { svgEl.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      return true;
    }

    if (calIds.length === 1) {
      const calloutId = calIds[0];
      const callout = (callouts || []).find((c) => c && c.id === calloutId);
      if (!callout || isUserLocked(callout)) return false;
      if (typeof isCalloutSelectable === 'function' && !isCalloutSelectable(calloutId)) return false;
      dragStateRef.current = {
        ...dragStateRef.current,
        active: true,
        mode: 'callout-part',
        partType: 'whole',
        textBoxCorner: null,
        calloutId,
        currentCalloutPatch: null,
        startSVGPoint: svgPoint,
        ctmInverse,
        originalCalloutPositions: {
          arrowTip: { ...callout.arrowTip },
          knee: { ...callout.knee },
          textBoxPosition: { ...callout.textBoxPosition },
          textBoxWidth: callout.textBoxWidth,
          textBoxHeight: callout.textBoxHeight,
          fontSize: callout.style?.fontSize,
        },
        lastSafeCalloutPositions: {
          arrowTip: { ...callout.arrowTip },
          knee: { ...callout.knee },
          textBoxPosition: { ...callout.textBoxPosition },
        },
      };
      try { svgEl.setPointerCapture?.(e.pointerId); } catch (_) { /* optional */ }
      setInteractionState('dragging');
      setActiveCalloutDrag({ id: calloutId, partType: 'whole' });
      return true;
    }
    return false;
  }, [annotations, callouts, getGroupMarkerIds, isCalloutSelectable, selectedCalloutIds, selectedIds, selectedMarkerCount, startFamilyGroupMove, svgRef]);

  // ---------------------------------------------------------------------------
  // Return API
  // ---------------------------------------------------------------------------
  return {
    startFamilyGroupMove,
    startModifierMove,
    // Selection state
    selectedIds,
    hoveredId,
    // UX: exposed so App.jsx can drive pan-mode hover glow via pendingHover
    // prop. Mirrors the selectAnnotation/pendingSelection pattern — App.jsx
    // owns the document-level mousemove + resolveAnnotationAt hit-test, this
    // layer just renders the glow when told. Select-mode hover still uses
    // the internal onPointerEnter/Leave path.
    setHoveredId,
    inverseScale,
    interactionState,
    activeCalloutDrag,
    visualTransform,
    dragState: dragStateRef,
    // Canvas audit chunk 2: alignment guides for the drag in progress
    // ({ lines, points } in page units, or null), and the helpers the layer
    // uses to snap a single Survey Marker drag the same way.
    snapGuides,
    setSnapGuides: applySnapGuides,
    collectSnapTargets,

    // Event handlers
    handleAnnotationPointerDown,
    handleAnnotationPointerEnter,
    handleAnnotationPointerLeave,
    handleCalloutPointerEnter,
    handleCalloutPointerLeave,
    hoveredCalloutId,
    handleAnnotationDoubleClick,
    handleSvgPointerDown,
    handleHandlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    // EDIT-12 Gap 1 fix (Plan 12-03): optimistic rotation paint for typed commits
    applyOptimisticRotation,
    clearOptimisticRotation,

    // Selection manipulation
    selectAnnotation,
    selectAnnotations,
    deselectAll,
    isSelected,

    // Group operations (Plan 03)
    deleteSelected,
    // UX: 2026-04-21 — persisted group rotation. Renderer reads this to
    // keep the multi-select bbox tilted after a group-rotate commit.
    persistedGroupTransform,

    // UX: Phase 19 — AutoCAD marquee render state consumed by
    // SVGAnnotationLayer. Both are null when no marquee is active or
    // while the drag is still under the 5 px threshold.
    marqueeRect: marqueeState && marqueeState.active ? getMarqueeRect(marqueeState) : null,
    marqueeDirection: marqueeState && marqueeState.active ? getMarqueeDirection(marqueeState) : null,
    lassoPoints: lassoState?.points || null,
    lassoMode: lassoState?.points?.length
      ? (lassoState.modeOverride || lassoState.mode || getLassoModeFromTrail(lassoState.points) || 'window')
      : null,
    lassoPointerType: lassoState?.pointerType || null,
    lassoOperation: lassoState?.altHeld ? 'subtract' : lassoState?.shiftHeld ? 'add' : 'replace',
    cancelLasso,
    shouldHandoffLassoPointer,
    shouldIgnoreLassoPointer,
  };
}
