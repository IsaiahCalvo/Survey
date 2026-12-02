/**
 * handleHitPad.js — one rule for how big a selection grabber's INVISIBLE
 * catch area is, everywhere in the app.
 *
 * Intended UX (2026-09-16): a selection handle should be easy to grab without
 * being big enough to cover the mark. Drawboard PDF is the reference — measured
 * 2026-09-16, every one of its eight handles carries a 34 x 34 CSS-px invisible
 * hit rect while the dot you can see is only 11 x 11. Survey's handles used to
 * BE their hit area: the corner dot was grabbable to +-5.5 px and the edge pill
 * was 8 px thick, so a mouse that missed by 6 px hit the page instead and
 * started a new mark.
 *
 * So: the drawn dot keeps exactly the size it has today, and a transparent pad
 * sits behind it.
 *   - fine pointer (mouse / trackpad): the grabber you can see plus 4 CSS px
 *     all round, and never less than 20 x 20 (w63, 2026-09-28). The first cut
 *     was Drawboard's 34 (we shipped 32): it reached 16 px out from a corner,
 *     so a box-select started just outside a selected mark grabbed a corner
 *     and RESIZED the mark instead. Figma and Acrobat keep the mouse grab area
 *     a few px round the handle; pressing on the page beyond that starts a
 *     box-select.
 *   - coarse pointer (finger / stylus): 44 x 44 CSS px — Apple's minimum touch
 *     target, and the size the polygon vertex grabbers already used. A finger
 *     has no hover and hides what it touches, so it keeps the big pad.
 *   - pen (2026-10-13, touch audit T3): 32 x 32 CSS px. A pen tip is as exact
 *     as a mouse but usually has no cursor to aim with and a little parallax,
 *     so it gets the pad Survey first shipped for every pointer (Drawboard's
 *     34 rounded to our 4 px grid) — not a finger's 44, which would grab a
 *     corner from a box-select started next to a small mark.
 *
 * WHICH pointer: callers pass the input the user is USING (`inputKind`,
 * 'mouse' | 'pen' | 'touch', from hooks/useInputModality.js — the last press
 * or hover), not the device's primary pointer: a touch laptop says "fine" but
 * its finger still needs 44, an iPad says "coarse" but its mouse wants 20.
 * The older `isCoarsePointer` boolean still works (true = touch).
 *
 * The pad is SCREEN-CONSTANT: it is expressed in CSS px and converted to page
 * units at the call site by multiplying by the (clamped) inverse scale, so it
 * is the same size on screen at 50 % zoom and at 400 %. It never scales with
 * the page — only the mark does (project zoom-scaling convention: handles and
 * hit targets stay screen-constant, annotation visuals scale in page units).
 *
 * Crowding: two pads that overlap would let the wrong handle win wherever they
 * cross. `resolveHandleHitPadSize` shrinks the pad to the spacing between
 * neighbouring handles so the pads tile edge-to-edge instead of stacking, and
 * never shrinks it below the grabber you can actually see.
 */

// Invisible catch area for one handle, CSS px, mouse / trackpad: the smallest
// pad a mouse gets. w63: 20 = the 11 px corner dot plus ~4.5 px each side.
export const HANDLE_HIT_PAD_FINE_PX = 20;

// Mouse pads also reach this far past the edge of the grabber you can see, so
// a bigger grabber (the 20 px rotate dot) still gets a few px of slack.
export const HANDLE_HIT_PAD_FINE_MARGIN_PX = 4;

// Invisible catch area for one handle, CSS px, finger / stylus.
// Apple HIG minimum (44 pt) — also what the polygon vertex grabbers already used.
export const HANDLE_HIT_PAD_COARSE_PX = 44;

// Invisible catch area for one handle, CSS px, pen / stylus press (see above).
export const HANDLE_HIT_PAD_PEN_PX = 32;

// How far past a mark's real ink a pointer still counts as "on" it, in CSS px
// each side, whatever the zoom and however much the mark was enlarged.
// Owner 2026-10-04 ("I get the blue ring way earlier than when my cursor
// touches it"): the old band was a 12-unit stroke in the MARK's own units, so
// zoom and an enlarged mark's scale both widened it (a pen stroke scaled 4x
// caught the pointer ~24 page units off its ink). A finger keeps a wider band
// (it cannot hover, and it is not a fine pointer).
export const MARK_HIT_TOLERANCE_FINE_PX = 4;
export const MARK_HIT_TOLERANCE_COARSE_PX = 12;
// A pen sits between: exact tip, but no hover ring to aim with on most tablets.
export const MARK_HIT_TOLERANCE_PEN_PX = 8;

/**
 * The pointer kind a caller means: 'mouse' | 'pen' | 'touch'. Accepts the
 * input kind string, or the legacy boolean (true = touch, false = mouse).
 * An explicit `inputKind` wins over `isCoarsePointer`.
 */
