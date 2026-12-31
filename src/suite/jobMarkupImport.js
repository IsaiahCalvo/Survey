import {
  buildBoundaryShapeCommitJSON,
  buildFreehandCommitJSON,
  buildLineCommitJSON,
  buildPolyShapeCommitJSON,
} from '../utils/annotationCreationCommit.js';
import { buildNewTextCommitJSON } from '../utils/textEditCommit.js';
import { annotationObjectToCallout, calloutToAnnotationObject } from '../utils/calloutAnnotationBridge.js';
import { SENT_TO_PLOT_META, WALK_DEVICES_META, pageToPoint, stableId } from './walkthruHandoff.js';
import { JOB_MARKUPS_META, PLOT_FIELD_MARK, PLOT_MARK_PIECE, jobMarkupKey } from './jobReturn.js';
import { walkMarkToSurvey } from './walkMarkToSurvey.js';
import { settleFacts } from './markFacts.js';
import { MARK_PARTS, markPrint, partPrints, printTold, sameSpot, surveyMarkups } from './surveyMarkup.js';
import { getAnnotationWorldAABB } from '../utils/svgBoundingBox.js';
import { colourKey } from '../utils/selectionProperties.js';
import {
  MEASURE_PRESETS, MEASURE_SCALES_META_KEY, isValidMeasureScale, metaScaleForPage, nextMeasureScaleMeta,
  normalizeMeasureScaleMeta, pageScaleFromObjects, sameMeasureScale, scaleFromPreset,
} from '../utils/measure/measureScale.js';
import { LAYERS_META_KEY, addLayer, normalizeLayerState } from '../utils/layers.js';

function editableMark(mark, page, pageNumber, id) {
  const points = (Array.isArray(mark.points) ? mark.points : [])
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map((p) => pageToPoint(p.x, p.y, page))
    .filter(Boolean)
    .map(([x, y]) => ({ x, y }));
  if (!points.length) return null;

  const strokeColor = /^#?[0-9a-f]{6}$/i.test(mark.color) ? '#' + mark.color.replace(/^#/, '') : '#ff0000';
  const style = { id, strokeColor, strokeOpacity: 100, strokeWidth: 1, fillColor: 'transparent', fillOpacity: 0 };
  const [start, end] = points;
  const text = mark.text ?? mark.label ?? (mark.shape === 'pin' ? 'Pin' : '');
  switch (mark.shape) {
    case 'line':
    case 'arrow':
      return end && buildLineCommitJSON({ ...style, tool: mark.shape, start, end, minimumLength: 0, arrowheadStyle: 'solidTriangle' });
    case 'polyline':
    case 'polygon':
      return buildPolyShapeCommitJSON({ ...style, tool: mark.shape, points });
    case 'pen':
      return end && buildFreehandCommitJSON({ ...style, tool: 'pen', points });
    case 'rectangle':
    case 'ellipse':
    case 'cloud': {
      if (!end) return null;
      // A drawn round comes as many points on its edge, not as four corners.
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const corners = points.length > 5
        ? { start: { x: Math.min(...xs), y: Math.min(...ys) }, end: { x: Math.max(...xs), y: Math.max(...ys) } }
        : { start, end: points[2] ?? end };
      return buildBoundaryShapeCommitJSON({
        ...style, tool: mark.shape === 'ellipse' ? 'ellipse' : 'rect', ...corners,
        strokeWidth: 0, minimumSize: 0, lineBorderStyle: mark.shape === 'cloud' ? 'cloud' : 'solid',
      });
    }
    case 'text':
    case 'pin':
    case 'note':
      return buildNewTextCommitJSON({
        text, left: start.x, top: start.y, innerWrapWidth: Math.max(48, String(text).length * 9),
        naturalInnerHeight: 20, fill: strokeColor, strokeWidth: 0, autoFit: false,
      });
    case 'callout': {
      if (!end || !text) return null;
      const fraction = ({ x, y }) => ({ x: x / page.width, y: y / page.height });
      return calloutToAnnotationObject({
        id, pageNumber, text, arrowTip: fraction(start), knee: fraction(end),
        textBoxPosition: fraction(points.at(-1)), textBoxWidth: 120 / page.width,
        textBoxHeight: 24 / page.height,
        style: { fontColor: strokeColor, lineColor: strokeColor, borderColor: strokeColor },
      }, page);
    }
    default:
      return null;
  }
}

/**
 * Survey numbers the pins of a series by their order in the file, from the
 * first one's start. A walk that lands as one file a page would then count
 * from the start again on each, so a file that holds only some of a series
 * starts it at the first number it has, and a gap starts a series of its own.
 */
