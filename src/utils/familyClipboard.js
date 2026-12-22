/**
 * familyClipboard.js — ONE clipboard for any selection of the annotation
 * family (w53, 2026-09-28): marks (pen, shapes, lines, text, counters,
 * stamps, imported marks), callouts and Survey Markers, in any mix.
 *
 * UX (owner: "annotations are annotations"; Figma / Bluebeam / Illustrator):
 *   * Cmd+C / Cmd+X / right-click Copy / Cut take the WHOLE selection;
 *   * Cmd+V / right-click Paste drop it with its layout intact (the group's
 *     top-left at the pointer; a repeat paste at the same spot steps down-
 *     right); Duplicate (Cmd+D / right-click) drops a copy 16 page units
 *     down-right of the original without touching the clipboard;
 *   * every pasted item is NEW (fresh id, no import provenance, a Survey
 *     Marker gets no Excel identity), takes the scope of where it lands
 *     (the open Survey module / region, like a new mark), keeps the stacking
 *     order it had among the copied items and lands on top of the page;
 *   * the whole paste / duplicate is ONE save and ONE Undo step.
 *
 * Pure (no React): the viewer resolves page geometry, scope and Survey
 * categories and commits.
 */
import { deepClone } from './deepClone.js';
import { getAnnotationBBox } from './svgBoundingBox.js';
import { translateAnnotationForMove } from './annotationFamilyRules.js';
import { mintPastedCloneIdentity } from './pasteCloneIdentity.js';
import { applyPasteScope } from './annotationCreationCommit.js';
import { remapPastedGroupIds, stripGroupId } from './annotationGroups.js';
import {
  buildFamilyStack,
  buildPastedSurveyMarker,
  markIdOf,
  stacksForSequence,
  surveyMarkerClipboardEntry,
} from './surveyMarkerFamily.js';

export const DUPLICATE_OFFSET_PAGE_UNITS = 16;

/**
 * Where a duplicate lands: 16 pt right and down, but never off the page (the
 * Drawboard PDF Pro trial: Survey's copy of a mark in the bottom-right corner
 * landed 16 pt past the edge, while Paste already kept it on). On an axis with
 * no room past the copied group it steps the other way; with no room either
 * way it moves only as far as fits.
 * @param {{left, top, width, height}|null} extent  the copied group's box
 */
export function duplicateOffsetOnPage(extent, pageWidth, pageHeight, step = DUPLICATE_OFFSET_PAGE_UNITS) {
  const axis = (start, size, limit) => {
    if (![start, size].every(Number.isFinite) || !(limit > 0)) return step;
    if (start + size + step <= limit + 1e-6) return step;
    if (start - step >= -1e-6) return -step;
    return Math.max(-start, Math.min(step, limit - start - size));
  };
  if (!extent) return { dx: step, dy: step };
  return { dx: axis(extent.left, extent.width, pageWidth), dy: axis(extent.top, extent.height, pageHeight) };
}

// Import provenance a pasted callout must not keep (the keys
// mintPastedCloneIdentity strips from a pasted mark).
const CALLOUT_PROVENANCE_KEYS = [
  'pdfImportSignature',
  'isPdfImported', 'pdfAnnotationId', 'pdfAnnotationType', 'pdfNativeAnnotationIdentity',
  'pdfImportedAt', 'pdfImportedSource',
];

// The mark's author = the paster, wherever the mark keeps it, and it was made
// now: the list, its CSV and Properties show both (a placed stamp or image
// comes this way too, and had no date).
function stampAuthor(object, authorId) {
  object.meta = { ...(object.meta || {}), authorId, createdAt: new Date().toISOString() };
  if (object.authorId !== undefined) object.authorId = authorId;
  if (object.data && typeof object.data === 'object' && object.data.authorId !== undefined) {
    object.data = { ...object.data, authorId };
  }
}

const isCalloutObject = (object) => object?.data?.type === 'callout';

// A pasted copy is a NEW mark: it never inherits the source's user lock
// (owner ruling 2026-09-28 — the lock belongs to that one mark).
/**
 * w56 (live two-user test 2026-09-28): a pasted mark is the paster's own new
 * mark — the copied user lock is dropped and the paster becomes its author —
 * on EVERY paste path. The single-mark paste in PDFViewer (pasteAnnotationAt)
 * kept the source's author, so an editor's paste of the owner's rectangle
 * stayed the owner's mark and the editor could not lock their own copy.
 * Mutates and returns `object` (callers pass a fresh clone).
 */
