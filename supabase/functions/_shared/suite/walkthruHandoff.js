// Walkthru walk -> Survey Markers (KAL-594, suite spec KAL-584).
//
// Survey and Walkthru share one database, so Survey reads a walk's nodes from
// the `walkthru` schema and turns each node WITH a Category into a Survey
// Marker dot on the same page, at the same spot. A node with no Category (a
// "default node") stays in Walkthru. A Category that is not in the chosen
// Module is listed and counted under "Not in this Module", never dropped.
//
// Matching is plain rules, never a best guess (suite rules):
//   1. library id: the node's Category and the Module's Category point at the
//      same library entry;
//   2. else an exact name, which the user confirms before anything is written.
//
// Sending the same walk again finds each marker by its shared id (suiteId =
// walkthru.nodes.suite_device_id) and updates it in place: same marker id, its
// checklist answers, Entity and spot are kept (the field may have moved it).
//
// Spots: Walkthru stores x_pct / y_pct as fractions of the page with the PDF's
// own rotation taken out, top-left origin (Walkthru packages/shared/src/
// coords.ts). Survey stores PDF points on the page as pdf.js shows it at scale
// 1, page rotation applied, top-left origin. pageToPoint below is Walkthru's
// fromCanonical, so the two only line up when Survey has the floor's original
// PDF, unchanged.
//
// Dependency-free apart from two pure Survey helpers, so the Node tests run it
// as it is.

import { buildDotMarkerBounds, buildPolygonMarkerBounds } from '../survey/markerShapes.js';
import { resolveNextSurveyEntity } from '../survey/nextSurveyEntity.js';
import { extractWalkthruNoteText } from './walkthruNoteText.js';
import { isDrawing } from './picturePage.js';
import { hasOtherCategory } from './categoryChange.js';
import { saysStep } from './stepWords.js';
import { WAITING_MODULE_ID, formatPlaceLabel, hasAnswers, isWaitingMarker, keepsToItsOwn, waitingCategoryId } from './waitingDevices.js';

export * from './waitingDevices.js';

export const WALKTHRU_ASSETS_BUCKET = 'walkthrough-assets';
// Which Plot job and Sheets a document holds, kept in the document itself so a
// send back finds the job from any computer, however long after (Plot #882).
export const PLOT_JOB_META = 'suite.plotJob';
/** What the walk or job that sent this drawing last called its file. Another name on it now is the crew's (jobSheets.js). */
export const FILED_AS_META = 'suite.filedAs';
// The devices each walk put in a document, by walk id, so one deleted in Survey stays out.
export const WALK_DEVICES_META = 'suite.walkDevices';
/** { [walk id]: { [page number]: the walk's own id for that page } }: a job file says which page of the walk each page is (sourcePages.js, cameFromWalk). */
export const WALK_PAGES_META = 'suite.walkPages';
/** The version of the drawing the last send brought. When it isn't this one, the crew put a plan of their own on top. */
export const PLAN_FROM_META = 'suite.planFrom';
/** What was drawn on the plan of the last Sheet Plot sent, in a few letters. The same again: only its title block changed. */
export const PLAN_DRAWN_META = 'suite.planDrawn';
/** The walk's page a Plot Sheet was made from, as Plot names it: the Sheet is known by it whatever its number and title. */
export const PLOT_WALK_PAGE_META = 'suite.plotWalkPage';
/** When the last send of each walk or job was made, by its id, so an older one opened later is asked about (olderSend.js). */
export const SENT_AT_META = 'suite.sentAt';
/** The Project the last send put this drawing in. In another one now, somebody moved it (movedDrawings.js). */
export const ARRIVED_IN_META = 'suite.arrivedIn';
export const NO_PROJECT = 'none';
/** By Plot job: the devices and red lines made here that went to Plot, so one deleted since stays out when Plot sends it back. */
export const SENT_TO_PLOT_META = 'suite.sentToPlot';
/** In that list, what went before there was a Plot job: the job Plot makes of it has an id of its own. */
export const SENT_TO_NEW_JOB = 'new';

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== '';
const clean = (value) => (nonEmpty(value) ? value.trim() : null);

const AUDIO_EXTENSION_MIME = {
  m4a: 'audio/x-m4a',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  weba: 'audio/webm',
};

function audioMimeFromPath(storagePath) {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(storagePath || ''));
  const ext = match ? match[1].toLowerCase() : '';
  return AUDIO_EXTENSION_MIME[ext] || 'audio/webm';
}

function pageLocationKey(floorId, pageIndex) {
  const idx = Number(pageIndex);
  if (!Number.isInteger(idx) || idx < 0) return null;
  const normFloor = floorId != null && String(floorId).trim() !== '' ? String(floorId).toLowerCase() : '*';
  return `${normFloor}:${idx}`;
}

function buildPageLocationLookup(pageLocations) {
  const exact = new Map();
  const byPage = new Map();
  for (const row of Array.isArray(pageLocations) ? pageLocations : []) {
    if (!row || typeof row !== 'object') continue;
    const pageIndex = Number(row.page_index ?? row.pageIndex);
    if (!Number.isInteger(pageIndex) || pageIndex < 0) continue;
    const entry = {
      building: clean(row.building),
      wing: clean(row.wing),
      floor: clean(row.floor_label ?? row.floorLabel ?? row.floor),
    };
    if (!entry.building && !entry.wing && !entry.floor) continue;
    const floorId = row.floor_id ?? row.floorId ?? null;
    const key = pageLocationKey(floorId, pageIndex);
    if (key) exact.set(key, entry);
    if (!byPage.has(pageIndex)) byPage.set(pageIndex, entry);
  }
  return (floorId, pageIndex) => {
    const key = pageLocationKey(floorId, pageIndex);
    return (key && exact.get(key)) || byPage.get(Number(pageIndex)) || null;
  };
}

/** Convert remapped 0-based floor pageLocations to 1-based Yjs document meta. */
export function buildPageLocationsMeta(pageLocations) {
  const out = {};
  for (const row of Array.isArray(pageLocations) ? pageLocations : []) {
    if (!row || typeof row !== 'object') continue;
    const pageIndex = Number(row.page_index ?? row.pageIndex);
    if (!Number.isInteger(pageIndex) || pageIndex < 0) continue;
    const building = clean(row.building);
    const wing = clean(row.wing);
    const floor = clean(row.floor_label ?? row.floorLabel ?? row.floor);
    if (!building && !wing && !floor) continue;
    out[String(pageIndex + 1)] = {
      ...(building ? { building } : {}),
      ...(wing ? { wing } : {}),
      ...(floor ? { floor } : {}),
    };
  }
  return out;
}

export function collectNodePlainNote(node, notesByNodeId = new Map()) {
  const pieces = [];
  const seen = new Set();
  const push = (raw) => {
    const text = extractWalkthruNoteText(raw);
    if (!text || seen.has(text)) return;
    seen.add(text);
    pieces.push(text);
  };
  if (node?.id != null) {
    for (const row of notesByNodeId.get(String(node.id)) || []) {
      push(row?.text ?? row);
    }
  }
  if (node?.notes != null) {
    if (Array.isArray(node.notes)) node.notes.forEach((entry) => push(entry?.text ?? entry));
    else push(node.notes);
  }
  if (node?.note != null) push(node.note);
  return pieces.join('\n\n');
}

/**
 * A photo or recording that came to Walkthru in a job file keeps the id it had there (Walkthru's brought-media.ts), so
 * one that started in Survey is known when the walk brings it back.
 */
export const broughtMediaId = (asset) => /^job:([A-Za-z0-9-]{1,200})$/.exec(asset?.client_id || '')?.[1] || null;

/**
 * May a send put this photo, voice note or video on the device? One it brought before and the crew took off
 * stays off. One a walk or job took off itself comes back when the same sender, or one that knows of it, gives it again.
 */
export function mayBringMedia(baseline, key, jobId) {
  if (!(Array.isArray(baseline?.media) && baseline.media.includes(key))) return true;
  const by = baseline.mediaOff?.[key];
  const last = baseline.mediaFrom?.[jobId];
  return Boolean(by && jobId && (by === jobId || (last && !last.includes(key))));
}

