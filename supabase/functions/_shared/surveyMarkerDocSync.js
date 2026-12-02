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

/** A stored marker value (plain object or nested Y.Map) as a plain object. */
export function readSurveyMarkerValue(value) {
  if (!value || typeof value !== 'object') return null;
  if (!isYMapValue(value)) return value;
  const out = {};
  value.forEach((v, k) => {
    if (k === 'note' && isYMapValue(v) && v.size === 0) return;
    out[k] = readFieldValue(k, v);
  });
  return out;
}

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

// Patch a flat nested Y.Map (note or tracking) against `nextObj`. When
// `prevObj` is provided, only keys that changed from `prevObj` -> `nextObj`
// are written or deleted; keys untouched on this screen stay as they are in
// the doc.
function patchFlatNestedMap(map, nextObj, prevObj, { isNote = false, echoVersions = null, readEchoPart = null } = {}) {
  let wrote = false;
  if (prevObj == null) {
    const drop = [];
    map.forEach((_v, k) => { if (!(k in nextObj) || nextObj[k] === undefined) drop.push(k); });
    for (const k of drop) { map.delete(k); wrote = true; }
    for (const k of Object.keys(nextObj)) {
      const nextPart = nextObj[k];
      if (nextPart === undefined) continue;
      const curPart = map.get(k);
      if (isNote && isDefaultEmptyNoteText(k, nextPart, curPart, nextObj)) continue;
      if (curPart === undefined || stableStringify(curPart) !== stableStringify(nextPart)) {
        map.set(k, nextPart);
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
    if (nextPart === undefined) {
      if (map.has(k)) { map.delete(k); wrote = true; }
    } else {
      const curPart = map.get(k);
      if (curPart === undefined || stableStringify(curPart) !== stableStringify(nextPart)) {
        map.set(k, nextPart);
        wrote = true;
      }
    }
  }
  return wrote;
}

function ensureFlatNestedMap(parentMap, key, Ctor, { acceptStringAsText = false } = {}) {
  const cur = parentMap.get(key);
  if (isYMapValue(cur)) return { map: cur, upgraded: false };
  let seed = {};
  if (isPlainObject(cur)) seed = cur;
  else if (acceptStringAsText && typeof cur === 'string') seed = { text: cur };
  const map = encodeFlatMap(Ctor, seed);
  parentMap.set(key, map);
  return { map, upgraded: true };
}

function clearNoteMap(fields) {
  const cur = fields.get('note');
  if (isYMapValue(cur)) {
    if (cur.size === 0) return false;
    const keys = [];
    cur.forEach((_v, k) => keys.push(k));
    for (const k of keys) cur.delete(k);
    return true;
  }
  if (fields.has('note')) {
    fields.delete('note');
    return true;
  }
  return false;
}

function patchNoteField(parentMap, key, Ctor, nextNote, prevNote, { echoVersions = null, readEchoNote = null } = {}) {
  if (nextNote === undefined) {
    return key === 'note' ? clearNoteMap(parentMap) : (parentMap.has(key) ? (parentMap.delete(key), true) : false);
  }
  if (!isPlainObject(nextNote)) {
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
    if (isYMapValue(cur) && cur.size === 0) return false;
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
  const { map, upgraded } = ensureFlatNestedMap(parentMap, key, Ctor, { acceptStringAsText: true });
  const wrote = patchFlatNestedMap(map, nextNote, prevObj, {
    isNote: true,
    echoVersions,
    readEchoPart: readEchoNote ? (v, partKey) => {
      const n = readEchoNote(v);
      return isPlainObject(n) ? n[partKey] : undefined;
    } : null,
  });
  return upgraded || wrote;
}

function patchChecklistLine(clMap, lineId, Ctor, nextLine, prevLine, echoVersions) {
  if (nextLine === undefined) {
    if (clMap.has(lineId)) { clMap.delete(lineId); return true; }
    return false;
  }
  if (!isPlainObject(nextLine)) {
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
      if (curLine === undefined || stableStringify(curLine) !== stableStringify(nextLine)) {
        clMap.set(lineId, encodeChecklistLine(Ctor, nextLine));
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
    for (const k of drop) {
      if (k === 'note') { if (clearNoteMap(curLine)) wrote = true; }
      else { curLine.delete(k); wrote = true; }
    }
    for (const k of Object.keys(nextLine)) {
      const nextPart = nextLine[k];
      if (nextPart === undefined) continue;
      if (k === 'note') {
        if (patchNoteField(curLine, 'note', Ctor, nextPart, null)) wrote = true;
      } else {
        const curPart = curLine.get(k);
        const curRead = isYMapValue(curPart) ? curPart.toJSON() : curPart;
        if (curPart === undefined || stableStringify(curRead) !== stableStringify(nextPart)) {
          curLine.set(k, nextPart);
          wrote = true;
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
    if (isPlainObject(lineMap)) {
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
    if (k === 'note') {
      if (patchNoteField(target, 'note', Ctor, nextPart, prevPart, {
        echoVersions,
        readEchoNote: (v) => v?.checklistResponses?.[lineId]?.note,
      })) wrote = true;
    } else if (nextPart === undefined) {
      if (target.has(k)) { target.delete(k); wrote = true; }
    } else {
      const curPart = target.get(k);
      const curRead = isYMapValue(curPart) ? curPart.toJSON() : curPart;
      if (curPart === undefined || stableStringify(curRead) !== stableStringify(nextPart)) {
        target.set(k, nextPart);
        wrote = true;
      }
    }
  }
  return upgraded || wrote;
}

function patchChecklistResponsesField(fields, Ctor, nextVal, prevVal, echoVersions) {
  if (!isPlainObject(nextVal)) {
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
      if (cur === undefined || stableStringify(cur) !== stableStringify(nextVal)) {
        fields.set('checklistResponses', encodeFieldValue(Ctor, 'checklistResponses', nextVal));
        return true;
      }
      return false;
    }
    let wrote = false;
    const drop = [];
    cur.forEach((_v, lineId) => { if (!(lineId in nextVal) || nextVal[lineId] === undefined) drop.push(lineId); });
    for (const lineId of drop) { cur.delete(lineId); wrote = true; }
    for (const lineId of Object.keys(nextVal)) {
      if (nextVal[lineId] === undefined) continue;
      if (patchChecklistLine(cur, lineId, Ctor, nextVal[lineId], null, null)) wrote = true;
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
  if (!isYMapValue(clMap)) {
    // Upgrade a plain-object checklistResponses (old saved marker or mixed
    // fleet old client) while preserving all existing lines stored in the doc.
    clMap = isPlainObject(cur)
      ? encodeFieldValue(Ctor, 'checklistResponses', cur)
      : new Ctor();
    fields.set('checklistResponses', clMap);
    upgraded = true;
  }

  let wrote = false;
  for (const lineId of changedLines) {
    if (patchChecklistLine(clMap, lineId, Ctor, nextVal[lineId], prevObj[lineId], echoVersions)) {
      wrote = true;
    }
  }
  return upgraded || wrote;
}

function patchTrackingField(fields, Ctor, nextVal, prevVal, echoVersions) {
  if (!isPlainObject(nextVal)) {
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
      if (cur === undefined || stableStringify(cur) !== stableStringify(nextVal)) {
        fields.set('tracking', encodeFlatMap(Ctor, nextVal));
        return true;
      }
      return false;
    }
    return patchFlatNestedMap(cur, nextVal, null);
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
  const { map, upgraded } = ensureFlatNestedMap(fields, 'tracking', Ctor);
  const wrote = patchFlatNestedMap(map, nextVal, prevObj, {
    echoVersions,
    readEchoPart: (v, k) => v?.tracking?.[k],
  });
  return upgraded || wrote;
}

// Set only the fields/lines/parts that differ. When `base` is provided, only
// changes from `base` -> `marker` are written (untouched fields/lines/parts in
// the doc stay intact, so a stale whole-marker save never wipes newer data).
function patchFieldMap(fields, marker, base = null, echoVersions = null) {
  const Ctor = fields.constructor;
  let wrote = false;

  if (base == null) {
    const drop = [];
    fields.forEach((v, key) => {
      if (key === 'note' && isYMapValue(v) && v.size === 0) return;
      if (!(key in marker) || marker[key] === undefined) drop.push(key);
    });
    for (const key of drop) {
      if (key === 'note') { if (clearNoteMap(fields)) wrote = true; }
      else { fields.delete(key); wrote = true; }
    }
    for (const key of Object.keys(marker)) {
      const next = marker[key];
      if (next === undefined) continue;
      if (key === 'checklistResponses') {
        if (patchChecklistResponsesField(fields, Ctor, next, null, null)) wrote = true;
      } else if (key === 'note') {
        if (patchNoteField(fields, 'note', Ctor, next, null)) wrote = true;
      } else if (key === 'tracking') {
        if (patchTrackingField(fields, Ctor, next, null, null)) wrote = true;
      } else {
        const cur = fields.get(key);
        const curVal = readFieldValue(key, cur);
        if (cur === undefined || stableStringify(curVal) !== stableStringify(next)) {
          fields.set(key, next);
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
        if (fields.has('checklistResponses')) { fields.delete('checklistResponses'); wrote = true; }
      } else if (patchChecklistResponsesField(fields, Ctor, next, prev, echoVersions)) {
        wrote = true;
      }
    } else if (key === 'note') {
      if (patchNoteField(fields, 'note', Ctor, next, prev, {
        echoVersions,
        readEchoNote: (v) => v?.note,
      })) wrote = true;
    } else if (key === 'tracking') {
      if (next === undefined) {
        if (isEchoValue(echoVersions, (v) => v?.tracking, undefined)) continue;
        if (fields.has('tracking')) { fields.delete('tracking'); wrote = true; }
      } else if (patchTrackingField(fields, Ctor, next, prev, echoVersions)) {
        wrote = true;
      }
    } else {
      if (isEchoValue(echoVersions, (v) => v?.[key], next)) continue;
      if (next === undefined) {
        if (fields.has(key)) { fields.delete(key); wrote = true; }
      } else {
        const cur = fields.get(key);
        const curVal = readFieldValue(key, cur);
        if (cur === undefined || stableStringify(curVal) !== stableStringify(next)) {
          fields.set(key, next);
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
    nested: new WeakMap(),    // nested object -> { id, marker } newest copy holding it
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
  const out = {};
  map.forEach((value, key) => {
    const marker = readSurveyMarkerValue(value);
    if (marker) out[key] = marker;
  });
  return out;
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
        if (map.has(key)) toDelete.push(key);
      }
    } else if (base) {
      for (const key of Object.keys(base)) {
        if (desiredSet.has(key)) continue;
        if (protectedSet && protectedSet.has(key)) continue;
        if (map.has(key)) toDelete.push(key);
      }
    } else {
      map.forEach((_value, key) => {
        if (desiredSet.has(key)) return;
        if (protectedSet && protectedSet.has(key)) return;
        toDelete.push(key);
      });
    }
  }
  if (toDelete.length) {
    doc.transact(() => { for (const k of toDelete) { map.delete(k); removed += 1; } }, origin);
  }

  const changed = [];
  const checkReconcile = [];
  for (const id of ids) {
    const next = desired[id];
    const cur = map.get(id);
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
      } else if (stableStringify(readSurveyMarkerValue(cur)) !== stableStringify(markerForWriteCompare(next))) {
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
      } else if (stableStringify(readSurveyMarkerValue(cur)) !== stableStringify(markerForWriteCompare(next))) {
        changed.push([id, next, false, null, null]);
      }
    } else if (cur === undefined) {
      changed.push([id, next, true, null, null]);
    } else if (stableStringify(readSurveyMarkerValue(cur)) !== stableStringify(markerForWriteCompare(next))) {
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
          if (patchFieldMap(cur, next, diffBase, echoVersions)) updated += 1;
        } else if (cur && typeof cur === 'object' && !Array.isArray(cur) && diffBase != null) {
          // Upgrade an old plain-object marker while preserving any fields or
          // answers written by others since `diffBase`.
          const fields = newFieldMap(map, cur);
          map.set(id, fields);
          patchFieldMap(fields, next, diffBase, echoVersions);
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
      const current = readSurveyMarkerValue(map.get(id));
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
