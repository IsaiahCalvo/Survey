/**
 * selectionHandleVisibility.js — computes which selection handles to show and at what
 * size based on a selected object's screen-space bounding box.
 *
 * Exports the handle-name constants (CORNER/SIDE/ALL_RESIZE_HANDLES),
 * getHandleZoomScale (page units per screen px for any handle),
 * getSelectionHandleVisualMetrics (sizes multiplied by that scale so handles stay
 * the same size on screen at every zoom), and getAdaptiveSelectionHandleSpec, which
 * picks the 'all' / 'corners' / 'single' tier and rotation offset that fit the box.
 * Used by the SVG/Fabric selection overlays.
 *
 * Drawboard canvas audit 2026-10-13 (chunk 5): handles keep ONE on-screen size
 * at every zoom — an 11 px corner dot, 28 x 8 edge pills, a 20 px rotate dot
 * 36 px above the frame, at 50 %, 100 % and 400 % alike (Drawboard measured 10 px
 * at 99 % and at 319 %). Before, sizes followed sqrt(inverseScale), so the dots
 * grew ~1.4x per zoom doubling (15.6 px at 200 %) and shrank when zoomed out.
 * Only the extreme zoom-out cap (clampInverseScale) remains.
 *
 * UX 2026-09-10 (round 4, defect 2 — "tiny polyline grabbers"). The adaptive
 * tier CULLS handles that do not fit, which is right for an ordinary mark but
 * wrong for a revision cloud in bbox mode: a 2-point polyline cloud's frame is
 * 157 x 20 page units, the edge PILLS need cornerR*2 + pillH + two gaps = 47
 * units on the short axis, so the four edge grabbers vanished and the vertical
 * axis could not be resized at all. Contract: a cloud in bbox mode ALWAYS
 * exposes all eight grabbers. Callers that need that pass `alwaysAllHandles`,
 * and when the pills do not fit the spec reports `edgeHandleShape: 'dot'` —
 * the four edge grabbers render as small dots the size of the corner dots, on
 * the frame's edge midpoints, driving exactly the same resize math. On a frame
 * too thin to hold a dot between its two corner dots, `edgeDotOutset` pushes
 * that dot straight OUT along the frame normal until every pair of grabbers is
 * at least one dot-diameter-plus-gap apart, so they can never overlap.
 */
import { HANDLE_RADIUS } from './handleStyle.js';
import { clampInverseScale } from './svgTransformMath.js';

export const CORNER_RESIZE_HANDLES = ['tl', 'tr', 'bl', 'br'];
export const SIDE_RESIZE_HANDLES = ['mt', 'mb', 'ml', 'mr'];
export const ALL_RESIZE_HANDLES = [...CORNER_RESIZE_HANDLES, ...SIDE_RESIZE_HANDLES];

const BOTTOM_RIGHT_ONLY = ['br'];