function collectNodeAudioRefs(node, audioByNodeId, now) {
  const rows = [];
  if (node?.id != null) {
    for (const asset of audioByNodeId.get(String(node.id)) || []) rows.push(asset);
  }
  const inline = [
    ...(Array.isArray(node?.audio) ? node.audio : []),
    ...(Array.isArray(node?.mediaAssets) ? node.mediaAssets.filter((m) => m?.kind === 'audio') : []),
  ];
  for (const asset of inline) rows.push(asset);

  const refs = [];
  const seen = new Set();
  const baseTitle = clean(node?.title) || 'Node';
  rows.forEach((asset) => {
    const path = clean(asset?.storage_path ?? asset?.path);
    if (!path) return;
    const assetId = broughtMediaId(asset) || (asset?.id != null ? String(asset.id) : path);
    const id = assetId.startsWith('walkthru-audio-') ? assetId : `walkthru-audio-${assetId}`;
    if (seen.has(id) || seen.has(path)) return;
    seen.add(id);
    seen.add(path);
    const duration = Number(asset?.duration_ms ?? asset?.durationMs);
    const mime = clean(asset?.mime) || audioMimeFromPath(path);
    const bucket = clean(asset?.bucket) || WALKTHRU_ASSETS_BUCKET;
    const name = clean(asset?.name) || `${baseTitle} audio`;
    refs.push({
      id,
      kind: 'audio',
      mime,
      path,
      bucket,
      source: 'walkthru',
      name,
      ...(Number.isFinite(duration) && duration > 0 ? { durationMs: Math.round(duration) } : {}),
      createdAt: asset?.created_at || asset?.createdAt || now,
    });
  });
  return refs;
}

function parseMarkerNote(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = raw.trim().startsWith('{') ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.type === 'doc') return { text: extractWalkthruNoteText(parsed) };
        return { ...parsed };
      }
    } catch { /* plain text */ }
    return { text: raw };
  }
  return {};
}

const noteTextOf = (raw) => extractWalkthruNoteText(parseMarkerNote(raw).text ?? '');

// The marker's note with its words taken off; any audio clips stay.
function withoutNoteText(raw) {
  const { text: _text, ...rest } = parseMarkerNote(raw);
  return rest;
}

/**
 * Two people changed one note since both held `was`: `theirs` with the lines `mine` took out and put in, so neither
 * loses a word. Where both changed the same line, `mine` stays whole. Plot does the same with what comes back to it.
 */
export function mergedNote(was, theirs, mine) {
  const linesOf = (text) => String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const [old, other, own] = [linesOf(was), linesOf(theirs), linesOf(mine)];
  const same = (a, b) => a.join('\n') === b.join('\n');
  if (same(own, old)) return theirs;
  if (same(other, old) || same(other, own)) return mine;
  const out = old.filter((line) => !own.includes(line));
  if (out.some((line) => !other.includes(line))) return mine;
  const kept = String(theirs).split('\n').filter((line) => !out.includes(line.trim()));
  return [...kept, ...own.filter((line) => !old.includes(line) && !other.includes(line))].join('\n').trim();
}

function mergeIncomingMarkerNote(priorRawNote, incomingText, incomingAudioRefs, baselineText = undefined) {
  const prev = parseMarkerNote(priorRawNote);
  const prevText = extractWalkthruNoteText(prev.text ?? '');
  // The note the last send brought (baselineText): while the marker still
  // holds it, a newer note from the sending app replaces it (Plot #956). A
  // note changed in Survey since stays, as does any note on a marker from
  // before the baseline was kept (baselineText undefined).
  const untouched = baselineText !== undefined && prevText === (baselineText || '');
  const nextText = (untouched && incomingText) ? incomingText
    : baselineText !== undefined && prevText && incomingText ? mergedNote(baselineText, incomingText, prevText)
      : (prevText || incomingText || '');
  const prevMedia = Array.isArray(prev.media) ? prev.media : [];
  const existingIds = new Set(prevMedia.flatMap((m) => [m?.id, m?.sourceId]).filter(Boolean).flatMap((id) => [id, `walkthru-audio-${id}`]));
  const existingPaths = new Set(prevMedia.map((m) => m?.path).filter(Boolean));
  const mergedMedia = [...prevMedia];
  for (const ref of incomingAudioRefs) {
    if (existingIds.has(ref.id) || existingPaths.has(ref.path)) continue;
    existingIds.add(ref.id);
    existingPaths.add(ref.path);
    mergedMedia.push(ref);
  }
  const next = { ...prev };
  if (nextText) next.text = nextText;
  if (mergedMedia.length) next.media = mergedMedia;
  return next;
}

/**
 * Summarize a Walkthru walk for the "Add a Walkthru walk" preview dialog (#1876).
 * Pure and dependency-free so unit tests and the dialog share one source of truth.
 */
// Walkthru gives pages added in the walk (blank pages, copies) an index above
// this one (apps/web/src/lib/page-order.ts), so the index is not a page count;
// those pages are counted from the walk's page order instead (#1886).
const WALKTHRU_MAX_SOURCE_PAGE_INDEX = 1_000_000;
const isSourcePageIndex = (idx) => Number.isInteger(idx) && idx >= 0 && idx <= WALKTHRU_MAX_SOURCE_PAGE_INDEX;

