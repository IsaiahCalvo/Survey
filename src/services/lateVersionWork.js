/**
 * Work done on a document's older version after its newer one took over
 * (KAL-1055, round 48).
 *
 * "Upload as new version", and a job sent again with a changed drawing, copy
 * the marks to the new version and then put the old one behind it. Somebody
 * can still be working on the old one: in the moment between the two, in a tab
 * that has not heard yet, or with no internet for a day. That work reached the
 * old version only, which nobody opens.
 *
 * The new version began as the whole Y.Doc of the old one, so it already knows
 * its edits. Only what it lacks goes across, and the two merge field by field
 * as two people in one document do. Doing it twice brings nothing.
 *
 * A Plot sheet that took a walk page's place has the plan at another spot and
 * size: late work follows the plan there, as the work before it did.
 *
 * What stays as the new version has it: its pages, its file's own markup, and
 * every setting that somebody changed there since.
 */
import * as Y from 'yjs';
import { bytesToPgHex } from './annotationCheckpointCore.js';
import {
  META_MAP, SURVEY_MARKERS_MAP, docToByPage, docToMarkersGoneOn, docToSurveyMarkers, extractAnnotationId, setMarkersGoneOn, syncByPageToDoc, syncSurveyMarkersToDoc,
} from './annotationDocStore.js';
import { MARKS_MAP, readRawAnnotationEntry } from './annotationMarkStore.js';
import { isEditedImport, loadStoredAnnotationDoc } from './documentVersionMarks.js';
import { isLegacyPdfImportedMark } from './legacyMarksCarryOver.js';
import { PLAN_MOVES_META, followPlan } from '../suite/planMove.js';
import { LAYERS_META_KEY, normalizeLayerState } from '../utils/layers.js';
import { SENT_PAGES_META } from '../utils/sentPages.js';
import { PAGE_RECORDS_META_KEY } from '../utils/pageRecords.js';
import { EMBEDDED_IMPORT_INCOMPLETE_KEY, EMBEDDED_IMPORT_MARKER_KEY } from '../utils/embeddedImportGate.js';

const ORIGIN = 'late-version-work';
const LONGEST_CHAIN = 50;
const OWN_TO_THE_FILE = [PAGE_RECORDS_META_KEY, SENT_PAGES_META, PLAN_MOVES_META, EMBEDDED_IMPORT_MARKER_KEY, EMBEDDED_IMPORT_INCOMPLETE_KEY];

async function rowOf(client, id) {
  const { data, error } = await client.from('documents').select('id, superseded_by, created_at, locked_at').eq('id', id).maybeSingle();
  if (error) throw new Error(`document read failed: ${error.message}`);
  return data || null;
}

/** When the first or the last edit of a document reached the server (its rows are never taken away). */
async function editedAt(client, documentId, { first = false } = {}) {
  const { data, error } = await client.from('annotation_updates').select('seq, created_at')
    .eq('document_id', documentId).order('seq', { ascending: first }).limit(1);
  if (error) throw new Error(`update read failed: ${error.message}`);
  return Date.parse(data?.[0]?.created_at) || 0;
}

/** Did anything under this key come after `known`, the state vector of the other document? */
function cameAfter(map, key, known) {
  const item = map._map.get(key);
  if (!item || item.deleted) return false;
  if (item.id.clock >= (known.get(item.id.client) || 0)) return true;
  const inside = item.content?.type;
  return Boolean(inside?._map) && [...inside._map.keys()].some((one) => cameAfter(inside, one, known));
}

/** What came late, put where the plan is on the new version. Read before the two merge; the answer runs after. */
function lateWorkOnMovedPlan(doc, old) {
  const moves = (doc.getMap(META_MAP).get(PLAN_MOVES_META) || []).slice((old.getMap(META_MAP).get(PLAN_MOVES_META) || []).length);
  if (!moves.length) return null;
  const known = Y.decodeStateVector(Y.encodeStateVector(doc));
  const hadMarkers = new Set(doc.getMap(SURVEY_MARKERS_MAP).keys());
  const stored = old.getMap(SURVEY_MARKERS_MAP);
  const markers = Object.entries(docToSurveyMarkers(old)).flatMap(([key, marker]) => {
    const value = stored.get(key);
    const late = value instanceof Y.Map ? cameAfter(value, 'bounds', known) : cameAfter(stored, key, known);
    const moved = late && followPlan(moves, marker?.pageNumber ?? 1)?.marker(marker);
    return moved ? [[key, moved]] : [];
  });
  const oldMarks = old.getMap(MARKS_MAP);
  const lateMarks = new Set([...oldMarks.keys()].filter((key) => cameAfter(oldMarks, key, known)).map((key) => extractAnnotationId(readRawAnnotationEntry(old, key)?.o)));
  const marks = new Map();
  for (const [page, { objects = [] }] of lateMarks.size ? Object.entries(docToByPage(old)) : []) {
    const follow = followPlan(moves, Number(page));
    for (const object of follow ? objects : []) if (lateMarks.has(extractAnnotationId(object))) marks.set(extractAnnotationId(object), follow.mark(object));
  }
  return () => {
    const here = docToSurveyMarkers(doc);
    const next = { ...here };
    for (const [key, moved] of markers) if (here[key]) next[key] = hadMarkers.has(key) ? { ...here[key], bounds: moved.bounds } : moved;
    if (markers.length) syncSurveyMarkersToDoc(doc, next, { origin: ORIGIN, fieldMaps: true, base: here });
    if (!marks.size) return;
    const byPage = docToByPage(doc);
    const pages = Object.keys(byPage).filter((page) => byPage[page].objects?.some((object) => marks.has(extractAnnotationId(object))));
    for (const page of pages) byPage[page] = { ...byPage[page], objects: byPage[page].objects.map((object) => marks.get(extractAnnotationId(object)) || object) };
    if (pages.length) syncByPageToDoc(doc, byPage, { origin: ORIGIN, eraserWriterId: ORIGIN, onlyPages: pages });
  };
}

