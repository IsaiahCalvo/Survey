// A Plot sheet that takes the place of a file here has the plan at another spot
// and size: a walk's page fills its file, and on the sheet it sits inside the
// title block's frame. What was put on the plan here (marks, voice notes,
// photos, counters, markers Plot doesn't have) moves with the plan, so it stays
// on the wall it was drawn on (KAL-1055). Plot says where the walk's page sits
// on its sheet: `plan.walk` in the job file, `walk` on a plotPages entry.
import { JOB_MARKUPS_META } from './jobReturn.js';
import { PLOT_JOB_META, SENT_TO_PLOT_META, WALK_DEVICES_META } from './walkthruHandoff.js';
import { walkMarksOn } from './jobSheets.js';
import { pageSentAs } from './sourcePages.js';
import { LAYERS_META_KEY, addLayer, normalizeLayerState } from '../utils/layers.js';
import { getAnnotationBBox } from '../utils/svgBoundingBox.js';
import {
  isTextMark, lineWorldPoints, packLineWorldPoints, scaleCalloutForGroup, scaleMarkerBoundsForGroup, scaledGroupLineWidth, scaledTextBoxLength,
} from '../utils/groupResize.js';
import { applyPageAffineToInkObject } from '../utils/inkGeometryTransform.js';
import { annotationObjectToCallout, calloutToAnnotationObject } from '../utils/calloutAnnotationBridge.js';
import { turnMarkerBounds, turnPageObject } from '../utils/pageTurnMarks.js';
import { TEXT_PADDING } from '../utils/textEditCommit.js';
import { markPrint, partPrints } from './surveyMarkup.js';
import { SENT_PAGES_META } from '../utils/sentPages.js';
import { WENT_ON_META, goneOn, withDevicesGone } from '../../supabase/functions/_shared/suite/wentOn.js';
import { carryWentOn } from './wentOn.js';
import {
  MEASURE_SCALES_META_KEY, isValidMeasureScale, metaScaleForPage, nextMeasureScaleMeta, normalizeMeasureScaleMeta,
} from '../utils/measure/measureScale.js';

/** Every move of a plan on this drawing, oldest first: work that comes late on an older version follows them (services/lateVersionWork.js). */
export const PLAN_MOVES_META = 'suite.planMoves';
/** On a sheet that took a many-page file's place: the page of it that this is, and the way its plan went. */
export const PAGE_FROM_META = 'suite.pageFrom';

const positive = (value) => Number.isFinite(value) && value > 0;

/** Where the walk's page sits on a sheet, in the sheet's own points. */
function frameOn(walk, page) {
  const box = walk?.box;
  if (!page || !box || ![box.x, box.y].every(Number.isFinite) || !positive(box.width) || !positive(box.height)) return null;
  return { left: box.x * page.width, top: box.y * page.height, width: box.width * page.width, height: box.height * page.height, turn: walk.turn || 0, page };
}

/**
 * How far Plot's plan is turned from the page here, clockwise. Someone may have
 * turned the page and sent it again: Plot keeps the plan the way it first came.
 * 0 when one of them doesn't say how its page was turned.
 */
const turnFrom = (from, walk) => (from && Number.isFinite(walk?.rotate) && Number.isFinite(from.rotate) ? (((walk.rotate - from.rotate) % 360) + 360) % 360 : 0);

/** Plot's page of the walk, the way up the page here is: about the same middle. */
function sameWayUp(walk, turn, page) {
  if (!turn || !walk?.box) return walk;
  const { rotate: _done, ...rest } = walk;
  const next = { ...rest, turn: ((walk.turn || 0) + turn) % 360 };
  if (turn === 180) return next;
  const { x, y, width, height } = walk.box;
  const [w, h] = [(height * page.height) / page.width, (width * page.width) / page.height];
  return { ...next, box: { x: x + (width - w) / 2, y: y + (height - h) / 2, width: w, height: h }, widthPt: walk.heightPt, heightPt: walk.widthPt };
}

