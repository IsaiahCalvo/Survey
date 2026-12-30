// Survey-marker storage in an annotation Y.Doc, shared by the app
// (src/services/annotationDocStore.js re-exports it) and edge functions.
// Plain JS with NO imports — it only calls methods on the Y.Doc it is handed —
// so Deno, Vite and node tests all load the same file. Mirrors
// surveyAgentSpec.js / annotationAgentSpec.js.
//
// Survey markers are NOT Fabric objects and do NOT live in annotationsByPage —
// they are flat bounding-box + metadata records held in a document-level dict
// { [annotationId]: marker }. They could be numerous (hundreds+), so they get
// their OWN keyed Y.Map (minimal per-marker diff) rather than a coarse whole-
// dict meta blob — a single placement becomes one small bounded op, never a
// giant re-serialization of every marker.

export const SURVEY_MARKERS_MAP = 'surveyMarkers';
// Companion deterministic root Y.Map holding per-leaf / per-attachment deltas
// keyed by JSON tuple `[markerId, section, ...]` (#1976, #1977). Because a root
// Y.Map already exists on every peer before any edits occur, concurrent first
// upgrades of older plain-object markers/fields, concurrent photo uploads
// (keyed by attachment id/path), and concurrent first writes to a blank
// checklist line all land on distinct keys and never lose either side to Yjs
// container-creation or whole-array LWW. `surveyMarkers` continues to hold
// standard nested Y.Maps and plain media arrays so older readers calling
// `Y.Map.toJSON()` keep seeing plain objects and arrays.
export const SURVEY_MARKER_PARTS_MAP = 'surveyMarkerParts';

// Two shapes live under each marker id:
//   * a plain object (the original shape): the whole marker is one value, so
//     two screens editing different fields at once keep only one edit;
//   * a nested Y.Map with one entry per field (`fieldMaps` writes, behind the
//     survey-marker-fields flag): concurrent edits to different fields merge.
//     Inside a field-map marker (#1963):
//       - `checklistResponses` is a nested Y.Map keyed by checklist line id,
//         with each line's plain-object response itself a nested Y.Map (and
//         its `note` a nested Y.Map), so two people answering different lines
//         or adding a photo on a line both keep their edits;
//       - `note` is a nested Y.Map keyed by part (`text`, `media`, `photos`,
//         `videos`, ...), pre-allocated on new markers so text vs photo merges
//         even when the marker started without a note;
//       - `tracking` is a nested Y.Map keyed by part (`status`, `assignee`, ...).
// Readers accept plain markers, flat field-map markers (plain checklistResponses
// or note), and nested field-map markers whatever the flag says. A `fieldMaps`
// write upgrades a plain value (or plain nested field) to a Y.Map the first time
// it changes that marker/field; a write without it stores plain objects, as
// before. No imports: a new Y.Map comes from the constructor of the doc's own
// root map.

const DELIVERY_RING_SIZE = 4;

