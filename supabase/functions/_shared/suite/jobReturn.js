// A Survey Project that came from a Plot job, sent back as a .kvjob (KAL-758,
// the Survey side of KAL-619; Nightly 'suite').
//
// Plot owns each device's Tag and spot. It reads the file Survey sends back
// and shows what the field changed as suggestions the designer accepts or
// rejects (Plot: `plot job field-changes`, docs/spec/kvjob-return.md). So the
// file is the same package Plot sent, with sourceApp "survey":
//   - each page keeps the pageId and source Plot gave it;
//   - each item keeps its suiteId and carries its Tag, Location and spot now.
//     Its spot stays Plot's own unless the Survey Marker was moved;
//   - a Survey Marker added in the field goes as a new item, on the page of
//     the job it sits on;
//   - red lines go in annotations as { kind: "markup", ... } (a pen stroke
//     with every point, an ellipse as its two box corners), points as page
//     fractions from the top left.
// Matching is by shared id only (suite rules).
//
// A marker that arrived from the job carries `suiteOrigin` (walkthruHandoff.js
// originOf): the page, spot and words it came with, the page size it was
// placed with, and the middle of the marker then. That is what tells a move
// from no move.
//
// Pure apart from jszip, so the Node tests run it as it is.

import JSZip from 'jszip';
import { collectNodePlainNote, copyKey, leftOutHere } from './walkthruHandoff.js';
import { JOB_FORMAT } from './jobPackage.js';
import { namesByCategory, pickedCategory } from './categoryChange.js';
import { stepWords } from './stepWords.js';
import { isWaitingMarker } from './waitingDevices.js';
import { historyAnnotationBox } from '../utils/historyGeometry.js';
import { createInkPathAffine } from '../utils/inkGeometryTransform.js';

// A marker this far (page points) from where it arrived was moved.
const MOVE_PT = 1;
const MAX_CHECKLIST_ANSWERS = 200;
const MAX_CHECKLIST_TEXT = 1000;

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const list = (value) => (Array.isArray(value) ? value : []);
const clamp01 = (n) => Math.min(1, Math.max(0, Number(n.toFixed(8))));

export const JOB_MARKUPS_META = 'suite.jobMarkups';
// What Plot calls a mark another app drew, before that app's own id (Plot field-changes.ts).
export const PLOT_FIELD_MARK = 'field-mark-';
// Plot draws one of those as more of its own at times: ink in pieces, words marked on two lines, a measurement's reading.
export const PLOT_MARK_PIECE = /:(outline|line|reading)(:\d+)?$/;

// A document another Plot job brought in has page ids of its own (both jobs have a B01).
const fromThisJob = (doc, manifest) => {
  const jobId = clean(manifest?.job?.suiteJobId);
  return !jobId || !doc?.plotJob?.jobId || doc.plotJob.jobId === jobId;
};

export function jobMarkupKey(mark) {
  return JSON.stringify([mark.pageId, clean(mark.id) || [mark.shape, mark.points, mark.text ?? mark.label]]);
}

function importedJobMarkups(doc, manifest) {
  const jobId = clean(manifest?.job?.suiteJobId);
  return list(doc?.importedMarkups).filter((entry) => entry.jobId === jobId);
}

/**
 * The words of a marker's checklist item, from the Project's templates: the
 * marker's own Module first, then any Module with its Category. Without it the
 * return labels answers with item ids ("ho-cl1: true"), which mean nothing to
 * the designer in Plot (#2370).
 */
export function checklistLabelsFrom(templates) {
  const same = (a, b) => a != null && b != null && String(a) === String(b);
  const modulesOf = (t) => t?.modules || t?.spaces || t?.config?.modules || t?.config?.spaces || [];
  const stepsOf = (marker) => {
    if (!marker) return [];
    const modules = list(templates).flatMap((template) => list(modulesOf(template)));
    const ordered = [...modules.filter((m) => same(m?.id, marker.moduleId)), ...modules.filter((m) => !same(m?.id, marker.moduleId))];
    return ordered.map((module) => list(module?.categories || module?.cats).find((c) => same(c?.id, marker.categoryId)))
      .map((category) => list(category?.checklist || category?.items).filter((it) => it && typeof it === 'object'));
  };
  const labelOf = (marker, itemId) => {
    for (const steps of stepsOf(marker)) {
      const item = steps.find((it) => same(it.id, itemId));
      const text = item ? stepWords(item) : '';
      if (text) return text;
    }
    return null;
  };
  /** Whether these Templates have this marker's checklist, so a step not in it was deleted. */
  labelOf.has = (marker) => stepsOf(marker).some((steps) => steps.length > 0);
  return labelOf;
}

const GONE_STEP = 'A step no longer in the Template';

/**
 * The words for a drawing's answers. A drawing keeps the version of the Template it was filled in with (`versions`),
 * so the crew's words come first. An answer to a step deleted since says so, never the step's id.
 */