export function makePastedMarkOwn(object, authorId) {
  if (!object || typeof object !== 'object') return object;
  stripUserLock(object);
  // A mark pasted on its own (or by the plain multi-mark paste) is not in
  // its source's group: a click on the original must not pick the copy.
  stripGroupId(object);
  if (authorId) stampAuthor(object, authorId);
  return object;
}

function stripUserLock(object) {
  if (!object || typeof object !== 'object') return;
  delete object.lockedBy;
  if (object.data && typeof object.data === 'object') {
    object.data = { ...object.data };
    delete object.data.lockedBy;
    if (object.data.legacyCallout && typeof object.data.legacyCallout === 'object') {
      object.data.legacyCallout = { ...object.data.legacyCallout };
      delete object.data.legacyCallout.lockedBy;
    }
  }
}

/** A callout's page-unit top-left (arrow tip, knee and text box together). */
function calloutTopLeft(callout, pageWidth, pageHeight) {
  const xs = [callout?.arrowTip?.x, callout?.knee?.x, callout?.textBoxPosition?.x].filter(Number.isFinite);
  const ys = [callout?.arrowTip?.y, callout?.knee?.y, callout?.textBoxPosition?.y].filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  return { left: Math.min(...xs) * pageWidth, top: Math.min(...ys) * pageHeight };
}

/**
 * Build the clipboard for a selection on one page.
 * @param {object} input
 *   objects       the page's marks (bottom → top; callouts are projected
 *                 objects with data.type 'callout')
 *   indices       selected mark indexes (callout objects are ignored here)
 *   callouts      [callout record] selected on this page
 *   markers       [{ id, record, categoryName }] selected Survey Markers
 *   pageMarkers   [{ id, stack }] the page's drawn markers (for the order)
 *   pageWidth / pageHeight
 *   cut           true for Cut: each Survey Marker item also names the item
 *                 itself (`cutMarkerId`) so its paste puts the SAME survey
 *                 item back on the page (owner ruling 2026-09-28)
 * @returns {{ items: Array, origin: {left, top}, sourcePageNumber } | null}
 *   items (bottom → top): { kind: 'mark', object } | { kind: 'callout',
 *   callout } | { kind: 'marker', entry, categoryName, sourceModuleId,
 *   cutMarkerId? }
 */
export function buildFamilyClipboard({
  pageNumber,
  objects = [],
  indices = [],
  callouts = [],
  markers = [],
  pageMarkers = [],
  pageWidth = 612,
  pageHeight = 792,
  cut = false,
}) {
  const list = Array.isArray(objects) ? objects : [];
  const pickedIndices = new Set([...indices].filter((i) => Number.isInteger(i) && list[i] && !isCalloutObject(list[i])));
  const calloutById = new Map((callouts || []).filter(Boolean).map((c) => [String(c.id), c]));
  const markerById = new Map((markers || []).filter((m) => m?.record?.bounds).map((m) => [String(m.id), m]));
  const sequence = buildFamilyStack(list, (pageMarkers || []).filter((m) => markerById.has(String(m.id))));
  // Selected markers the page does not draw in a known slot go on top.
  const placed = new Set(sequence.filter((e) => e.kind === 'marker').map((e) => e.id));
  for (const id of markerById.keys()) if (!placed.has(id)) sequence.push({ kind: 'marker', id });
  const items = [];
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  const widen = (left, top, right = left, bottom = top) => {
    if (Number.isFinite(left)) minLeft = Math.min(minLeft, left);
    if (Number.isFinite(top)) minTop = Math.min(minTop, top);
    if (Number.isFinite(right)) maxRight = Math.max(maxRight, right);
    if (Number.isFinite(bottom)) maxBottom = Math.max(maxBottom, bottom);
  };
  for (const entry of sequence) {
    if (entry.kind === 'mark') {
      const object = list[entry.index];
      if (isCalloutObject(object)) {
        const id = String(object?.data?.id ?? '');
        const callout = calloutById.get(id);
        if (!callout) continue;
        items.push({ kind: 'callout', callout: deepClone(callout) });
        const tl = calloutTopLeft(callout, pageWidth, pageHeight);
        if (tl) {
          const right = (Number(callout.textBoxPosition?.x) + (Number(callout.textBoxWidth) || 0)) * pageWidth;
          const bottom = (Number(callout.textBoxPosition?.y) + (Number(callout.textBoxHeight) || 0)) * pageHeight;
          widen(tl.left, tl.top, right, bottom);
        }
        continue;
      }
      if (!pickedIndices.has(entry.index)) continue;
      items.push({ kind: 'mark', object: deepClone(object) });
      const box = getAnnotationBBox(object);
      if (box) widen(box.left, box.top, box.left + (box.width || 0), box.top + (box.height || 0));
      continue;
    }
    const marker = markerById.get(entry.id);
    if (!marker) continue;
    items.push({
      kind: 'marker',
      entry: surveyMarkerClipboardEntry(marker.record, marker.id),
      categoryName: marker.categoryName ?? null,
      sourceModuleId: marker.record.moduleId ?? null,
      ...(cut ? { cutMarkerId: String(marker.id) } : {}),
    });
    const b = marker.record.bounds;
    widen(Number(b.x), Number(b.y), Number(b.x) + Number(b.width || 0), Number(b.y) + Number(b.height || 0));
  }
  if (items.length === 0) return null;
  return {
    items,
    // The source page's size: callouts store page fractions, rescaled when
    // pasted onto a page of another size so they keep their place in the group.
    pageWidth,
    pageHeight,
    origin: { left: Number.isFinite(minLeft) ? minLeft : 0, top: Number.isFinite(minTop) ? minTop : 0 },
    // The copied group's page-unit box (a paste keeps it on the page).
    extent: Number.isFinite(maxRight) && Number.isFinite(maxBottom) && Number.isFinite(minLeft) && Number.isFinite(minTop)
      ? { left: minLeft, top: minTop, width: maxRight - minLeft, height: maxBottom - minTop }
      : null,
    sourcePageNumber: pageNumber,
  };
}