export function resolveHitPointerKind(kindOrCoarse, inputKind) {
  const pick = (value) => {
    if (value === 'mouse' || value === 'pen' || value === 'touch') return value;
    return null;
  };
  return pick(inputKind) || pick(kindOrCoarse) || (kindOrCoarse === true ? 'touch' : 'mouse');
}

/**
 * Base pad for the pointer kind, in CSS px.
 * @param {boolean|'mouse'|'pen'|'touch'} kindOrCoarse the input in use (or
 *   the legacy "is it a finger" boolean).
 */
export function getHandleHitPadPx(kindOrCoarse) {
  const kind = resolveHitPointerKind(kindOrCoarse);
  if (kind === 'touch') return HANDLE_HIT_PAD_COARSE_PX;
  if (kind === 'pen') return HANDLE_HIT_PAD_PEN_PX;
  return HANDLE_HIT_PAD_FINE_PX;
}

/**
 * Hit tolerance past the ink, in CSS px, for the pointer kind.
 * @param {boolean|'mouse'|'pen'|'touch'} kindOrCoarse
 */
export function getMarkHitTolerancePx(kindOrCoarse) {
  const kind = resolveHitPointerKind(kindOrCoarse);
  if (kind === 'touch') return MARK_HIT_TOLERANCE_COARSE_PX;
  if (kind === 'pen') return MARK_HIT_TOLERANCE_PEN_PX;
  return MARK_HIT_TOLERANCE_FINE_PX;
}

/**
 * Width of a mark's invisible hit stroke, in the units that stroke is drawn
 * in: the ink's own drawn width plus a fixed screen tolerance each side.
 * Hover (halo), click-select and the Pan / tool hit test all read this one
 * band, so they always agree.
 *
 * @param {object} opts
 * @param {number} opts.inkWidth    the visible stroke width, same units
 * @param {number} opts.unitsPerPx  the stroke's units per CSS px: the layer's
 *   inverseScale for page units, inverseScale / scale under a scaling
 *   transform, 1 for a non-scaling-stroke
 * @param {boolean} [opts.isCoarsePointer]
 * @param {'mouse'|'pen'|'touch'} [opts.inputKind] the input in use (wins)
 */
export function getMarkHitBandWidth({ inkWidth = 0, unitsPerPx = 1, isCoarsePointer = false, inputKind } = {}) {
  const ink = Math.max(0, Number(inkWidth) || 0);
  const perPx = Number(unitsPerPx);
  const safePerPx = Number.isFinite(perPx) && perPx > 0 ? perPx : 1;
  return ink + 2 * getMarkHitTolerancePx(resolveHitPointerKind(isCoarsePointer, inputKind)) * safePerPx;
}

/**
 * The largest axis scale of an SVG `matrix(a b c d e f)` transform — how much
 * one unit inside it grows on the page along its most-stretched axis (an
 * enlarged mark is often stretched more one way than the other). Dividing the
 * screen tolerance by this keeps the band within the tolerance in every
 * direction. 1 for anything that is not a matrix.
 */
export function getSvgMatrixMaxScale(transform) {
  const match = /matrix\(\s*([^)]*)\)/.exec(String(transform || ''));
  if (!match) return 1;
  const [a, b, c, d] = match[1].split(/[\s,]+/).map(Number);
  const scale = Math.max(Math.hypot(a, b), Math.hypot(c, d));
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Shrink a pad so neighbouring pads tile instead of overlapping.
 *
 * `neighbourSpacingPx` is the centre-to-centre distance (screen px) from this
 * handle to the nearest OTHER handle. A pad of exactly that size reaches half
 * the distance to its neighbour on each side, so the two pads meet and never
 * cross — a click always resolves to the closer handle. A pad is never taken
 * below `minPadPx`, which callers set to the visible grabber's own size so the
 * dot you can see is always clickable.
 *
 * @param {object} opts
 * @param {number} opts.basePadPx        pad we would like (mouse: grabber + 8, min 20; finger: 44)
 * @param {number} [opts.neighbourSpacingPx] distance to the closest other handle
 * @param {number} [opts.minPadPx]       never go below this (visible grabber size)
 * @returns {number} pad side length in CSS px
 */
export function resolveHandleHitPadSize({
  basePadPx,
  neighbourSpacingPx,
  minPadPx = 0,
}) {
  const base = Number(basePadPx);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const floor = Number.isFinite(Number(minPadPx)) ? Math.max(0, Number(minPadPx)) : 0;
  const spacing = Number(neighbourSpacingPx);
  if (!Number.isFinite(spacing) || spacing <= 0) return Math.max(base, floor);
  return Math.max(floor, Math.min(base, spacing));
}