function parsePageIndex(value) {
  if (value == null || value === '') return null;
  const idx = Number(value);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

function floorEntriesFromOrder(rawOrder, floor) {
  const normFloor = floor?.id != null && String(floor.id).trim() !== ''
    ? String(floor.id).toLowerCase()
    : null;
  if (!normFloor) return [];
  const rawAsset = floor?.asset?.id ?? floor?.active_asset_id ?? null;
  const normAsset = rawAsset != null && String(rawAsset).trim() !== ''
    ? String(rawAsset).toLowerCase()
    : null;
  return rawOrder.filter((entry) => (
    entry
    && typeof entry === 'object'
    && String(entry.floorId || '').toLowerCase() === normFloor
    && (!normAsset || !entry.assetId || String(entry.assetId).toLowerCase() === normAsset)
  ));
}

function estimatePdfFloorPageCount(floor, floorEntries, floorNodes, floorLocations) {
  const fc = Number(floor?.page_count ?? floor?.pageCount ?? floor?.asset?.page_count);
  const explicitCount = Number.isInteger(fc) && fc > 0 ? fc : 0;

  const blankPageIndices = new Set();
  const listedSource = new Set();
  const hiddenSource = new Set();
  let visiblePlanCount = 0;
  let maxSourceIdx = -1;

  for (const entry of floorEntries) {
    const idx = parsePageIndex(entry.pageIndex);
    if (idx === null) continue;
    if (entry.blank === true) {
      blankPageIndices.add(idx);
      const srcIdx = parsePageIndex(entry.sourcePageIndex);
      if (srcIdx !== null && isSourcePageIndex(srcIdx) && srcIdx > maxSourceIdx) maxSourceIdx = srcIdx;
      if (entry.hidden !== true) visiblePlanCount += 1;
      continue;
    }
    const srcIdx = Number.isInteger(entry.sourcePageIndex) ? entry.sourcePageIndex : idx;
    if (explicitCount > 0 && (srcIdx < 0 || srcIdx >= explicitCount)) {
      if (entry.hidden === true && isSourcePageIndex(idx) && idx < explicitCount) hiddenSource.add(idx);
      continue;
    }
    if (isSourcePageIndex(srcIdx) && srcIdx > maxSourceIdx) maxSourceIdx = srcIdx;
    if (entry.hidden === true) {
      if (isSourcePageIndex(idx)) hiddenSource.add(idx);
      continue;
    }
    if (isSourcePageIndex(idx)) listedSource.add(idx);
    visiblePlanCount += 1;
  }

  for (const node of floorNodes) {
    const idx = parsePageIndex(node?.page_index);
    if (idx !== null && isSourcePageIndex(idx) && !blankPageIndices.has(idx) && idx > maxSourceIdx) {
      maxSourceIdx = idx;
    }
  }
  for (const loc of floorLocations) {
    const idx = parsePageIndex(loc?.page_index ?? loc?.pageIndex);
    if (idx !== null && isSourcePageIndex(idx) && !blankPageIndices.has(idx) && idx > maxSourceIdx) {
      maxSourceIdx = idx;
    }
  }

  const sourceCount = explicitCount > 0
    ? explicitCount
    : Math.max(maxSourceIdx >= 0 ? maxSourceIdx + 1 : 0, 1);
  if (!floorEntries.length) return sourceCount;

  let totalVisible = visiblePlanCount;
  for (let i = 0; i < sourceCount; i += 1) {
    if (!listedSource.has(i) && !hiddenSource.has(i)) totalVisible += 1;
  }
  return totalVisible > 0 ? totalVisible : sourceCount;
}

export function summarizeWalkPreview(walk) {
  if (!walk || typeof walk !== 'object') {
    return {
      drawings: 0,
      skippedDrawings: 0,
      skippedNames: [],
      pages: 0,
      nodes: 0,
      categoryNodes: 0,
      plainNodes: 0,
      notes: 0,
      audioCount: 0,
      audioDurationMs: 0,
      photos: 0,
      videos: 0,
      places: [],
    };
  }
  const floors = Array.isArray(walk.floors) ? walk.floors : [];
  const rawOrder = Array.isArray(walk.pageOrder)
    ? walk.pageOrder
    : (Array.isArray(walk.walk?.page_order) ? walk.walk.page_order : []);
  let drawings = 0;
  let skippedDrawings = 0;
  const skippedNames = [];
  let maxPageIndex = -1;
  let pdfPagesSum = 0;
  const allNodes = [];
  const topLevelPageLocations = Array.isArray(walk.pageLocations) ? walk.pageLocations : [];
  const allPageLocations = [...topLevelPageLocations];
  const hiddenPageKeys = new Set();

  for (const floor of floors) {
    if (!floor) continue;
    const isPdf = isDrawing(floor.asset);
    if (isPdf) drawings += 1;
    else {
      skippedDrawings += 1;
      skippedNames.push(String(floor.name || '').trim() || 'Unnamed');
    }

    const floorNodes = Array.isArray(floor.nodes) ? floor.nodes : [];
    for (const node of floorNodes) {
      if (!node) continue;
      allNodes.push(node);
      if (isSourcePageIndex(node.page_index) && node.page_index > maxPageIndex) maxPageIndex = node.page_index;
    }

    const normFloor = floor.id != null ? String(floor.id).toLowerCase() : null;
    const floorLocations = Array.isArray(floor.pageLocations)
      ? floor.pageLocations
      : topLevelPageLocations.filter((loc) => (
          loc
          && typeof loc === 'object'
          && (
            (normFloor && loc.floor_id != null && String(loc.floor_id).toLowerCase() === normFloor)
            || (normFloor && loc.floorId != null && String(loc.floorId).toLowerCase() === normFloor)
            || (floors.length === 1 && loc.floor_id == null && loc.floorId == null)
          )
        ));
    if (Array.isArray(floor.pageLocations)) {
      for (const loc of floor.pageLocations) allPageLocations.push(loc);
    }

    const floorEntries = floorEntriesFromOrder(rawOrder, floor);
    for (const entry of floorEntries) {
      if (entry.hidden !== true) continue;
      const idx = parsePageIndex(entry.pageIndex);
      if (idx === null) continue;
      const key = pageLocationKey(floor.id, idx);
      if (key) hiddenPageKeys.add(key);
    }

    if (isPdf) {
      pdfPagesSum += estimatePdfFloorPageCount(floor, floorEntries, floorNodes, floorLocations);
    }
  }

  for (const loc of allPageLocations) {
    const idx = parsePageIndex(loc?.page_index ?? loc?.pageIndex);
    if (idx !== null && isSourcePageIndex(idx) && idx > maxPageIndex) maxPageIndex = idx;
  }

  const visibleOrderPages = rawOrder.filter((entry) => entry && typeof entry === 'object' && entry.hidden !== true).length;
  const pages = drawings > 0
    ? pdfPagesSum
    : Math.max(visibleOrderPages, maxPageIndex >= 0 ? maxPageIndex + 1 : 0);

  const categoryNodes = allNodes.filter((n) => n.node_type_id != null).length;
  const plainNodes = allNodes.length - categoryNodes;

  const rawNotes = Array.isArray(walk.notes) ? walk.notes : [];
  const notes = rawNotes.filter((n) => extractWalkthruNoteText(n?.text ?? n).length > 0).length;

  const mediaAssets = Array.isArray(walk.mediaAssets ?? walk.media_assets)
    ? (walk.mediaAssets ?? walk.media_assets)
    : [];
  const audioRecordings = Array.isArray(walk.audioRecordings ?? walk.audio_recordings)
    ? (walk.audioRecordings ?? walk.audio_recordings)
    : [];
  const nodeAudio = mediaAssets.filter((m) => m?.kind === 'audio');
  const photos = mediaAssets.filter((m) => m?.kind === 'photo').length;
  const videos = mediaAssets.filter((m) => m?.kind === 'video').length;
  const audioCount = audioRecordings.length + nodeAudio.length;
  const audioDurationMs = [...audioRecordings, ...nodeAudio].reduce((sum, item) => {
    const d = Number(item?.duration_ms ?? item?.durationMs);
    return sum + (Number.isFinite(d) && d > 0 ? d : 0);
  }, 0);

  const places = [];
  const seenPlaces = new Set();
  const addPlace = (label) => {
    const text = clean(label);
    if (!text) return;
    const key = text.toLowerCase();
    if (seenPlaces.has(key)) return;
    seenPlaces.add(key);
    places.push(text);
  };

  for (const loc of allPageLocations) {
    const idx = parsePageIndex(loc?.page_index ?? loc?.pageIndex);
    if (idx !== null) {
      const locFloorId = loc?.floor_id ?? loc?.floorId ?? (floors.length === 1 ? floors[0]?.id : null);
      const key = pageLocationKey(locFloorId, idx);
      if (key && hiddenPageKeys.has(key)) continue;
    }
    addPlace(formatPlaceLabel({
      building: loc?.building,
      wing: loc?.wing,
      floor: loc?.floor_label ?? loc?.floorLabel ?? loc?.floor,
    }));
  }
  for (const node of allNodes) {
    const nodePlace = clean(node.location) || formatPlaceLabel({
      building: node.building,
      wing: node.wing,
      floor: node.floor_label ?? node.floor,
    });
    addPlace(nodePlace);
  }

  return {
    drawings,
    skippedDrawings,
    skippedNames,
    pages,
    nodes: allNodes.length,
    categoryNodes,
    plainNodes,
    notes,
    audioCount,
    audioDurationMs,
    photos,
    videos,
    places,
  };
}

function moduleOf(template, moduleId) {
  const modules = template?.modules || template?.spaces || template?.config?.modules || [];
  return modules.find((mod) => mod?.id === moduleId) || null;
}

function categoriesOf(mod) {
  return (mod?.categories || mod?.cats || []).filter((c) => c && c.id != null);
}

function normalizeRotation(value) {
  const r = ((Math.round(Number(value) / 90) * 90) % 360 + 360) % 360;
  return r === 90 || r === 180 || r === 270 ? r : 0;
}

/**
 * The Category Type a job file's device carries (KAL-617, KAL-618), as the
 * marker's libraryTypeEntryId: the Survey Category's Type with that library
 * id, else its Type with exactly that name, else the job file's own id.
 */
function typeLink(category, node) {
  const entryId = clean(node?.library_type_entry_id);
  const name = clean(node?.library_type_name);
  if (!entryId && !name) return {};
  const types = Array.isArray(category?.types) ? category.types : [];
  const byId = entryId ? types.find((t) => clean(t?.libraryEntryId) === entryId) : null;
  const byName = !byId && name ? types.find((t) => clean(t?.name) === name) : null;
  const id = clean(byId?.libraryEntryId) || clean(byName?.libraryEntryId) || entryId;
  return id ? { libraryTypeEntryId: id } : {};
}

/**
 * A Walkthru spot (fractions of the unrotated page) as a point on the page as
 * Survey shows it. `page` is the pdf.js viewport at scale 1: its width and
 * height already include the page's own rotation.
 * @returns {[number, number] | null}
 */
export function pageToPoint(xPct, yPct, page) {
  const x = Number(xPct);
  const y = Number(yPct);
  const w = Number(page?.width);
  const h = Number(page?.height);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const rotation = normalizeRotation(page?.rotation);
  const sideways = rotation === 90 || rotation === 270;
  const natW = sideways ? h : w;
  const natH = sideways ? w : h;
  const nx = Math.min(Math.max(x, 0), 1) * natW;
  const ny = Math.min(Math.max(y, 0), 1) * natH;
  switch (rotation) {
    case 90: return [natH - ny, nx];
    case 180: return [natW - nx, natH - ny];
    case 270: return [ny, natW - nx];
    default: return [nx, ny];
  }
}

/** The lowercase names this one can be the plural of: Releases -> release (and releas). */
function singularsOf(lower) {
  const out = [];
  if (lower.length > 4 && lower.endsWith('ies')) out.push(`${lower.slice(0, -3)}y`);
  if (lower.length > 4 && /(ch|sh|x|s|z)es$/.test(lower)) out.push(lower.slice(0, -2));
  if (lower.length > 2 && lower.endsWith('s') && !lower.endsWith('ss')) out.push(lower.slice(0, -1));
  return out;
}

/** True when two Category names are the same word, one of them plural: Camera and Cameras. */
export function sameCategoryName(one, other) {
  const [a, b] = [one, other].map((name) => (clean(name) || '').toLowerCase());
  return Boolean(a && b) && (a === b || singularsOf(a).includes(b) || singularsOf(b).includes(a));
}

/** The shared id a node's device has in every app. */
const deviceIdOf = (node) => clean(node.suite_device_id) || (node.id != null ? String(node.id) : null);

/** All a marker holds but its id and time, or null once someone worked on it. */
function untouchedMarkerText(marker) {
  if (marker.changedBy || marker.deleted || marker.excelSync || Object.keys(marker.checklistResponses || {}).length) return null;
  const { id: _id, changedDate: _changedDate, ...rest } = marker;
  return JSON.stringify(rest, (_key, value) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, value[name]])) : value));
}

/** What a person sees of a marker: not its dates, nor what the last import left to compare with. */
export function markerWords({ changedDate: _date, suiteWalkBaseline: _baseline, suiteCategory: _category, suiteOrigin: _origin, ...marker }) {
  return JSON.stringify(marker, (_key, value) => (value === null ? undefined : value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, value[name]])) : value));
}