/**
 * Plan a paste of `clipboard` onto a page, moved by (dx, dy) page units.
 * @param {object} opts
 *   objects        the landing page's marks now
 *   dx, dy         page units
 *   pageWidth / pageHeight
 *   scope          the landing paste scope (applyPasteScope)
 *   newId()        a fresh uuid
 *   authorId       the viewer (stamped on a callout that carries no author)
 *   resolveMarker(item) → { moduleId, categoryId, name, regionId } | null
 *                  where a copied Survey Marker lands (null = skip it)
 *   resolveCutMarker(item) → { regionId } | null
 *                  whether a CUT Survey Marker (item.cutMarkerId) can go back
 *                  on the page here (null = skip it)
 *   userId         stamped on new Survey Markers
 *   pageNumber
 * @returns {{ objects, newMarkIds, newCalloutIds, callouts, markers,
 *             placedMarkers, skippedMarkers, skippedCutMarkers }}
 *   placedMarkers: [{ id, pageNumber, bounds, regionId }] — cut survey items
 *   going back on the page (the SAME record: same id, same Row ID).
 *   objects: the page's marks WITH the new marks appended in the copied order
 *   (callouts come back separately: the viewer projects them into the page);
 *   callouts: new callout records; markers: new marker records (their
 *   `stack` places each among the pasted marks in the copied order).
 */