/** Each point turned clockwise about the middle of the plan. */
function turnAbout({ left, top, width, height }, deg) {
  const [cx, cy, angle] = [left + width / 2, top + height / 2, (deg * Math.PI) / 180];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return ({ x, y }) => ({ x: cx + (x - cx) * cos - (y - cy) * sin, y: cy + (x - cx) * sin + (y - cy) * cos });
}

/** The step from one frame to the other: turned about its middle, then moved and sized. Null when the plan was stretched on the way. */
function stepBetween(from, to) {
  if (!from || !to) return null;
  const [sx, sy] = [to.width / from.width, to.height / from.height];
  if (!positive(sx) || !positive(sy) || Math.abs(sx / sy - 1) > 0.01) return null;
  const scale = (sx + sy) / 2;
  const at = (x, y) => ({ x: to.left + (x - from.left) * scale, y: to.top + (y - from.top) * scale });
  const [start, end] = [at(0, 0), at(from.page.width, from.page.height)];
  const deg = ((((to.turn || 0) - (from.turn || 0)) % 360) + 360) % 360;
  const turn = deg ? turnAbout(from, deg) : null;
  const still = !deg && Math.hypot(start.x, start.y) < 0.05 && Math.hypot(end.x - from.page.width, end.y - from.page.height) < 0.05;
  return { still, scale, at, matrix: [scale, 0, 0, scale, start.x, start.y], deg, turn, from: from.page, to: to.page };
}

function movedCallout(object, step) {
  // Its own record has all of its style (arrowhead, fill); the drawn parts don't.
  const callout = object.data.legacyCallout || annotationObjectToCallout(object, step.from);
  if (!callout?.arrowTip || !callout?.textBoxPosition) return null;
  const px = (p) => ({ x: p.x * step.from.width, y: p.y * step.from.height });
  const box = px(callout.textBoxPosition);
  const patch = scaleCalloutForGroup({
    tip: px(callout.arrowTip), knee: px(callout.knee || callout.textBoxPosition),
    box: { left: box.x, top: box.y, width: (callout.textBoxWidth || 0) * step.from.width, height: (callout.textBoxHeight || 0) * step.from.height },
    fontSize: Number(callout.style?.fontSize) || 12, style: callout.style || {},
  }, step.at, step.scale, step.scale, 'br', step.to, TEXT_PADDING);
  const rebuilt = calloutToAnnotationObject({ ...callout, ...patch, knee: callout.knee ? patch.knee : callout.knee }, step.to);
  return rebuilt ? { ...object, ...rebuilt, data: { ...(object.data || {}), ...(rebuilt.data || {}) } } : null;
}

/** Turned with the plan. Words stay level, as Plot leaves them: the sheet itself doesn't turn. */
function turnMark(object, { deg, turn, from }) {
  const turned = turnPageObject(object, deg, from, { turn, next: from });
  return isTextMark(object) && object.data?.type !== 'callout' ? { ...turned, angle: object.angle || 0 } : turned;
}