/** An id made from these words: the same words always give the same id. */
export async function stableId(...words) {
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(words.join('\u001f'))));
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Copies of a device in one job share its shared id (docs/suite/SUITE-RULES.md), so there a device is its shared id
 * with the id its own app has for it, which the marker keeps (`suiteWalkBaseline.from`).
 */
export const copyKey = (suiteId, id) => `${suiteId}\0${id}`;

/** True for a device of the job that was deleted here (walkSheets.js deletedJobDevices), not for a copy of it. */
export function leftOutHere(deletedHere, suiteId, id) {
  const gone = deletedHere?.get?.(suiteId);
  return Boolean(gone && (!gone.nativeId || !id || gone.nativeId === id)) || Boolean(id && deletedHere?.has?.(copyKey(suiteId, id)));
}

/**
 * The marker ids a walk's devices take in one document: suiteId -> ids, one for
 * each node that has it (a copied node keeps its shared id). null where the
 * browser can't make them (a page that is not on https).
 */
export async function walkMarkerIds(documentId, nodes) {
  if (!globalThis.crypto?.subtle) return null;
  const ids = new Map();
  for (const node of nodes || []) {
    const suiteId = node && node.node_type_id != null ? deviceIdOf(node) : null;
    if (!suiteId) continue;
    const own = ids.get(suiteId) || [];
    own.push(await stableId('kalvoe-walk-marker', documentId, suiteId, own.length));
    ids.set(suiteId, own);
  }
  return ids;
}

/**
 * How each Walkthru or job-file Category maps onto the chosen Module.
 * @param {Array<{id:string,name:string,library_entry_id?:string|null}>} nodeTypes
 *   only the Categories the walk's nodes use
 * @param {object} [options]
 * @param {boolean} [options.allowPlural]  match unambiguous singular/plural names (Plot .kvjob, #1617)
 * @param {Record<string,string>|null} [options.savedLinks]  remembered name/id -> categoryId links (#1603)
 * @returns {{
 *   linked: Record<string,string>,
 *   nameMatches: Array<{nodeTypeId:string,categoryId:string,name:string}>,
 *   missing: Array<{nodeTypeId:string,name:string}>
 * }} linked = by library id or remembered job link (ready); nameMatches = same
 *   name (or unambiguous plural when allowPlural is on), waiting to confirm;
 *   missing = not in this Module.
 */
export function matchCategories(nodeTypes, template, moduleId, { allowPlural = false, savedLinks = null } = {}) {
  const categories = categoriesOf(moduleOf(template, moduleId));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const linked = {};
  const nameMatches = [];
  const missing = [];
  for (const type of nodeTypes || []) {
    if (!type || type.id == null) continue;
    const libraryId = clean(type.library_entry_id ?? type.libraryEntryId);
    const byLibrary = libraryId ? categories.find((c) => clean(c.libraryEntryId) === libraryId) : null;
    if (byLibrary) {
      linked[type.id] = byLibrary.id;
      continue;
    }
    const name = clean(type.name) || '';
    const savedCategoryId = savedLinks
      ? (savedLinks[name.toLowerCase()] || savedLinks[type.id] || null)
      : null;
    if (savedCategoryId && categoryById.has(savedCategoryId)) {
      linked[type.id] = savedCategoryId;
      continue;
    }
    const byName = name ? categories.find((c) => clean(c.name) === name) : null;
    if (byName) {
      nameMatches.push({ nodeTypeId: type.id, categoryId: byName.id, name });
      continue;
    }
    if (allowPlural && name) {
      const pluralMatches = categories.filter((c) => sameCategoryName(c.name, name));
      if (pluralMatches.length === 1) {
        nameMatches.push({ nodeTypeId: type.id, categoryId: pluralMatches[0].id, name });
        continue;
      }
    }
    missing.push({ nodeTypeId: type.id, name });
  }
  return { linked, nameMatches, missing };
}

// What a marker from a job file looked like when it arrived (KAL-758): the
// sender's page, spot and words, the page size it was placed with, and the
// middle of the marker then. A send back compares the marker now with this.
function originOf(node, page, bounds) {
  const round = (n) => Math.round(Number(n) * 100) / 100;
  return {
    pageId: clean(node.origin_page_id),
    x: fractionOrNull(node.x_pct),
    y: fractionOrNull(node.y_pct),
    tag: clean(node.title),
    location: clean(node.location),
    page: { width: round(page.width), height: round(page.height), rotation: normalizeRotation(page.rotation) },
    center: { x: round(bounds.x + bounds.width / 2), y: round(bounds.y + bounds.height / 2) },
  };
}
const fractionOrNull = (value) => {
  const n = Number(value);
  return value == null || !Number.isFinite(n) ? null : n;
};

const WALK_EDITABLE_FIELDS = ['name', 'building', 'wing', 'floor', 'location', 'description'];

function walkBaselineOf(fromWalk, noteText = '') {
  return {
    name: clean(fromWalk.name),
    building: clean(fromWalk.building),
    wing: clean(fromWalk.wing),
    floor: clean(fromWalk.floor),
    location: clean(fromWalk.location),
    description: clean(fromWalk.description),
    note: noteText || '',
  };
}

// A marker still where the job put it (within a point of suiteOrigin's
// centre) was not moved in Survey, so a new spot from the sending app wins:
// Plot owns each device's spot (suite rules). A marker moved in the field keeps
// its spot.
function untouchedJobSpot(marker) {
  const origin = marker?.suiteOrigin;
  const then = origin && typeof origin === 'object' ? origin.center : null;
  const b = marker?.bounds;
  if (!then || !b) return false;
  const now = { x: Number(b.x) + Number(b.width) / 2, y: Number(b.y) + Number(b.height) / 2 };
  if (![now.x, now.y, Number(then.x), Number(then.y)].every(Number.isFinite)) return false;
  return Math.hypot(now.x - Number(then.x), now.y - Number(then.y)) <= 1;
}

const middleOf = (b) => ({ x: Number(b.x) + Number(b.width) / 2, y: Number(b.y) + Number(b.height) / 2 });

/**
 * Where the walk put a marker, kept with what else it brought. A marker still
 * there was not moved in Survey, so it follows its node when the walk moves it.
 */
export function walkSpotOf(bounds, pageNumber) {
  if (!bounds || pageNumber == null) return null;
  const { x, y } = middleOf(bounds);
  return Number.isFinite(x) && Number.isFinite(y) ? { page: pageNumber, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 } : null;
}
function atWalkSpot(marker, spot) {
  const now = walkSpotOf(marker?.bounds, marker?.pageNumber);
  return Boolean(now && spot) && now.page === spot.page && Math.hypot(now.x - Number(spot.x), now.y - Number(spot.y)) <= 1;
}

// Plot renumbers its sheets, so a marker that keeps its own spot still takes
// the sheet's new page id: a send back finds its page by it (#2632).
function renumberedOrigin(marker, node, pageNumber) {
  const origin = marker?.suiteOrigin;
  const pageId = clean(node.origin_page_id);
  if (!origin || !pageId || origin.pageId === pageId) return {};
  const samePage = marker.pageNumber === pageNumber && (origin.surveyPageNumber ?? pageNumber) === pageNumber;
  return samePage ? { suiteOrigin: { ...origin, pageId } } : {};
}

/**
 * A walk sent again to a device a Plot job brought. Plot owns its Tag, and its
 * words are newer: a word the walk did not change since it last came stays as
 * it is here. One it did change counts as a change made in the field, so it
 * stays when the job comes again and goes back to Plot as a suggestion.
 */
function walkUnderPlot(priorMarker, fromWalk) {
  const base = priorMarker.suiteWalkBaseline || {};
  const merged = {};
  const kept = {};
  for (const field of WALK_EDITABLE_FIELDS) {
    const now = clean(priorMarker[field]);
    const incoming = clean(fromWalk[field]);
    const last = base.walk?.[field];
    const changed = field !== 'name' && incoming && last !== undefined && incoming !== clean(last);
    const untouched = now === clean(base[field]) || now === clean(last);
    merged[field] = (changed && untouched) || (!now && !clean(base[field]) && field !== 'name') ? incoming : priorMarker[field];
    kept[field] = clean(field in base ? base[field] : priorMarker[field]);
  }
  if (merged.description == null) delete merged.description;
  return { merged, suiteWalkBaseline: kept };
}

/**
 * A walk that comes again after another walk with the same device in it (someone duplicated it for a second visit):
 * a word it did not change since it last came itself is an old one, so what the other walk brought stays (KAL-1055).
 * @returns {{marker:object, words:object, noteText:string}} the marker and the walk's words, to compare as usual
 */