function countersAsNumbered(entries) {
  const series = new Map();
  for (const entry of entries) {
    const counter = entry.mark?.shape === 'counter' ? entry.mark.counter : null;
    if (counter?.seriesId) series.set(counter.seriesId, [...(series.get(counter.seriesId) || []), entry]);
  }
  const changed = new Map();
  for (const [seriesId, pins] of series) {
    let run = null;
    let last = null;
    for (const entry of [...pins].sort((a, b) => a.mark.counter.displayNumber - b.mark.counter.displayNumber)) {
      const { counter } = entry.mark;
      if (last === null || counter.displayNumber !== last + 1) {
        run = { seriesId: last === null ? seriesId : `${seriesId}-${counter.displayNumber}`, seriesStart: counter.displayNumber };
      }
      last = counter.displayNumber;
      changed.set(entry, { ...entry, mark: { ...entry.mark, counter: { ...counter, ...run } } });
    }
  }
  return changed.size ? entries.map((entry) => changed.get(entry) || entry) : entries;
}

/** Ink the eraser left in pieces is one mark: its other pieces ride on the first. One an older file made a mark of its own here (`idHere`) stays one. */
function inkInOnePiece(entries, idHere) {
  const first = new Map(entries.filter(({ mark }) => mark?.style?.ink && mark.id).map((entry) => [`${entry.pageNumber}:${entry.mark.id}`, entry]));
  const more = new Map();
  const rest = entries.filter((entry) => {
    const [, id] = String(entry.mark?.id || '').match(/^(.*):outline:\d+$/) || [];
    const whole = id && entry.mark.style?.ink && first.get(`${entry.pageNumber}:${id}`);
    const own = whole && idHere(entry.mark);
    if (!whole || (own && own !== idHere(whole.mark))) return true;
    more.set(whole, [...(more.get(whole) || []), entry.mark.rings]);
    return false;
  });
  return more.size ? rest.map((entry) => (more.has(entry) ? { ...entry, mark: { ...entry.mark, pieces: more.get(entry) } } : entry)) : rest;
}

/** 1/4" = 1' from paper inches to a real inch, under the name Survey has for it. */
export function scaleFromPaperInches(perRealInch) {
  const paperIn = Number(perRealInch) * 12;
  if (!(paperIn > 0) || !Number.isFinite(paperIn)) return null;
  const preset = MEASURE_PRESETS.find((one) => one.unit === 'ft' && Math.abs(one.paperIn / paperIn - 1) < 0.001);
  if (preset) return scaleFromPreset(preset.id);
  const feet = 1 / paperIn;
  const whole = Math.round(feet);
  const step = [2, 4, 8, 16, 32, 64].find((parts) => Math.abs(Math.round(paperIn * parts) / (paperIn * parts) - 1) < 0.001);
  const label = whole > 1 && !step && Math.abs(whole / feet - 1) < 0.001 ? `1" = ${whole}'`
    : step && paperIn < 1 ? `${Math.round(paperIn * step)}/${step}" = 1'` : `${Math.round(paperIn * 1e4) / 1e4}" = 1'`;
  return { ptPerUnit: paperIn * 72, unit: 'ft', label };
}

/** Each page's plan scale, on a page that has none here. Returns how many were set. */
function importScales(handle, entries) {
  let meta = handle.getMeta(MEASURE_SCALES_META_KEY);
  let count = 0;
  for (const { mark, pageNumber } of entries) {
    const scale = isValidMeasureScale(mark.scale) ? mark.scale : scaleFromPaperInches(mark.inPerRealIn);
    if (!scale || metaScaleForPage(normalizeMeasureScaleMeta(meta), pageNumber)
      || pageScaleFromObjects(handle.getByPage()?.[pageNumber]?.objects)) continue;
    meta = nextMeasureScaleMeta(meta, pageNumber, scale);
    count += 1;
  }
  if (count) handle.setMeta(MEASURE_SCALES_META_KEY, meta);
  return count;
}

/**
 * A size measured at another scale than the page's reads as it was measured, on
 * a scale of its own. The page reads its scale off its newest measurement, so
 * without that it would change every size already on the page.
 */
function onItsOwnScale(object, pageScale) {
  const scale = object.data?.measure?.scale;
  if (!isValidMeasureScale(scale) || !isValidMeasureScale(pageScale) || sameMeasureScale(scale, pageScale)) return object;
  return { ...object, data: { ...object.data, measure: { ...object.data.measure, ownScale: true } } };
}

/** Every word a mark shows: its own text, a callout's, a note's. */
const wordsOf = (value) => (!value || typeof value !== 'object' ? '' : Object.entries(value)
  .map(([key, part]) => (key === 'text' && typeof part === 'string' ? part.trim() : wordsOf(part))).filter(Boolean).join('\n'));

const boxAround = (points) => {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
};
function calloutSpot(object, page) {
  const spot = annotationObjectToCallout(object, page)?.textBoxPosition;
  return { left: (spot?.x || 0) * page.width, top: (spot?.y || 0) * page.height };
}
// A line carries a black Fill that is never drawn, so it would look like any other line.
const paints = (object) => [object?.stroke, /^line$/i.test(object?.type) ? null : object?.fill, ...(object?.objects || []).flatMap(paints)].filter((color) => typeof color === 'string' && color && color !== 'transparent');
const inksOf = (object) => paints(object).map((color) => colourKey(color).split(',').slice(0, 3).join());

// Points on the page: line widths and rounding take up this much.
const SAME_WITHIN = 4;