/**
 * The same pad, already converted to PAGE units so an SVG element drawn in the
 * page coordinate system covers the requested number of screen pixels.
 *
 * `inverseScale` is the layer's page-units-per-screen-px factor (callers pass
 * the clamped value so the pad stops growing on extreme zoom-out, exactly like
 * the visible handles). Spacing and floor are given in page units too, so the
 * crowding rule is asked in screen px and answered in page units.
 *
 * @param {object} opts
 * @param {boolean} [opts.isCoarsePointer]     legacy: true = finger
 * @param {'mouse'|'pen'|'touch'} [opts.inputKind] the input in use (wins)
 * @param {number} opts.inverseScale             clamped inverse scale
 * @param {number} [opts.neighbourSpacingPageUnits] spacing in PAGE units
 * @param {number} [opts.minPadPageUnits]        floor in PAGE units
 * @returns {number} pad side length in page units
 */
export function resolveHandleHitPadPageSize({
  isCoarsePointer,
  inputKind,
  inverseScale,
  neighbourSpacingPageUnits,
  minPadPageUnits = 0,
}) {
  const inv = Number(inverseScale);
  const safeInv = Number.isFinite(inv) && inv > 0 ? inv : 1;
  const spacing = Number(neighbourSpacingPageUnits);
  const floor = Number(minPadPageUnits);
  const floorPx = Number.isFinite(floor) ? floor / safeInv : 0;
  // A mouse pad is the visible grabber plus a small margin, never below the
  // fine base; a finger always gets its full 44, a pen its 32 (or the grabber
  // plus the margin, if a grabber were ever drawn bigger than that).
  const kind = resolveHitPointerKind(isCoarsePointer, inputKind);
  const basePadPx = kind === 'touch'
    ? getHandleHitPadPx('touch')
    : Math.max(getHandleHitPadPx(kind), floorPx + HANDLE_HIT_PAD_FINE_MARGIN_PX * 2);
  const padPx = resolveHandleHitPadSize({
    basePadPx,
    neighbourSpacingPx: Number.isFinite(spacing) ? spacing / safeInv : undefined,
    minPadPx: floorPx,
  });
  return padPx * safeInv;
}

/**
 * #1948: where the pad of a LONE corner grabber sits (a small mark shows only
 * its 'br' grabber, so nothing crowds the pad down). Centred on the corner, a
 * finger's 44 px pad reached past the middle of a small mark, so pressing the
 * middle to MOVE it grabbed the corner and resized it instead. The pad keeps
 * its full size (an easy target) but slides outward, away from the mark, until
 * it reaches at most a quarter of the frame in from the corner (and never less
 * than the visible dot's radius, so the dot itself is always covered). The
 * middle of the mark is left to the mark, which moves it.
 *
 * All values are in the overlay's own unturned frame (page units).
 * @param {object} opts
 * @param {string} opts.id          'tl' | 'tr' | 'bl' | 'br'
 * @param {{x:number,y:number}} opts.pos the grabber's centre
 * @param {number} opts.size        pad side length
 * @param {number} opts.boxWidth    selection frame width
 * @param {number} opts.boxHeight   selection frame height
 * @param {number} [opts.minReach]  least reach in from the corner (the dot's radius)
 * @returns {{x:number,y:number,width:number,height:number}}
 */
export function loneCornerHitPadRect({ id, pos, size, boxWidth, boxHeight, minReach = 0 }) {
  const half = size / 2;
  const reach = (side) => {
    const quarter = Number.isFinite(side) && side > 0 ? side / 4 : half;
    return Math.min(half, Math.max(minReach, quarter));
  };
  const inX = reach(boxWidth);
  const inY = reach(boxHeight);
  // The mark lies left of a right corner and above a bottom corner.
  const x = String(id).includes('r') ? pos.x - inX : pos.x + inX - size;
  const y = String(id).includes('b') ? pos.y - inY : pos.y + inY - size;
  return { x, y, width: size, height: size };
}

/**
 * #1948, decided where the press lands: on a mark small enough to show only a
 * lone corner grabber, the grabber's dot and pad can still cover the mark's
 * middle (zoomed out, the dot alone is about as big as the mark). Whatever
 * element caught the press, a press INSIDE the mark that is nearer its middle
 * than the corner, or farther from the corner than the pad reaches, moves the
 * mark. Only a press on the corner side within reach resizes it.
 *
 * All values are in the overlay's own unturned frame (page units).
 * @param {object} opts
 * @param {{x:number,y:number}} opts.point  where the press landed
 * @param {{x:number,y:number}} opts.corner the grabber's centre
 * @param {{x:number,y:number,width:number,height:number}} opts.box the frame
 * @param {number} opts.reach  how far from the corner a press still resizes
 * @returns {boolean} true when the press should move the mark
 */
export function loneCornerPressMovesMark({ point, corner, box, reach }) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (!box || !(box.width > 0) || !(box.height > 0)) return false;
  const inside = point.x >= box.x && point.x <= box.x + box.width
    && point.y >= box.y && point.y <= box.y + box.height;
  if (!inside) return false;
  const toCorner = Math.hypot(point.x - corner.x, point.y - corner.y);
  const toMiddle = Math.hypot(point.x - (box.x + box.width / 2), point.y - (box.y + box.height / 2));
  return !(toCorner < toMiddle && toCorner <= reach);
}