function afterOtherWalk(marker, fromWalk, noteText, nodeId, underPlot) {
  const base = marker.suiteWalkBaseline;
  const said = nodeId && lastWalkOf(marker) !== nodeId ? base?.said?.[nodeId] : null;
  if (!said) return { marker, words: fromWalk, noteText };
  // Under Plot the walk's words are held against its own last ones as it is.
  if (underPlot) return { marker: { ...marker, suiteWalkBaseline: { ...base, walk: said } }, words: fromWalk, noteText };
  const words = { ...fromWalk };
  for (const field of WALK_EDITABLE_FIELDS) if (clean(words[field]) === clean(said[field])) words[field] = clean(base[field]);
  if (words.description == null) delete words.description;
  return { marker, words, noteText: noteText === (said.note || '') ? base.note || '' : mergedNote(said.note, base.note, noteText) };
}

/**
 * What the walk last said of this device, when Plot had it from the walk later than this drawing did. The walk's next
 * send straight to Survey then says it a second time, and must not go over what changed here since (KAL-1055).
 */
function walkSaidToPlot(node, base, walkCameAt) {
  const said = node.walk_said;
  if (!said || !base?.walk || base.said) return base?.walk;
  const [there, here] = [Date.parse(said.at), Date.parse(walkCameAt?.[said.id] || '')];
  return there > here ? { ...base.walk, location: said.location, note: said.note } : base.walk;
}

/**
 * The photos and voice notes already brought, and what each sender last had on this device (deviceMedia.js). Plot says
 * what the walk had when it came there (KAL-1055):
 *   - later than here: one the walker moves or deletes next comes off here too when the walk comes by itself, and one
 *     it took off before counts as Plot's until deviceMedia.js has read this job, so it comes off now;
 *   - before it came here: one the walk has moved or deleted since doesn't come back with Plot's job.
 */
function mediaBefore(node, marker, walkCameAt, jobId) {
  const { media, mediaFrom: from, mediaOff } = marker?.suiteWalkBaseline || {};
  const kept = { ...(Array.isArray(media) ? { media } : {}), ...(from ? { mediaFrom: from } : {}), ...(mediaOff ? { mediaOff } : {}) };
  const said = node.walk_said;
  // No list is kept for a device the walk came with and had nothing on.
  const here = from?.[said?.id] || (marker ? [] : null);
  const [there, came] = [Date.parse(said?.mediaAt), Date.parse(walkCameAt?.[said?.id] || '')];
  if (!said?.media) return kept;
  const withJob = (ids) => (ids.length && jobId ? { [jobId]: [...new Set([...(from?.[jobId] || []), ...ids])] } : {});
  if (!(came >= there)) return { ...kept, mediaFrom: { ...from, ...withJob((here || []).filter((key) => !said.media.includes(key))), [said.id]: said.media } };
  const old = here && came > there ? said.media.filter((key) => !here.includes(key)) : [];
  if (!old.length) return kept;
  const has = new Set((Array.isArray(marker.note?.media) ? marker.note.media : []).map((item) => item?.sourceId || item?.id));
  const never = old.filter((key) => !media?.includes(key) && !has.has(key));
  return {
    media: [...(media || []), ...never],
    mediaFrom: { ...from, ...withJob(old) },
    ...(mediaOff || never.length ? { mediaOff: { ...mediaOff, ...Object.fromEntries(never.map((key) => [key, said.id])) } } : {}),
  };
}

/** The same note, though one app keeps a blank line between its parts and another doesn't. */
const sameNote = (a, b) => (a ?? '').replace(/\n\s*\n/g, '\n') === (b ?? '').replace(/\n\s*\n/g, '\n');

/**
 * The words a walk brought straight here over Plot's, with that walk's id and time. Plot hears them from the walk too,
 * so they are no change of the crew's: `suiteWalkBaseline.walk.brought` says so in a send back (surveyJobExport.js).
 */
function broughtByWalk(before, after, walkSays, thisWalk, heard, plotSays) {
  const out = {};
  for (const key of ['location', 'note']) {
    const old = before.brought?.[key];
    if (walkSays && thisWalk?.id && after[key] && after[key] === walkSays[key] && (old || after[key] !== before[key])) out[key] = { said: after[key], ...thisWalk };
    // Once Plot's own word stands here in its place, there is nothing of the walk's left to tell.
    else if (old && !heard[key] && !(plotSays && sameNote(after[key], plotSays[key]))) out[key] = old;
  }
  return Object.keys(out).length ? { brought: out } : {};
}

const withoutBrought = ({ brought: _brought, ...words }) => words;

/** Which of the words a walk brought straight here Plot has heard from that walk by now. */
function heardByPlot(marker, node) {
  const plot = node.walk_said;
  const heard = (key) => {
    const one = marker.suiteWalkBaseline?.walk?.brought?.[key];
    return Boolean(one) && plot?.id === one.id && (sameNote(plot[key], one.said) || Date.parse(plot.at) >= Date.parse(one.at));
  };
  return { location: heard('location'), note: heard('note') };
}

/** The marker with those words as if Plot had sent them: what the crew or Plot changed is a change of them. */
function afterPlotHeard(marker, heard) {
  const base = marker.suiteWalkBaseline;
  if (!heard.location && !heard.note) return marker;
  return { ...marker, suiteWalkBaseline: { ...base, ...(heard.location ? { location: base.walk.brought.location.said } : {}), ...(heard.note ? { note: base.walk.brought.note.said } : {}) } };
}

/** The Node of the walk that last brought this device. Plot's own id for it stands in `from` once Plot has it. */
const lastWalkOf = ({ suiteWalkBaseline: base }) => base?.walkFrom || (base?.walk ? base.from : null) || null;

/** Kept beside `from` only where that is Plot's id for the device. */
function walkNodeOf(marker, nodeId, { fromWalkApp, underPlot }) {
  const id = fromWalkApp ? (underPlot ? nodeId : null) : marker.suiteWalkBaseline?.walkFrom || (marker.suiteOrigin ? null : lastWalkOf(marker));
  return id ? { walkFrom: id } : {};
}

/** What each walk but the last one said of this device, by the walk's own id for it. */
function saidBefore(marker, nodeId) {
  const last = lastWalkOf(marker);
  const base = marker.suiteWalkBaseline;
  const { [nodeId]: _now, ...others } = { ...base?.said, ...(last && last !== nodeId ? { [last]: base.walk } : {}) };
  return Object.keys(others).length ? { said: others } : {};
}

/** The marker's own names for the words a job file says Plot took. */
const TAKEN_AS = { name: 'tag', location: 'location', wing: 'wing', description: 'description', note: 'notes', spot: 'spot' };

/** The same words as plotReturn.js (toldNow) keeps them. */
const TOLD_AS = { name: 'tag', location: 'location', wing: 'wing', description: 'description', note: 'notes', spot: 'spot' };

/** What was told Plot of this marker since the job it has now came, or null. What went before another job counts no more. */
function toldPlotOf(toldPlot, suiteId, marker) {
  const { suiteWalkBaseline: base, suiteOrigin: origin } = marker;
  const kept = toldPlot?.[copyKey(suiteId, clean(base?.from))] || toldPlot?.[suiteId];
  if (!kept?.told || !origin) return null;
  let of = [];
  try { of = JSON.parse(kept.of); } catch { return null; }
  const now = [clean(base?.name ?? origin.tag), clean(base?.location ?? origin.location), origin.pageId, { x: origin.x, y: origin.y }, takenSeenBy(marker)];
  const then = [clean(of[0]), clean(of[1]), of[2], { x: of[3]?.x, y: of[3]?.y }, of[6] || {}];
  return JSON.stringify(then) === JSON.stringify(now) ? kept.told : null;
}

/** The last of Plot's takings this marker knows of, by Plot's own names for the words. */
export const takenSeenBy = (marker) => Object.fromEntries(
  Object.entries(TAKEN_AS).flatMap(([field, key]) => (clean(marker?.suiteWalkBaseline?.taken?.[field]) ? [[key, marker.suiteWalkBaseline.taken[field]]] : [])),
);

/**
 * What Plot took of this device from Survey, sent once with its own newer words (KAL-1055). A word or a spot still as
 * Plot took it was not changed here since, so Plot's newer one replaces it. Each taking counts the first time it
 * comes: the same word given here again later is a new change.
 *
 * `told` is what this drawing told Plot since its last job (toldPlotOf). A word told and no longer as Plot took it was
 * changed here after, also when it is back as Plot first sent it: it stays, and the next send says so (`putBack`).
 */