/**
 * Plot's copy of a walk's mark shows what the mark here shows already: the same
 * words, color, line and spot. The one here stays then, for it holds more: a round is
 * a round, a measured length still measures, a voice note plays (KAL-1055).
 */
function showsTheSame(own, drawn, parts, page) {
  if (wordsOf(own) !== wordsOf(drawn)) return false;
  const [inks, theirs] = [inksOf(own), inksOf(drawn)];
  // A colour of the sender's that isn't here is news, also when a Fill of the two is the same.
  if (inks.length && !theirs.every((ink) => inks.includes(ink))) return false;
  const [thin, thick] = [Number(own.strokeWidth), Number(drawn.strokeWidth)].sort((one, two) => one - two);
  if (thin > 0 && thick - thin > 1 && thick / thin > 1.5) return false;
  const near = (a, b, sides) => sides.every((side) => Math.abs((Number(a[side]) || 0) - (Number(b[side]) || 0)) <= SAME_WITHIN);
  if (own.data?.type === 'callout') return drawn.data?.type === 'callout' && near(calloutSpot(own, page), calloutSpot(drawn, page), ['left', 'top']);
  const a = getAnnotationWorldAABB(own);
  // Words fit a box of their own size in each app; a drawn shape has the same box in both.
  if (wordsOf(own)) return near(a, getAnnotationWorldAABB(drawn), ['left', 'top']);
  if (Array.isArray(own.polygons) && own.polygons.length !== parts.length) return false;
  const points = parts.flatMap((mark) => (mark.points || []).map((p) => pageToPoint(p.x, p.y, page)).filter(Boolean)).map(([x, y]) => ({ x, y }));
  if (!points.length) return false;
  const b = boxAround(points);
  if (own.data?.type !== 'text-markup') return near(a, b, ['left', 'top', 'width', 'height']);
  // A line under words lies in the words' box, from end to end of it: down the box for words that run up or down the page.
  const inside = (at, size) => b[at] >= a[at] - SAME_WITHIN && b[at] + b[size] <= a[at] + a[size] + SAME_WITHIN;
  return inside('left', 'width') && inside('top', 'height') && (near(a, b, ['left', 'width']) || near(a, b, ['top', 'height']));
}

// An id an app made, alone or in one that Plot gave the mark; no two marks have the same by chance.
const MADE_ID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/** The id of the mark this is, or is a piece of. */
const wholeId = (mark) => String(mark?.id || '').replace(PLOT_MARK_PIECE, '');

function inFewLetters(words) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < words.length; at += 1) hash = Math.imul(hash ^ words.charCodeAt(at), 0x01000193);
  return `${words.length.toString(36)}.${(hash >>> 0).toString(36)}`;
}
/** Kept with a mark that has words, so words someone changed here are told from words the sender changed. */
const factsOf = (entry) => (entry?.facts ? { facts: entry.facts } : {});
const wordsKept = (object) => { const words = wordsOf(object); return words ? { words: inFewLetters(words) } : {}; };

/**
 * What the sender says of a mark, in a few letters: where it is and how it looks. Its page id, layer and place in the
 * pile don't count. Kept with each mark (`sent`), so one the sender changed since is told from one only sent again.
 */
function sentPrint({ id: _id, pageId: _page, layer: _layer, groupId: _group, author: _author, createdAt: _made, updatedAt: _changed, untouched: _same, changedHere: _theirs, taken: _taken, factsTaken: _tookFacts, style, ...mark }) {
  const { stackOrder: _order, ...look } = style || {};
  return inFewLetters(JSON.stringify([mark, look], (key, value) => (typeof value === 'number' ? Math.round(value * 1e5) / 1e5 : value)));
}

/**
 * The mark as it is here and as its sender drew it, part by part (MARK_PARTS), kept with its print. The two differ
 * when the one here stayed because it shows the same.
 */
function partsKept(own, drawn, page) {
  const parts = own && partPrints(own, page);
  const sent = drawn === own ? parts : drawn && partPrints(drawn, page);
  if (!parts || !sent) return {};
  return { parts, ...(sent.some((print, at) => print !== parts[at]) ? { sentParts: sent } : {}) };
}

/**
 * The sender's mark with what someone changed here since: a mark the walker moved keeps the colour the crew gave it
 * (KAL-1055). Null when they changed the same part, or nobody can tell.
 */
function mixedMark(mark, own, drawn, entry, page) {
  const [mine, theirs] = [partPrints(own, page), partPrints(drawn, page)];
  if (!entry.parts || !mine || !theirs) return null;
  const sent = entry.sentParts || entry.parts;
  const yours = mine.map((print, at) => print !== entry.parts[at] && print !== theirs[at]);
  if (!yours.includes(true) || !theirs.some((print, at) => !yours[at] && print !== sent[at] && print !== mine[at])) return null;
  const [form, ...more] = surveyMarkups([own], { pageId: '', page });
  // The spot of a pen line of several forms doesn't fit in one mark.
  if (more.length && yours[0]) return null;
  const mixed = { ...mark };
  MARK_PARTS.forEach((part, at) => {
    if (!yours[at]) return;
    const { style, ...rest } = part(form);
    Object.assign(mixed, rest);
    // A part's own style words take the place of the sender's, and the rest of the style stays the sender's.
    if (style) mixed.style = { ...Object.fromEntries(Object.entries(mark.style || {}).filter(([key]) => !(key in (part(mark).style || {})))), ...style };
  });
  // The room round words belongs to the box they came with, or the box shrinks and Plot moves the words (KAL-1055).
  const { padding } = (yours[0] ? form : mark).style || {};
  if (mixed.style && mark.shape === 'text') mixed.style = { ...mixed.style, padding };
  return mixed;
}