/** One mark, turned, moved and sized with the plan. */
export function moveMark(mark, step) {
  if (!mark || typeof mark !== 'object') return mark;
  const object = step.turn ? turnMark(mark, step) : mark;
  const type = String(object.type || '').toLowerCase();
  const { at, scale } = step;
  if (object.data?.type === 'callout') return movedCallout(object, step) || object;
  if (object.data?.type === 'text-markup' && object.data.quads?.length) {
    const quads = object.data.quads.map((quad) => {
      const next = { ...quad };
      for (const n of [1, 2, 3, 4]) ({ x: next[`x${n}`], y: next[`y${n}`] } = at(Number(quad[`x${n}`]) || 0, Number(quad[`y${n}`]) || 0));
      return next;
    });
    const xs = quads.flatMap((q) => [q.x1, q.x2, q.x3, q.x4]);
    const ys = quads.flatMap((q) => [q.y1, q.y2, q.y3, q.y4]);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    return { ...object, left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top, data: { ...object.data, quads } };
  }
  if (type === 'path' && Array.isArray(object.path)) {
    return applyPageAffineToInkObject(object, step.matrix);
  }
  const line = positive(Number(object.strokeWidth)) ? { strokeWidth: scaledGroupLineWidth(object.strokeWidth, scale, scale) } : {};
  if (type === 'line') {
    const { p1, p2, mid } = lineWorldPoints(object);
    return { ...object, ...packLineWorldPoints(at(p1.x, p1.y), at(p2.x, p2.y)), ...line, ...(mid ? { data: { ...object.data, midpoint: at(mid.x, mid.y) } } : {}) };
  }
  if (object.data?.type === 'counter') {
    const was = (object.radius || 14) * Math.abs(object.scaleX || 1);
    const middle = at((object.left || 0) + was, (object.top || 0) + was);
    const radius = was * scale;
    return { ...object, left: middle.x - radius, top: middle.y - radius, scaleX: 1, scaleY: 1, radius };
  }
  const box = getAnnotationBBox(object);
  const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const to = at(middle.x, middle.y);
  if (isTextMark(object)) {
    const size = (side, by) => scaledTextBoxLength((Number(object[side]) || 0) * Math.abs(object[by] || 1), scale, TEXT_PADDING);
    const [width, height] = [size('width', 'scaleX'), Number(object.height) ? size('height', 'scaleY') : null];
    return {
      ...object, ...line, width, scaleX: 1, scaleY: 1, left: to.x - width / 2,
      ...(height ? { height, top: to.y - height / 2 } : { top: at(0, object.top || 0).y }),
      fontSize: Math.max(1, Math.round((Number(object.fontSize) || 16) * scale * 10) / 10),
    };
  }
  // A cloud's bumps keep their own size, whatever the scale of the cloud, so they are told.
  const bumps = Number(object.data?.pdfCloudIntensity) > 0 ? { data: { ...object.data, pdfCloudUnitScale: (positive(Number(object.data.pdfCloudUnitScale)) ? Number(object.data.pdfCloudUnitScale) : 1) * scale } } : {};
  return {
    ...object, ...line, ...bumps,
    left: to.x - (middle.x - (object.left || 0)) * scale, top: to.y - (middle.y - (object.top || 0)) * scale,
    scaleX: (object.scaleX || 1) * scale, scaleY: (object.scaleY || 1) * scale,
  };
}

/** Where a point on the plan is after the step. */
const spotAfter = (step, point) => { const { x, y } = step.turn ? step.turn(point) : point; return step.at(x, y); };

/** Plot's own spot for a device, on the sheet as it is now. A walk's page id and spot stay the walk's. */
function spotOnSheet({ x, y, page }, step) {
  if (![x, y].every(Number.isFinite) || page?.rotation || Math.abs(page?.width - step.from.width) > 1 || Math.abs(page?.height - step.from.height) > 1) return {};
  const spot = spotAfter(step, { x: x * step.from.width, y: y * step.from.height });
  return { x: spot.x / step.to.width, y: spot.y / step.to.height, page: { ...page, width: step.to.width, height: step.to.height } };
}

/** A marker, with the spot each app last gave it, so one nobody moved still reads as not moved. */
function moveMarker(marker, step) {
  if (!Number.isFinite(marker?.bounds?.x)) return marker;
  const { suiteOrigin: origin, suiteWalkBaseline: base } = marker;
  const center = Number.isFinite(origin?.center?.x) ? spotAfter(step, origin.center) : null;
  const turned = step.turn ? turnMarkerBounds(marker.bounds, step.deg, step.from, step.turn) : marker.bounds;
  return {
    ...marker, bounds: scaleMarkerBoundsForGroup(turned, step.at, step.scale, step.scale),
    ...(center ? { suiteOrigin: { ...origin, center, ...spotOnSheet(origin, step) } } : {}),
    ...(Number.isFinite(base?.spot?.x) ? { suiteWalkBaseline: { ...base, spot: { ...base.spot, ...spotAfter(step, base.spot) } } } : {}),
  };
}