export function planFamilyPaste(clipboard, {
  objects = [],
  dx = 0,
  dy = 0,
  pageWidth = 612,
  pageHeight = 792,
  scope = null,
  newId = () => globalThis.crypto.randomUUID(),
  authorId = null,
  resolveMarker = () => null,
  resolveCutMarker = () => null,
  userId = null,
  pageNumber,
} = {}) {
  const pasted = [];
  const newMarks = [];
  const newCallouts = [];
  const newMarkers = [];
  const placedMarkers = [];
  let skippedMarkers = 0;
  let skippedCutMarkers = 0;
  for (const item of clipboard?.items || []) {
    if (item.kind === 'mark') {
      const clone = translateAnnotationForMove(item.object, dx, dy);
      mintPastedCloneIdentity(clone, newId());
      stripUserLock(clone);
      // A pasted mark is the paster's own new mark (own Undo, own Cut).
      if (authorId) stampAuthor(clone, authorId);
      if (scope) applyPasteScope(clone, scope);
      newMarks.push(clone);
      pasted.push({ kind: 'mark', object: clone });
    } else if (item.kind === 'callout') {
      const source = item.callout;
      // Page fractions of the SOURCE page → page units → fractions of the
      // landing page (another page size keeps the group's layout).
      const srcW = Number(clipboard.pageWidth) || pageWidth || 1;
      const srcH = Number(clipboard.pageHeight) || pageHeight || 1;
      const landW = pageWidth || 1;
      const landH = pageHeight || 1;
      const shift = (pt) => (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))
        ? { ...pt, x: (Number(pt.x) * srcW + dx) / landW, y: (Number(pt.y) * srcH + dy) / landH }
        : pt);
      const callout = {
        ...deepClone(source),
        id: `callout-${newId()}`,
        pageNumber,
        ...(source.textBoxPosition ? { textBoxPosition: shift(source.textBoxPosition) } : {}),
        ...(source.knee ? { knee: shift(source.knee) } : {}),
        ...(source.arrowTip ? { arrowTip: shift(source.arrowTip) } : {}),
        ...(!source.arrowTip && source.anchor ? { anchor: shift(source.anchor) } : {}),
      };
      if (Number.isFinite(Number(source.textBoxWidth)) && srcW !== landW) {
        callout.textBoxWidth = (Number(source.textBoxWidth) * srcW) / landW;
      }
      if (Number.isFinite(Number(source.textBoxHeight)) && srcH !== landH) {
        callout.textBoxHeight = (Number(source.textBoxHeight) * srcH) / landH;
      }
      // A NEW native callout: no import provenance (two callouts must never
      // claim one PDF annotation), and the paster's own.
      for (const key of CALLOUT_PROVENANCE_KEYS) delete callout[key];
      stripUserLock(callout);
      if (authorId) callout.meta = { ...(callout.meta || {}), authorId, createdAt: new Date().toISOString() };
      if (scope) applyPasteScope(callout, scope);
      newCallouts.push(callout);
      pasted.push({ kind: 'callout', id: callout.id });
    } else if (item.kind === 'marker' && item.cutMarkerId) {
      // A cut survey item goes back on the page as ITSELF: same id (so the
      // same Row ID and Excel row), same answers — only its box moves.
      const landing = resolveCutMarker(item);
      if (!landing) { skippedCutMarkers += 1; continue; }
      const bounds = {
        ...item.entry.bounds,
        x: (Number(item.entry.bounds?.x) || 0) + (Number(dx) || 0),
        y: (Number(item.entry.bounds?.y) || 0) + (Number(dy) || 0),
      };
      placedMarkers.push({
        id: String(item.cutMarkerId),
        pageNumber,
        bounds,
        regionId: landing.regionId ?? null,
      });
      pasted.push({ kind: 'marker', id: String(item.cutMarkerId) });
    } else if (item.kind === 'marker') {
      const landing = resolveMarker(item);
      if (!landing) { skippedMarkers += 1; continue; }
      const id = `surveyMarker-${newId()}`;
      const record = buildPastedSurveyMarker(item.entry, {
        id,
        pageNumber,
        dx,
        dy,
        moduleId: landing.moduleId,
        regionId: landing.regionId ?? null,
        categoryId: landing.categoryId,
        name: landing.name,
        userId,
      });
      newMarkers.push(record);
      pasted.push({ kind: 'marker', id });
    }
  }
  // Grouped marks copied together stay grouped with each other, in a group
  // of their own (Nightly 'group-marks'; annotationGroups.js).
  remapPastedGroupIds(newMarks, newCallouts);
  return {
    objects: [...(Array.isArray(objects) ? objects : []), ...newMarks],
    newMarkIds: newMarks.map((object) => markIdOf(object)),
    callouts: newCallouts,
    markers: newMarkers,
    placedMarkers,
    pastedOrder: pasted,
    skippedMarkers,
    skippedCutMarkers,
  };
}

/**
 * After the viewer projected the new callouts into the page, put every
 * pasted mark / callout object back into the COPIED order at the top of the
 * page, and give each new Survey Marker the `stack` that places it among
 * them in that order (above every mark that was already on the page).
 * @param {Array} pageObjects  the page after projection
 * @param {Array} pastedOrder  planFamilyPaste(...).pastedOrder
 * @param {Array} markers      planFamilyPaste(...).markers and .placedMarkers
 *                             (mutated: stack set)
 * @returns {Array} the page objects, reordered
 */
export function orderPastedFamily(pageObjects, pastedOrder, markers) {
  const list = Array.isArray(pageObjects) ? pageObjects : [];
  const keyOf = (item) => (item.kind === 'mark' ? markIdOf(item.object) : String(item.id));
  const pastedMarkKeys = new Set(pastedOrder.filter((item) => item.kind !== 'marker').map(keyOf));
  const byKey = new Map();
  const rest = [];
  for (const object of list) {
    const key = markIdOf(object);
    if (key != null && pastedMarkKeys.has(key)) byKey.set(key, object);
    else rest.push(object);
  }
  const ordered = [...rest];
  const sequence = rest.map((object) => ({ kind: 'mark', object }));
  for (const item of pastedOrder) {
    if (item.kind === 'marker') {
      sequence.push({ kind: 'marker', id: item.id });
      continue;
    }
    const object = byKey.get(keyOf(item));
    if (!object) continue;
    ordered.push(object);
    sequence.push({ kind: 'mark', object });
  }
  const stacks = stacksForSequence(sequence);
  const now = Date.now();
  for (const record of markers || []) {
    const stack = stacks.get(String(record.id));
    if (stack) record.stack = { ...stack, order: now + stack.order };
  }
  return ordered;
}