function safePositiveNumber(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

// Screen px of clearance between the frame's top edge and the rotate dot's
// centre (before any extra room the top grabber needs).
const ROTATION_OFFSET_PX = 36;

/**
 * Page units per screen px for sizing ANY handle (selection grabbers, line
 * ends, callout and vertex dots): a handle `n` px wide on screen is
 * `n * getHandleZoomScale(inverseScale)` page units, at every zoom. Capped on
 * extreme zoom-out (svgTransformMath.clampInverseScale) so a dot on a tiny
 * page view never balloons over the mark.
 */
export function getHandleZoomScale(inverseScale) {
  return clampInverseScale(inverseScale);
}

// Phone sizes, from Drawboard's phone (stills, 2026-12-21): a 16 px corner
// dot, 28 x 10 edge pills and a 24 px rotate dot.
const PHONE_CORNER_R_PX = 8;

export function getSelectionHandleVisualMetrics(inverseScale, { phone = false } = {}) {
  const inv = safePositiveNumber(inverseScale, 1);
  const is = inv;
  if (phone) {
    return {
      scale: is,
      cornerR: PHONE_CORNER_R_PX * is,
      cornerStrokeWidth: 1 * is,
      hPillW: 28 * is,
      hPillH: 10 * is,
      vPillW: 10 * is,
      vPillH: 28 * is,
      pillRx: 5 * is,
      rotationR: 12 * is,
      rotationIconSize: 15 * is,
      minGap: 4 * is,
    };
  }
  return {
    scale: is,
    cornerR: HANDLE_RADIUS * is,
    cornerStrokeWidth: 1 * is,
    hPillW: 28 * is,
    hPillH: 8 * is,
    vPillW: 8 * is,
    vPillH: 28 * is,
    pillRx: 4 * is,
    rotationR: 10 * is,
    rotationIconSize: 14 * is,
    minGap: 4 * is,
  };
}

/**
 * How far an edge dot has to move OUT along its own normal so it clears both
 * neighbours by `need` (centre-to-centre). `spanToNeighbour` is the in-frame
 * distance from the edge midpoint to each adjacent corner; `spanAcross` is the
 * distance to the dot on the opposite edge, which must clear too.
 */
const edgeDotOutset = (spanToNeighbour, spanAcross, need) => {
  const clearNeighbours = spanToNeighbour >= need
    ? 0
    : Math.sqrt(Math.max(0, need * need - spanToNeighbour * spanToNeighbour));
  const clearOpposite = Math.max(0, (need - spanAcross) / 2);
  return Math.max(clearNeighbours, clearOpposite);
};

/**
 * How far the lone grabber of a small mark stands off its corner, on each
 * axis. On the corner itself a finger's dot hid the whole mark (KAL-1076: an
 * audio note on a phone). It grows from 0 as the mark gets too small for four
 * grabbers, so the dot never jumps while the mark is being resized.
 */
export function loneGrabberOutset({ boxWidth, boxHeight, cornerR, minGap = 0 }) {
  const short = Math.min(boxWidth, boxHeight);
  if (!Number.isFinite(short) || !(cornerR > 0)) return 0;
  return Math.max(0, Math.min(cornerR * Math.SQRT1_2, cornerR * 2 + minGap - short));
}

export function getAdaptiveSelectionHandleSpec({
  bboxWidth,
  bboxHeight,
  inverseScale,
  padding = 2,
  // Revision clouds in bbox mode: never cull a grabber, fall back to dots.
  alwaysAllHandles = false,
  // The phone's larger grabbers (getSelectionHandleVisualMetrics).
  phone = false,
}) {
  const width = Math.max(0, Number(bboxWidth) || 0);
  const height = Math.max(0, Number(bboxHeight) || 0);
  const pad = Math.max(0, Number(padding) || 0);
  const metrics = getSelectionHandleVisualMetrics(inverseScale, { phone });

  const boxW = width + pad * 2;
  const boxH = height + pad * 2;

  const cornersFit =
    boxW >= (metrics.cornerR * 2 + metrics.minGap) &&
    boxH >= (metrics.cornerR * 2 + metrics.minGap);

  const allFit =
    cornersFit &&
    boxW >= (metrics.cornerR * 2 + metrics.hPillW + metrics.minGap * 2) &&
    boxH >= (metrics.cornerR * 2 + metrics.vPillH + metrics.minGap * 2);

  const resizeHandles = (allFit || alwaysAllHandles)
    ? ALL_RESIZE_HANDLES
    : (cornersFit ? CORNER_RESIZE_HANDLES : BOTTOM_RIGHT_ONLY);

  // Edge grabbers fall back to corner-sized dots rather than disappearing.
  const edgeHandleShape = (allFit || !alwaysAllHandles) ? 'pill' : 'dot';
  // Centre-to-centre clearance two dots need: both radii plus the same gap the
  // fit test uses everywhere else.
  const dotNeed = metrics.cornerR * 2 + metrics.minGap;
  const outset = edgeHandleShape === 'dot'
    ? {
      // ml / mr push sideways; their neighbours are the corners half a frame
      // HEIGHT away, and the opposite dot is a frame WIDTH across.
      x: edgeDotOutset(boxH / 2, boxW, dotNeed),
      // mt / mb push up / down.
      y: edgeDotOutset(boxW / 2, boxH, dotNeed),
    }
    : { x: 0, y: 0 };

  // The rotation arm has to clear whatever the top-centre grabber actually is:
  // a pill's half-height, a bare corner dot, or a dot pushed out by `outset.y`.
  const topHandleHalfHeight = edgeHandleShape === 'dot'
    ? metrics.cornerR + outset.y
    : (allFit ? metrics.hPillH / 2 : metrics.cornerR);
  const rotationOffset = Math.max(ROTATION_OFFSET_PX * metrics.scale, metrics.rotationR + topHandleHalfHeight + metrics.minGap);

  return {
    resizeHandles,
    // The tier still answers "what FITS" — `edgeHandleShape` answers "what is
    // drawn". A cloud can be tier 'corners' and still show eight grabbers.
    tier: allFit ? 'all' : (cornersFit ? 'corners' : 'single'),
    rotationOffset,
    edgeHandleShape,
    edgeDotOutset: outset,
  };
}