/** The size of the page here, as the last import that put something on it saw it. Null when none did. */
function pageHere(handle, pageNumber, jobId) {
  const mark = (handle.getMeta(JOB_MARKUPS_META) || []).find((entry) => entry.jobId !== jobId && entry.pageNumber === pageNumber && entry.page);
  const marker = Object.values(handle.getSurveyMarkers() || {}).find((one) => one?.suiteOrigin?.page && (one.pageNumber ?? 1) === pageNumber);
  return mark?.page || marker?.suiteOrigin.page || null;
}
/** How the page here was turned in the file the other app got: what went from here says so, else what came with an import. */
function cameTurned(handle, pageNumber, page) {
  const rotate = handle.getMeta(SENT_PAGES_META)?.rotate?.[pageNumber - 1] ?? page?.rotation;
  return Number.isFinite(rotate) ? { rotate } : null;
}
/** The plan Plot has is the page that is here. One of another size was put in its place there. */
const sameSize = (walk, page) => !page || (Math.abs(walk?.widthPt - page.width) <= 1 && Math.abs(walk?.heightPt - page.height) <= 1);

const scaled = (measure, step) => (isValidMeasureScale(measure) ? { ...measure, ptPerUnit: Number(measure.ptPerUnit) * step.scale } : measure);

/** A mark with a scale of its own keeps reading the same length. */
function moveWithScale(object, step) {
  const moved = moveMark(object, step);
  return moved?.data?.measure?.scale ? { ...moved, data: { ...moved.data, measure: { ...moved.data.measure, scale: scaled(moved.data.measure.scale, step) } } } : moved;
}

const idOf = (object) => object?.data?.id || object?.id;

/** Each part nobody changed here is still as it came after the move. One someone changed stays told apart. */
function withPartsMoved({ sentParts, ...entry }, was, now, step) {
  if (!entry.parts) return entry;
  const [before, after] = [partPrints(was, entry.page || step.from), partPrints(now, step.to)];
  if (!before || !after) return { ...entry, ...(sentParts ? { sentParts } : {}) };
  const same = (at) => before[at] === entry.parts[at];
  // What the sender drew of a part that moved is only known where it was the same as here.
  const theirs = sentParts?.map((print, at) => (same(at) && after[at] !== before[at] ? after[at] : print));
  const parts = entry.parts.map((print, at) => (same(at) ? after[at] : print));
  return { ...entry, parts, ...(theirs?.some((print, at) => print !== parts[at]) ? { sentParts: theirs } : {}) };
}

/** What came with a job keeps its print through the move: the plan moved, nobody changed the mark. */
function printsAfter(entries, objects, moved, step) {
  const after = new Map(objects.map((object, at) => [idOf(object), [object, moved[at]]]));
  return entries.map((entry) => {
    const [was, now] = after.get(entry.id) || [];
    if (!now || !entry.print) return entry;
    if (markPrint(was, entry.page || step.from) === entry.print) return { ...withPartsMoved(entry, was, now, step), page: step.to, print: markPrint(now, step.to) };
    return withPartsMoved(entry, was, now, step);
  });
}


/** The same for the red lines that went to Plot from here (plotReturn.js). */
const wentAfter = (went, objects, moved, step) => Object.fromEntries(Object.entries(went).map(([jobId, one]) => [jobId, one?.prints
  ? { ...one, prints: Object.fromEntries(printsAfter(Object.entries(one.prints).map(([id, kept]) => ({ id, ...kept })), objects, moved, step).map(({ id, ...kept }) => [id, kept])) } : one]));