export function checklistWords(labelOf = () => null, versions) {
  const own = checklistLabelsFrom(versions);
  const step = (marker, id) => own(marker, id) || labelOf(marker, id) || clean(marker?.checklistResponses?.[id]?.label) || null;
  const wordsOf = (marker, id) => step(marker, id)
    || (own.has(marker) || labelOf.has?.(marker) || isWaitingMarker(marker) ? GONE_STEP : null);
  /** The step's own words, or null when it is gone: for a photo taken for it. */
  wordsOf.step = step;
  return wordsOf;
}

export function fieldEvidence(marker, labelOf = () => null) {
  const notes = clean(typeof marker.note === 'string' ? marker.note : marker.note?.text) || clean(marker.notes);
  const description = clean(marker.description);
  const checklistAnswers = [];
  for (const [id, response] of Object.entries(marker.checklistResponses || {})) {
    const value = response?.selection;
    if (typeof value === 'number' ? !Number.isFinite(value)
      : typeof value !== 'boolean' && (typeof value !== 'string' || value === '')) continue;
    checklistAnswers.push({
      id,
      // A device that waits for a Category has no checklist here, so its answers bring their own words.
      label: (labelOf(marker, id) || clean(response.label) || id).slice(0, MAX_CHECKLIST_TEXT),
      selection: typeof value === 'string' ? value.slice(0, MAX_CHECKLIST_TEXT) : value,
    });
    if (checklistAnswers.length === MAX_CHECKLIST_ANSWERS) break;
  }
  const checklist = clean(marker.checklist) || clean(marker.checklist?.summary)
    || checklistAnswers.map(({ label, selection }) => `${label}${/[?:]$/.test(label) ? '' : ':'} ${selection}`).join('; ');
  return {
    ...(notes ? { notes } : {}),
    ...(description ? { description } : {}),
    ...(checklist ? { checklist } : {}),
    ...(checklistAnswers.length ? { checklistAnswers } : {}),
  };
}

function normalizeRotation(value) {
  const n = ((Math.round(Number(value) / 90) * 90) % 360 + 360) % 360;
  return Number.isFinite(n) ? n : 0;
}

/**
 * The page spot (0-1 from the top left of the page as drawn) of a point in
 * page points, for a page of this size: the reverse of pageToPoint.
 */