/** Merge what `doc` lacks of `old` into it. Returns the bytes that did it, or null when there was nothing. */
export function mergeLateWork(doc, old) {
  const meta = doc.getMap(META_MAP);
  const marks = doc.getMap(MARKS_MAP);
  const had = new Map([...meta.keys()].map((key) => [key, { value: meta.get(key), item: meta._map.get(key)?.id }]));
  const marksHad = new Set(marks.keys());
  const hidden = docToMarkersGoneOn(doc);
  const oldKnows = Y.decodeStateVector(Y.encodeStateVector(old));
  const follow = lateWorkOnMovedPlan(doc, old);
  const parts = [];
  const keep = (update) => parts.push(update);
  doc.on('update', keep);
  try {
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(old, Y.encodeStateVector(doc)), ORIGIN);
    if (!parts.length) return null;
    doc.transact(() => {
      for (const key of new Set([...had.keys(), ...meta.keys()])) {
        const before = had.get(key);
        const same = JSON.stringify(meta.get(key)) === JSON.stringify(before?.value);
        // A setting the new version changed itself was written by somebody the old one never heard of.
        const itsOwn = OWN_TO_THE_FILE.includes(key) || (before && !((oldKnows.get(before.item?.client) || 0) > before.item?.clock));
        if (same || !itsOwn) continue;
        if (!before) { meta.delete(key); continue; }
        if (key === LAYERS_META_KEY && meta.has(key)) {
          const mine = normalizeLayerState(before.value);
          const ids = new Set(mine.layers.map((layer) => layer.id));
          const more = normalizeLayerState(meta.get(key)).layers.filter((layer) => !ids.has(layer.id));
          meta.set(key, more.length ? { ...mine, layers: [...mine.layers, ...more] } : before.value);
        } else meta.set(key, before.value);
      }
      for (const key of [...marks.keys()]) {
        if (marksHad.has(key)) continue;
        const object = readRawAnnotationEntry(doc, key)?.o;
        if (object && isLegacyPdfImportedMark(object) && !isEditedImport(object)) marks.delete(key);
      }
      // A device that is on the new version stays there, whatever the old one says of it.
      setMarkersGoneOn(doc, Object.fromEntries(Object.keys(docToMarkersGoneOn(doc)).filter((key) => !hidden[key]).map((key) => [key, null])), ORIGIN);
    }, ORIGIN);
    follow?.();
  } finally {
    doc.off('update', keep);
  }
  return Y.mergeUpdates(parts);
}

/**
 * Bring late work on `documentId` to its newest version. Returns the newest
 * version's id when something went across, else null. Throws when a read or
 * the write fails: the caller tries again later.
 */
export async function carryLateVersionWork({ client, documentId, newId = () => globalThis.crypto.randomUUID() }) {
  const row = await rowOf(client, documentId);
  if (!row?.superseded_by) return null;
  const next = await rowOf(client, row.superseded_by);
  let newest = next;
  for (let step = 0; newest?.superseded_by && step < LONGEST_CHAIN; step += 1) newest = await rowOf(client, newest.superseded_by);
  if (!newest || newest.superseded_by) return null;
  const since = Date.parse(next.created_at);
  if (!((await editedAt(client, documentId)) > since)) return null; // nobody worked on it since: no marks to read
  if (newest.locked_at) throw new Error('The newest version is locked.');
  const old = await loadStoredAnnotationDoc(client, documentId);
  let doc = null;
  try {
    doc = await loadStoredAnnotationDoc(client, newest.id);
    // A version put here in another way never had this one's marks: they stay where they are.
    const shares = [...old.store.clients.keys()].some((id) => doc.store.clients.has(id));
    // Unless the old one was still empty then.
    if (!shares && !((await editedAt(client, documentId, { first: true })) > since)) return null;
    const update = mergeLateWork(doc, old);
    if (!update) return null;
    const { error } = await client.rpc('append_annotation_update', {
      p_document_id: newest.id,
      p_client_id: `late-version-${newId()}`,
      p_client_seq: 1,
      p_data: bytesToPgHex(update),
    });
    if (error?.code === '42501') return null; // may not edit it any more: the work stays on the older version
    if (error) throw new Error(`late work not sent: ${error.message}`);
    return newest.id;
  } finally {
    old.destroy();
    doc?.destroy();
  }
}