/** What Plot was told of a device says which spot of Plot's it was told from (toldPlotOf): that one moved with the plan too. */
function toldAfter(went, origins) {
  const spots = new Map(origins.filter(([was, now]) => was && now && (was.x !== now.x || was.y !== now.y)).map(([was, now]) => [`${was.pageId} ${was.x} ${was.y}`, now]));
  if (!spots.size) return went;
  const after = (kept) => {
    let of;
    try { of = JSON.parse(kept.of); } catch { return kept; }
    const now = Array.isArray(of) && spots.get(`${of[2]} ${of[3]?.x} ${of[3]?.y}`);
    return now ? { ...kept, of: JSON.stringify(Object.assign([...of], { 3: { x: now.x, y: now.y } })) } : kept;
  };
  return Object.fromEntries(Object.entries(went).map(([jobId, one]) => [jobId, one?.told?.devices
    ? { ...one, told: { ...one.told, devices: Object.fromEntries(Object.entries(one.told.devices).map(([id, kept]) => [id, after(kept)])) } } : one]));
}

/** The one step these frames say, for a whole page that went to a sheet. */
export const stepOf = ({ from, to }) => stepBetween(from, to);

/** What moves a mark and a marker of a page through these PLAN_MOVES_META entries, or null when none is for it. */
export function followPlan(moves, pageNumber) {
  const steps = moves.filter((move) => move.pageNumber === pageNumber).map(({ from, to }) => stepBetween(from, to)).filter(Boolean);
  if (!steps.length) return null;
  return { mark: (object) => steps.reduce(moveWithScale, object), marker: (marker) => steps.reduce(moveMarker, marker) };
}

/**
 * movePlan, for sendWalkToProject: before a Plot sheet's own devices and marks
 * land in a file, everything there follows the plan to its new place.
 * @param {object} input
 * @param {Array<{pageNumber:number, walk?:{box:object, widthPt:number, heightPt:number}}>} input.plotPages
 */
export function movePlan({ handle, plotPages, pageSize, jobId }) {
  const before = handle.getMeta(PLOT_JOB_META);
  const ofWalk = !before && (Object.keys(handle.getMeta(WALK_DEVICES_META) || {}).length > 0
    || (handle.getMeta(JOB_MARKUPS_META) || []).some((entry) => entry.jobId !== jobId));
  for (const { pageNumber, walk: sent } of plotPages) {
    const page = pageSize(pageNumber);
    const was = before?.jobId === jobId ? before.pages?.find((one) => one.pageNumber === pageNumber) : null;
    const came = ofWalk ? pageHere(handle, pageNumber, jobId) : null;
    const walk = page ? sameWayUp(sent, turnFrom(ofWalk ? cameTurned(handle, pageNumber, came) : was?.walk, sent), page) : sent;
    // Before Plot, the walk's page was the whole file.
    const own = ofWalk && positive(walk?.widthPt) && positive(walk?.heightPt) && sameSize(walk, came)
      ? { width: walk.widthPt, height: walk.heightPt } : null;
    // Another plan under the same sheet: nothing says where a spot on the old one went.
    if (was?.walk && !sameSize(walk, { width: was.walk.widthPt, height: was.walk.heightPt })) continue;
    const [from, to] = [own ? { left: 0, top: 0, ...own, page: own } : frameOn(was?.walk, was?.page), frameOn(walk, page)];
    const step = stepBetween(from, to);
    if (!step || step.still) continue;
    handle.setMeta(PLAN_MOVES_META, [...(handle.getMeta(PLAN_MOVES_META) || []), { pageNumber, from, to }]);
    const byPage = handle.getByPage() || {};
    const objects = byPage[pageNumber]?.objects || [];
    if (objects.length) {
      const moved = objects.map((object) => moveWithScale(object, step));
      handle.applyByPage({ ...byPage, [pageNumber]: { ...byPage[pageNumber], objects: moved } }, { onlyPages: [String(pageNumber)] });
      const listed = handle.getMeta(JOB_MARKUPS_META);
      if (listed?.length) handle.setMeta(JOB_MARKUPS_META, printsAfter(listed, objects, moved, step));
      const went = handle.getMeta(SENT_TO_PLOT_META);
      if (Object.values(went || {}).some((one) => one?.prints)) handle.setMeta(SENT_TO_PLOT_META, wentAfter(went, objects, moved, step));
    }
    // The page's own scale, or every length on it would read wrong.
    const scales = normalizeMeasureScaleMeta(handle.getMeta(MEASURE_SCALES_META_KEY));
    const scale = metaScaleForPage(scales, pageNumber);
    if (scale) handle.setMeta(MEASURE_SCALES_META_KEY, nextMeasureScaleMeta(scales, pageNumber, scaled(scale, step)));
    const markers = handle.getSurveyMarkers() || {};
    const here = Object.entries(markers).filter(([, marker]) => (marker?.pageNumber ?? 1) === pageNumber && marker?.bounds);
    if (here.length) {
      const moved = Object.fromEntries(here.map(([key, marker]) => [key, moveMarker(marker, step)]));
      handle.applySurveyMarkers({ ...markers, ...moved });
      const went = handle.getMeta(SENT_TO_PLOT_META);
      if (went) handle.setMeta(SENT_TO_PLOT_META, toldAfter(went, here.map(([key, marker]) => [marker.suiteOrigin, moved[key].suiteOrigin])));
    }
  }
}