function isYMapValue(value) {
  return !!value && typeof value === 'object' && typeof value.toJSON === 'function'
    && typeof value.forEach === 'function' && typeof value.set === 'function';
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || isYMapValue(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isEmptyPlainObject(value) {
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (value[key] !== undefined) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Companion root map (`surveyMarkerParts`) helpers
// ---------------------------------------------------------------------------

export function getSurveyMarkerPartsMap(doc) {
  return doc.getMap(SURVEY_MARKER_PARTS_MAP);
}

function existingPartsMap(doc) {
  if (!doc || !doc.share || !doc.share.has(SURVEY_MARKER_PARTS_MAP)) return null;
  const map = doc.getMap(SURVEY_MARKER_PARTS_MAP);
  return map && map.size > 0 ? map : null;
}

function partKey(...segments) {
  return JSON.stringify(segments);
}

function parsePartKey(key) {
  if (typeof key !== 'string' || key[0] !== '[') return null;
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && parsed.length >= 3 && typeof parsed[0] === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/** Extract the marker id from a `surveyMarkerParts` key, or null. */
export function markerIdFromPartKey(key) {
  const parsed = parsePartKey(key);
  return parsed ? parsed[0] : null;
}

function mediaItemKey(item) {
  if (!item || typeof item !== 'object') return `raw:${stableStringify(item)}`;
  if (item.id != null && String(item.id) !== '') return `id:${String(item.id)}`;
  if (item.path != null && String(item.path) !== '') return `path:${String(item.path)}`;
  return `raw:${stableStringify(item)}`;
}

function isMediaPartPath(path) {
  return (path[1] === 'note' && path[2] === 'media')
    || (path[1] === 'cl' && ((path.length === 5 && path[3] === 'media') || (path.length === 6 && path[3] === 'note' && path[4] === 'media')));
}

function makePartEntry(value, { markerClock, fieldClock, prev } = {}) {
  const entry = { v: value };
  if (typeof markerClock === 'number') entry.mc = markerClock;
  if (typeof fieldClock === 'number') entry.fc = fieldClock;
  if (prev !== undefined) entry.prev = prev;
  return entry;
}

function isSupersededByPlain(item, entry, plainOrigin, clockProp) {
  if (!plainOrigin || !item || !entry) return false;
  if (item.id.client !== plainOrigin.client) return false;
  return typeof entry[clockProp] === 'number' && entry[clockProp] === plainOrigin.clock;
}

function mergeMediaArray(baseMedia, partMediaMap) {
  if (!partMediaMap || partMediaMap.size === 0) return baseMedia;
  const order = [];
  const byKey = new Map();
  if (Array.isArray(baseMedia)) {
    for (const item of baseMedia) {
      const k = mediaItemKey(item);
      if (!byKey.has(k)) order.push(k);
      byKey.set(k, item);
    }
  }
  const extraKeys = [];
  for (const [k, rec] of partMediaMap) {
    const entry = rec && 'entry' in rec ? rec.entry : rec;
    if (entry && entry.del) {
      byKey.delete(k);
    } else if (entry && 'v' in entry) {
      if (!byKey.has(k)) extraKeys.push(k);
      byKey.set(k, entry.v);
    }
  }
  extraKeys.sort();
  const out = [];
  for (const k of [...order, ...extraKeys]) {
    if (byKey.has(k)) out.push(byKey.get(k));
  }
  if (!Array.isArray(baseMedia) && out.length === 0) return undefined;
  return out;
}

// Merge media entries from `surveyMarkerParts` onto a plain media array written
// by an older client: keeps everything the old client wrote and restores any
// non-tombstoned concurrent uploads the old client could not see.
function mergeMediaOntoPlain(baseMedia, partMediaMap) {
  if (!partMediaMap || partMediaMap.size === 0) return baseMedia;
  const order = [];
  const byKey = new Map();
  if (Array.isArray(baseMedia)) {
    for (const item of baseMedia) {
      const k = mediaItemKey(item);
      if (!byKey.has(k)) order.push(k);
      byKey.set(k, item);
    }
  }
  const extraKeys = [];
  for (const [k, rec] of partMediaMap) {
    const entry = rec && 'entry' in rec ? rec.entry : rec;
    if (!entry || entry.del || !('v' in entry)) continue;
    if (!byKey.has(k)) {
      extraKeys.push(k);
      byKey.set(k, entry.v);
    }
  }
  extraKeys.sort();
  const out = [];
  for (const k of [...order, ...extraKeys]) {
    if (byKey.has(k)) out.push(byKey.get(k));
  }
  if (!Array.isArray(baseMedia) && out.length === 0) return undefined;
  return out;
}

function mergeNoteOntoPlain(baseNote, noteParts, noteMedia, plainOrigin, clockProp) {
  const hasBase = isPlainObject(baseNote);
  const noteObj = hasBase ? { ...baseNote } : {};
  for (const [k, { entry, item }] of noteParts) {
    if (!entry || entry.del || !('v' in entry)) continue;
    if (isSupersededByPlain(item, entry, plainOrigin, clockProp)) continue;
    if (k === 'text' && typeof entry.v === 'string' && entry.v !== '') {
      if (typeof noteObj.text !== 'string' || noteObj.text === '') {
        noteObj.text = entry.v;
      } else if (!noteObj.text.split('\n').includes(entry.v)) {
        noteObj.text = `${entry.v}\n${noteObj.text}`;
      }
    } else if (noteObj[k] === undefined) {
      noteObj[k] = entry.v;
    }
  }
  if (noteMedia.size > 0) {
    const merged = mergeMediaOntoPlain(noteObj.media, noteMedia);
    if (merged !== undefined) noteObj.media = merged;
  }
  if (Object.keys(noteObj).length > 0) return noteObj;
  return hasBase ? noteObj : undefined;
}

function deletePartsMatching(doc, predicate) {
  const parts = existingPartsMap(doc);
  if (!parts) return;
  const drop = [];
  parts.forEach((_v, key) => {
    const parsed = parsePartKey(key);
    if (parsed && predicate(parsed)) drop.push(key);
  });
  for (const key of drop) parts.delete(key);
}

function deleteMarkerParts(doc, markerId) {
  deletePartsMatching(doc, (p) => p[0] === markerId);
}

function deleteNonMediaMarkerParts(doc, markerId) {
  deletePartsMatching(doc, (p) => p[0] === markerId && !isMediaPartPath(p));
}

function deleteSectionParts(doc, markerId, section) {
  deletePartsMatching(doc, (p) => p[0] === markerId && p[1] === section);
}

function deleteNonMediaSectionParts(doc, markerId, section) {
  deletePartsMatching(doc, (p) => p[0] === markerId && p[1] === section && !isMediaPartPath(p));
}

function deleteNonMediaPrefixParts(doc, partPrefix) {
  deletePartsMatching(doc, (p) => partPrefix.every((seg, i) => p[i] === seg) && !isMediaPartPath(p));
}

function deleteChecklistLineParts(doc, markerId, lineId) {
  deletePartsMatching(doc, (p) => p[0] === markerId && p[1] === 'cl' && p[2] === lineId);
}

function groupAllPartsByMarker(doc) {
  const parts = existingPartsMap(doc);
  if (!parts) return null;
  const byMarker = new Map();
  parts.forEach((entry, key) => {
    const path = parsePartKey(key);
    if (!path) return;
    const markerId = path[0];
    let list = byMarker.get(markerId);
    if (!list) {
      list = [];
      byMarker.set(markerId, list);
    }
    list.push({ path, entry, item: parts._map ? parts._map.get(key) : null });
  });
  return byMarker;
}

function collectMarkerParts(doc, markerId) {
  const parts = existingPartsMap(doc);
  if (!parts) return null;
  const list = [];
  parts.forEach((entry, key) => {
    const path = parsePartKey(key);
    if (!path || path[0] !== markerId) return;
    list.push({ path, entry, item: parts._map ? parts._map.get(key) : null });
  });
  return list.length ? list : null;
}

// ---------------------------------------------------------------------------
// Reading marker values (combining `surveyMarkers` with `surveyMarkerParts`)
// ---------------------------------------------------------------------------

function readChecklistLineValue(value) {
  if (!isYMapValue(value)) return value;
  const out = {};
  value.forEach((partVal, partKey) => {
    if (partKey === 'note' && isYMapValue(partVal) && partVal.size === 0) return;
    out[partKey] = isYMapValue(partVal) ? partVal.toJSON() : partVal;
  });
  return out;
}

function readChecklistResponsesValue(value) {
  if (!isYMapValue(value)) return value;
  const out = {};
  value.forEach((lineVal, lineId) => {
    out[lineId] = readChecklistLineValue(lineVal);
  });
  return out;
}

function readFieldValue(key, value) {
  if (!isYMapValue(value)) return value;
  if (key === 'checklistResponses') return readChecklistResponsesValue(value);
  return value.toJSON();
}

function readRawMarkerMap(fields) {
  const out = {};
  fields.forEach((v, k) => {
    if (k === 'note' && isYMapValue(v) && v.size === 0) return;
    out[k] = readFieldValue(k, v);
  });
  return out;
}

function overlayMarkerParts(out, fields, entries, markerItem = null) {
  if (!entries || !entries.length) return out;
  const isWholePlain = !fields;
  const wholeOrigin = isWholePlain && markerItem ? markerItem.origin : null;
  const rootItem = fields ? (fields._item || null) : null;

  const clRaw = fields ? fields.get('checklistResponses') : out.checklistResponses;
  const noteRaw = fields ? fields.get('note') : out.note;
  const trackRaw = fields ? fields.get('tracking') : out.tracking;

  const clMode = !isWholePlain && (clRaw === undefined || isYMapValue(clRaw))
    ? 'ymap'
    : ((isWholePlain || isPlainObject(clRaw)) ? 'plain' : 'skip');
  const noteMode = !isWholePlain && (noteRaw === undefined || isYMapValue(noteRaw))
    ? 'ymap'
    : ((isWholePlain || isPlainObject(noteRaw)) ? 'plain' : 'skip');
  const trackMode = !isWholePlain && (trackRaw === undefined || isYMapValue(trackRaw))
    ? 'ymap'
    : ((isWholePlain || isPlainObject(trackRaw)) ? 'plain' : 'skip');

  const clOrigin = isWholePlain ? wholeOrigin : (fields._map?.get('checklistResponses')?.origin || null);
  const clClockProp = isWholePlain ? 'mc' : 'fc';
  const noteOrigin = isWholePlain ? wholeOrigin : (fields._map?.get('note')?.origin || null);
  const noteClockProp = isWholePlain ? 'mc' : 'fc';
  const trackOrigin = isWholePlain ? wholeOrigin : (fields._map?.get('tracking')?.origin || null);
  const trackClockProp = isWholePlain ? 'mc' : 'fc';

  const noteParts = new Map();
  const noteMedia = new Map();
  const trackParts = new Map();
  const clByLine = new Map();

  for (const rec of entries) {
    const { path, entry, item } = rec;
    const section = path[1];
    if (section === 'field' && path.length === 3) {
      const fieldKey = path[2];
      if (isWholePlain) {
        if (!entry || entry.del || !('v' in entry)) continue;
        if (isSupersededByPlain(item, entry, wholeOrigin, 'mc')) continue;
        if (out[fieldKey] === undefined || ('prev' in entry && stableStringify(out[fieldKey]) === stableStringify(entry.prev))) {
          out[fieldKey] = entry.v;
        }
      } else {
        const fieldItem = fields._map ? fields._map.get(fieldKey) : null;
        const eligible = !fieldItem
          || (rootItem && fieldItem.id.client === rootItem.id.client && fieldItem.origin === null)
          || (item && fieldItem.id.client === item.id.client);
        if (!eligible) continue;
        if (entry && entry.del) delete out[fieldKey];
        else if (entry && 'v' in entry) out[fieldKey] = entry.v;
      }
    } else if (section === 'note' && noteMode !== 'skip') {
      if (path.length === 4 && path[2] === 'media') {
        noteMedia.set(path[3], rec);
      } else if (path.length === 3) {
        noteParts.set(path[2], rec);
      }
    } else if (section === 'tracking' && trackMode !== 'skip' && path.length === 3) {
      trackParts.set(path[2], rec);
    } else if (section === 'cl' && clMode !== 'skip' && path.length >= 4) {
      const lineId = path[2];
      let bucket = clByLine.get(lineId);
      if (!bucket) {
        bucket = { parts: new Map(), media: new Map(), noteParts: new Map(), noteMedia: new Map() };
        clByLine.set(lineId, bucket);
      }
      if (path.length === 4) {
        bucket.parts.set(path[3], rec);
      } else if (path.length === 5 && path[3] === 'media') {
        bucket.media.set(path[4], rec);
      } else if (path.length === 5 && path[3] === 'note') {
        bucket.noteParts.set(path[4], rec);
      } else if (path.length === 6 && path[3] === 'note' && path[4] === 'media') {
        bucket.noteMedia.set(path[5], rec);
      }
    }
  }

  if (noteParts.size > 0 || noteMedia.size > 0) {
    if (noteMode === 'ymap') {
      const noteObj = isPlainObject(out.note) ? { ...out.note } : {};
      for (const [k, { entry }] of noteParts) {
        if (entry && entry.del) delete noteObj[k];
        else if (entry && 'v' in entry) noteObj[k] = entry.v;
      }
      if (noteMedia.size > 0) {
        const merged = mergeMediaArray(noteObj.media, noteMedia);
        if (merged === undefined) delete noteObj.media;
        else noteObj.media = merged;
      }
      if (Object.keys(noteObj).length > 0) out.note = noteObj;
      else delete out.note;
    } else if (noteMode === 'plain') {
      const mergedNote = mergeNoteOntoPlain(out.note, noteParts, noteMedia, noteOrigin, noteClockProp);
      if (mergedNote !== undefined) out.note = mergedNote;
    }
  }

  if (trackParts.size > 0) {
    if (trackMode === 'ymap') {
      const trackObj = isPlainObject(out.tracking) ? { ...out.tracking } : {};
      for (const [k, { entry }] of trackParts) {
        if (entry && entry.del) delete trackObj[k];
        else if (entry && 'v' in entry) trackObj[k] = entry.v;
      }
      if (Object.keys(trackObj).length > 0 || 'tracking' in out) out.tracking = trackObj;
    } else if (trackMode === 'plain') {
      const trackObj = isPlainObject(out.tracking) ? { ...out.tracking } : {};
      for (const [k, { entry, item }] of trackParts) {
        if (!entry || entry.del || !('v' in entry)) continue;
        if (isSupersededByPlain(item, entry, trackOrigin, trackClockProp)) continue;
        if (trackObj[k] === undefined) trackObj[k] = entry.v;
      }
      if (Object.keys(trackObj).length > 0 || isPlainObject(out.tracking)) out.tracking = trackObj;
    }
  }

  if (clByLine.size > 0) {
    if (clMode === 'ymap') {
      const clObj = isPlainObject(out.checklistResponses) ? { ...out.checklistResponses } : {};
      for (const [lineId, bucket] of clByLine) {
        const lineObj = isPlainObject(clObj[lineId]) ? { ...clObj[lineId] } : {};
        for (const [k, { entry }] of bucket.parts) {
          if (entry && entry.del) delete lineObj[k];
          else if (entry && 'v' in entry) lineObj[k] = entry.v;
        }
        if (bucket.media.size > 0) {
          const merged = mergeMediaArray(lineObj.media, bucket.media);
          if (merged === undefined) delete lineObj.media;
          else lineObj.media = merged;
        }
        if (bucket.noteParts.size > 0 || bucket.noteMedia.size > 0) {
          const lnObj = isPlainObject(lineObj.note) ? { ...lineObj.note } : {};
          for (const [k, { entry }] of bucket.noteParts) {
            if (entry && entry.del) delete lnObj[k];
            else if (entry && 'v' in entry) lnObj[k] = entry.v;
          }
          if (bucket.noteMedia.size > 0) {
            const merged = mergeMediaArray(lnObj.media, bucket.noteMedia);
            if (merged === undefined) delete lnObj.media;
            else lnObj.media = merged;
          }
          if (Object.keys(lnObj).length > 0) lineObj.note = lnObj;
          else delete lineObj.note;
        }
        if (Object.keys(lineObj).length > 0) clObj[lineId] = lineObj;
        else delete clObj[lineId];
      }
      out.checklistResponses = clObj;
    } else if (clMode === 'plain') {
      const clObj = isPlainObject(out.checklistResponses) ? { ...out.checklistResponses } : {};
      for (const [lineId, bucket] of clByLine) {
        const hasBaseLine = isPlainObject(clObj[lineId]);
        const lineObj = hasBaseLine ? { ...clObj[lineId] } : {};
        for (const [k, { entry, item }] of bucket.parts) {
          if (!entry || entry.del || !('v' in entry)) continue;
          if (isSupersededByPlain(item, entry, clOrigin, clClockProp)) continue;
          if (lineObj[k] === undefined) lineObj[k] = entry.v;
        }
        if (bucket.media.size > 0) {
          const merged = mergeMediaOntoPlain(lineObj.media, bucket.media);
          if (merged !== undefined) lineObj.media = merged;
        }
        if (bucket.noteParts.size > 0 || bucket.noteMedia.size > 0) {
          const mergedNote = mergeNoteOntoPlain(lineObj.note, bucket.noteParts, bucket.noteMedia, clOrigin, clClockProp);
          if (mergedNote !== undefined && Object.keys(mergedNote).length > 0) lineObj.note = mergedNote;
        }
        if (hasBaseLine || Object.keys(lineObj).length > 0) clObj[lineId] = lineObj;
      }
      if (Object.keys(clObj).length > 0 || isPlainObject(out.checklistResponses)) out.checklistResponses = clObj;
    }
  }

  return out;
}

/**
 * A device that went on to another drawing (KAL-1055) stays in this document
 * under this field, out of sight. Deleted, it would take every answer with it
 * that somebody with no internet gives on it here and sends later: in Yjs a
 * delete wins over edits inside the deleted thing. What comes late is taken to
 * the other drawing (src/suite/wentOn.js).
 */
export const MARKER_WENT_TO = 'suiteWentTo';
const wentOn = (value) => Boolean(isYMapValue(value) ? value.get(MARKER_WENT_TO) : value?.[MARKER_WENT_TO]);

function readSurveyMarkerValueWithParts(value, markerId, entries, markerItem = null) {
  if (!value || typeof value !== 'object') return null;
  if (!isYMapValue(value)) {
    if (!entries || !entries.length || !isPlainObject(value)) return value;
    return overlayMarkerParts({ ...value }, null, entries, markerItem);
  }
  const out = readRawMarkerMap(value);
  if (!entries || !entries.length) return out;
  return overlayMarkerParts(out, value, entries, null);
}

/** A stored marker value (plain object or nested Y.Map) as a plain object. */
export function readSurveyMarkerValue(value, doc = null, markerId = null) {
  if (!value || typeof value !== 'object' || wentOn(value)) return null;
  return readStoredMarker(value, doc, markerId);
}

function readStoredMarker(value, doc, markerId) {
  if (!isYMapValue(value)) {
    if (doc && markerId != null && isPlainObject(value)) {
      const entries = collectMarkerParts(doc, markerId);
      if (entries) {
        const map = getSurveyMarkersMap(doc);
        const markerItem = map._map ? map._map.get(markerId) : null;
        return overlayMarkerParts({ ...value }, null, entries, markerItem);
      }
    }
    return value;
  }
  const out = readRawMarkerMap(value);
  const resolvedDoc = doc || value.doc;
  const resolvedId = markerId != null
    ? markerId
    : (value._item && typeof value._item.parentSub === 'string' ? value._item.parentSub : null);
  if (resolvedDoc && resolvedId != null) {
    const entries = collectMarkerParts(resolvedDoc, resolvedId);
    if (entries) return overlayMarkerParts(out, value, entries, null);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Encoding new Y.Maps
// ---------------------------------------------------------------------------

function encodeFlatMap(Ctor, obj) {
  const map = new Ctor();
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined) map.set(key, obj[key]);
  }
  return map;
}

function encodeChecklistLine(Ctor, lineVal) {
  if (!isPlainObject(lineVal)) return lineVal;
  const map = new Ctor();
  for (const key of Object.keys(lineVal)) {
    const v = lineVal[key];
    if (v === undefined) continue;
    if (key === 'note' && isPlainObject(v)) map.set('note', encodeFlatMap(Ctor, v));
    else map.set(key, v);
  }
  if (!('note' in lineVal) || lineVal.note === undefined) {
    map.set('note', new Ctor());
  }
  return map;
}

function encodeFieldValue(Ctor, key, value) {
  if (key === 'checklistResponses' && isPlainObject(value)) {
    const map = new Ctor();
    for (const lineId of Object.keys(value)) {
      if (value[lineId] !== undefined) map.set(lineId, encodeChecklistLine(Ctor, value[lineId]));
    }
    return map;
  }
  if ((key === 'note' || key === 'tracking') && isPlainObject(value)) {
    return encodeFlatMap(Ctor, value);
  }
  return value;
}

function newFieldMap(rootMap, marker) {
  const Ctor = rootMap.constructor;
  const fields = new Ctor();
  for (const key of Object.keys(marker)) {
    if (marker[key] !== undefined) fields.set(key, encodeFieldValue(Ctor, key, marker[key]));
  }
  // Pre-allocate a shared Y.Map for `note` even when a freshly placed marker
  // omits it, so concurrent note text vs photo edits land on distinct keys of
  // the same Y.Map instead of racing on `fields.set('note', new Y.Map())`.
  if (!('note' in marker) || marker.note === undefined) {
    fields.set('note', new Ctor());
  }
  return fields;
}

// ---------------------------------------------------------------------------
// Patching (writes both `surveyMarkers` nested Y.Maps and `surveyMarkerParts`)
// ---------------------------------------------------------------------------

function isEchoValue(echoVersions, readValue, nextVal) {
  if (!echoVersions || !echoVersions.length) return false;
  const target = stableStringify(nextVal);
  for (const version of echoVersions) {
    if (stableStringify(readValue(version)) === target) return true;
  }
  return false;
}

// True when a photo-only note write carries a default empty `text: ''` over an
// absent note text; skipping it prevents wiping a concurrent note text edit.
function isDefaultEmptyNoteText(partKey, nextPart, prevPart, nextNoteObj) {
  if (partKey !== 'text' || nextPart !== '') return false;
  if (prevPart !== undefined) return false;
  return Object.keys(nextNoteObj).some((k) => k !== 'text' && nextNoteObj[k] !== undefined);
}

// Reconcile a `media` array part by attachment key (id, else path, else raw):
// writes per-attachment add/update/delete entries to `surveyMarkerParts` and
// keeps a plain array in `targetMap.get('media')` for older readers.
function patchMediaPart(targetMap, nextMedia, prevMedia, curMergedMedia, doc, mediaPathPrefix) {
  const parts = doc ? getSurveyMarkerPartsMap(doc) : null;
  if (!Array.isArray(nextMedia)) {
    // Non-array media (or deletion of the `media` property itself).
    if (parts) {
      if (Array.isArray(prevMedia)) {
        for (const item of prevMedia) {
          parts.set(partKey(...mediaPathPrefix, mediaItemKey(item)), { del: true });
        }
      } else if (Array.isArray(curMergedMedia)) {
        for (const item of curMergedMedia) {
          parts.set(partKey(...mediaPathPrefix, mediaItemKey(item)), { del: true });
        }
      }
    }
    if (nextMedia === undefined) {
      if (targetMap.has('media')) { targetMap.delete('media'); return true; }
      return false;
    }
    const cur = targetMap.get('media');
    if (cur === undefined || stableStringify(cur) !== stableStringify(nextMedia)) {
      targetMap.set('media', nextMedia);
      return true;
    }
    return false;
  }

  const baseArr = prevMedia !== null ? (Array.isArray(prevMedia) ? prevMedia : []) : (Array.isArray(curMergedMedia) ? curMergedMedia : []);
  const prevByKey = new Map();
  for (const item of baseArr) prevByKey.set(mediaItemKey(item), item);
  const nextByKey = new Map();
  for (const item of nextMedia) nextByKey.set(mediaItemKey(item), item);

  const addedOrUpdated = new Map();
  const removedKeys = new Set();
  for (const [k, item] of nextByKey) {
    if (!prevByKey.has(k) || stableStringify(prevByKey.get(k)) !== stableStringify(item)) {
      addedOrUpdated.set(k, item);
    }
  }
  for (const k of prevByKey.keys()) {
    if (!nextByKey.has(k)) removedKeys.add(k);
  }

  let wrote = false;
  if (parts) {
    for (const [k, item] of addedOrUpdated) {
      const pk = partKey(...mediaPathPrefix, k);
      const curPart = parts.get(pk);
      if (!curPart || curPart.del || stableStringify(curPart.v) !== stableStringify(item)) {
        parts.set(pk, { v: item });
        wrote = true;
      }
    }
    for (const k of removedKeys) {
      const pk = partKey(...mediaPathPrefix, k);
      const curPart = parts.get(pk);
      if (!curPart || !curPart.del) {
        parts.set(pk, { del: true });
        wrote = true;
      }
    }
  }

  // Build the plain array for `targetMap.set('media', ...)` by applying this
  // diff onto `curMergedMedia` so concurrent photos already in the doc stay.
  let mergedArray;
  if (prevMedia !== null && Array.isArray(curMergedMedia)) {
    const order = [];
    const byKey = new Map();
    for (const item of curMergedMedia) {
      const k = mediaItemKey(item);
      if (!byKey.has(k)) order.push(k);
      byKey.set(k, item);
    }
    for (const k of removedKeys) byKey.delete(k);
    for (const [k, item] of addedOrUpdated) {
      if (!byKey.has(k)) order.push(k);
      byKey.set(k, item);
    }
    mergedArray = [];
    for (const k of order) {
      if (byKey.has(k)) mergedArray.push(byKey.get(k));
    }
  } else {
    mergedArray = nextMedia;
  }

  const curStored = targetMap.get('media');
  if (curStored === undefined || stableStringify(curStored) !== stableStringify(mergedArray)) {
    targetMap.set('media', mergedArray);
    wrote = true;
  }
  return wrote;
}

// Patch a flat nested Y.Map (note or tracking) against `nextObj`. When
// `prevObj` is provided, only keys that changed from `prevObj` -> `nextObj`
// are written or deleted; keys untouched on this screen stay as they are in
// the doc.
function patchFlatNestedMap(
  map,
  nextObj,
  prevObj,
  {
    isNote = false,
    echoVersions = null,
    readEchoPart = null,
    doc = null,
    partPrefix = null,
    curMergedObj = null,
    forceWriteParts = false,
    markerClock = undefined,
    fieldClock = undefined,
  } = {},
) {
  const parts = doc && partPrefix ? getSurveyMarkerPartsMap(doc) : null;
  let wrote = false;
  const writePart = (k, nextPart) => {
    if (!parts) return false;
    const pk = partKey(...partPrefix, k);
    const curP = parts.get(pk);
    if (!forceWriteParts && !curP) return false;
    if (!curP || curP.del || stableStringify(curP.v) !== stableStringify(nextPart)
      || (typeof markerClock === 'number' && curP.mc !== markerClock)
      || (typeof fieldClock === 'number' && curP.fc !== fieldClock)) {
      parts.set(pk, makePartEntry(nextPart, { markerClock, fieldClock }));
      return true;
    }
    return false;
  };
  const deletePart = (k) => {
    if (!parts) return false;
    const pk = partKey(...partPrefix, k);
    if (!forceWriteParts && !parts.has(pk)) return false;
    const curP = parts.get(pk);
    if (!curP || !curP.del) {
      parts.set(pk, { del: true });
      return true;
    }
    return false;
  };

  if (prevObj == null) {
    const drop = [];
    map.forEach((_v, k) => { if (!(k in nextObj) || nextObj[k] === undefined) drop.push(k); });
    if (isPlainObject(curMergedObj)) {
      for (const k of Object.keys(curMergedObj)) {
        if (!(k in nextObj) || nextObj[k] === undefined) {
          if (!drop.includes(k)) drop.push(k);
        }
      }
    }
    for (const k of drop) {
      if (isNote && k === 'media') {
        if (patchMediaPart(map, undefined, null, curMergedObj?.media, doc, [...partPrefix, 'media'])) wrote = true;
      } else {
        if (map.has(k)) { map.delete(k); wrote = true; }
        if (deletePart(k)) wrote = true;
      }
    }
    for (const k of Object.keys(nextObj)) {
      const nextPart = nextObj[k];
      if (nextPart === undefined) continue;
      if (isNote && k === 'media' && partPrefix) {
        if (patchMediaPart(map, nextPart, null, curMergedObj?.media, doc, [...partPrefix, 'media'])) wrote = true;
        continue;
      }
      const curPart = map.get(k);
      const curMergedPart = isPlainObject(curMergedObj) ? curMergedObj[k] : curPart;
      if (isNote && isDefaultEmptyNoteText(k, nextPart, curMergedPart, nextObj)) continue;
      const differsFromMap = curPart === undefined || stableStringify(curPart) !== stableStringify(nextPart);
      const differsFromMerged = curMergedPart === undefined || stableStringify(curMergedPart) !== stableStringify(nextPart);
      if (differsFromMap) {
        map.set(k, nextPart);
        wrote = true;
      }
      if ((differsFromMerged || differsFromMap) && writePart(k, nextPart)) {
        wrote = true;
      }
    }
    return wrote;
  }

  const keys = new Set([...Object.keys(prevObj), ...Object.keys(nextObj)]);
  for (const k of keys) {
    const prevPart = prevObj[k];
    const nextPart = nextObj[k];
    if (stableStringify(prevPart) === stableStringify(nextPart)) continue;
    if (isNote && isDefaultEmptyNoteText(k, nextPart, prevPart, nextObj)) continue;
    if (readEchoPart && isEchoValue(echoVersions, (v) => readEchoPart(v, k), nextPart)) continue;
    if (isNote && k === 'media' && partPrefix) {
      if (patchMediaPart(map, nextPart, prevPart, curMergedObj?.media, doc, [...partPrefix, 'media'])) wrote = true;
      continue;
    }
    if (nextPart === undefined) {
      if (map.has(k)) { map.delete(k); wrote = true; }
      if (deletePart(k)) wrote = true;
    } else {
      const curPart = map.get(k);
      if (curPart === undefined || stableStringify(curPart) !== stableStringify(nextPart)) {
        map.set(k, nextPart);
        wrote = true;
      }
      if (writePart(k, nextPart)) wrote = true;
    }
  }
  return wrote;
}

function ensureFlatNestedMap(parentMap, key, Ctor, { acceptStringAsText = false, mergedSeed = null, onUpgrade = null } = {}) {
  const cur = parentMap.get(key);
  if (isYMapValue(cur)) return { map: cur, upgraded: false, oldPlain: null, fieldClock: undefined };
  let seed = {};
  if (isPlainObject(mergedSeed)) seed = mergedSeed;
  else if (isPlainObject(cur)) seed = cur;
  else if (acceptStringAsText && typeof cur === 'string') seed = { text: cur };
  if (onUpgrade && cur !== undefined) onUpgrade();
  const map = encodeFlatMap(Ctor, seed);
  parentMap.set(key, map);
  const fieldClock = parentMap._map ? parentMap._map.get(key)?.id?.clock : undefined;
  return { map, upgraded: true, oldPlain: seed, fieldClock };
}

function clearNoteMap(fields, doc, partPrefix) {
  let wrote = false;
  const cur = fields.get('note');
  if (isYMapValue(cur)) {
    if (cur.size > 0) {
      const keys = [];
      cur.forEach((_v, k) => keys.push(k));
      for (const k of keys) cur.delete(k);
      wrote = true;
    }
  } else if (fields.has('note')) {
    fields.delete('note');
    wrote = true;
  }
  if (doc && partPrefix) {
    const before = existingPartsMap(doc)?.size || 0;
    deletePartsMatching(doc, (p) => partPrefix.every((seg, i) => p[i] === seg));
    if ((existingPartsMap(doc)?.size || 0) !== before) wrote = true;
  }
  return wrote;
}

function patchNoteField(
  parentMap,
  key,
  Ctor,
  nextNote,
  prevNote,
  {
    echoVersions = null,
    readEchoNote = null,
    doc = null,
    partPrefix = null,
    curMergedNote = null,
    forceWriteParts = false,
    markerClock = undefined,
    fieldClock = undefined,
  } = {},
) {
  if (nextNote === undefined) {
    return key === 'note'
      ? clearNoteMap(parentMap, doc, partPrefix)
      : (parentMap.has(key) ? (parentMap.delete(key), true) : false);
  }
  if (!isPlainObject(nextNote)) {
    if (doc && partPrefix) {
      deletePartsMatching(doc, (p) => partPrefix.every((seg, i) => p[i] === seg));
    }
    const cur = parentMap.get(key);
    const curRead = isYMapValue(cur) ? cur.toJSON() : cur;
    if (cur === undefined || stableStringify(curRead) !== stableStringify(nextNote)) {
      parentMap.set(key, nextNote);
      return true;
    }
    return false;
  }
  if (prevNote === undefined && isEmptyPlainObject(nextNote)) {
    const cur = parentMap.get(key);
    if (isYMapValue(cur) && cur.size === 0 && !curMergedNote) return false;
  }
  const prevObj = prevNote === null
    ? null
    : (isPlainObject(prevNote) ? prevNote : (typeof prevNote === 'string' ? { text: prevNote } : {}));
  // If base is provided, check whether any part actually changed before
  // upgrading a plain-object note in the doc.
  if (prevObj !== null) {
    let anyChange = false;
    for (const k of new Set([...Object.keys(prevObj), ...Object.keys(nextNote)])) {
      if (stableStringify(prevObj[k]) === stableStringify(nextNote[k])) continue;
      if (isDefaultEmptyNoteText(k, nextNote[k], prevObj[k], nextNote)) continue;
      if (readEchoNote && isEchoValue(echoVersions, (v) => {
        const n = readEchoNote(v);
        return isPlainObject(n) ? n[k] : undefined;
      }, nextNote[k])) continue;
      anyChange = true;
      break;
    }
    if (!anyChange) return false;
  }
  const { map, upgraded, oldPlain, fieldClock: upgradedClock } = ensureFlatNestedMap(parentMap, key, Ctor, {
    acceptStringAsText: true,
    mergedSeed: isPlainObject(curMergedNote) ? curMergedNote : null,
    onUpgrade: doc && partPrefix
      ? () => deleteNonMediaPrefixParts(doc, partPrefix)
      : null,
  });
  const effectivePrev = prevObj !== null ? prevObj : (upgraded && oldPlain ? oldPlain : null);
  const effectiveFieldClock = upgraded ? upgradedClock : fieldClock;
  const wrote = patchFlatNestedMap(map, nextNote, effectivePrev, {
    isNote: true,
    echoVersions,
    readEchoPart: readEchoNote ? (v, partKeyName) => {
      const n = readEchoNote(v);
      return isPlainObject(n) ? n[partKeyName] : undefined;
    } : null,
    doc,
    partPrefix,
    curMergedObj: isPlainObject(curMergedNote) ? curMergedNote : (oldPlain || null),
    forceWriteParts: forceWriteParts || upgraded,
    markerClock,
    fieldClock: effectiveFieldClock,
  });
  return upgraded || wrote;
}

function writeChecklistLineParts(
  doc,
  markerId,
  lineId,
  nextLine,
  prevLine,
  { markerClock = undefined, fieldClock = undefined } = {},
) {
  if (!doc || !isPlainObject(nextLine)) return;
  const parts = getSurveyMarkerPartsMap(doc);
  const prevObj = isPlainObject(prevLine) ? prevLine : {};
  for (const k of Object.keys(nextLine)) {
    const nextPart = nextLine[k];
    if (nextPart === undefined) continue;
    const prevPart = prevObj[k];
    if (prevLine != null && stableStringify(prevPart) === stableStringify(nextPart)) continue;
    if (k === 'note' && isPlainObject(nextPart)) {
      const prevNoteObj = isPlainObject(prevPart) ? prevPart : {};
      for (const nk of Object.keys(nextPart)) {
        const nv = nextPart[nk];
        if (nv === undefined) continue;
        if (prevLine != null && stableStringify(prevNoteObj[nk]) === stableStringify(nv)) continue;
        if (isDefaultEmptyNoteText(nk, nv, prevNoteObj[nk], nextPart)) continue;
        if (nk === 'media' && Array.isArray(nv)) {
          for (const item of nv) {
            parts.set(partKey(markerId, 'cl', lineId, 'note', 'media', mediaItemKey(item)), { v: item });
          }
        } else {
          parts.set(
            partKey(markerId, 'cl', lineId, 'note', nk),
            makePartEntry(nv, { markerClock, fieldClock }),
          );
        }
      }
    } else if (k === 'media' && Array.isArray(nextPart)) {
      for (const item of nextPart) {
        parts.set(partKey(markerId, 'cl', lineId, 'media', mediaItemKey(item)), { v: item });
      }
    } else {
      parts.set(
        partKey(markerId, 'cl', lineId, k),
        makePartEntry(nextPart, { markerClock, fieldClock }),
      );
    }
  }
}

function patchChecklistLine(
  clMap,
  lineId,
  Ctor,
  nextLine,
  prevLine,
  echoVersions,
  doc,
  markerId,
  curMergedLine,
  { forceWriteParts = false, markerClock = undefined, fieldClock = undefined } = {},
) {
  const parts = doc ? getSurveyMarkerPartsMap(doc) : null;
  if (nextLine === undefined) {
    let wrote = false;
    if (clMap.has(lineId)) { clMap.delete(lineId); wrote = true; }
    if (doc) {
      const before = existingPartsMap(doc)?.size || 0;
      deleteChecklistLineParts(doc, markerId, lineId);
      if ((existingPartsMap(doc)?.size || 0) !== before) wrote = true;
    }
    return wrote;
  }
  if (!isPlainObject(nextLine)) {
    if (doc) deleteChecklistLineParts(doc, markerId, lineId);
    const curLine = clMap.get(lineId);
    const curRead = readChecklistLineValue(curLine);
    if (curLine === undefined || stableStringify(curRead) !== stableStringify(nextLine)) {
      clMap.set(lineId, nextLine);
      return true;
    }
    return false;
  }
  const curLine = clMap.get(lineId);
  if (prevLine === null) {
    // Full reconciliation of this line (no base).
    if (!isYMapValue(curLine)) {
      const oldPlain = isPlainObject(curMergedLine)
        ? curMergedLine
        : (isPlainObject(curLine) ? curLine : null);
      if (curLine === undefined || stableStringify(oldPlain ?? curLine) !== stableStringify(nextLine)) {
        clMap.set(lineId, encodeChecklistLine(Ctor, nextLine));
        writeChecklistLineParts(doc, markerId, lineId, nextLine, oldPlain, { markerClock, fieldClock });
        if (oldPlain && parts) {
          for (const k of Object.keys(oldPlain)) {
            if (!(k in nextLine) || nextLine[k] === undefined) {
              parts.set(partKey(markerId, 'cl', lineId, k), { del: true });
            }
          }
        }
        return true;
      }
      return false;
    }
    let wrote = false;
    const drop = [];
    curLine.forEach((v, k) => {
      if (k === 'note' && isYMapValue(v) && v.size === 0) return;
      if (!(k in nextLine) || nextLine[k] === undefined) drop.push(k);
    });
    if (isPlainObject(curMergedLine)) {
      for (const k of Object.keys(curMergedLine)) {
        if (!(k in nextLine) || nextLine[k] === undefined) {
          if (!drop.includes(k)) drop.push(k);
        }
      }
    }
    for (const k of drop) {
      if (k === 'note') {
        if (clearNoteMap(curLine, doc, [markerId, 'cl', lineId, 'note'])) wrote = true;
      } else if (k === 'media') {
        if (patchMediaPart(curLine, undefined, null, curMergedLine?.media, doc, [markerId, 'cl', lineId, 'media'])) wrote = true;
      } else {
        if (curLine.has(k)) { curLine.delete(k); wrote = true; }
        if (parts && (forceWriteParts || parts.has(partKey(markerId, 'cl', lineId, k)))) {
          parts.set(partKey(markerId, 'cl', lineId, k), { del: true });
          wrote = true;
        }
      }
    }
    for (const k of Object.keys(nextLine)) {
      const nextPart = nextLine[k];
      if (nextPart === undefined) continue;
      if (k === 'note') {
        if (patchNoteField(curLine, 'note', Ctor, nextPart, null, {
          doc,
          partPrefix: [markerId, 'cl', lineId, 'note'],
          curMergedNote: curMergedLine?.note,
          forceWriteParts,
          markerClock,
          fieldClock,
        })) wrote = true;
      } else if (k === 'media') {
        if (patchMediaPart(curLine, nextPart, null, curMergedLine?.media, doc, [markerId, 'cl', lineId, 'media'])) wrote = true;
      } else {
        const curPart = curLine.get(k);
        const curRead = isYMapValue(curPart) ? curPart.toJSON() : curPart;
        const curMergedPart = isPlainObject(curMergedLine) ? curMergedLine[k] : curRead;
        const differsFromMap = curPart === undefined || stableStringify(curRead) !== stableStringify(nextPart);
        const differsFromMerged = curMergedPart === undefined || stableStringify(curMergedPart) !== stableStringify(nextPart);
        if (differsFromMap) {
          curLine.set(k, nextPart);
          wrote = true;
        }
        if (parts && (differsFromMap || differsFromMerged)) {
          const pk = partKey(markerId, 'cl', lineId, k);
          const curP = parts.get(pk);
          if ((forceWriteParts || curP) && (!curP || curP.del || stableStringify(curP.v) !== stableStringify(nextPart))) {
            parts.set(pk, makePartEntry(nextPart, { markerClock, fieldClock }));
            wrote = true;
          }
        }
      }
    }
    return wrote;
  }

  // Diff-based patch for this line against `prevLine`.
  const prevObj = isPlainObject(prevLine) ? prevLine : {};
  let lineMap = curLine;
  let upgraded = false;
  const ensureLineMap = () => {
    if (isYMapValue(lineMap)) return lineMap;
    if (isPlainObject(curMergedLine)) {
      lineMap = encodeChecklistLine(Ctor, curMergedLine);
    } else if (isPlainObject(lineMap)) {
      lineMap = encodeChecklistLine(Ctor, lineMap);
    } else {
      lineMap = new Ctor();
      lineMap.set('note', new Ctor());
    }
    clMap.set(lineId, lineMap);
    upgraded = true;
    return lineMap;
  };

  let wrote = false;
  const keys = new Set([...Object.keys(prevObj), ...Object.keys(nextLine)]);
  for (const k of keys) {
    const prevPart = prevObj[k];
    const nextPart = nextLine[k];
    if (stableStringify(prevPart) === stableStringify(nextPart)) continue;
    if (isEchoValue(echoVersions, (v) => v?.checklistResponses?.[lineId]?.[k], nextPart)) continue;
    const target = ensureLineMap();
    const lineForceParts = forceWriteParts || upgraded;
    if (k === 'note') {
      if (patchNoteField(target, 'note', Ctor, nextPart, prevPart, {
        echoVersions,
        readEchoNote: (v) => v?.checklistResponses?.[lineId]?.note,
        doc,
        partPrefix: [markerId, 'cl', lineId, 'note'],
        curMergedNote: curMergedLine?.note,
        forceWriteParts: lineForceParts,
        markerClock,
        fieldClock,
      })) wrote = true;
    } else if (k === 'media') {
      if (patchMediaPart(target, nextPart, prevPart, curMergedLine?.media, doc, [markerId, 'cl', lineId, 'media'])) wrote = true;
    } else if (nextPart === undefined) {
      if (target.has(k)) { target.delete(k); wrote = true; }
      const pk = parts ? partKey(markerId, 'cl', lineId, k) : null;
      if (parts && (lineForceParts || parts.has(pk))) {
        parts.set(pk, { del: true });
        wrote = true;
      }
    } else {
      const curPart = target.get(k);
      const curRead = isYMapValue(curPart) ? curPart.toJSON() : curPart;
      if (curPart === undefined || stableStringify(curRead) !== stableStringify(nextPart)) {
        target.set(k, nextPart);
        wrote = true;
      }
      if (parts) {
        const pk = partKey(markerId, 'cl', lineId, k);
        const curP = parts.get(pk);
        if ((lineForceParts || curP) && (!curP || curP.del || stableStringify(curP.v) !== stableStringify(nextPart)
          || (typeof markerClock === 'number' && curP.mc !== markerClock)
          || (typeof fieldClock === 'number' && curP.fc !== fieldClock))) {
          parts.set(pk, makePartEntry(nextPart, { markerClock, fieldClock }));
          wrote = true;
        }
      }
    }
  }
  return upgraded || wrote;
}

function patchChecklistResponsesField(
  fields,
  Ctor,
  nextVal,
  prevVal,
  echoVersions,
  doc,
  markerId,
  curMergedCl,
  { forceWriteParts = false, markerClock = undefined, fieldClock = undefined } = {},
) {
  if (!isPlainObject(nextVal)) {
    if (doc) deleteSectionParts(doc, markerId, 'cl');
    const cur = fields.get('checklistResponses');
    const curRead = readFieldValue('checklistResponses', cur);
    if (cur === undefined || stableStringify(curRead) !== stableStringify(nextVal)) {
      fields.set('checklistResponses', nextVal);
      return true;
    }
    return false;
  }

  const cur = fields.get('checklistResponses');
  if (prevVal === null) {
    // Full reconciliation (no base).
    if (!isYMapValue(cur)) {
      const oldPlain = isPlainObject(curMergedCl)
        ? curMergedCl
        : (isPlainObject(cur) ? cur : {});
      if (cur === undefined || stableStringify(oldPlain) !== stableStringify(nextVal)) {
        if (doc && cur !== undefined) deleteNonMediaSectionParts(doc, markerId, 'cl');
        const clMap = encodeFieldValue(Ctor, 'checklistResponses', oldPlain);
        fields.set('checklistResponses', clMap);
        const upgradedClock = fields._map ? fields._map.get('checklistResponses')?.id?.clock : undefined;
        // Diff `oldPlain` -> `nextVal` so only changed lines are written to
        // `surveyMarkerParts` (safe under concurrent legacy upgrades!).
        for (const lineId of new Set([...Object.keys(oldPlain), ...Object.keys(nextVal)])) {
          if (stableStringify(oldPlain[lineId]) === stableStringify(nextVal[lineId])) continue;
          patchChecklistLine(clMap, lineId, Ctor, nextVal[lineId], oldPlain[lineId], null, doc, markerId, oldPlain[lineId], {
            forceWriteParts: true,
            markerClock,
            fieldClock: upgradedClock,
          });
        }
        return true;
      }
      return false;
    }
    let wrote = false;
    const drop = [];
    cur.forEach((_v, lineId) => { if (!(lineId in nextVal) || nextVal[lineId] === undefined) drop.push(lineId); });
    if (isPlainObject(curMergedCl)) {
      for (const lineId of Object.keys(curMergedCl)) {
        if (!(lineId in nextVal) || nextVal[lineId] === undefined) {
          if (!drop.includes(lineId)) drop.push(lineId);
        }
      }
    }
    for (const lineId of drop) {
      if (patchChecklistLine(cur, lineId, Ctor, undefined, null, null, doc, markerId, curMergedCl?.[lineId], {
        forceWriteParts,
        markerClock,
        fieldClock,
      })) wrote = true;
    }
    for (const lineId of Object.keys(nextVal)) {
      if (nextVal[lineId] === undefined) continue;
      if (patchChecklistLine(cur, lineId, Ctor, nextVal[lineId], null, null, doc, markerId, curMergedCl?.[lineId], {
        forceWriteParts,
        markerClock,
        fieldClock,
      })) wrote = true;
    }
    return wrote;
  }

  // Diff-based patch against `prevVal`.
  const prevObj = isPlainObject(prevVal) ? prevVal : {};
  const changedLines = [];
  for (const lineId of new Set([...Object.keys(prevObj), ...Object.keys(nextVal)])) {
    if (stableStringify(prevObj[lineId]) === stableStringify(nextVal[lineId])) continue;
    if (isEchoValue(echoVersions, (v) => v?.checklistResponses?.[lineId], nextVal[lineId])) continue;
    changedLines.push(lineId);
  }
  if (!changedLines.length) return false;

  let clMap = cur;
  let upgraded = false;
  let effectiveFieldClock = fieldClock;
  if (!isYMapValue(clMap)) {
    // Upgrade a plain-object checklistResponses (old saved marker or mixed
    // fleet old client) seeded from the merged view so hidden answers survive
    // while stale overridden non-media parts are cleared.
    const seed = isPlainObject(curMergedCl)
      ? curMergedCl
      : (isPlainObject(cur) ? cur : {});
    if (doc && cur !== undefined) deleteNonMediaSectionParts(doc, markerId, 'cl');
    clMap = encodeFieldValue(Ctor, 'checklistResponses', seed);
    fields.set('checklistResponses', clMap);
    effectiveFieldClock = fields._map ? fields._map.get('checklistResponses')?.id?.clock : undefined;
    upgraded = true;
  }

  let wrote = false;
  for (const lineId of changedLines) {
    if (patchChecklistLine(clMap, lineId, Ctor, nextVal[lineId], prevObj[lineId], echoVersions, doc, markerId, curMergedCl?.[lineId], {
      forceWriteParts: forceWriteParts || upgraded,
      markerClock,
      fieldClock: effectiveFieldClock,
    })) {
      wrote = true;
    }
  }
  return upgraded || wrote;
}

function patchTrackingField(
  fields,
  Ctor,
  nextVal,
  prevVal,
  echoVersions,
  doc,
  markerId,
  curMergedTracking,
  { forceWriteParts = false, markerClock = undefined, fieldClock = undefined } = {},
) {
  if (!isPlainObject(nextVal)) {
    if (doc) deleteSectionParts(doc, markerId, 'tracking');
    const cur = fields.get('tracking');
    const curRead = isYMapValue(cur) ? cur.toJSON() : cur;
    if (cur === undefined || stableStringify(curRead) !== stableStringify(nextVal)) {
      fields.set('tracking', nextVal);
      return true;
    }
    return false;
  }
  if (prevVal === null) {
    const cur = fields.get('tracking');
    if (!isYMapValue(cur)) {
      const oldPlain = isPlainObject(curMergedTracking)
        ? curMergedTracking
        : (isPlainObject(cur) ? cur : {});
      if (cur === undefined || stableStringify(oldPlain) !== stableStringify(nextVal)) {
        if (doc && cur !== undefined) deleteSectionParts(doc, markerId, 'tracking');
        const map = encodeFlatMap(Ctor, oldPlain);
        fields.set('tracking', map);
        const upgradedClock = fields._map ? fields._map.get('tracking')?.id?.clock : undefined;
        patchFlatNestedMap(map, nextVal, oldPlain, {
          doc,
          partPrefix: [markerId, 'tracking'],
          curMergedObj: oldPlain,
          forceWriteParts: true,
          markerClock,
          fieldClock: upgradedClock,
        });
        return true;
      }
      return false;
    }
    return patchFlatNestedMap(cur, nextVal, null, {
      doc,
      partPrefix: [markerId, 'tracking'],
      curMergedObj: curMergedTracking,
      forceWriteParts,
      markerClock,
      fieldClock,
    });
  }
  const prevObj = isPlainObject(prevVal) ? prevVal : {};
  let anyChange = false;
  for (const k of new Set([...Object.keys(prevObj), ...Object.keys(nextVal)])) {
    if (stableStringify(prevObj[k]) === stableStringify(nextVal[k])) continue;
    if (isEchoValue(echoVersions, (v) => v?.tracking?.[k], nextVal[k])) continue;
    anyChange = true;
    break;
  }
  if (!anyChange) return false;
  const { map, upgraded, fieldClock: upgradedClock } = ensureFlatNestedMap(fields, 'tracking', Ctor, {
    mergedSeed: isPlainObject(curMergedTracking) ? curMergedTracking : null,
    onUpgrade: doc ? () => deleteSectionParts(doc, markerId, 'tracking') : null,
  });
  const wrote = patchFlatNestedMap(map, nextVal, prevObj, {
    echoVersions,
    readEchoPart: (v, k) => v?.tracking?.[k],
    doc,
    partPrefix: [markerId, 'tracking'],
    curMergedObj: curMergedTracking,
    forceWriteParts: forceWriteParts || upgraded,
    markerClock,
    fieldClock: upgraded ? upgradedClock : fieldClock,
  });
  return upgraded || wrote;
}

// Set only the fields/lines/parts that differ. When `base` is provided, only
// changes from `base` -> `marker` are written (untouched fields/lines/parts in
// the doc stay intact, so a stale whole-marker save never wipes newer data).
function patchFieldMap(
  fields,
  marker,
  base = null,
  echoVersions = null,
  doc = null,
  markerId = null,
  { fromWholeUpgrade = false, markerClock = undefined, curMerged = null } = {},
) {
  const Ctor = fields.constructor;
  const parts = doc && markerId != null ? getSurveyMarkerPartsMap(doc) : null;
  let wrote = false;

  const sectionClock = (sectionKey) => (
    fromWholeUpgrade && fields._map ? fields._map.get(sectionKey)?.id?.clock : undefined
  );

  const syncTopLevelFieldPart = (key, nextVal, isDelete, prevVal) => {
    if (!parts) return;
    const pk = partKey(markerId, 'field', key);
    if (fromWholeUpgrade) {
      parts.set(
        pk,
        isDelete
          ? { del: true }
          : makePartEntry(nextVal, { markerClock, prev: prevVal }),
      );
    } else if (parts.has(pk)) {
      parts.delete(pk);
    }
  };

  if (base == null) {
    const drop = [];
    fields.forEach((v, key) => {
      if (key === 'note' && isYMapValue(v) && v.size === 0) return;
      if (!(key in marker) || marker[key] === undefined) drop.push(key);
    });
    for (const key of drop) {
      if (key === 'note') {
        if (clearNoteMap(fields, doc, markerId != null ? [markerId, 'note'] : null)) wrote = true;
      } else if (key === 'checklistResponses') {
        if (doc && markerId != null) deleteSectionParts(doc, markerId, 'cl');
        fields.delete(key);
        wrote = true;
      } else if (key === 'tracking') {
        if (doc && markerId != null) deleteSectionParts(doc, markerId, 'tracking');
        fields.delete(key);
        wrote = true;
      } else {
        fields.delete(key);
        syncTopLevelFieldPart(key, undefined, true, curMerged?.[key]);
        wrote = true;
      }
    }
    for (const key of Object.keys(marker)) {
      const next = marker[key];
      if (next === undefined) continue;
      if (key === 'checklistResponses') {
        if (patchChecklistResponsesField(fields, Ctor, next, null, null, doc, markerId, curMerged?.checklistResponses, {
          forceWriteParts: fromWholeUpgrade,
          markerClock,
          fieldClock: sectionClock('checklistResponses'),
        })) wrote = true;
      } else if (key === 'note') {
        if (patchNoteField(fields, 'note', Ctor, next, null, {
          doc,
          partPrefix: markerId != null ? [markerId, 'note'] : null,
          curMergedNote: curMerged?.note,
          forceWriteParts: fromWholeUpgrade,
          markerClock,
          fieldClock: sectionClock('note'),
        })) wrote = true;
      } else if (key === 'tracking') {
        if (patchTrackingField(fields, Ctor, next, null, null, doc, markerId, curMerged?.tracking, {
          forceWriteParts: fromWholeUpgrade,
          markerClock,
          fieldClock: sectionClock('tracking'),
        })) wrote = true;
      } else {
        const cur = fields.get(key);
        const curVal = readFieldValue(key, cur);
        const curMergedVal = curMerged && key in curMerged ? curMerged[key] : curVal;
        const differsFromMap = cur === undefined || stableStringify(curVal) !== stableStringify(next);
        const differsFromMerged = stableStringify(curMergedVal) !== stableStringify(next);
        if (differsFromMap || differsFromMerged) {
          fields.set(key, next);
          syncTopLevelFieldPart(key, next, false, curMergedVal);
          wrote = true;
        }
      }
    }
    return wrote;
  }

  // Diff-based patch against `base` (what the screen last showed).
  const keys = new Set([...Object.keys(base), ...Object.keys(marker)]);
  for (const key of keys) {
    const prev = base[key];
    const next = marker[key];
    if (stableStringify(prev) === stableStringify(next)) continue;
    if (key === 'checklistResponses') {
      if (next === undefined) {
        if (isEchoValue(echoVersions, (v) => v?.checklistResponses, undefined)) continue;
        if (doc && markerId != null) deleteSectionParts(doc, markerId, 'cl');
        if (fields.has('checklistResponses')) { fields.delete('checklistResponses'); wrote = true; }
      } else if (patchChecklistResponsesField(fields, Ctor, next, prev, echoVersions, doc, markerId, curMerged?.checklistResponses, {
        forceWriteParts: fromWholeUpgrade,
        markerClock,
        fieldClock: sectionClock('checklistResponses'),
      })) {
        wrote = true;
      }
    } else if (key === 'note') {
      if (patchNoteField(fields, 'note', Ctor, next, prev, {
        echoVersions,
        readEchoNote: (v) => v?.note,
        doc,
        partPrefix: markerId != null ? [markerId, 'note'] : null,
        curMergedNote: curMerged?.note,
        forceWriteParts: fromWholeUpgrade,
        markerClock,
        fieldClock: sectionClock('note'),
      })) wrote = true;
    } else if (key === 'tracking') {
      if (next === undefined) {
        if (isEchoValue(echoVersions, (v) => v?.tracking, undefined)) continue;
        if (doc && markerId != null) deleteSectionParts(doc, markerId, 'tracking');
        if (fields.has('tracking')) { fields.delete('tracking'); wrote = true; }
      } else if (patchTrackingField(fields, Ctor, next, prev, echoVersions, doc, markerId, curMerged?.tracking, {
        forceWriteParts: fromWholeUpgrade,
        markerClock,
        fieldClock: sectionClock('tracking'),
      })) {
        wrote = true;
      }
    } else {
      if (isEchoValue(echoVersions, (v) => v?.[key], next)) continue;
      if (next === undefined) {
        if (fields.has(key)) { fields.delete(key); wrote = true; }
        const pk = parts ? partKey(markerId, 'field', key) : null;
        const hadPart = !!(pk && parts.has(pk));
        syncTopLevelFieldPart(key, undefined, true, curMerged?.[key]);
        if (fromWholeUpgrade || hadPart) wrote = true;
      } else {
        const cur = fields.get(key);
        const curVal = readFieldValue(key, cur);
        const curMergedVal = curMerged && key in curMerged ? curMerged[key] : curVal;
        const differsFromMap = cur === undefined || stableStringify(curVal) !== stableStringify(next);
        const differsFromMerged = stableStringify(curMergedVal) !== stableStringify(next);
        if (differsFromMap || differsFromMerged) {
          fields.set(key, next);
          syncTopLevelFieldPart(key, next, false, curMergedVal);
          wrote = true;
        }
      }
    }
  }
  return wrote;
}

// ---------------------------------------------------------------------------
// Screen capture state for Survey Markers (mirrors createViewerCaptureState
// in annotationDocStore.js, so whole-marker saves from React state only write
// the fields/lines/parts that changed against what the screen last showed).
// ---------------------------------------------------------------------------

export function createSurveyMarkerCaptureState() {
  return {
    base: new Map(),          // id -> marker object last captured / held by screen
    had: new Set(),           // ids present at the previous capture
    lastDelivered: new Map(), // id -> newest marker object handed to the screen
    deliveries: new Map(),    // id -> [marker] handed out since previous capture
    nested: new WeakMap(),    // nested object -> { id, marker, shared } newest copy holding it
    deliveredGone: new Set(), // ids the screen had, handed out as gone since previous capture
  };
}

function registerMarkerVersion(viewer, id, marker) {
  if (!marker || typeof marker !== 'object') return;
  for (const key of Object.keys(marker)) {
    const value = marker[key];
    if (!value || typeof value !== 'object') continue;
    const prev = viewer.nested.get(value);
    if (prev && prev.id === id && prev.marker !== marker) {
      prev.shared = true;
      prev.marker = marker;
    } else if (!prev || prev.id !== id) {
      viewer.nested.set(value, { id, marker, shared: false });
    }
  }
}

// If `marker` was built by spreading an older (or just-delivered) copy
// (`{ ...older, note: ... }`), every version-specific nested object it kept by
// reference points to that single copy — diff against THAT copy rather than
// wiping changes that landed between `older` and `current`.
function derivedFromVersion(viewer, id, marker, current) {
  let found = null;
  for (const value of Object.values(marker)) {
    if (!value || typeof value !== 'object') continue;
    const hit = viewer.nested.get(value);
    if (!hit || hit.id !== id || hit.shared) continue;
    if (hit.marker === current) return null;
    if (found && found !== hit.marker) return null;
    found = hit.marker;
  }
  return found;
}

function recordDeliveredMarker(viewer, id, marker) {
  viewer.lastDelivered.set(id, marker);
  registerMarkerVersion(viewer, id, marker);
  const ring = viewer.deliveries.get(id) || [];
  if (!ring.includes(marker)) {
    ring.push(marker);
    while (ring.length > DELIVERY_RING_SIZE) ring.shift();
    viewer.deliveries.set(id, ring);
  }
  if (!viewer.base.has(id)) viewer.base.set(id, marker);
}

/** Record every marker handed to the screen (reads, remote changes). */
export function recordSurveyMarkerDelivery(viewer, markers) {
  if (!viewer) return;
  const seen = new Set();
  for (const [id, marker] of Object.entries(markers || {})) {
    if (!marker || typeof marker !== 'object') continue;
    seen.add(id);
    recordDeliveredMarker(viewer, id, marker);
  }
  for (const id of viewer.had) {
    if (!seen.has(id)) viewer.deliveredGone.add(id);
  }
  for (const id of [...viewer.lastDelivered.keys()]) {
    if (!seen.has(id)) {
      viewer.lastDelivered.delete(id);
      viewer.deliveries.delete(id);
    }
  }
}

/**
 * For a reader with no screen (a hand-off): what it reads it holds, so what it leaves out when it writes is a delete.
 * A screen only holds what it has painted, and learns that from its own first capture.
 */
export function holdDeliveredSurveyMarkers(viewer, markers) {
  commitSurveyMarkerCapture(viewer, markers, []);
}

/** Tell the capture state the screen now holds `marker` for `id` (reconcile swap). */
export function recordSurveyMarkerObject(viewer, id, marker) {
  if (!viewer || !marker || id == null) return;
  recordDeliveredMarker(viewer, String(id), marker);
}

function echoMarkerVersionsFor(viewer, id) {
  const ring = viewer.deliveries.get(id);
  return ring && ring.length ? [...ring] : null;
}

function isSurveyMarkerUntouched(viewer, id, marker) {
  return viewer.base.get(id) === marker || viewer.lastDelivered.get(id) === marker;
}

function commitSurveyMarkerCapture(viewer, desired, deleted) {
  const present = new Set();
  for (const [id, marker] of Object.entries(desired || {})) {
    if (!marker || typeof marker !== 'object') continue;
    present.add(id);
    viewer.base.set(id, marker);
    registerMarkerVersion(viewer, id, marker);
  }
  viewer.had = present;
  for (const id of [...viewer.base.keys()]) {
    if (!present.has(id)) viewer.base.delete(id);
  }
  for (const id of deleted) {
    viewer.lastDelivered.delete(id);
    viewer.deliveries.delete(id);
  }
  viewer.deliveries.clear();
  viewer.deliveredGone.clear();
}

export function getSurveyMarkersMap(doc) {
  return doc.getMap(SURVEY_MARKERS_MAP);
}

/** Materialize the survey-marker dict { [annotationId]: marker } from the Y.Doc. */
export function docToSurveyMarkers(doc) {
  const map = getSurveyMarkersMap(doc);
  const partsByMarker = groupAllPartsByMarker(doc);
  const out = {};
  map.forEach((value, key) => {
    if (wentOn(value)) return;
    const markerItem = map._map ? map._map.get(key) : null;
    const marker = readSurveyMarkerValueWithParts(
      value,
      key,
      partsByMarker ? partsByMarker.get(key) : null,
      markerItem,
    );
    if (marker) out[key] = marker;
  });
  return out;
}

/** The devices that went on to another drawing, as they are here now: { [id]: marker }, each with its MARKER_WENT_TO. */
export function docToMarkersGoneOn(doc) {
  const out = {};
  getSurveyMarkersMap(doc).forEach((value, key) => {
    if (wentOn(value)) out[key] = readStoredMarker(value, doc, key);
  });
  return out;
}

/** Note anew where these went, once what came late has gone after them: { [id]: MARKER_WENT_TO value }. null: it is here after all. */
export function setMarkersGoneOn(doc, notes, origin = 'local') {
  const map = getSurveyMarkersMap(doc);
  doc.transact(() => {
    for (const [key, note] of Object.entries(notes)) {
      const value = map.get(key);
      if (note === undefined || !wentOn(value)) continue;
      if (note === null) {
        if (isYMapValue(value)) value.delete(MARKER_WENT_TO);
        else { const { [MARKER_WENT_TO]: _went, ...rest } = value; map.set(key, rest); }
      } else if (isYMapValue(value)) value.set(MARKER_WENT_TO, note);
      else map.set(key, { ...value, [MARKER_WENT_TO]: note });
    }
  }, origin);
}

function markerForWriteCompare(marker) {
  if (!isPlainObject(marker)) return marker;
  if (!('note' in marker) || !isEmptyPlainObject(marker.note)) return marker;
  const copy = { ...marker };
  delete copy.note;
  return copy;
}

/**
 * Reconcile the survey-marker Y.Map to a desired dict. Minimal diff: only
 * changed/new markers are set, only removed ids are deleted, and re-applying
 * identical state produces ZERO Yjs updates. Adds/updates are applied in bounded
 * batches (one transaction per batch) so a bulk seed of N markers becomes
 * several resilient ops, never one giant all-or-nothing write.
 *
 * When `viewer` (createSurveyMarkerCaptureState) or `base` ({ [id]: prevMarker })
 * is supplied with `fieldMaps: true`, only the fields/lines/parts that changed
 * from what the screen last showed are written, so a whole-marker save carrying
 * an old answer list or old note never wipes newer answers or photos.
 *
 * Stage 0 safety contract:
 *   * `origin: 'excel-import'` makes the reconcile ADDITIVE/patch-only — it may
 *     add or update markers but NEVER deletes a key the imported dict omits. A
 *     flat Excel sheet can't tell "deleted" from "filtered/sorted", and an
 *     un-exported app marker is simply absent from the sheet; deleting it here is
 *     the durable-store corruption bug. Excel-side removals flow through the
 *     explicit (app-origin) tombstone path instead, not this reconcile.
 *   * `protectedIds` (iterable) are never deleted regardless of origin — used to
 *     shield app-created-not-yet-exported markers even on a local reconcile.
 */
export function syncSurveyMarkersToDoc(
  doc,
  markers,
  { origin = 'local', batchSize = 250, protectedIds = null, fieldMaps = false, viewer = null, base = null } = {},
) {
  const map = getSurveyMarkersMap(doc);
  // One that went on to another drawing is not here for anyone who writes.
  const here = (key) => { const value = map.get(key); return wentOn(value) ? undefined : value; };
  const desired = markers || {};
  const ids = Object.keys(desired);
  const desiredSet = new Set(ids);
  const protectedSet = protectedIds ? new Set(protectedIds) : null;
  // Excel imports are additive: never delete keys the sheet omits.
  const allowDeletes = origin !== 'excel-import';
  // Clamp batch size so a 0/negative/NaN value can never stall the update loop.
  const step = Math.max(1, Math.floor(batchSize) || 1);

  let added = 0;
  let updated = 0;
  let removed = 0;
  const reconcile = [];

  const toDelete = [];
  if (allowDeletes) {
    if (viewer) {
      for (const key of viewer.had) {
        if (desiredSet.has(key)) continue;
        if (protectedSet && protectedSet.has(key)) continue;
        if (viewer.deliveredGone.has(key)) continue;
        if (here(key) !== undefined) toDelete.push(key);
      }
    } else if (base) {
      for (const key of Object.keys(base)) {
        if (desiredSet.has(key)) continue;
        if (protectedSet && protectedSet.has(key)) continue;
        if (here(key) !== undefined) toDelete.push(key);
      }
    } else {
      map.forEach((value, key) => {
        if (desiredSet.has(key) || wentOn(value)) return;
        if (protectedSet && protectedSet.has(key)) return;
        toDelete.push(key);
      });
    }
  }
  if (toDelete.length) {
    doc.transact(() => {
      for (const k of toDelete) {
        map.delete(k);
        deleteMarkerParts(doc, k);
        removed += 1;
      }
    }, origin);
  }

  const changed = [];
  const checkReconcile = [];
  for (const id of ids) {
    const next = desired[id];
    const cur = here(id);
    if (viewer) {
      if (isSurveyMarkerUntouched(viewer, id, next)) continue;
      const known = viewer.base.get(id);
      if (known && cur === undefined) {
        // Deleted by someone else since this screen held it: delete wins.
        reconcile.push({ id, from: next, to: null });
        continue;
      }
      if (cur === undefined) {
        changed.push([id, next, true, null, null]);
        continue;
      }
      const madeFrom = known ? (derivedFromVersion(viewer, id, next, known) || known) : null;
      const echoVersions = echoMarkerVersionsFor(viewer, id);
      if (madeFrom && stableStringify(madeFrom) === stableStringify(next)) {
        checkReconcile.push([id, next]);
        continue;
      }
      if (madeFrom) {
        changed.push([id, next, false, madeFrom, echoVersions]);
        checkReconcile.push([id, next]);
      } else if (stableStringify(readSurveyMarkerValue(cur, doc, id)) !== stableStringify(markerForWriteCompare(next))) {
        changed.push([id, next, false, null, echoVersions]);
        checkReconcile.push([id, next]);
      }
    } else if (base) {
      const prev = base[id];
      if (cur === undefined) {
        changed.push([id, next, true, null, null]);
      } else if (prev !== undefined) {
        if (stableStringify(prev) !== stableStringify(next)) {
          changed.push([id, next, false, prev, null]);
        }
      } else if (stableStringify(readSurveyMarkerValue(cur, doc, id)) !== stableStringify(markerForWriteCompare(next))) {
        changed.push([id, next, false, null, null]);
      }
    } else if (cur === undefined) {
      changed.push([id, next, true, null, null]);
    } else if (stableStringify(readSurveyMarkerValue(cur, doc, id)) !== stableStringify(markerForWriteCompare(next))) {
      changed.push([id, next, false, null, null]);
    }
  }

  for (let i = 0; i < changed.length; i += step) {
    const batch = changed.slice(i, i + step);
    doc.transact(() => {
      for (const [id, next, isAdd, diffBase, echoVersions] of batch) {
        const cur = isAdd ? undefined : map.get(id);
        if (!fieldMaps || !next || typeof next !== 'object' || Array.isArray(next)) {
          map.set(id, next);
          if (isAdd) added += 1; else updated += 1;
        } else if (isYMapValue(cur)) {
          const curMerged = readSurveyMarkerValue(cur, doc, id);
          if (patchFieldMap(cur, next, diffBase, echoVersions, doc, id, { curMerged })) updated += 1;
        } else if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
          // Upgrade a plain-object marker (old saved marker or mixed-fleet old
          // client write) seeded from the merged view so hidden answers/photos
          // survive, and record changed leaves in `surveyMarkerParts` (#1976).
          const curMerged = readSurveyMarkerValue(cur, doc, id) || cur;
          deleteNonMediaMarkerParts(doc, id);
          const fields = newFieldMap(map, curMerged);
          map.set(id, fields);
          const markerClock = map._map ? map._map.get(id)?.id?.clock : undefined;
          const effectiveBase = diffBase != null ? diffBase : curMerged;
          patchFieldMap(fields, next, effectiveBase, echoVersions, doc, id, {
            fromWholeUpgrade: true,
            markerClock,
            curMerged,
          });
          updated += 1;
        } else {
          map.set(id, newFieldMap(map, next));
          if (isAdd) added += 1; else updated += 1;
        }
      }
    }, origin);
  }

  if (viewer) {
    for (const [id, next] of checkReconcile) {
      const current = readSurveyMarkerValue(map.get(id), doc, id);
      if (!current) {
        reconcile.push({ id, from: next, to: null });
      } else if (stableStringify(current) !== stableStringify(next)) {
        reconcile.push({ id, from: next, to: current });
      }
    }
    commitSurveyMarkerCapture(viewer, desired, toDelete);
  }

  return reconcile.length
    ? { added, updated, removed, reconcile }
    : { added, updated, removed };
}

// Key-order-independent JSON, so a marker read back from Yjs (whose key order
// may differ) compares equal to the same marker built fresh.
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}