/** Plot writes the Tag of a Survey device it has no Block for on its sheet. The device itself is here, so its Tag is not a mark here. */
function deviceStandIns(handle) {
  const start = `${PLOT_FIELD_MARK}survey-marker:`;
  const here = new Set([
    ...Object.entries(handle.getSurveyMarkers?.() || {}).map(([key, marker]) => marker?.suiteId || marker?.id || key),
    ...Object.values(handle.getMeta(WALK_DEVICES_META) || {}).flatMap((devices) => Object.keys(devices)),
  ]);
  return (mark) => String(mark?.id || '').startsWith(start) && here.has(mark.id.slice(start.length));
}

/**
 * The same for a job whose drawings may have started here: Walkthru opens a file from Survey as a new walk, and names
 * each mark after the walk and the id it had here (its import-walkthrough.ts), so a mark that comes back is known.
 * It is known too when that walk went on to Plot, and Plot's job is the first to come back: `walkIds` are its walks.
 */
export async function importReturnedMarkups(input) {
  const { handle, floor, jobId, walkIds = [] } = input;
  const arriving = new Set(floor.markups.flatMap(({ mark }) => [String(mark?.id || ''), wholeId({ id: String(mark?.id || '') })]));
  const ownMarks = new Map();
  const listed = handle.getMeta(JOB_MARKUPS_META) || [];
  const pageOf = new Map(Object.entries(handle.getByPage() || {}).flatMap(([page, entry]) => (entry?.objects || []).map((object) => [String(object?.data?.id || object?.id || ''), Number(page)])));
  // One sent from here and deleted since is still on the list, and stays out.
  for (const { id, sourceId, pageNumber } of listed) if (sourceId && sourceId === id && !pageOf.has(String(id))) pageOf.set(String(id), pageNumber);
  // One that came here in a Plot job goes by the id Plot has for it.
  const fromPlot = listed.filter(({ id, sourceId }) => sourceId && sourceId !== id);
  const throughPlot = [];
  // How each mark drawn here looked when it went, so one changed here since is told from one the walk or Plot changed.
  const asWent = new Map(listed.filter(({ id, sourceId, print }) => print && id === sourceId).map(({ id, print, page, parts, facts }) => [String(id), { print, page, ...(parts ? { parts } : {}), ...(facts ? { facts } : {}) }]));
  await Promise.all(fromPlot.map(async ({ id, sourceId }) => {
    const name = await stableId('kalvoe-mark', jobId, sourceId);
    if (arriving.has(name)) ownMarks.set(name, id);
  }));
  // A duplicated walk or Plot job has the first one's marks, by the same ids. One deleted here since stays out.
  for (const { id, sourceId, jobId: other } of listed) if (other !== jobId && MADE_ID.test(sourceId || '') && arriving.has(sourceId)) ownMarks.set(sourceId, id);
  await Promise.all([...pageOf].filter(([id]) => id).flatMap(([id, pageNumber]) => [
    stableId('kalvoe-mark', jobId, id).then((name) => { if (arriving.has(name)) ownMarks.set(name, id); }),
    ...walkIds.map(async (walkId) => {
      const name = await stableId('kalvoe-mark', walkId, id);
      if (arriving.has(name)) ownMarks.set(name, id);
      if (arriving.has(PLOT_FIELD_MARK + name) && !listed.some((entry) => entry.sourceId === name)) throughPlot.push({ ...asWent.get(id), key: `walk:${name}`, id, jobId: walkId, pageNumber, sourceId: name });
    }),
  ]));
  return importJobMarkups({ ...input, ownMarks, throughPlot });
}

/** @returns {{marks:number, changed:number, scales:number}} how many marks and scales were added, and how many marks the sender changed */
export function importJobMarkups({ floor, ...rest }) {
  const isScale = ({ mark }) => mark?.shape === 'pageScale';
  const scales = importScales(rest.handle, floor.markups.filter(isScale));
  const standsIn = deviceStandIns(rest.handle);
  return { ...importMarks({ ...rest, floor: { ...floor, markups: floor.markups.filter((entry) => !isScale(entry) && !standsIn(entry.mark)) } }), scales };
}