/**
 * The page of a many-page walk file each sheet was made from. The walk's marks
 * tell, or most of the devices of each, or Plot names the page itself. One page goes to one sheet.
 * @returns {Map<object, {documentId:string, pageNumber:number}>}
 */
export function walkPagesOf({ floors, files }) {
  const pages = new Map();
  const made = (files || []).filter((one) => !one.plotJob);
  const pageOf = (file, pageNumber) => {
    const key = `${file.id}:${pageNumber}`;
    if (!pages.has(key)) pages.set(key, { documentId: file.id, pageNumber, marks: new Set(), devices: new Set() });
    return pages.get(key);
  };
  const startedAs = new Map((floors || []).flatMap((floor) => {
    const started = pageSentAs(floor?.startedAs, made);
    return started ? [[floor, pageOf(started.file, started.pageNumber)]] : [];
  }));
  for (const file of made) {
    const at = (pageNumber) => pageOf(file, pageNumber);
    for (const [id, pageNumber] of Object.entries(file.markPages || {})) at(pageNumber).marks.add(id);
    for (const marker of Object.values(file.markers || {})) {
      if (marker?.suiteId && marker.suiteWalkBaseline && !marker.deleted && !marker.deletedAt) at(marker.pageNumber ?? 1).devices.add(marker.suiteId);
    }
  }
  const pairs = [];
  for (const floor of floors || []) {
    const marks = walkMarksOn(floor);
    const devices = new Set((floor?.nodes || []).map((node) => node.suite_device_id).filter(Boolean));
    for (const page of pages.values()) {
      const [sameMarks, same] = [[marks, page.marks], [devices, page.devices]].map(([a, b]) => [...a].filter((id) => b.has(id)).length);
      if (startedAs.get(floor) === page || sameMarks || (same * 2 > devices.size && same * 2 > page.devices.size)) pairs.push({ floor, page, sameMarks, same });
    }
  }
  pairs.sort((a, b) => b.sameMarks - a.sameMarks || b.same - a.same);
  const out = new Map();
  const taken = new Set();
  for (const { floor, page } of pairs) {
    if (out.has(floor) || taken.has(page)) continue;
    taken.add(page);
    out.set(floor, { documentId: page.documentId, pageNumber: page.pageNumber });
  }
  return out;
}

/** A mark that names its page, in each place it can say so. */
function withPage(object, pageNumber) {
  const set = (one) => (one?.pageNumber == null ? one : { ...one, pageNumber });
  const data = set(object.data);
  return { ...set(object), ...(data ? { data: { ...data, ...(data.legacyCallout ? { legacyCallout: { ...data.legacyCallout, pageNumber } } : {}) } } : {}) };
}

