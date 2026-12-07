/**
 * Mixed-fleet regression tests built from the Codex PR #1975 retest replay
 * (concurrent-base-reader.mjs / concurrent-base-write.json):
 *
 * After two concurrent edits on the NEW code (producing a legacy upgrade race
 * or a concurrent photo upload race), a client still running the OLD (base
 * 339d54ad) app code opens the synced Y.Doc, sees only what `surveyMarkers`
 * (`Y.Map.toJSON()`) exposes, and saves one more edit:
 *   1. answer a third checklist line (`l3`),
 *   2. append text to the note it can see, or
 *   3. add a distinct photo to the list it can see.
 *
 * Across both client-ID orders (10/20 and 20/10, base writer 30), both legacy
 * storage formats (whole plain object and top-level Y.Map with plain fields)
 * plus new-format markers, and base per-field saves on (`fieldMaps: true`) and
 * off (`fieldMaps: false`), a fresh reader on the NEW code must preserve BOTH
 * earlier new-client edits AND the old client's new edit.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {
  SURVEY_MARKERS_MAP,
  getSurveyMarkersMap,
  docToSurveyMarkers,
  syncSurveyMarkersToDoc,
  stableStringify,
} from '../supabase/functions/_shared/surveyMarkerDocSync.js';
import { openAnnotationDoc } from '../src/services/annotationDocSync.js';

// ---------------------------------------------------------------------------
// Exact base (339d54ad) reader & writer — knows nothing about
// `surveyMarkerParts` or nested `checklistResponses`/`note` Y.Maps.
// ---------------------------------------------------------------------------

function isYMap(value) {
  return !!value && typeof value === 'object' && typeof value.toJSON === 'function'
    && typeof value.forEach === 'function' && typeof value.set === 'function';
}

function baseReadMarkerValue(value) {
  if (!value || typeof value !== 'object') return null;
  return isYMap(value) ? value.toJSON() : value;
}

function baseDocToSurveyMarkers(doc) {
  const map = doc.getMap(SURVEY_MARKERS_MAP);
  const out = {};
  map.forEach((value, key) => {
    const marker = baseReadMarkerValue(value);
    if (marker) out[key] = marker;
  });
  return out;
}

function baseNewFieldMap(rootMap, marker) {
  const Ctor = rootMap.constructor;
  const fields = new Ctor();
  for (const key of Object.keys(marker)) {
    if (marker[key] !== undefined) fields.set(key, marker[key]);
  }
  return fields;
}

function basePatchFieldMap(fields, marker) {
  const drop = [];
  fields.forEach((_v, key) => {
    if (!(key in marker) || marker[key] === undefined) drop.push(key);
  });
  for (const key of drop) fields.delete(key);
  for (const key of Object.keys(marker)) {
    const next = marker[key];
    if (next === undefined) continue;
    const cur = fields.get(key);
    if (cur === undefined || stableStringify(baseReadMarkerValue(cur) ?? cur) !== stableStringify(next)) {
      fields.set(key, next);
    }
  }
}

function baseSyncSurveyMarkersToDoc(doc, markers, { origin = 'local', fieldMaps = false } = {}) {
  const map = doc.getMap(SURVEY_MARKERS_MAP);
  const desired = markers || {};
  const ids = Object.keys(desired);
  const desiredSet = new Set(ids);

  const toDelete = [];
  map.forEach((_v, key) => { if (!desiredSet.has(key)) toDelete.push(key); });
  if (toDelete.length) {
    doc.transact(() => { for (const k of toDelete) map.delete(k); }, origin);
  }

  let updated = 0;
  let added = 0;
  const changed = [];
  for (const id of ids) {
    const next = desired[id];
    const cur = map.get(id);
    if (cur === undefined) changed.push([id, next, true]);
    else if (stableStringify(baseReadMarkerValue(cur)) !== stableStringify(next)) changed.push([id, next, false]);
  }
  if (changed.length) {
    doc.transact(() => {
      for (const [id, next, isAdd] of changed) {
        const cur = isAdd ? undefined : map.get(id);
        if (!fieldMaps || !next || typeof next !== 'object' || Array.isArray(next)) map.set(id, next);
        else if (isYMap(cur)) basePatchFieldMap(cur, next);
        else map.set(id, baseNewFieldMap(map, next));
        if (isAdd) added += 1; else updated += 1;
      }
    }, origin);
  }
  return { added, updated, removed: toDelete.length };
}

// ---------------------------------------------------------------------------
// Replay harness matching Codex's concurrent-base-reader.mjs (60 core cases)
// ---------------------------------------------------------------------------

const seedMarker = {
  id: 'door',
  name: 'Door',
  pageNumber: 1,
  checklistResponses: {},
  note: { text: '' },
};

const attach = (id) => ({ id, path: `${id}.png`, kind: 'photo' });

const scenarios = [
  ...[false, true].flatMap((format) => [
    {
      format,
      formatLabel: format ? 'legacy-field-map' : 'legacy-whole',
      name: 'concurrent checklist answers',
      a: { checklistResponses: { l1: { selection: 'Y' } } },
      b: { checklistResponses: { l2: { selection: 'N' } } },
    },
    {
      format,
      formatLabel: format ? 'legacy-field-map' : 'legacy-whole',
      name: 'concurrent note and photo',
      a: { note: { text: 'closer sticks' } },
      b: { note: { text: '', media: [attach('photo-B')] } },
    },
  ]),
  {
    format: 'head',
    formatLabel: 'new-format',
    name: 'two concurrent photo uploads',
    a: { note: { text: '', media: [attach('photo-A')] } },
    b: { note: { text: '', media: [attach('photo-B')] } },
  },
];

const oldLine = 'l3';
const followupText = 'old client follow-up';
const followupPhoto = attach('photo-old');

function photoIds(value) {
  return (value?.note?.media ?? []).map((p) => p.id);
}

const followups = [
  {
    action: 'answer another checklist line',
    edit: (before) => ({
      ...before,
      checklistResponses: { ...before.checklistResponses, [oldLine]: { selection: 'Y' } },
    }),
    survived: (after) => after.checklistResponses?.[oldLine]?.selection === 'Y',
  },
  {
    action: 'append note text',
    edit: (before) => ({
      ...before,
      note: { ...before.note, text: [before.note?.text, followupText].filter(Boolean).join('\n') },
    }),
    survived: (after) => (after.note?.text ?? '').split('\n').includes(followupText),
  },
  {
    action: 'add another photo',
    edit: (before) => ({
      ...before,
      note: { ...before.note, media: [...(before.note?.media ?? []), followupPhoto] },
    }),
    survived: (after) => photoIds(after).includes(followupPhoto.id),
  },
];

function priorEdits(value) {
  return [
    ...Object.entries(value.checklistResponses ?? {}).map(([line, response]) => ({
      label: `answer ${line} ${response.selection}`,
      survived: (after) => after.checklistResponses?.[line]?.selection === response.selection,
    })),
    ...(value.note?.text ? [{
      label: `note text ${value.note.text}`,
      survived: (after) => (after.note?.text ?? '').split('\n').includes(value.note.text),
    }] : []),
    ...photoIds(value).map((id) => ({
      label: `photo ${id}`,
      survived: (after) => photoIds(after).includes(id),
    })),
  ];
}

const handleConfig = {
  documentId: 'old-client-write-test',
  supabase: null,
  enableLocal: false,
  enableRealtime: false,
};

async function buildSyncedRace(spec, ids) {
  const seed = new Y.Doc();
  const a = new Y.Doc();
  const b = new Y.Doc();
  const synced = new Y.Doc();
  seed.clientID = 100;
  a.clientID = ids[0];
  b.clientID = ids[1];

  if (spec.format === 'head') {
    syncSurveyMarkersToDoc(seed, { door: seedMarker }, { fieldMaps: true });
  } else {
    baseSyncSurveyMarkersToDoc(seed, { door: seedMarker }, { fieldMaps: spec.format });
  }
  const seedBytes = Y.encodeStateAsUpdate(seed);
  for (const d of [a, b, synced]) Y.applyUpdate(d, seedBytes);

  const handles = [];
  try {
    for (const [i, d] of [a, b].entries()) {
      const h = await openAnnotationDoc({ ...handleConfig, doc: d, clientId: String(i), actorUserId: String(i) });
      handles.push(h);
      const shown = h.getSurveyMarkers();
      h.applySurveyMarkers(shown, { fieldMaps: true });
      h.applySurveyMarkers({ door: { ...shown.door, ...spec[i === 0 ? 'a' : 'b'] } }, { fieldMaps: true });
    }
    const seedVector = Y.encodeStateVector(seed);
    for (const d of [a, b]) Y.applyUpdate(synced, Y.encodeStateAsUpdate(d, seedVector));
  } finally {
    await Promise.all(handles.map((h) => h.destroy()));
    seed.destroy();
    a.destroy();
    b.destroy();
  }
  return synced;
}

for (const spec of scenarios) {
  for (const ids of [[10, 20], [20, 10]]) {
    for (const oldWriterFieldMaps of [true, false]) {
      for (const followup of followups) {
        const title = `old-client write (${spec.formatLabel}, ${spec.name}, ids=${ids.join('/')}, base fieldMaps=${oldWriterFieldMaps}, ${followup.action})`;
        test(title, async () => {
          const synced = await buildSyncedRace(spec, ids);
          const oldPeer = new Y.Doc();
          const newReader = new Y.Doc();
          try {
            const headBefore = docToSurveyMarkers(synced).door;
            const prior = priorEdits(headBefore);
            assert.equal(prior.length, 2, 'expected both initial concurrent edits to survive before base write');

            const baseline = Y.encodeStateAsUpdate(synced);
            Y.applyUpdate(oldPeer, baseline);
            Y.applyUpdate(newReader, baseline);
            oldPeer.clientID = 30;

            const oldBefore = baseDocToSurveyMarkers(oldPeer).door;
            assert.deepEqual(oldBefore, getSurveyMarkersMap(synced).get('door').toJSON());

            const submit = followup.edit(oldBefore);
            const save = baseSyncSurveyMarkersToDoc(oldPeer, { door: submit }, { fieldMaps: oldWriterFieldMaps });
            assert.equal(save.updated, 1);

            const delta = Y.encodeStateAsUpdate(oldPeer, Y.encodeStateVector(newReader));
            Y.applyUpdate(newReader, delta);

            const newHandle = await openAnnotationDoc({
              ...handleConfig,
              documentId: 'old-client-write-reader',
              doc: newReader,
              clientId: 'new',
              actorUserId: 'new',
            });
            let after;
            try {
              after = newHandle.getSurveyMarkers().door;
              assert.deepEqual(after, docToSurveyMarkers(newReader).door);
            } finally {
              await newHandle.destroy();
            }

            assert.ok(followup.survived(after), `old client's new edit (${followup.action}) must survive: ${JSON.stringify(after)}`);
            for (const item of prior) {
              assert.ok(item.survived(after), `earlier edit (${item.label}) must survive base write: ${JSON.stringify(after)}`);
            }
          } finally {
            synced.destroy();
            oldPeer.destroy();
            newReader.destroy();
          }
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Additional edge cases around old-client follow-up writes
// ---------------------------------------------------------------------------

test('old-client write: subsequent new-client save after old-client plain write keeps all merged edits and supports deletes', async () => {
  const spec = scenarios[4]; // new-format two concurrent photo uploads
  const synced = await buildSyncedRace(spec, [10, 20]);
  const oldPeer = new Y.Doc();
  const newPeer = new Y.Doc();
  try {
    const baseline = Y.encodeStateAsUpdate(synced);
    Y.applyUpdate(oldPeer, baseline);
    Y.applyUpdate(newPeer, baseline);
    oldPeer.clientID = 30;
    newPeer.clientID = 40;

    // Old client (fieldMaps: false) adds photo-old on top of what it saw (photo-B).
    const oldBefore = baseDocToSurveyMarkers(oldPeer).door;
    baseSyncSurveyMarkersToDoc(oldPeer, {
      door: { ...oldBefore, note: { ...oldBefore.note, media: [...(oldBefore.note?.media ?? []), followupPhoto] } },
    }, { fieldMaps: false });

    Y.applyUpdate(newPeer, Y.encodeStateAsUpdate(oldPeer, Y.encodeStateVector(newPeer)));

    const h = await openAnnotationDoc({ ...handleConfig, doc: newPeer, clientId: 'new40', actorUserId: 'new40' });
    try {
      const shown = h.getSurveyMarkers();
      assert.deepEqual(photoIds(shown.door).sort(), ['photo-A', 'photo-B', 'photo-old']);

      // Unchanged re-apply emits zero updates.
      let updates = 0;
      const onUpdate = () => { updates += 1; };
      newPeer.on('update', onUpdate);
      h.applySurveyMarkers(shown, { fieldMaps: true });
      newPeer.off('update', onUpdate);
      assert.equal(updates, 0);

      // New client now deletes photo-A and adds a checklist answer; photo-B and photo-old stay.
      const remaining = shown.door.note.media.filter((p) => p.id !== 'photo-A');
      h.applySurveyMarkers({
        door: {
          ...shown.door,
          checklistResponses: { l4: { selection: 'Y' } },
          note: { ...shown.door.note, media: remaining },
        },
      }, { fieldMaps: true });

      const after = docToSurveyMarkers(newPeer).door;
      assert.deepEqual(photoIds(after).sort(), ['photo-B', 'photo-old']);
      assert.equal(after.checklistResponses.l4.selection, 'Y');
    } finally {
      await h.destroy();
    }
  } finally {
    synced.destroy();
    oldPeer.destroy();
    newPeer.destroy();
  }
});

test('old-client write: marker creator (id 10) losing a concurrent photo upload race to id 20 still keeps photo-A after base client 30 writes', async () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const oldPeer = new Y.Doc();
  const reader = new Y.Doc();
  a.clientID = 10;
  b.clientID = 20;
  oldPeer.clientID = 30;
  try {
    // Client A (id 10) creates the marker itself.
    syncSurveyMarkersToDoc(a, { door: seedMarker }, { fieldMaps: true });
    const seedBytes = Y.encodeStateAsUpdate(a);
    Y.applyUpdate(b, seedBytes);

    const hA = await openAnnotationDoc({ ...handleConfig, doc: a, clientId: 'a', actorUserId: 'a' });
    const hB = await openAnnotationDoc({ ...handleConfig, doc: b, clientId: 'b', actorUserId: 'b' });
    try {
      const sA = hA.getSurveyMarkers();
      const sB = hB.getSurveyMarkers();
      hA.applySurveyMarkers(sA, { fieldMaps: true });
      hB.applySurveyMarkers(sB, { fieldMaps: true });
      hA.applySurveyMarkers({ door: { ...sA.door, note: { text: '', media: [attach('photo-A')] } } }, { fieldMaps: true });
      hB.applySurveyMarkers({ door: { ...sB.door, note: { text: '', media: [attach('photo-B')] } } }, { fieldMaps: true });
    } finally {
      await hA.destroy();
      await hB.destroy();
    }

    Y.applyUpdate(oldPeer, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(oldPeer, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(reader, Y.encodeStateAsUpdate(oldPeer));

    const oldBefore = baseDocToSurveyMarkers(oldPeer).door;
    baseSyncSurveyMarkersToDoc(oldPeer, {
      door: { ...oldBefore, note: { ...oldBefore.note, media: [...(oldBefore.note?.media ?? []), followupPhoto] } },
    }, { fieldMaps: true });

    Y.applyUpdate(reader, Y.encodeStateAsUpdate(oldPeer, Y.encodeStateVector(reader)));
    const after = docToSurveyMarkers(reader).door;
    assert.deepEqual(photoIds(after).sort(), ['photo-A', 'photo-B', 'photo-old']);
  } finally {
    a.destroy();
    b.destroy();
    oldPeer.destroy();
    reader.destroy();
  }
});

for (const oldWriterFieldMaps of [true, false]) {
  test(`old-client write: sequential legacy-whole upgrade (no race) followed by old-client note replacement keeps old client replacement (base fieldMaps=${oldWriterFieldMaps})`, async () => {
    const seed = new Y.Doc();
    const a = new Y.Doc();
    const oldPeer = new Y.Doc();
    const reader = new Y.Doc();
    seed.clientID = 100;
    a.clientID = 10;
    oldPeer.clientID = 30;
    try {
      baseSyncSurveyMarkersToDoc(seed, { door: seedMarker }, { fieldMaps: false });
      Y.applyUpdate(a, Y.encodeStateAsUpdate(seed));
      const hA = await openAnnotationDoc({ ...handleConfig, doc: a, clientId: 'a', actorUserId: 'a' });
      try {
        const sA = hA.getSurveyMarkers();
        hA.applySurveyMarkers(sA, { fieldMaps: true });
        hA.applySurveyMarkers({ door: { ...sA.door, note: { text: 'from new client' } } }, { fieldMaps: true });
      } finally {
        await hA.destroy();
      }
      const syncedBytes = Y.encodeStateAsUpdate(a);
      Y.applyUpdate(oldPeer, syncedBytes);
      Y.applyUpdate(reader, syncedBytes);

      const oldBefore = baseDocToSurveyMarkers(oldPeer).door;
      assert.equal(oldBefore.note.text, 'from new client');
      baseSyncSurveyMarkersToDoc(oldPeer, {
        door: { ...oldBefore, note: { ...oldBefore.note, text: 'replaced by old client' } },
      }, { fieldMaps: oldWriterFieldMaps });

      Y.applyUpdate(reader, Y.encodeStateAsUpdate(oldPeer, Y.encodeStateVector(reader)));
      const after = docToSurveyMarkers(reader).door;
      assert.equal(after.note.text, 'replaced by old client');
    } finally {
      seed.destroy();
      a.destroy();
      oldPeer.destroy();
      reader.destroy();
    }
  });
}

for (const ids of [[10, 20], [20, 10]]) {
  for (const oldWriterFieldMaps of [true, false]) {
    test(`old-client write: concurrent first writes to same blank checklist line (ids=${ids.join('/')}, base fieldMaps=${oldWriterFieldMaps}) survive base client answering l3`, async () => {
      const seed = new Y.Doc();
      const a = new Y.Doc();
      const b = new Y.Doc();
      const oldPeer = new Y.Doc();
      const reader = new Y.Doc();
      seed.clientID = 100;
      a.clientID = ids[0];
      b.clientID = ids[1];
      oldPeer.clientID = 30;
      try {
        syncSurveyMarkersToDoc(seed, { door: seedMarker }, { fieldMaps: true });
        const seedBytes = Y.encodeStateAsUpdate(seed);
        for (const d of [a, b, oldPeer, reader]) Y.applyUpdate(d, seedBytes);

        const hA = await openAnnotationDoc({ ...handleConfig, doc: a, clientId: 'a', actorUserId: 'a' });
        const hB = await openAnnotationDoc({ ...handleConfig, doc: b, clientId: 'b', actorUserId: 'b' });
        try {
          const sA = hA.getSurveyMarkers();
          const sB = hB.getSurveyMarkers();
          hA.applySurveyMarkers(sA, { fieldMaps: true });
          hB.applySurveyMarkers(sB, { fieldMaps: true });
          hA.applySurveyMarkers({
            door: { ...sA.door, checklistResponses: { l1: { selection: 'Y' } } },
          }, { fieldMaps: true });
          hB.applySurveyMarkers({
            door: { ...sB.door, checklistResponses: { l1: { note: { media: [attach('line-photo')] } } } },
          }, { fieldMaps: true });
        } finally {
          await hA.destroy();
          await hB.destroy();
        }
        const sv = Y.encodeStateVector(seed);
        for (const d of [a, b]) {
          const upd = Y.encodeStateAsUpdate(d, sv);
          Y.applyUpdate(oldPeer, upd);
          Y.applyUpdate(reader, upd);
        }

        const oldBefore = baseDocToSurveyMarkers(oldPeer).door;
        baseSyncSurveyMarkersToDoc(oldPeer, {
          door: {
            ...oldBefore,
            checklistResponses: { ...oldBefore.checklistResponses, l3: { selection: 'Y' } },
          },
        }, { fieldMaps: oldWriterFieldMaps });

        Y.applyUpdate(reader, Y.encodeStateAsUpdate(oldPeer, Y.encodeStateVector(reader)));
        const after = docToSurveyMarkers(reader).door;
        assert.equal(after.checklistResponses.l1.selection, 'Y');
        assert.deepEqual(after.checklistResponses.l1.note.media, [attach('line-photo')]);
        assert.equal(after.checklistResponses.l3.selection, 'Y');
      } finally {
        seed.destroy();
        a.destroy();
        b.destroy();
        oldPeer.destroy();
        reader.destroy();
      }
    });
  }
}