function importMarks({ handle, floor, pageSize, jobId, newId, ownMarks = null, throughPlot = [] }) {
  const byPage = { ...handle.getByPage() };
  const scales = normalizeMeasureScaleMeta(handle.getMeta(MEASURE_SCALES_META_KEY));
  const imported = [...(handle.getMeta(JOB_MARKUPS_META) || []), ...throughPlot];
  const seen = new Set(imported.filter((entry) => entry.jobId === jobId).map((entry) => entry.key));
  // A job file made here and opened again: its marks are still on this very file,
  // on a hidden layer too, and a second copy would lie on top of each. One that
  // sits somewhere else in the job still comes in beside it.
  const here = new Map(Object.values(byPage).flatMap((entry) => (entry?.objects || [])
    .flatMap((object) => [object?.data?.id, object?.id, object?.annotationId].filter(Boolean).map((id) => [String(id), object]))));
  const near = (a, b) => !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) < 0.5;
  const isHere = (mark, object, page) => {
    const id = String(mark.id || '');
    if (/:(run|outline):\d+$/.test(id)) return here.has(id.replace(/:(run|outline):\d+$/, ''));
    const own = here.get(id);
    return Boolean(own) && ((near(own.left, object.left) && near(own.top, object.top)) || sameSpot(own, mark, page));
  };
  const { marks: marksThatWent, prints: printsThatWent } = handle.getMeta(SENT_TO_PLOT_META)?.[jobId] || {};
  const sentMarks = new Set(marksThatWent || []);
  // A mark goes on the layer it was on, by name.
  let layers = handle.getMeta(LAYERS_META_KEY);
  const layerFor = (name) => {
    const wanted = String(name).trim().toLowerCase();
    const found = normalizeLayerState(layers).layers.find((layer) => layer.name.toLowerCase() === wanted);
    if (found) return found.id;
    const added = addLayer(layers, { name });
    layers = added.state;
    return added.layer.id;
  };
  const target = new Set();
  const kept = new Map();
  const partsOf = (mark) => floor.markups.map((entry) => entry.mark).filter((one) => wholeId(one) === mark.id && !/:reading$/.test(one.id));
  let count = 0;
  let changed = 0;
  let renumbered = false;
  const drawnFrom = (mark, { page, pageNumber, linkPage, id }) => {
    // Walkthru says how each mark was painted; Plot's red lines are plain.
    const painted = Boolean(mark.style && typeof mark.style === 'object');
    const drawn = painted ? walkMarkToSurvey(mark, { page, pageNumber, id, linkPage, pageSize }) : editableMark(mark, page, pageNumber, id);
    if (!drawn) return null;
    const object = onItsOwnScale(drawn, pageScaleFromObjects(byPage[pageNumber]?.objects) || metaScaleForPage(scales, pageNumber));
    if (!painted && ['rectangle', 'ellipse', 'cloud'].includes(mark.shape)) object.strokeWidth = 1;
    object.id = id;
    object.data = { ...object.data, id };
    return object;
  };
  // Plot keeps words closer to their box's edge, so a box it draws anew gets the difference here. One the designer
  // left at its own size keeps it, or it would grow at every change (KAL-1055).
  const drawnOver = (own, mark, at) => {
    const boxOf = (one) => surveyMarkups([one], { pageId: '', page: at.page })[0]?.box;
    const [was, now] = [boxOf(own), mark.box].map((box) => (box?.length === 4 ? [Math.hypot((box[1].x - box[0].x) * at.page.width, (box[1].y - box[0].y) * at.page.height), Math.hypot((box[3].x - box[0].x) * at.page.width, (box[3].y - box[0].y) * at.page.height)] : null));
    const kept = was && now && was.every((side, i) => Math.abs(side - now[i]) < 0.5);
    return drawnFrom(kept ? { ...mark, style: { ...mark.style, padding: undefined } } : mark, at);
  };
  const replace = (pageNumber, own, object) => {
    if (own.layerId) object.layerId = own.layerId;
    if (own.data?.groupId) object.data = { ...object.data, groupId: own.data.groupId };
    byPage[pageNumber] = { ...byPage[pageNumber], objects: byPage[pageNumber].objects.map((one) => (one === own ? object : one)) };
    target.add(String(pageNumber));
    changed += 1;
  };
  // Plot took this very look from the field, so what Plot says of the mark now is newer. Each take counts once: the
  // same look given again here later is a new change (KAL-1055).
  const tookThis = (mark, own, page, before) => Boolean(own && mark.taken?.said && mark.taken.at && mark.taken.at !== before)
    && markPrint(own, page) === printTold(mark.taken.said).whole;
  // The marks of this job that were told Plot as changed here, each with the print and the take it came with (plotReturn.js).
  const toldMarks = handle.getMeta(SENT_TO_PLOT_META)?.[jobId]?.told?.marks;
  // A line of a cut pen that its sender took off with a change of the pen (`cut`) comes back under the id it had.
  const cutBack = (at, { mark, pageNumber, linkPage }) => {
    const { cut: _cut, ...entry } = imported[at];
    imported[at] = entry;
    renumbered = true;
    const page = pageSize(pageNumber);
    const objects = byPage[pageNumber]?.objects || [];
    if (!page || objects.some((object) => (object?.data?.id || object?.id) === entry.id)) return;
    const object = drawnFrom(mark, { page, pageNumber, linkPage, id: entry.id });
    if (!object) return;
    byPage[pageNumber] = { ...byPage[pageNumber], objects: [...objects, object] };
    imported[at] = { ...entry, page, sent: sentPrint(mark), print: markPrint(object, page), ...partsKept(object, object, page) };
    target.add(String(pageNumber));
  };
  // The lines of a cut pen that are no longer in the file, though the pen is: erased there, or the cut undone. One
  // someone changed here stays.
  const cutAway = () => {
    const arrived = new Set(floor.markups.map(({ mark }) => String(mark?.id || '')));
    imported.forEach((entry, at) => {
      const pen = String(entry.sourceId || '').replace(/:run:\d+$/, '');
      if (entry.jobId !== jobId || entry.cut || pen === entry.sourceId || !arrived.has(pen) || arrived.has(entry.sourceId)) return;
      const objects = byPage[entry.pageNumber]?.objects || [];
      const own = objects.find((object) => (object?.data?.id || object?.id) === entry.id);
      const cutElsewhere = !own && imported.some((other) => other.cut && other.id === entry.id);
      if (!cutElsewhere && (!own || !entry.print || markPrint(own, entry.page || pageSize(entry.pageNumber)) !== entry.print)) return;
      imported[at] = { ...entry, cut: true };
      renumbered = true;
      if (!own) return;
      byPage[entry.pageNumber] = { ...byPage[entry.pageNumber], objects: objects.filter((object) => object !== own) };
      target.add(String(entry.pageNumber));
    });
  };
  const settle = (at, fields) => {
    const { sentParts: _before, ...entry } = imported[at];
    imported[at] = { ...entry, ...fields };
  };
  // One that came before and that its sender changed since: it changes here too, unless someone changed it here (KAL-1055).
  const asChanged = (at, { mark, pageNumber, linkPage }) => {
    const entry = imported[at];
    const sent = sentPrint(mark);
    const news = mark.taken?.at && mark.taken.at !== entry.taken;
    if (!(entry.print || entry.sent) || entry.pageNumber !== pageNumber || (entry.sent === sent && !news)) return;
    imported[at] = { ...entry, sent, ...(news ? { taken: mark.taken.at } : {}) };
    renumbered = true;
    const page = pageSize(pageNumber);
    const objects = byPage[pageNumber]?.objects || [];
    const own = entry.sent && page && objects.find((object) => (object?.data?.id || object?.id) === entry.id);
    const taken = tookThis(mark, own, entry.page || page, entry.taken);
    if (taken && !mark.changedHere) { settle(at, { print: markPrint(own, page), ...partsKept(own, drawnOver(own, mark, { page, pageNumber, linkPage, id: entry.id }), page) }); return; }
    const object = own && drawnOver(own, mark, { page, pageNumber, linkPage, id: entry.id });
    if (!object) return;
    const print = markPrint(object, page);
    if (print === entry.print && !taken) return;
    // Changed here once more since Plot took it: what was taken tells the new part from the ones that follow Plot.
    const asTaken = news ? printTold(mark.taken.said).parts : null;
    // Told Plot from here, taken there, and put back here since: that is the newer one too, though it looks as it came.
    const putBack = Boolean(asTaken) && JSON.stringify(toldMarks?.[entry.id]) === JSON.stringify([entry.print, entry.taken || '']);
    if (putBack && !taken && !mark.changedHere) {
      // Plot has it just as it was told: nothing comes in, and what was changed here since is told next.
      settle(at, { ...partsKept(own, object, page), print: printTold(mark.taken.said).whole, parts: asTaken });
      return;
    }
    if (!taken && (putBack || markPrint(own, page) !== entry.print)) {
      const held = mark.changedHere ? asTaken : null;
      const mixed = mixedMark(mark, own, object, held ? { parts: held } : entry, page);
      const both = mixed && drawnOver(own, mixed, { page, pageNumber, linkPage, id: entry.id });
      if (both) {
        replace(pageNumber, own, both);
        settle(at, { print, ...partsKept(object, object, page), ...wordsKept(object) });
      } else if (showsTheSame(own, object, partsOf(mark), page)) {
        // Someone changed it here and the sender took that: from here on it follows the sender again.
        settle(at, { print: markPrint(own, page), ...partsKept(own, object, page) });
      } else if (entry.parts) settle(at, { ...(putBack ? { print } : {}), ...partsKept(object, object, page) });
      return;
    }
    replace(pageNumber, own, object);
    settle(at, { print, ...partsKept(object, object, page), ...wordsKept(object) });
  };
  // One drawn here that went to Walkthru and comes back for the first time. The walk says if someone changed it there
  // (`changedHere`); it is then read as any mark its sender changed. From here on it follows the walk (KAL-1055).
  const followWalk = (at, went, { mark, pageNumber, linkPage }) => {
    const page = pageSize(pageNumber);
    const own = went && (byPage[pageNumber]?.objects || []).find((object) => (object?.data?.id || object?.id) === imported[at].id);
    if (!own) return;
    const parts = went.parts || (markPrint(own, page) === went.print ? partPrints(own, page) : null);
    settle(at, { print: went.print, ...(parts ? { parts } : {}), ...factsOf(went) });
    if (mark.changedHere) {
      settle(at, { sent: 'here' });
      asChanged(at, { mark, pageNumber, linkPage });
      return;
    }
    const drawn = parts && drawnOver(own, mark, { page, pageNumber, linkPage, id: imported[at].id });
    const sentParts = drawn && partPrints(drawn, page);
    settle(at, { sent: sentPrint(mark), ...(sentParts?.some((print, part) => print !== parts[part]) ? { sentParts } : {}) });
  };
  // The Note and the Subject of each mark that came, whatever became of its look. Several pieces can be one mark here.
  const settleWords = () => {
    const marks = new Map(floor.markups.map(({ mark }) => [jobMarkupKey(mark), mark]));
    const done = new Set();
    let reworded = 0;
    imported.forEach((entry, at) => {
      const mark = entry.jobId === jobId && !entry.cut ? marks.get(entry.key) : null;
      if (!mark || done.has(entry.id)) return;
      done.add(entry.id);
      const objects = byPage[entry.pageNumber]?.objects || [];
      const now = objects.find((object) => String(object?.data?.id || object?.id || '') === entry.id);
      if (!now) return;
      const { object, kept: said } = settleFacts(here.get(entry.id) || now, now, mark, entry);
      if (JSON.stringify([entry.facts, entry.factsTaken]) !== JSON.stringify([said.facts, said.factsTaken])) {
        imported[at] = { ...entry, ...said };
        renumbered = true;
      }
      if (object === now) return;
      byPage[entry.pageNumber] = { ...byPage[entry.pageNumber], objects: objects.map((one) => (one === now ? object : one)) };
      if (!target.has(String(entry.pageNumber)) || here.get(entry.id) === now) reworded += 1;
      target.add(String(entry.pageNumber));
    });
    return reworded;
  };
  const listedAt = new Map(imported.flatMap((entry, at) => (entry.jobId === jobId ? [[entry.key, at]] : [])));
  for (const { mark, pageNumber, linkPage } of countersAsNumbered(inkInOnePiece(floor.markups, (mark) => imported[listedAt.get(jobMarkupKey(mark))]?.id))) {
    const key = jobMarkupKey(mark);
    if (seen.has(key)) {
      if (imported[listedAt.get(key)]?.cut) cutBack(listedAt.get(key), { mark, pageNumber, linkPage });
      else if (listedAt.has(key)) asChanged(listedAt.get(key), { mark, pageNumber, linkPage });
      continue;
    }
    // The same red line on a sheet Plot renumbered: only its page id is new.
    const earlier = mark.id ? imported.findIndex((entry) => entry.jobId === jobId
      && entry.sourceId === mark.id && entry.pageNumber === pageNumber) : -1;
    if (earlier >= 0) {
      imported[earlier] = { ...imported[earlier], key, pageId: mark.pageId };
      asChanged(earlier, { mark, pageNumber, linkPage });
      seen.add(key);
      renumbered = true;
      continue;
    }
    const page = pageSize(pageNumber);
    if (!page) continue;
    // Drawn here before the drawing went to Walkthru: it stays as it is here, or deleted.
    const own = ownMarks?.get(String(mark.id || '')) || ownMarks?.get(wholeId({ id: String(mark.id || '') }));
    if (own) {
      // One a duplicated job brought before: what the copy changed on it since comes in too.
      const first = imported.filter((entry) => entry.jobId !== jobId && entry.id === own && entry.sourceId === mark.id && entry.print && entry.sent).pop();
      const went = imported.filter((entry) => entry.id === own && entry.sourceId === own && entry.print).pop();
      imported.push({ key, id: own, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id, ...(first ? { print: first.print, ...(first.parts ? { parts: first.parts } : {}), ...(first.sentParts ? { sentParts: first.sentParts } : {}), sent: first.sent, ...factsOf(first) } : {}) });
      seen.add(key);
      renumbered = true;
      if (first) asChanged(imported.length - 1, { mark, pageNumber, linkPage });
      else if (ownMarks.get(String(mark.id || ''))) followWalk(imported.length - 1, went, { mark, pageNumber, linkPage });
      continue;
    }
    // Plot made this sheet from the walk whose file it takes over: its marks are
    // the walk's own, moved with the plan. One deleted here since stays out.
    const walkId = String(mark.id || '').startsWith(PLOT_FIELD_MARK) ? mark.id.slice(PLOT_FIELD_MARK.length) : '';
    // The mark this is a piece of stays as the walk drew it, so its pieces are not needed.
    const whole = PLOT_MARK_PIECE.test(walkId) ? kept.get(wholeId(mark)) : null;
    if (whole) {
      const print = kept.get(`print:${whole}`);
      imported.push({ key, id: whole, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id, ...(print ? { print } : {}) });
      seen.add(key);
      renumbered = true;
      continue;
    }
    // A red line the field drew here, back from Plot: it is on this very page, so it gets Plot's name for it and stays as
    // it is. Only one the designer changed, and the field did not since it went, takes the designer's look. One the field
    // changed after it went has no print, so Plot looks for itself.
    const drawnHere = walkId && !imported.some((entry) => entry.sourceId === walkId)
      ? (byPage[pageNumber]?.objects || []).find((object) => (object?.data?.id || object?.id) === walkId) : null;
    if (drawnHere) {
      const went = printsThatWent?.[walkId];
      const asWent = (Boolean(went?.print) && markPrint(drawnHere, went.page) === went.print) || tookThis(mark, drawnHere, went?.page || page);
      const theirs = asWent && mark.changedHere ? drawnOver(drawnHere, mark, { page, pageNumber, linkPage, id: walkId }) : null;
      const shown = theirs || drawnHere;
      if (theirs) replace(pageNumber, drawnHere, theirs);
      imported.push({ key, id: walkId, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id, sent: sentPrint(mark), ...factsOf(went), ...(mark.taken?.at ? { taken: mark.taken.at } : {}), ...(asWent ? { print: markPrint(shown, page), ...partsKept(shown, theirs || drawnOver(drawnHere, mark, { page, pageNumber, linkPage, id: walkId }), page) } : {}) });
      seen.add(key);
      kept.set(mark.id, walkId);
      renumbered = true;
      continue;
    }
    // One that went to Plot from here and is gone since: the field deleted it. It stays out, and Plot is told.
    if (walkId && sentMarks.has(wholeId({ id: walkId })) && !here.has(wholeId({ id: walkId })) && !imported.some((entry) => entry.sourceId === walkId)) {
      imported.push({ key, id: wholeId({ id: walkId }), jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id });
      seen.add(key);
      renumbered = true;
      continue;
    }
    const fromWalk = walkId ? imported.find((entry) => entry.jobId !== jobId && entry.sourceId === walkId && entry.pageNumber === pageNumber) : null;
    const walkMark = fromWalk ? (byPage[pageNumber]?.objects || []).find((object) => (object?.data?.id || object?.id) === fromWalk.id) : null;
    if (fromWalk && !walkMark) {
      imported.push({ ...fromWalk, key, jobId, pageId: mark.pageId, page, sourceId: mark.id });
      seen.add(key);
      renumbered = true;
      continue;
    }
    const id = walkMark ? fromWalk.id : newId();
    const object = drawnFrom(mark, { page, pageNumber, linkPage, id });
    if (!object || (!walkMark && isHere(mark, object, page))) continue;
    if (typeof mark.layer === 'string' && mark.layer.trim()) object.layerId = layerFor(mark.layer);
    const entry = byPage[pageNumber] || {};
    const objects = entry.objects || [];
    // As the walk brought it, or changed here since? Without a print nobody can tell.
    const asCame = walkMark && fromWalk.print ? markPrint(walkMark, fromWalk.page || page) === fromWalk.print || tookThis(mark, walkMark, fromWalk.page || page) : null;
    const sameWords = walkMark && wordsOf(walkMark) === wordsOf(object);
    // Words changed here and in Plot stay beside each other. Words only Plot changed take the place of the walk's.
    const taking = walkMark && (sameWords || asCame === true);
    // A dash, a Fill or a thickness given here still shows the same to a rough look, and the print tells it.
    // One the designer gave a dash or a Fill in Plot does too, and Plot says so (`changedHere`).
    if (taking && asCame !== false && !(asCame && mark.changedHere) && showsTheSame(walkMark, object, partsOf(mark), page)) {
      const print = markPrint(walkMark, page);
      imported.push({ key, id, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id, print, ...partsKept(walkMark, object, page), sent: sentPrint(mark), ...factsOf(fromWalk) });
      seen.add(key);
      kept.set(mark.id, id);
      kept.set(`print:${id}`, print);
      renumbered = true;
      continue;
    }
    // Moved, drawn another way or given other words here since the walk brought it: it stays so, and Plot is asked.
    if (asCame === false && (sameWords || wordsKept(object).words === fromWalk.words)) {
      const print = markPrint(object, page);
      imported.push({ key, id, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id, print, ...partsKept(object, object, page), sent: sentPrint(mark), ...factsOf(fromWalk) });
      seen.add(key);
      kept.set(mark.id, id);
      kept.set(`print:${id}`, print);
      renumbered = true;
      continue;
    }
    if (walkMark && !taking) { object.id = newId(); object.data = { ...object.data, id: object.id }; }
    if (!taking) count += 1;
    byPage[pageNumber] = { ...entry, objects: taking ? objects.map((one) => (one === walkMark ? { ...object, ...(one.layerId ? { layerId: one.layerId } : {}) } : one)) : [...objects, object] };
    imported.push({ key, id: object.id, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id || id, print: markPrint(object, page), ...partsKept(object, object, page), sent: sentPrint(mark), ...(taking ? factsOf(fromWalk) : {}), ...wordsKept(object) });
    seen.add(key);
    target.add(String(pageNumber));
  }
  cutAway();
  changed += settleWords();
  if (!target.size && !renumbered) return { marks: 0, changed: 0 };
  if (layers !== handle.getMeta(LAYERS_META_KEY)) handle.setMeta(LAYERS_META_KEY, layers);
  if (target.size) handle.applyByPage(byPage, { onlyPages: [...target] });
  handle.setMeta(JOB_MARKUPS_META, imported);
  return { marks: count, changed };
}