/** The layer a mark is on, by name: each file has its own list. */
function layerOn(from, to) {
  const names = new Map(normalizeLayerState(from.getMeta(LAYERS_META_KEY)).layers.map((layer) => [layer.id, layer.name]));
  return (object) => {
    const name = names.get(object.layerId);
    if (!name) return object;
    const here = to.getMeta(LAYERS_META_KEY);
    const found = normalizeLayerState(here).layers.find((layer) => layer.name.toLowerCase() === name.toLowerCase());
    if (found) return { ...object, layerId: found.id };
    const added = addLayer(here, { name });
    to.setMeta(LAYERS_META_KEY, added.state);
    return { ...object, layerId: added.layer.id };
  };
}

/** What is on a page goes to its sheet: marks, devices, what a job knows of both, and the page's scale. Returns what went. */
export function bringPage({ old, from, handle, to, step, after = null }) {
  const objects = old.getByPage()?.[from]?.objects || [];
  const onPage = (marker) => (marker?.pageNumber ?? 1) === from && marker?.bounds;
  const markers = Object.entries(old.getSurveyMarkers() || {}).filter(([, marker]) => onPage(marker));
  const byPage = handle.getByPage() || {};
  const there = byPage[to]?.objects || [];
  const has = new Set(there.map(idOf));
  const onLayer = layerOn(old, handle);
  const leaving = objects.filter((object) => !has.has(idOf(object)));
  const moved = (object) => { const next = moveWithScale(object, step); return after ? after.mark(next) : next; };
  const coming = leaving.map((object) => withPage(onLayer(moved(object)), to));
  if (coming.length) handle.applyByPage({ ...byPage, [to]: { ...byPage[to], objects: [...there, ...coming] } }, { onlyPages: [String(to)] });

  const here = handle.getSurveyMarkers() || {};
  const known = new Set(Object.values(here).map((marker) => marker?.suiteId).filter(Boolean));
  const came = markers.filter(([key, marker]) => !here[key] && !known.has(marker.suiteId)).map(([key, marker]) => [key, { ...(after?.marker || ((one) => one))(moveMarker(marker, step)), pageNumber: to }]);
  if (came.length) handle.applySurveyMarkers({ ...here, ...Object.fromEntries(came) });

  // What came from the walk, so the job's copy of a mark is known as the same one, and one deleted here stays out.
  const listed = handle.getMeta(JOB_MARKUPS_META) || [];
  const inList = new Set(listed.map((entry) => `${entry.jobId}:${entry.key}`));
  const more = (old.getMeta(JOB_MARKUPS_META) || []).filter((entry) => entry.pageNumber === from && !inList.has(`${entry.jobId}:${entry.key}`));
  if (more.length) handle.setMeta(JOB_MARKUPS_META, [...listed, ...printsAfter(more, leaving, coming, step).map((entry) => ({ ...entry, pageNumber: to }))]);

  const scales = normalizeMeasureScaleMeta(handle.getMeta(MEASURE_SCALES_META_KEY));
  const scale = metaScaleForPage(normalizeMeasureScaleMeta(old.getMeta(MEASURE_SCALES_META_KEY)), from);
  if (scale && !metaScaleForPage(scales, to)) handle.setMeta(MEASURE_SCALES_META_KEY, nextMeasureScaleMeta(scales, to, scaled(scale, step)));
  return { objects, markers: Object.fromEntries(markers) };
}

/** Off the page, once the sheet has it. The devices stay behind out of sight, for what somebody still fills in on them here. */
export function leavePage({ old, from, went, to }) {
  const now = old.getByPage() || {};
  const gone = new Set(went.objects.map(idOf));
  if (gone.size) old.applyByPage({ ...now, [from]: { ...now[from], objects: (now[from]?.objects || []).filter((object) => !gone.has(idOf(object))) } }, { onlyPages: [String(from)] });
  if (!Object.keys(went.markers).length) return;
  old.applySurveyMarkers(Object.fromEntries(Object.entries(old.getSurveyMarkers() || {}).flatMap(([key, marker]) => {
    const seen = went.markers[key];
    if (seen && !old.getMarkersGoneOn) return [];
    return [[key, seen ? goneOn(marker, to, seen) : marker]];
  })));
}