function takenByPlot(node, baseline, told = null) {
  const taken = node?.taken || {};
  const seen = baseline?.taken || {};
  const nowSeen = { ...seen };
  const fresh = {};
  for (const [field, key] of Object.entries(TAKEN_AS)) {
    const at = clean(taken[key]?.at);
    if (!at) continue;
    if (seen[field] !== at) fresh[field] = taken[key];
    nowSeen[field] = at;
  }
  const wasTold = (field) => Boolean(fresh[field] && told?.[TOLD_AS[field]]);
  return {
    word: (field, current) => Boolean(fresh[field]) && clean(fresh[field].said) === clean(current),
    // The note this drawing told, that Plot took: the crew's next one stands in for it.
    toldNote: (current) => (fresh.note && told?.notes?.some((one) => clean(one) === clean(fresh.note.said)) && clean(current) ? clean(fresh.note.said) : null),
    putBack: (field, current) => wasTold(field) && clean(fresh[field].said) !== clean(current),
    spotTold: wasTold('spot'),
    spot: (marker, sizeOf) => {
      const now = fresh.spot && marker?.bounds ? middleOf(marker.bounds) : null;
      if (!now) return false;
      const near = (x, y) => Math.hypot(now.x - x, now.y - y) <= 1.5;
      const own = pageToPoint(fresh.spot.x, fresh.spot.y, sizeOf(marker.pageNumber));
      if (own && near(own[0], own[1])) return true;
      // A marker drawn on the Tag's outline: its middle moved by as much as the device did.
      const origin = marker.suiteOrigin;
      const from = origin?.center && pageToPoint(origin.x, origin.y, origin.page);
      const to = from && pageToPoint(fresh.spot.x, fresh.spot.y, origin.page);
      return Boolean(to) && near(Number(origin.center.x) + to[0] - from[0], Number(origin.center.y) + to[1] - from[1]);
    },
    seen: Object.keys(nowSeen).length ? { taken: nowSeen } : {},
  };
}

function mergeFieldEditedText(priorMarker, fromWalk, taken = null) {
  const priorBaseline = priorMarker.suiteWalkBaseline && typeof priorMarker.suiteWalkBaseline === 'object'
    ? priorMarker.suiteWalkBaseline
    : null;
  const origin = priorMarker.suiteOrigin && typeof priorMarker.suiteOrigin === 'object'
    ? priorMarker.suiteOrigin
    : null;
  const merged = {};
  const nextBaseline = {};

  for (const field of WALK_EDITABLE_FIELDS) {
    const incoming = fromWalk[field];
    const current = priorMarker[field];
    const hasStoredBaseline = Boolean(priorBaseline && Object.prototype.hasOwnProperty.call(priorBaseline, field));
    const hasOriginFallback = !hasStoredBaseline && origin && (field === 'name' || field === 'location');

    if (hasStoredBaseline || hasOriginFallback) {
      const baseValue = hasStoredBaseline
        ? clean(priorBaseline[field])
        : clean(field === 'name' ? origin.tag : origin.location);
      // Plot took a change made here once it sends the same word: from then on its next one counts.
      const putBack = clean(current) !== clean(incoming) && Boolean(taken?.putBack(field, current));
      const fieldEdited = putBack || (clean(current) !== baseValue && clean(current) !== clean(incoming) && !taken?.word(field, current));
      merged[field] = fieldEdited ? current : incoming;
      nextBaseline[field] = fieldEdited && !putBack ? baseValue : clean(incoming);
    } else if (nonEmpty(current) && !taken?.word(field, current)) {
      // Legacy marker created before suiteWalkBaseline existed: never clobber a
      // non-empty Tag or place value already sitting on the marker.
      merged[field] = current;
      nextBaseline[field] = clean(incoming);
    } else {
      merged[field] = incoming;
      nextBaseline[field] = clean(incoming);
    }
  }
  // A blank description stays off the marker (it was never written there).
  if (merged.description == null) delete merged.description;

  return { merged, suiteWalkBaseline: nextBaseline };
}

// Once a device has a Category in Survey, a send never changes it: its answers
// belong to that Category's checklist (KAL-1005). `follow`: it has no answers and
// still the Category the last send gave it, so it takes the one it has there now.
function keptCategory(marker, fromWalk, follow) {
  if (follow) return { libraryTypeEntryId: fromWalk.libraryTypeEntryId ?? null };
  if (!clean(marker.categoryId) || isWaitingMarker(marker)) return {};
  const moduleId = marker.moduleId ?? fromWalk.moduleId;
  const same = marker.categoryId === fromWalk.categoryId && moduleId === fromWalk.moduleId;
  return {
    categoryId: marker.categoryId,
    moduleId,
    libraryEntryId: marker.libraryEntryId ?? (same ? fromWalk.libraryEntryId : null),
    ...(same && marker.libraryTypeEntryId == null ? {} : { libraryTypeEntryId: marker.libraryTypeEntryId ?? null }),
  };
}

/** Only the parts Plot knows, or null once it knows none: a resend then clears what the last one said. */
function landingOf(landing) {
  const out = {};
  for (const key of ['closet', 'panel', 'port']) if (clean(landing[key])) out[key] = clean(landing[key]);
  return Object.keys(out).length ? out : null;
}

/**
 * The checklist answers a job file brings for a device, under the ids of its
 * Category's own checklist here: the same id, else the same words. An answer
 * given or changed in Survey stays; one still as the last job file brought it
 * (`before`) follows the job. `brought` is what this one says. A device that waits for a Category
 * keeps its answers as they came, with their words: it has no checklist to say them.
 */
function withAnswers(kept, node, category, waiting, before = null, told = null) {
  const brought = {};
  const checklistResponses = { ...kept };
  const items = (category?.checklist || category?.items || []).filter((item) => item && typeof item === 'object');
  let left = 0;
  for (const answer of Array.isArray(node.checklist_answers) ? node.checklist_answers : []) {
    if (!answer || !['string', 'number', 'boolean'].includes(typeof answer.selection) || answer.selection === '') continue;
    const own = items.find((item) => String(item.id) === String(answer.id))
      || items.find((item) => saysStep(item, answer.label));
    // One the device already holds, to a step that is gone from the Template, is not lost.
    const id = own?.id ?? (waiting || kept?.[clean(answer.id)]?.selection != null ? clean(answer.id) : null);
    if (id == null) { left += 1; continue; }
    const label = !own && waiting ? clean(answer.label) : null;
    brought[id] = answer.selection;
    const given = checklistResponses[id]?.selection;
    // Cleared here since the last job, or told Plot and changed again here after: that is the newer one.
    const newer = (given == null && before?.[id] != null) || (told?.[id] === answer.selection && given !== told[id]);
    if (!newer && (given == null || given === before?.[id])) checklistResponses[id] = { ...checklistResponses[id], selection: answer.selection };
    if (label && !checklistResponses[id].label) checklistResponses[id] = { ...checklistResponses[id], label };
  }
  return { checklistResponses, left, brought };
}