export function pointToPage(px, py, page) {
  const w = Number(page?.width);
  const h = Number(page?.height);
  if (![px, py, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const rotation = normalizeRotation(page?.rotation);
  const sideways = rotation === 90 || rotation === 270;
  const natW = sideways ? h : w;
  const natH = sideways ? w : h;
  let nx;
  let ny;
  switch (rotation) {
    case 90: nx = py; ny = natH - px; break;
    case 180: nx = natW - px; ny = natH - py; break;
    case 270: nx = natW - py; ny = px; break;
    default: nx = px; ny = py;
  }
  const x = nx / natW;
  const y = ny / natH;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

const centerOf = (bounds) => {
  const x = Number(bounds?.x);
  const y = Number(bounds?.y);
  const w = Number(bounds?.width);
  const h = Number(bounds?.height);
  return [x, y, w, h].every(Number.isFinite) ? { x: x + w / 2, y: y + h / 2 } : null;
};

/** Where an arrived marker sits now, as the job's spot: Plot's own unless it moved. */
function spotNow(marker, origin) {
  const sent = { x: Number(origin.x), y: Number(origin.y) };
  if (!Number.isFinite(sent.x) || !Number.isFinite(sent.y)) return null;
  const now = centerOf(marker.bounds);
  const then = origin.center;
  if (!now || !then || Math.hypot(now.x - then.x, now.y - then.y) <= MOVE_PT) return { spot: sent, moved: false };
  // Move Plot's own spot by what the marker moved, so a marker drawn on the
  // Tag's outline still says where Plot's device point is.
  const a = pointToPage(then.x, then.y, origin.page);
  const b = pointToPage(now.x, now.y, origin.page);
  if (!a || !b) return { spot: sent, moved: false };
  const x = sent.x + (b.x - a.x);
  const y = sent.y + (b.y - a.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { spot: sent, moved: false };
  return { spot: { x: clamp01(x), y: clamp01(y) }, moved: true };
}

const PLACES = ['building', 'wing', 'floor'];

/**
 * Which of the job's items a marker is, and its key. Copies share their shared id (SUITE-RULES), so among those it is
 * the one it came from: by Plot's own id for it, else by the page and Tag it came with. Null when nothing says.
 */
export function deviceKeys(items) {
  const byId = new Map();
  for (const item of list(items)) {
    const id = clean(item?.suiteId);
    if (id) byId.set(id, [...(byId.get(id) || []), item]);
  }
  const shared = (id) => (byId.get(id)?.length || 0) > 1;
  const keyOf = (item) => (shared(clean(item?.suiteId)) ? copyKey(clean(item.suiteId), clean(item.source?.nativeId) || `${item.pageId} ${item.tag}`) : clean(item?.suiteId));
  const itemOf = (suiteId, marker) => {
    const all = byId.get(suiteId) || [];
    if (!shared(suiteId)) return all[0] || null;
    const { suiteOrigin: origin, suiteWalkBaseline: base } = marker;
    // One whose own copy is gone from the job is none of the others, though one may stand on its page now.
    if (base?.from && all.every((item) => clean(item.source?.nativeId))) return all.find((item) => clean(item.source.nativeId) === base.from) || null;
    const there = all.filter((item) => origin?.pageId && item.pageId === origin.pageId);
    const named = there.length > 1 ? there.filter((item) => item.tag === (base?.name ?? origin.tag)) : there;
    return named.length === 1 ? named[0] : null;
  };
  return { shared, keyOf, itemOf };
}

/**
 * The package to send back.
 * @param {object} input
 * @param {object} input.manifest  the package.json Plot sent
 * @param {Array<{documentId?:string, markers:Record<string,object>}>} input.documents
 *   the Survey Markers of each document in the Project
 * @param {(marker:object)=>({categoryName?:string|null, typeName?:string|null}|null)} [input.libraryOf]
 *   the Category and Category Type names of a marker made in the field
 * @param {Array<object>} [input.markups]  red lines, already in the job's markup shape
 * @param {Set<string>} [input.keptMarkups]  the job's own marks still on their pages (keptJobMarkups)
 * @param {Map<string,{suiteId:string, tag:string, pageId:string, nativeId?:string}>} [input.removed]  the job's devices the field deleted (deletedJobDevices)
 * @param {string} [input.now]
 * @returns {{ manifest: object, counts: { moved:number, retagged:number, relocated:number, added:number, unchanged:number, notInSurvey:number, markups:number, notPlaced:number } }}
 */
export function buildReturnManifest({ manifest, documents: projectDocuments = [], libraryOf = () => null, checklistLabelOf = () => null, markups = [], keptMarkups = new Set(), removed = new Map(), now = new Date().toISOString() }) {
  if (manifest?.format !== JOB_FORMAT) throw new Error('This is not a Kal Voe job file.');
  const documents = list(projectDocuments).filter((doc) => fromThisJob(doc, manifest));
  const items = list(manifest.items);
  const { shared, keyOf, itemOf } = deviceKeys(items);
  const counts = { moved: 0, retagged: 0, relocated: 0, added: 0, unchanged: 0, notInSurvey: 0, markups: 0, notPlaced: 0 };

  // Each page of each document that holds an arrived marker (or matches a page
  // of the job file by sibling file / document name) maps to its job page (#1594).
  const pageOf = jobPagesOf(documents, manifest);

  const back = new Map();
  const cameAs = namesByCategory(documents);
  const added = [];
  for (const doc of documents) {
    const wordsOf = checklistWords(checklistLabelOf, doc?.versions);
    for (const [key, marker] of Object.entries(doc?.markers || {})) {
      if (!marker) continue;
      const suiteId = clean(marker.suiteId) || clean(marker.id) || clean(key);
      const sent = suiteId ? itemOf(suiteId, marker) : null;
      if (!sent && shared(suiteId)) continue;
      if (sent) {
        // One real device: the first marker that is it speaks for it.
        if (back.has(keyOf(sent))) continue;
        const origin = marker.suiteOrigin && marker.suiteOrigin.pageId === sent.pageId ? marker.suiteOrigin : null;
        const at = pageOf.get(`${doc.documentId || ''}\0${marker.pageNumber}`);
        const center = centerOf(marker.bounds);
        const otherPage = origin && at && at.pageId !== sent.pageId && center ? pointToPage(center.x, center.y, at.page) : null;
        const where = otherPage
          ? { pageId: at.pageId, spot: { x: clamp01(otherPage.x), y: clamp01(otherPage.y) }, moved: true }
          : origin ? spotNow(marker, origin) : null;
        const tag = clean(marker.name) || sent.tag;
        const location = clean(marker.location);
        const evidence = fieldEvidence(marker, wordsOf);
        const evidenceNow = { ...evidence };
        // Keep the original wire values when the displayed text was untouched.
        if (evidence.notes === collectNodePlainNote({ notes: sent.notes })) delete evidence.notes;
        if (evidence.description === clean(sent.description)) delete evidence.description;
        const describedNoMore = !evidenceNow.description && clean(marker.suiteWalkBaseline?.description) && clean(sent.description);
        const item = {
          ...sent,
          ...evidence,
          tag,
          ...(where?.pageId ? { pageId: where.pageId } : {}),
          ...(where ? { position: where.spot } : {}),
        };
        if (describedNoMore) delete item.description;
        if (location) item.location = location;
        else delete item.location;
        // What the note and the answers were when Plot last sent them, so Plot changes only what this person changed
        // and keeps what someone else sent it since.
        const had = marker.suiteWalkBaseline;
        delete item.was;
        delete item.taken;
        delete item.walk;
        // The words the walk brought here by itself, over Plot's. Plot hears them from the walk too.
        if (had?.walk?.brought) item.walkSaid = had.walk.brought;
        if (had?.answers && typeof had.note === 'string') {
          const now = Object.fromEntries((evidenceNow.checklistAnswers || []).map(({ id, selection }) => [id, selection]));
          const changed = (evidenceNow.notes || '') !== had.note.trim() || clean(evidenceNow.description) !== clean(had.description)
            || [...Object.keys(now), ...Object.keys(had.answers)].some((id) => now[id] !== had.answers[id]);
          if (changed) item.was = { notes: had.note, answers: had.answers };
          for (const key of ['notes', 'checklist', 'checklistAnswers']) {
            const value = changed ? evidenceNow[key] : sent[key];
            if (value !== undefined) item[key] = value;
            else delete item[key];
          }
        }
        const picked = pickedCategory(marker, libraryOf, cameAs);
        if (picked) item.library = picked;
        // A Building, Wing or Floor goes back only when the field changed it.
        const base = marker.suiteWalkBaseline;
        for (const key of PLACES) {
          const now = clean(marker[key]);
          if (!base || !Object.prototype.hasOwnProperty.call(base, key) || (now || null) === (clean(base[key]) || null)) continue;
          if (now) item[key] = now;
          // Cleared here. Plot keeps the Building and the Floor with its sheet, so only a Wing can go.
          else if (key === 'wing') item.wing = null;
        }
        const moved = Boolean(where?.moved);
        const retagged = tag !== sent.tag;
        const relocated = (location || null) !== (clean(sent.location) || null);
        if (moved) counts.moved += 1;
        if (retagged) counts.retagged += 1;
        if (relocated) counts.relocated += 1;
        if (!moved && !retagged && !relocated && !picked) counts.unchanged += 1;
        back.set(keyOf(sent), item);
        continue;
      }
      // Made in the field: a new device on the job page it sits on.
      if (!clean(marker.libraryEntryId) && !libraryOf(marker)?.categoryName) continue;
      const at = pageOf.get(`${doc.documentId || ''}\0${marker.pageNumber}`);
      const center = centerOf(marker.bounds);
      const spot = at && center ? pointToPage(center.x, center.y, at.page) : null;
      if (!spot) { counts.notPlaced += 1; continue; }
      const names = libraryOf(marker) || {};
      added.push({
        suiteId,
        ...fieldEvidence(marker, wordsOf),
        tag: clean(marker.name) || '',
        library: {
          ...(clean(marker.libraryEntryId) ? { categoryEntryId: clean(marker.libraryEntryId) } : {}),
          ...(clean(marker.libraryTypeEntryId) ? { typeEntryId: clean(marker.libraryTypeEntryId) } : {}),
          categoryName: clean(names.categoryName) || '',
          ...(clean(names.typeName) ? { typeName: clean(names.typeName) } : {}),
        },
        pageId: at.pageId,
        position: { x: clamp01(spot.x), y: clamp01(spot.y) },
        ...(clean(marker.building) ? { building: clean(marker.building) } : {}),
        ...(clean(marker.wing) ? { wing: clean(marker.wing) } : {}),
        ...(clean(marker.floor) ? { floor: clean(marker.floor) } : {}),
        ...(clean(marker.location) ? { location: clean(marker.location) } : {}),
        mediaIds: [],
        source: { app: 'survey', nativeId: String(marker.id || key), version: 1 },
      });
      counts.added += 1;
    }
  }

  // A device Survey doesn't have (left out of the Module, say) goes back as
  // Plot sent it, so it never reads as removed.
  const outItems = items.filter((item) => !leftOutHere(removed, clean(item?.suiteId), clean(item?.source?.nativeId))).map((item) => {
    const key = keyOf(item);
    if (key && back.has(key)) return back.get(key);
    counts.notInSurvey += 1;
    return item;
  });
  const pageIds = new Set(list(manifest.pages).map((p) => clean(p?.pageId)).filter(Boolean));
  const importedKeys = new Set(documents.flatMap((doc) => importedJobMarkups(doc, manifest).map((entry) => entry.key)));
  const seen = new Set();
  const annotations = [];
  const inspectedMarkups = new Map();
  for (const mark of list(manifest.annotations)) {
    if (mark?.kind !== 'markup' || !importedKeys.has(jobMarkupKey(mark))) {
      annotations.push(mark);
      continue;
    }
    const id = clean(mark.id);
    const pageId = clean(mark.pageId);
    if (id && pageIds.has(pageId)) {
      inspectedMarkups.set(JSON.stringify([pageId, id]), { pageId, id });
    }
  }
  for (const mark of annotations) {
    if (mark?.kind === 'markup' && clean(mark.id)) seen.add(jobMarkupKey(mark));
  }
  const outMarkups = list(markups).filter((mark) => {
    if (!mark || !pageIds.has(mark.pageId)) return false;
    if (!clean(mark.id)) return true;
    const key = jobMarkupKey(mark);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  counts.markups = outMarkups.length;
  // Plot deletes a mark it can look for and not find: name only the ones that came back or are gone.
  const inspected = [...inspectedMarkups.values()].filter((mark) => {
    const key = jobMarkupKey(mark);
    return seen.has(key) || !keptMarkups.has(key);
  });

  return {
    manifest: {
      ...manifest,
      sourceApp: 'survey',
      exportedAt: now,
      items: [...outItems, ...added],
      annotations: [...annotations, ...outMarkups],
      inspectedMarkups: inspected,
      ...(removed.size ? { removed: [...removed.values()].map(({ suiteId, tag, pageId, nativeId }) => ({ suiteId, tag, pageId, ...(nativeId ? { nativeId } : {}) })) } : {}),
    },
    counts,
  };
}

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const typeOf = (a) => String(a?.type || a?.data?.type || a?.pdfAnnotationType || '').toLowerCase();
const toolOf = (a) => String(a?.tool || a?.data?.tool || '').toLowerCase();
const textOf = (a) => clean(a?.text) || clean(a?.data?.text) || clean(a?.contents) || null;
const toHex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
function parseCssColor(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /^(transparent|none)$/i.test(trimmed)) return null;
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^#[0-9a-f]{8}$/i.test(trimmed)) {
    if (parseInt(trimmed.slice(7, 9), 16) === 0) return null;
    return trimmed.slice(0, 7).toLowerCase();
  }
  const rgb = trimmed.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
    if (!Number.isFinite(alpha) || alpha <= 0) return null;
    return `#${toHex2(Number(rgb[1]))}${toHex2(Number(rgb[2]))}${toHex2(Number(rgb[3]))}`;
  }
  return null;
}
const colorOf = (a) => {
  for (const candidate of [a?.stroke, a?.data?.stroke, a?.color, a?.fill, a?.data?.fill]) {
    const hex = parseCssColor(candidate);
    if (hex) return hex;
  }
  return null;
};

function rotatePoint(px, py, cx, cy, angle) {
  if (!angle) return [px, py];
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    cx + (px - cx) * cos - (py - cy) * sin,
    cy + (px - cx) * sin + (py - cy) * cos,
  ];
}

function centerlinePointRuns(a) {
  const toValid = (pts) => (Array.isArray(pts) ? pts : [])
    .map((p) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : { x: Number(p?.x), y: Number(p?.y) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (Array.isArray(a.paperCenterlineRuns) && a.paperCenterlineRuns.length > 0) {
    const runs = a.paperCenterlineRuns.map(toValid).filter((run) => run.length >= 2);
    if (runs.length > 0) {
      const affine = createInkPathAffine(a, a.path, { centerline: runs.flat() });
      return runs.map((run) => run.map((p) => {
        const mapped = affine.point(p);
        return [mapped.x, mapped.y];
      }));
    }
  }
  if (Array.isArray(a.paperCenterline)) {
    const pts = toValid(a.paperCenterline);
    if (pts.length >= 2) {
      const affine = createInkPathAffine(a, a.path, { centerline: pts });
      return [pts.map((p) => {
        const mapped = affine.point(p);
        return [mapped.x, mapped.y];
      })];
    }
  }
  return null;
}

// A mark's points in page units: a line's two ends, a polyline's or
// polygon's corners, a pen stroke's path points, else its box's corners.
function markPoints(a, type) {
  const left = num(a.left);
  const top = num(a.top);
  if (Array.isArray(a.path)) {
    // Every point of the stroke, curves walked in a few steps, so Plot draws
    // the same freehand shape (two points would be a straight line).
    const raw = [];
    let at = null;
    const steps = 4;
    for (const seg of a.path) {
      if (!Array.isArray(seg) || seg.length < 3) continue;
      const nums = seg.slice(1).map(Number);
      if (!nums.every(Number.isFinite)) continue;
      const cmd = String(seg[0]).toUpperCase();
      if (cmd === 'Q' && at && nums.length >= 4) {
        const [cx, cy, x, y] = nums;
        for (let i = 1; i <= steps; i += 1) {
          const s = i / steps;
          const u = 1 - s;
          raw.push([u * u * at[0] + 2 * u * s * cx + s * s * x, u * u * at[1] + 2 * u * s * cy + s * s * y]);
        }
        at = [x, y];
      } else if (cmd === 'C' && at && nums.length >= 6) {
        const [c1x, c1y, c2x, c2y, x, y] = nums;
        for (let i = 1; i <= steps; i += 1) {
          const s = i / steps;
          const u = 1 - s;
          raw.push([
            u * u * u * at[0] + 3 * u * u * s * c1x + 3 * u * s * s * c2x + s * s * s * x,
            u * u * u * at[1] + 3 * u * u * s * c1y + 3 * u * s * s * c2y + s * s * s * y,
          ]);
        }
        at = [x, y];
      } else {
        at = [nums[nums.length - 2], nums[nums.length - 1]];
        raw.push(at);
      }
    }
    if (!raw.length) return [];
    const affine = createInkPathAffine(a, a.path);
    return raw.map(([x, y]) => {
      const mapped = affine.point(x, y);
      return [mapped.x, mapped.y];
    });
  }
  if (Array.isArray(a.points) && a.points.length > 1) {
    const sx = num(a.scaleX, 1);
    const sy = num(a.scaleY, 1);
    const offX = num(a.pathOffset?.x);
    const offY = num(a.pathOffset?.y);
    const angle = num(a.angle);
    const mapped = a.points.map((p) => {
      const px = Array.isArray(p) ? num(p[0]) : num(p?.x);
      const py = Array.isArray(p) ? num(p[1]) : num(p?.y);
      return [left + sx * (px - offX), top + sy * (py - offY)];
    });
    if (!angle) return mapped;
    const xs = mapped.map((p) => p[0]);
    const ys = mapped.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    return mapped.map(([x, y]) => rotatePoint(x, y, cx, cy, angle));
  }
  if ((type.includes('line') || type === 'arrow') && [a.x1, a.y1, a.x2, a.y2].every((v) => Number.isFinite(Number(v)))) {
    const centerX = left + num(a.width) / 2;
    const centerY = top + num(a.height) / 2;
    const angle = num(a.angle);
    const p1 = rotatePoint(centerX + num(a.x1), centerY + num(a.y1), centerX, centerY, angle);
    const p2 = rotatePoint(centerX + num(a.x2), centerY + num(a.y2), centerX, centerY, angle);
    return [p1, p2];
  }
  const box = historyAnnotationBox(a);
  if (!box || !(box.width > 0 || box.height > 0)) return [];
  // An ellipse goes as its box's two corners; Plot draws the ring.
  if (type.includes('ellipse') || type.includes('circle')) return [[box.x, box.y], [box.x + box.width, box.y + box.height]];
  return [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]];
}

function markShape(a, type) {
  const tool = toolOf(a);
  const head = clean(a?.data?.arrowheadStyle);
  if (type === 'arrow' || tool === 'arrow' || a?.data?.arrowEnd || a?.arrowEnd || (head && head.toLowerCase() !== 'none')) return 'arrow';
  if (type.includes('cloud') || num(a?.data?.pdfCloudIntensity) > 0) return 'cloud';
  if (type.includes('text') || type.includes('callout') || type.includes('note')) return 'text';
  if (type.includes('image')) return 'image';
  if (type.includes('ellipse') || type.includes('circle')) return 'ellipse';
  if (type.includes('polygon')) return 'polygon';
  if (type.includes('polyline')) return 'polyline';
  if (type.includes('line')) return 'line';
  if (Array.isArray(a.path) || Array.isArray(a.paperCenterline) || type.includes('pen') || type.includes('ink') || type.includes('path')) return 'pen';
  return 'rectangle';
}

/**
 * One page's red lines as the job's markup: the page's drawn marks (not
 * Survey Markers, not highlights), points as page fractions.
 * @param {Array<object>|{objects?:Array<object>}} annotations  the page's marks (or getByPage() entry), in page units
 * @param {{pageId:string, page:{width:number,height:number,rotation?:number}, author?:string|null}} at
 */
// A PDF link box (Plot prints each Typical code as a link to its detail
// Sheet; Survey loads it as an imported Link annotation) is not a mark anyone
// drew in the field, so it never goes back as a red line (#2369).
// A highlight over text is a box of the same kind; highlights stay out.
function isLinkOrTextHighlight(a) {
  const kinds = [a?.pdfAnnotationType, a?.data?.pdfAnnotationType, a?.exportType, a?.data?.markupType]
    .map((kind) => String(kind || '').toLowerCase());
  const link = a?.data?.link;
  return kinds.includes('link') || kinds.includes('highlight') || (Boolean(link) && typeof link === 'object');
}

export function markupsFromPage(annotations, { pageId, page, author = null, sent = null }) {
  const out = [];
  const items = Array.isArray(annotations) ? annotations : list(annotations?.objects);
  for (const a of items) {
    if (!a || a.deleted || a.hidden || isLinkOrTextHighlight(a)) continue;
    const type = typeOf(a);
    const tool = toolOf(a);
    if (!type || type.includes('surveymarker') || type.includes('marker') || type.includes('highlight') || type.includes('measure')) continue;
    // A highlighter stroke or a picture stays in the field, unless the job sent it: then what the crew did to it goes back as with any mark.
    if ((tool.includes('highlight') || type.includes('image')) && !sent?.has(clean(a.data?.id) || clean(a.id) || clean(a.annotationId))) continue;
    const callout = typeOf(a.data) === 'callout' ? a.data.legacyCallout : null;
    const shape = callout ? 'callout' : markShape(a, type);
    const calloutPoints = callout && [callout.arrowTip, callout.knee, callout.textBoxPosition]
      .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
      .filter((p, i, points) => i !== 1 || points.length !== 3 || p.x !== points[2].x || p.y !== points[2].y)
      .map((p) => [p.x * page.width, p.y * page.height]);
    const pointSets = shape === 'pen' ? (centerlinePointRuns(a) || [markPoints(a, type)]) : [calloutPoints || (shape === 'text' ? [[num(a.left), num(a.top)]] : markPoints(a, type))];
    const text = callout ? clean(callout.text) : shape === 'text' ? textOf(a) : null;
    const color = callout ? parseCssColor(callout.style?.lineColor || callout.style?.borderColor)
      : (shape === 'text' && parseCssColor(a.fill)) || colorOf(a);
    const id = clean(a.data?.id) || clean(a.id) || clean(a.annotationId);
    const who = clean(a.author) || clean(a.data?.author) || clean(author);
    const when = clean(a.createdAt) || clean(a.data?.createdAt);
    for (const [index, rawPoints] of pointSets.entries()) {
      const points = rawPoints
        .map(([x, y]) => pointToPage(x, y, page))
        .filter(Boolean)
        .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
      if (!points.length) continue;
      const mark = { kind: 'markup', shape, pageId, points };
      if (id) mark.id = index === 0 ? id : id + ':run:' + index;
      if (text) mark.text = text;
      if (color) mark.color = color;
      if (who) mark.author = who;
      if (when) mark.createdAt = when;
      out.push(mark);
    }
  }
  return out;
}

const normDocName = (value) => String(value || '').trim().replace(/\.pdf$/i, '').toLowerCase();

function manifestFileGroups(manifest) {
  const pages = list(manifest?.pages).filter((p) => clean(p?.pageId));
  if (!pages.length) return [];
  const byFile = new Map();
  for (const page of pages) {
    const file = clean(page.file) || `pages/${clean(page.pageId)}.pdf`;
    const group = byFile.get(file) || [];
    group.push(page);
    byFile.set(file, group);
  }
  const jobName = clean(manifest?.job?.name) || 'Job file';
  const fileCount = byFile.size;
  return [...byFile.entries()].map(([file, rawGroup]) => {
    const ordered = Number.isInteger(rawGroup[0]?.pageIndex) && rawGroup.every((p) => Number.isInteger(p.pageIndex))
      ? [...rawGroup].sort((a, b) => a.pageIndex - b.pageIndex)
      : rawGroup;
    const first = ordered[0];
    const baseFile = file.replace(/^.*\//, '');
    const floorName = clean(first?.title) || clean(first?.floor) || baseFile.replace(/\.pdf$/i, '');
    const uploadName = fileCount > 1 && floorName && floorName !== jobName
      ? `${jobName} - ${floorName}`
      : jobName;
    const names = new Set([normDocName(uploadName), normDocName(baseFile)]);
    if (ordered.length === 1) {
      if (floorName) names.add(normDocName(floorName));
      if (clean(first?.pageId)) names.add(normDocName(first.pageId));
    }
    names.delete('');
    return { file, pages: ordered, names };
  });
}

// Decode each source PDF once. A missing or unreadable source still has the
// manifest dimensions as a fallback for older packages.
const returnPageSize = Symbol('returnPageSize');

export async function withReturnPageSizes(manifest, readPages) {
  const sizes = new Map();
  for (const group of manifestFileGroups(manifest)) {
    const pages = await readPages(group.file);
    group.pages.forEach((page, index) => sizes.set(page.pageId, pages?.[index]));
  }
  return { ...manifest, pages: list(manifest.pages).map((page) => {
    const size = sizes.get(page.pageId);
    if (!size) return page;
    return { ...page, [returnPageSize]: size };
  }) };
}

function fallbackPageSize(page, doc, pageNumber) {
  const fromDoc = doc?.pageSizes?.[pageNumber];
  if (fromDoc && Number(fromDoc.width) > 0 && Number(fromDoc.height) > 0) return fromDoc;
  if (page?.[returnPageSize]) return page[returnPageSize];
  const width = Number(page?.widthPt);
  const height = Number(page?.heightPt);
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    ? { width, height, rotation: normalizeRotation(page?.rotation) }
    : null;
}

/**
 * The job page (and the size it was placed at) each document page is, from the
 * markers that arrived on it, plus any remaining manifest pages matched by
 * sibling multi-page file or exact uploaded document name (#1594).
 */
export function jobPagesOf(projectDocuments, manifest = null) {
  const documents = list(projectDocuments).filter((doc) => fromThisJob(doc, manifest));
  const pages = new Map();
  const docOriginPageIds = new Map();
  for (const doc of list(documents)) {
    const docId = doc?.documentId || '';
    for (const entry of importedJobMarkups(doc, manifest)) {
      pages.set(`${docId}\0${entry.pageNumber}`, { documentId: docId, ...entry });
      if (!docOriginPageIds.has(docId)) docOriginPageIds.set(docId, new Set());
      docOriginPageIds.get(docId).add(entry.pageId);
    }
    for (const entry of list(doc?.plotJob?.pages)) {
      if (!clean(entry?.pageId) || !entry.page) continue;
      pages.set(`${docId}\0${entry.pageNumber}`, { documentId: docId, pageNumber: entry.pageNumber, pageId: entry.pageId, page: entry.page });
      if (!docOriginPageIds.has(docId)) docOriginPageIds.set(docId, new Set());
      docOriginPageIds.get(docId).add(entry.pageId);
    }
    for (const marker of Object.values(doc?.markers || {})) {
      const origin = marker?.suiteOrigin;
      if (!origin?.pageId || !origin.page || marker.pageNumber == null) continue;
      const originPage = origin.surveyPageNumber ?? marker.pageNumber;
      const key = `${docId}\0${originPage}`;
      if (!pages.has(key)) {
        pages.set(key, { documentId: docId, pageNumber: Number(originPage), pageId: origin.pageId, page: origin.page });
      }
      if (!docOriginPageIds.has(docId)) docOriginPageIds.set(docId, new Set());
      docOriginPageIds.get(docId).add(clean(origin.pageId));
    }
  }
  const groups = manifest ? manifestFileGroups(manifest) : [];
  if (!groups.length) return pages;

  const groupByPageId = new Map();
  for (const group of groups) {
    for (const page of group.pages) groupByPageId.set(clean(page.pageId), group);
  }
  const registerGroup = (doc, group) => {
    const docId = doc?.documentId || '';
    group.pages.forEach((page, index) => {
      const pageNumber = index + 1;
      const key = `${docId}\0${pageNumber}`;
      if (pages.has(key)) return;
      const dims = fallbackPageSize(page, doc, pageNumber);
      if (!dims) return;
      pages.set(key, { documentId: docId, pageNumber, pageId: clean(page.pageId), page: dims });
    });
  };

  for (const doc of list(documents)) {
    const docId = doc?.documentId || '';
    const originIds = docOriginPageIds.get(docId);
    if (originIds?.size) {
      for (const pageId of originIds) {
        const group = groupByPageId.get(pageId);
        if (group) registerGroup(doc, group);
      }
      continue;
    }
    const nameKey = normDocName(doc?.name);
    if (!nameKey) continue;
    const matches = groups.filter((g) => g.names.has(nameKey));
    if (matches.length === 1) registerGroup(doc, matches[0]);
  }
  return pages;
}

/**
 * Plot's own id for each of its marks here. Plot can draw one mark in pieces (a measurement and its number, ink with a
 * hole): the mark goes back as itself, never as one of its pieces.
 */
export function sentMarkIds(documents, manifest) {
  const ids = new Map();
  for (const entry of documents.flatMap((doc) => importedJobMarkups(doc, manifest))) {
    if (!ids.has(entry.id) || !PLOT_MARK_PIECE.test(entry.sourceId)) ids.set(entry.id, entry.sourceId);
  }
  return ids;
}

export function collectJobMarkups(documents, manifest, marksByDoc, matchedPages = jobPagesOf(documents, manifest)) {
  const importedById = sentMarkIds(documents, manifest);
  return [...matchedPages.values()].flatMap((at) =>
    markupsFromPage(marksByDoc.get(at.documentId)?.[at.pageNumber], { ...at, sent: importedById }).map((mark) => {
      const originalId = importedById.get(mark.id);
      return originalId ? { ...mark, id: originalId } : mark;
    }));
}

const markId = (mark) => clean(mark?.data?.id) || clean(mark?.id) || clean(mark?.annotationId);

/**
 * The job's own marks that are still on their pages. A highlighter or a hidden
 * mark never goes back as a red line, but the field did not delete it either.
 */
export function keptJobMarkups(documents, manifest, marksByDoc) {
  const kept = new Set();
  for (const doc of documents) {
    const there = new Set(Object.values(marksByDoc.get(doc.documentId) || {})
      .flatMap((page) => (Array.isArray(page) ? page : list(page?.objects))).filter((mark) => mark && !mark.deleted).map(markId));
    for (const entry of importedJobMarkups(doc, manifest)) if (there.has(entry.id)) kept.add(entry.key);
  }
  return kept;
}

/** The file to send back: the job Plot sent, with the new package.json. */
export async function writeReturnJob(zip, manifest) {
  const out = new JSZip();
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir || path === 'package.json') continue;
    out.file(path, await file.async('uint8array'));
  }
  out.file('package.json', JSON.stringify(manifest, null, 2));
  return out.generateAsync({ type: typeof Blob === 'function' ? 'blob' : 'uint8array', mimeType: 'application/zip' });
}

/** A file name for the send back: "<job> field changes.kvjob". */
export function returnFileName(manifest, date = new Date()) {
  const name = clean(manifest?.job?.name) || 'Job';
  const day = [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return `${name.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)} field changes ${day}.kvjob`;
}
