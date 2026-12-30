/**
 * squareSnap.js: a rectangle or ellipse whose sides come close to equal,
 * while it is drawn or resized, settles on a perfect square or circle.
 *
 * Owner 2026-12-30 (KAL-1061), over a recording of Drawboard PDF: "should help
 * snap into perfect circle or square when the user is resizing in the general
 * area but not force it".
 *
 * Measured in that recording: Drawboard holds the shape square while its sides
 * differ by less than about 50 points on the screen, at every size, and draws
 * a thin blue line from corner to corner. The longer side wins. So there a
 * shape under 50 points can only be a circle, and no oval can be nearly round.
 * This keeps the look and the longer side, but lets go sooner:
 *   - the reach is 10 screen px with a mouse, 16 with a finger or a pen, so it
 *     feels the same at every zoom, and zooming in gives finer control;
 *   - it is never more than a tenth of the longer side, so a small shape is
 *     not held;
 *   - a shape the user left a little off square stays that way, and a side
 *     grabber on a square pulls free at once: the snap waits until the shape
 *     has been clear of square once in this drag (`createSquareSnapGate`);
 *   - Alt draws freely, and the snapping switch (Shift+S) turns it off, as
 *     for every other snap. Shift still holds a hard square.
 *
 * All sizes are in the caller's own units; `unitsPerPx` turns screen px into
 * them. Survey is the source; Walkthru and Plot carry this file byte for byte.
 * Pure JS, no imports.
 */

/** How far apart the two sides may be, in screen px, and still settle square. */
export const SQUARE_SNAP_PX = 10;
/** The same for a finger or a pen on glass. */
export const SQUARE_SNAP_COARSE_PX = 16;
/** The reach is never more than this share of the longer side. */
export const SQUARE_SNAP_MAX_SHARE = 0.1;
/** The corner-to-corner line that shows while a shape is held square. */
export const SQUARE_GUIDE_STROKE_PX = 1.5;

const EPS = 1e-6;

/** The reach for a shape this big, in the caller's units. */
export function squareSnapReach(width, height, { unitsPerPx = 1, coarse = false } = {}) {
  const units = Number(unitsPerPx);
  const px = coarse ? SQUARE_SNAP_COARSE_PX : SQUARE_SNAP_PX;
  const longer = Math.max(Math.abs(width) || 0, Math.abs(height) || 0);
  return Math.min(px * (Number.isFinite(units) && units > 0 ? units : 1), longer * SQUARE_SNAP_MAX_SHARE);
}

/** Close enough to settle square. */
export function isNearSquare(width, height, opts) {
  const w = Math.abs(width);
  const h = Math.abs(height);
  if (!(w > 0) || !(h > 0)) return false;
  return Math.abs(w - h) <= squareSnapReach(w, h, opts) + EPS;
}

/**
 * One per resize drag, made from the shape's size as the drag starts. Closed
 * while the snap must wait: the shape starts a little off square, or it starts
 * square and a side grabber is about to stretch it.
 */
export function createSquareSnapGate({ width, height, corner = true, unitsPerPx = 1, coarse = false }) {
  const w = Math.abs(width);
  const h = Math.abs(height);
  const square = Math.abs(w - h) <= Math.max(EPS, Math.max(w, h) * 1e-4);
  return { open: square ? corner : !isNearSquare(w, h, { unitsPerPx, coarse }) };
}

/**
 * The size a resize settles on.
 *
 * @param {object} o
 * @param {number} o.width            the size the pointer asks for
 * @param {number} o.height
 * @param {boolean} [o.affectsX]      this grabber sets the width
 * @param {boolean} [o.affectsY]      this grabber sets the height
 * @param {boolean} [o.heldX]         the width already lines up with another mark
 * @param {boolean} [o.heldY]         the height already lines up with another mark
 * @param {number} [o.maxWidth]       room left on the page
 * @param {number} [o.maxHeight]
 * @param {number} [o.unitsPerPx]     the caller's units in one screen px
 * @param {boolean} [o.coarse]        a finger or a pen
 * @param {{open: boolean}} [o.gate]  from createSquareSnapGate; opened here
 * @returns {{ width: number, height: number, square: boolean }}
 */
export function snapToSquare({
  width,
  height,
  affectsX = true,
  affectsY = true,
  heldX = false,
  heldY = false,
  maxWidth = Infinity,
  maxHeight = Infinity,
  unitsPerPx = 1,
  coarse = false,
  gate = null,
}) {
  const free = { width, height, square: false };
  const opts = { unitsPerPx, coarse };
  if (!isNearSquare(width, height, opts)) {
    if (gate) gate.open = true;
    return free;
  }
  if (gate && !gate.open) return free;
  if (Math.abs(width - height) <= EPS) return { width, height, square: true };
  const canX = affectsX && !heldX;
  const canY = affectsY && !heldY;
  if (!canX && !canY) return free;
  let side = Math.max(width, height);
  if (!canX) side = width;
  else if (!canY) side = height;
  else side = Math.min(side, maxWidth, maxHeight);
  // No room for the square on the page: leave the shape as it is.
  if (side < Math.min(width, height) - EPS) return free;
  if ((canX && side > maxWidth + EPS) || (canY && side > maxHeight + EPS) || !(side > 0)) return free;
  return { width: side, height: side, square: true };
}

/**
 * The far corner of a box being drawn from `start`, settled on a square when
 * its sides come close. The square stays inside the page, when one is given.
 *
 * @returns {{ point: object, square: boolean }}
 */
export function snapDrawToSquare(start, point, {
  pageWidth = Infinity, pageHeight = Infinity, unitsPerPx = 1, coarse = false,
} = {}) {
  if (!start || !point) return { point, square: false };
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  // With no page (Plot's endless Viewport) there is room on every side.
  const room = (from, travel, page) => (page === Infinity ? Infinity : travel < 0 ? from : page - from);
  const r = snapToSquare({
    width: Math.abs(dx),
    height: Math.abs(dy),
    maxWidth: room(start.x, dx, pageWidth),
    maxHeight: room(start.y, dy, pageHeight),
    unitsPerPx,
    coarse,
  });
  if (!r.square) return { point, square: false };
  return {
    point: { ...point, x: start.x + (dx < 0 ? -r.width : r.width), y: start.y + (dy < 0 ? -r.height : r.height) },
    square: true,
  };
}

/**
 * The line shown while a shape is held square: corner to corner, through the
 * corner under the pointer. A side grabber shows the falling diagonal.
 *
 * @param {{ left: number, top: number, width: number, height: number, angle?: number }} box
 *        `angle` in degrees, about the box's middle
 * @param {string} [corner] tl, tr, bl or br
 * @param {boolean} [mirrored] pulled through its anchor on one axis only
 * @returns {{ x1: number, y1: number, x2: number, y2: number }}
 */
export function squareGuide({ left, top, width, height, angle = 0 }, corner = 'br', mirrored = false) {
  const cx = left + width / 2;
  const cy = top + height / 2;
  const rad = ((Number(angle) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rising = (corner === 'tr' || corner === 'bl') !== mirrored;
  const ax = -width / 2;
  const ay = rising ? height / 2 : -height / 2;
  return {
    x1: cx + ax * cos - ay * sin,
    y1: cy + ax * sin + ay * cos,
    x2: cx - ax * cos + ay * sin,
    y2: cy - ax * sin - ay * cos,
  };
}