/**
 * takePage, for sendWalkToProject: a walk that came as one file of many pages
 * gets a file for each sheet from Plot. What is on a page goes to its sheet, or
 * each mark would show on both drawings. It is off the page only once the sheet
 * has it: call what this returns after the sheet is saved. `takePage.done()`,
 * at the end of the send, takes along what somebody did on those pages while it ran.
 * `newestOf(id)`: the version this send put in a drawing's place, else the id itself. A sheet
 * that took its own drawing's place has all of it already: nothing leaves the older version.
 * `newestVersion(id)`: the version of a drawing in use now, whichever send or person made it. A page can have gone to its sheet
 * many versions ago. Null when it can't be written.
 * `later(id)`: the work on that drawing could not go along now, and has to be tried again.
 */
export function openWalkPages({ floors, files, openDoc, jobId, newestOf = (id) => id, newestVersion = async (id) => newestOf(id), later = () => {}, now = () => new Date().toISOString() }) {
  const pages = walkPagesOf({ floors, files });
  const taken = new Set(); // the old drawings
  const takePage = async ({ floor, handle, documentId, plotPages, pageSize }) => {
    const from = plotPages.length === 1 ? pages.get(floor) : null;
    if (!from || from.documentId === documentId) return null;
    const [{ pageNumber, walk: sent }] = plotPages;
    const old = await openDoc(from.documentId);
    const close = async () => { await old.destroy?.(); };
    try {
      const page = pageSize(pageNumber);
      const seen = pageHere(old, from.pageNumber, jobId);
      const walk = page ? sameWayUp(sent, turnFrom(cameTurned(old, from.pageNumber, seen), sent), page) : sent;
      const own = positive(walk?.widthPt) && positive(walk?.heightPt) && sameSize(walk, seen) ? { width: walk.widthPt, height: walk.heightPt } : null;
      const frames = own && page ? { from: { left: 0, top: 0, ...own, page: own }, to: frameOn(walk, page) } : null;
      const step = frames && stepBetween(frames.from, frames.to);
      if (!step) { await close(); return null; }

      const went = bringPage({ old, from: from.pageNumber, handle, to: pageNumber, step });
      const to = { documentId, pageNumber, ...frames, moves: (handle.getMeta(PLAN_MOVES_META) || []).length };
      if (newestOf(from.documentId) === documentId) {
        handle.setMeta(PAGE_FROM_META, { ...to, documentId: from.documentId, fromPage: from.pageNumber });
        await close();
        return null;
      }
      return Object.assign(async () => {
        try {
          leavePage({ old, from: from.pageNumber, went, to });
          const before = old.getMeta(WENT_ON_META);
          const there = handle.getSurveyMarkers() || {};
          old.setMeta(WENT_ON_META, withDevicesGone({ ...before, pages: { ...before?.pages, [from.pageNumber]: to } }, now(),
            Object.keys(went.markers).filter((key) => there[key]).map((key) => [key, documentId, there[key]])));
          await old.drain?.();
          await old.flushSnapshot?.();
          taken.add(from.documentId);
        } finally { await close(); }
      }, { close });
    } catch (error) { await close(); throw error; }
  };
  return Object.assign(takePage, {
    /** The drawings that pages went away from. */
    left: () => [...taken],
    opens: (floor) => pages.has(floor),
    done: async () => {
      for (const documentId of taken) {
        await carryWentOn({ openDoc, documentId, newestOf: newestVersion }).catch((error) => {
          console.warn('[suite] what was done meanwhile waits:', error?.message || error);
          return later(documentId);
        });
      }
    },
  });
}