export function buildWalkMarkers(input) {
  const {
    nodes = [], nodeTypes = [], template, moduleId, categoryFor = {},
    pageSize, existingMarkers = {}, newId, entityId = null,
    now = new Date().toISOString(), outlineFor = null,
    notes = [], mediaAssets = [], pageLocations = [], keepWaiting = false,
    // suiteId -> the ids its new markers take (walkMarkerIds), so two imports
    // at the same moment write one marker and not two.
    markerIds = null,
    // A walk is sending, not Plot; and the devices on this sheet that Plot sent.
    fromWalkApp = false, plotDevices = null,
    // newToJob(suiteId): a Plot job sends this device to a file it was on before Plot had it.
    newToJob = null,
    // When each walk last came to this drawing by itself, by the walk's id (SENT_AT_META).
    walkCameAt = null,
    // The walk that comes now: `{ id, at }`.
    thisWalk = null,
    // What this drawing told Plot since its last job, by device (plotReturn.js `told.devices`).
    toldPlot = null,
    // categoryRenames(): with it, a device that got another Category in the walk or job is told apart and followed or named.
    renames = null,
    // The walk or job that is sending.
    jobId = null,
  } = input || {};
  const typeById = new Map((nodeTypes || []).map((t) => [t.id, t]));
  const categoriesByModule = new Map();
  // Where a Category type goes: an id in `moduleId`, or { categoryId, moduleId }
  // when the Template's Categories are split over its Modules.
  const targetOf = (typeId) => {
    const pick = categoryFor[typeId];
    if (pick == null) return null;
    const target = typeof pick === 'object' ? pick : { categoryId: pick, moduleId };
    if (!categoriesByModule.has(target.moduleId)) {
      categoriesByModule.set(target.moduleId, new Map(categoriesOf(moduleOf(template, target.moduleId)).map((c) => [c.id, c])));
    }
    const category = categoriesByModule.get(target.moduleId).get(target.categoryId);
    return category ? { category, moduleId: target.moduleId, ...(target.broad ? { broad: true } : {}) } : null;
  };
  const entity = resolveNextSurveyEntity(template?.entities, entityId);
  const lookupPageLocation = buildPageLocationLookup(pageLocations);

  const notesByNodeId = new Map();
  for (const noteRow of Array.isArray(notes) ? notes : []) {
    if (!noteRow || noteRow.node_id == null) continue;
    const key = String(noteRow.node_id);
    const list = notesByNodeId.get(key) || [];
    list.push(noteRow);
    notesByNodeId.set(key, list);
  }

  const audioByNodeId = new Map();
  for (const asset of Array.isArray(mediaAssets) ? mediaAssets : []) {
    if (!asset || asset.kind !== 'audio' || asset.node_id == null) continue;
    const key = String(asset.node_id);
    const list = audioByNodeId.get(key) || [];
    list.push(asset);
    audioByNodeId.set(key, list);
  }

  // A copied node keeps its shared id, so one id can sit on several markers:
  // each node takes the one it made, else the next one no other node made.
  const bySuiteId = new Map();
  for (const [key, marker] of Object.entries(existingMarkers || {})) {
    if (!marker) continue;
    // A marker made in Survey goes out under its own id (suiteIdOf), so it
    // comes back under it too.
    const suiteId = nonEmpty(marker.suiteId) ? marker.suiteId : key;
    const list = bySuiteId.get(suiteId) || [];
    list.push({ key, marker });
    bySuiteId.set(suiteId, list);
  }

  // Two imports at the same moment once put every device in twice. The second
  // of two that are the same in everything goes; one that was worked on stays.
  const doubles = [];
  for (const node of nodes || []) {
    const list = node ? bySuiteId.get(deviceIdOf(node)) : null;
    if (!list || list.length < 2 || nodes.filter((other) => other && deviceIdOf(other) === deviceIdOf(node)).length > 1) continue;
    const first = untouchedMarkerText(list[0].marker);
    if (first) doubles.push(...list.slice(1).filter(({ marker }) => untouchedMarkerText(marker) === first).map(({ key }) => key));
  }

  const nodeIds = new Set((nodes || []).map((node) => clean(node?.id)).filter(Boolean));
  // A marker waits for its own node. Only the first of two that came from one node does: the other is free.
  const kept = new Set();
  for (const list of bySuiteId.values()) {
    const seen = new Set();
    for (const { key, marker } of list) {
      const from = marker.suiteWalkBaseline?.from;
      if (nodeIds.has(from) && !seen.has(from)) kept.add(key);
      seen.add(from);
    }
  }
  const markerFor = (suiteId, node) => {
    const list = bySuiteId.get(suiteId) || [];
    const own = list.findIndex(({ marker }) => clean(node.id) && marker.suiteWalkBaseline?.from === clean(node.id));
    const at = own >= 0 ? own : list.findIndex(({ key }) => !kept.has(key));
    return at < 0 ? null : list.splice(at, 1)[0];
  };

  const markers = {};
  const missing = new Map();
  let added = 0;
  let updated = 0;
  let defaultNodes = 0;
  let unplaced = 0;
  let answersLeft = 0;
  const otherCategory = [];

  for (const node of nodes || []) {
    if (!node) continue;
    if (node.node_type_id == null) { defaultNodes += 1; continue; }
    const type = typeById.get(node.node_type_id);
    const suiteId = deviceIdOf(node);
    const fits = targetOf(node.node_type_id);
    const target = fits?.broad && (bySuiteId.get(suiteId) || []).some(({ marker }) => keepsToItsOwn(marker)) ? null : fits;
    const settled = suiteId && (bySuiteId.get(suiteId) || []).some(({ marker }) => clean(marker.categoryId) && !isWaitingMarker(marker));
    if (!target && !settled) {
      const entry = missing.get(node.node_type_id) || {
        nodeTypeId: node.node_type_id, name: clean(type?.name) || '', count: 0,
      };
      entry.count += 1;
      missing.set(node.node_type_id, entry);
      if (!keepWaiting) continue;
    }
    const category = target?.category || { id: waitingCategoryId(type), name: type?.name, libraryEntryId: type?.library_entry_id };
    const aliases = (type?.aliases || []).map(clean).filter(Boolean);

    const pageNumber = Number.isInteger(node.page_index) ? node.page_index + 1 : null;
    const page = pageNumber ? pageSize?.(pageNumber) : null;
    const point = page ? pageToPoint(node.x_pct, node.y_pct, page) : null;
    const outline = point && outlineFor ? outlineFor(node) : null;
    const shortSide = page ? Math.min(Number(page.width) || 0, Number(page.height) || 0) : 0;
    // Scale dot markers on 11x17 (792 pt short side) and larger architectural sheets (#1722, #1850)
    // while keeping Letter/Legal sheets (612 pt short side) at the compact 12 pt default.
    const dotWidth = shortSide >= 720
      ? Math.max(12, Math.min(48, Math.round(shortSide * 0.025)))
      : undefined;
    const bounds = point
      ? ((outline && buildPolygonMarkerBounds(outline))
        || buildDotMarkerBounds(point, dotWidth ? { width: dotWidth } : undefined))
      : null;

    const pageLoc = Number.isInteger(node.page_index) ? lookupPageLocation(node.floor_id, node.page_index) : null;
    const incomingNoteText = collectNodePlainNote(node, notesByNodeId);
    const allAudioRefs = collectNodeAudioRefs(node, audioByNodeId, now);

    const fromWalk = {
      name: clean(node.title) || category.name || '',
      categoryId: category.id,
      moduleId: target?.moduleId || WAITING_MODULE_ID,
      suiteId,
      // What the sending app calls its Category, so a Template added later
      // still finds this device, and the next send follows the same link.
      ...(clean(type?.name) ? { suiteCategory: { name: clean(type.name), ...(aliases.length ? { aliases } : {}), ...(clean(type.doorType) ? { doorType: clean(type.doorType), doorCode: clean(type.doorCode) } : {}) } } : {}),
      libraryEntryId: clean(category.libraryEntryId) || clean(type?.library_entry_id) || null,
      ...typeLink(category, node),
      building: clean(node.building) || pageLoc?.building || null,
      wing: clean(node.wing) || pageLoc?.wing || null,
      floor: clean(node.floor_label ?? node.floor) || pageLoc?.floor || null,
      location: clean(node.location),
      ...(node.landing ? { suiteLanding: landingOf(node.landing) } : {}),
      ...(clean(node.description) ? { description: clean(node.description) } : {}),
      changedDate: now,
    };

    const prior = suiteId ? markerFor(suiteId, node) : null;
    const incomingAudioRefs = allAudioRefs.filter((ref) => mayBringMedia(prior?.marker.suiteWalkBaseline, ref.id.replace('walkthru-audio-', ''), jobId));
    if (prior) {
      // Keep what the field has done: answers, Entity, note, spot, and any
      // Tag or place fields edited in Survey (#1593). Backfill empty notes and
      // any newly carried Walkthru audio clips (#1872, #1873).
      // It was here before Plot had it, and Plot sends it for the first time: from now on the spot is Plot's.
      const takenOver = Boolean(bounds && clean(node.origin_page_id) && newToJob?.(suiteId));
      const told = toldPlotOf(toldPlot, suiteId, prior.marker);
      const taken = takenByPlot(node, prior.marker.suiteWalkBaseline, told);
      // Told Plot, taken there, and put back here since: it stays, and is told again.
      const spotBack = Boolean(bounds && taken.spotTold && untouchedJobSpot(prior.marker) && !taken.spot(prior.marker, (number) => pageSize?.(number)));
      const movedByJob = !spotBack && Boolean(bounds && clean(node.origin_page_id)
        && (untouchedJobSpot(prior.marker) || taken.spot(prior.marker, (number) => pageSize?.(number)) || (takenOver && (atWalkSpot(prior.marker, prior.marker.suiteWalkBaseline?.spot)
          // Found in the field, and Plot took it where it was.
          || atWalkSpot(prior.marker, { page: pageNumber, x: point[0], y: point[1] })))));
      // Plot owns the spot of a device it sent, so a walk moves only its own.
      const fromWalkOnly = (fromWalkApp || !clean(node.origin_page_id)) && !prior.marker.suiteOrigin;
      const spotBefore = prior.marker.suiteWalkBaseline?.spot;
      const movedByWalk = Boolean(bounds && fromWalkOnly && atWalkSpot(prior.marker, spotBefore));
      const walkSpot = fromWalkOnly ? walkSpotOf(bounds, pageNumber) : null;
      // A marker from before spots were kept, still where the walk has it, starts to follow it now.
      const nextSpot = movedByWalk || (!prior.marker.bounds && walkSpot) || (!spotBefore && atWalkSpot(prior.marker, walkSpot)) ? walkSpot : spotBefore;
      const keepSpot = !movedByJob && !movedByWalk && prior.marker.bounds && prior.marker.pageNumber != null;
      // Moved here, and the job now has it there too: from now on Plot's next spot counts.
      const settledSpot = keepSpot && Boolean(bounds && clean(node.origin_page_id)) && Boolean(prior.marker.suiteOrigin) && atWalkSpot(prior.marker, walkSpotOf(bounds, pageNumber));
      // It had no spot, or came over from another sheet: this is its first one here.
      const firstSpot = Boolean(bounds && clean(node.origin_page_id) && !prior.marker.bounds);
      const fromJob = Boolean(clean(node.origin_page_id));
      const underPlot = fromWalkApp && Boolean(plotDevices?.[suiteId]);
      const nodeId = clean(node.id);
      const heard = heardByPlot(prior.marker, node);
      const again = fromWalkApp ? afterOtherWalk(prior.marker, fromWalk, incomingNoteText, nodeId, underPlot) : { marker: afterPlotHeard(prior.marker, heard), words: fromWalk, noteText: incomingNoteText };
      const { merged, suiteWalkBaseline } = underPlot ? walkUnderPlot(again.marker, again.words) : mergeFieldEditedText(again.marker, again.words, taken);
      const priorBaseline = again.marker.suiteWalkBaseline;
      const walkWords = fromWalkApp ? walkBaselineOf(fromWalk, incomingNoteText) : walkSaidToPlot(node, priorBaseline, walkCameAt);
      // A walk's note that is not new says nothing over Plot's.
      const noteText = underPlot && priorBaseline?.note !== undefined && sameNote(incomingNoteText, priorBaseline.walk?.note ?? incomingNoteText) ? '' : again.noteText;
      // The same for the note.
      const noteBack = !underPlot && taken.putBack('note', noteTextOf(prior.marker.note)) && noteTextOf(prior.marker.note) === String(priorBaseline?.note ?? '');
      const baselineNote = !underPlot && taken.word('note', noteTextOf(prior.marker.note)) ? noteTextOf(prior.marker.note)
        : !underPlot && !noteBack && taken.toldNote(noteTextOf(prior.marker.note)) ? taken.toldNote(noteTextOf(prior.marker.note))
        : priorBaseline && typeof priorBaseline === 'object' && Object.prototype.hasOwnProperty.call(priorBaseline, 'note')
        ? String(priorBaseline.note ?? '')
        : undefined;
      // Under Plot, a note the walk itself brought here last gives way to its next one, as its Location does.
      const heldNote = underPlot && priorBaseline?.walk && noteTextOf(prior.marker.note) === priorBaseline.walk.note ? priorBaseline.walk.note : baselineNote;
      // A job file (Plot) sends every device's words each time, so a note it
      // no longer sends was cleared there: a marker still holding the note the
      // last send brought drops it (KAL-958). A note changed in Survey stays.
      const clearedByJob = !underPlot && !noteBack && !noteText && Boolean(clean(node.origin_page_id))
        && Boolean(baselineNote) && noteTextOf(prior.marker.note) === baselineNote;
      // Its own Category's checklist takes the answers, also when that isn't the one the job names.
      const settledIn = clean(prior.marker.categoryId) && !isWaitingMarker(prior.marker)
        ? categoriesOf(moduleOf(template, prior.marker.moduleId ?? moduleId)).find((c) => c.id === prior.marker.categoryId) : null;
      // Another Category there than the last time it came. Plot owns the ones it sent, so a walk only says so.
      const isTarget = Boolean(target) && prior.marker.categoryId === category.id;
      const other = !isTarget && !isWaitingMarker(prior.marker) && Boolean(clean(prior.marker.categoryId)) && hasOtherCategory(prior.marker, type, renames);
      const follow = other && !underPlot && Boolean(target) && priorBaseline?.category === prior.marker.categoryId && !hasAnswers(prior.marker);
      if (other && !follow) otherCategory.push({ name: clean(prior.marker.name) || clean(node.title) || 'No Tag', category: clean(type.doorType) || clean(type.name) });
      // One that waits goes on waiting for the Category Plot named, also when the walk has another word for it.
      const waitsForPlot = underPlot && !target && isWaitingMarker(prior.marker);
      const given = !waitsForPlot && (isTarget || follow || isWaitingMarker(prior.marker)) ? category.id : priorBaseline?.category;
      const answers = withAnswers(prior.marker.checklistResponses, node, (!follow && settledIn) || category, !settledIn && !target, priorBaseline?.answers, told?.answers);
      answersLeft += answers.left;
      const nextNote = ((noteText && !noteBack) || incomingAudioRefs.length)
        ? mergeIncomingMarkerNote(prior.marker.note, noteBack ? '' : noteText, incomingAudioRefs, heldNote)
        : clearedByJob ? withoutNoteText(prior.marker.note) : prior.marker.note;
      const brought = walkWords && (underPlot || !fromWalkApp) ? broughtByWalk(
        { brought: priorBaseline?.walk?.brought, location: clean(prior.marker.location), note: noteTextOf(prior.marker.note) },
        { location: clean(merged.location), note: nextNote === undefined ? '' : noteTextOf(nextNote) },
        underPlot ? { location: clean(fromWalk.location), note: incomingNoteText } : null, thisWalk, heard,
        underPlot ? null : { location: clean(fromWalk.location), note: incomingNoteText }) : {};
      // Without a stored description baseline (a marker from before #956), a
      // description already on the marker stays, as before.
      const keepDescription = prior.marker.description != null
        && !(priorBaseline && typeof priorBaseline === 'object' && Object.prototype.hasOwnProperty.call(priorBaseline, 'description'));
      markers[prior.key] = {
        ...prior.marker,
        ...again.words,
        ...keptCategory(prior.marker, fromWalk, follow),
        ...(waitsForPlot ? { categoryId: prior.marker.categoryId, libraryEntryId: prior.marker.libraryEntryId ?? fromWalk.libraryEntryId } : {}),
        // One that keeps its own stays under the name that one came with, and is named again the next time.
        ...((underPlot || (other && !follow)) && prior.marker.suiteCategory ? { suiteCategory: prior.marker.suiteCategory } : {}),
        ...merged,
        ...(keepDescription ? { description: prior.marker.description } : {}),
        ...(nextNote !== undefined ? { note: nextNote } : {}),
        suiteWalkBaseline: {
          ...suiteWalkBaseline,
          note: (underPlot ? '' : noteText) || (clearedByJob || noteBack ? '' : baselineNote) || '',
          ...(walkWords ? { walk: { ...withoutBrought(walkWords), ...brought } } : {}),
          ...(!underPlot && nodeId ? { from: nodeId } : priorBaseline?.from ? { from: priorBaseline.from } : {}),
          ...(fromWalkApp ? saidBefore(prior.marker, nodeId) : priorBaseline?.said ? { said: priorBaseline.said } : {}),
          ...walkNodeOf(prior.marker, nodeId, { fromWalkApp, underPlot }),
          ...taken.seen,
          // The answers the last job file brought, so a send back says only the ones changed here.
          ...(fromJob ? { answers: answers.brought } : priorBaseline?.answers ? { answers: priorBaseline.answers } : {}),
          ...(nextSpot ? { spot: nextSpot } : {}),
          // The Category a send gave it, to know one picked in Survey from it.
          ...(given ? { category: given } : {}),
          // The photos and voice notes already brought (deviceMedia.js).
          ...mediaBefore(node, prior.marker, walkCameAt, clean(jobId)),
        },
        checklistResponses: answers.checklistResponses,
        pageNumber: keepSpot ? prior.marker.pageNumber : (bounds ? pageNumber : prior.marker.pageNumber ?? null),
        bounds: keepSpot ? prior.marker.bounds : (bounds || prior.marker.bounds || null),
        ...(underPlot ? {} : movedByJob || firstSpot || takenOver || spotBack ? { suiteOrigin: originOf(node, page, bounds) }
          : settledSpot ? { suiteOrigin: originOf(node, page, prior.marker.bounds) } : renumberedOrigin(prior.marker, node, pageNumber)),
      };
      updated += 1;
      continue;
    }

    const answers = withAnswers({}, node, category, !target);
    answersLeft += answers.left;
    const id = markerIds?.get(suiteId)?.find((own) => !existingMarkers?.[own] && !markers[own]) || newId();
    if (!bounds) unplaced += 1;
    const note = {};
    if (incomingNoteText) note.text = incomingNoteText;
    if (incomingAudioRefs.length) note.media = incomingAudioRefs;
    markers[id] = {
      id,
      ...fromWalk,
      suiteWalkBaseline: {
        ...walkBaselineOf(fromWalk, incomingNoteText),
        category: category.id,
        ...(fromWalkApp ? { walk: walkBaselineOf(fromWalk, incomingNoteText) } : {}),
        ...(bounds && !clean(node.origin_page_id) ? { spot: walkSpotOf(bounds, pageNumber) } : {}),
        ...(clean(node.origin_page_id) ? { answers: answers.brought } : {}),
        ...mediaBefore(node, null, walkCameAt, null),
        ...(clean(node.id) ? { from: clean(node.id) } : {}),
        ...takenByPlot(node, null).seen,
      },
      checklistResponses: answers.checklistResponses,
      entityId: entity?.id ?? null,
      entityName: entity?.name ?? null,
      entityColor: entity?.color ?? null,
      color: entity?.color ?? null,
      note,
      changedBy: '',
      pageNumber: bounds ? pageNumber : null,
      bounds: bounds || null,
      ...(bounds && clean(node.origin_page_id) ? { suiteOrigin: originOf(node, page, bounds) } : {}),
    };
    added += 1;
  }

  return {
    markers,
    added,
    updated,
    defaultNodes,
    unplaced,
    answersLeft,
    otherCategory,
    notInModule: [...missing.values()],
    doubles,
  };
}
