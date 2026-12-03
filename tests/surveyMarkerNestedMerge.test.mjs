// Issue #1963: Survey Marker checklistResponses merge per line (and per part
// within a line, including photos), and note merges per part (text vs media),
// while whole-marker saves from the screen only write fields/lines/parts that
// changed against what the screen last showed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {
  docToSurveyMarkers,
  getSurveyMarkersMap,
  syncSurveyMarkersToDoc,
} from '../supabase/functions/_shared/surveyMarkerDocSync.js';
import { openAnnotationDoc } from '../src/services/annotationDocSync.js';
import { applySurveyMarkerReconcile } from '../src/utils/annotationReconcile.js';

const baseMarker = {
  id: 'm1',
  name: 'Door 1',
  categoryId: 'c1',
  bounds: { x: 1, y: 2, width: 3, height: 4 },
  checklistResponses: {},
  note: { text: '' },
};

function pair(idA = 10, idB = 20) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = idA;
  b.clientID = idB;
  return { a, b };
}

const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));

async function openHandlePair(idA = 10, idB = 20) {
  const { a: docA, b: docB } = pair(idA, idB);
  const a = await openAnnotationDoc({
    documentId: 'doc-1963',
    supabase: null,
    clientId: 'client-a',
    actorUserId: 'user-a',
    enableLocal: false,
    enableRealtime: false,
    doc: docA,
  });
  const b = await openAnnotationDoc({
    documentId: 'doc-1963',
    supabase: null,
    clientId: 'client-b',
    actorUserId: 'user-b',
    enableLocal: false,
    enableRealtime: false,
    doc: docB,
  });
  return { a, b };
}

// ---------------------------------------------------------------------------
// (a) Concurrent checklist answers: line 1 Yes vs line 2 No, and line photos
// ---------------------------------------------------------------------------

for (const [label, idA, idB] of [['a < b', 10, 20], ['a > b', 20, 10]]) {
  test(`(a) line 1 Yes vs line 2 No: both kept on both docs (${label})`, () => {
    const { a, b } = pair(idA, idB);
    syncSurveyMarkersToDoc(a, { m1: baseMarker }, { fieldMaps: true });
    sync(a, b);

    syncSurveyMarkersToDoc(a, {
      m1: { ...baseMarker, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });
    syncSurveyMarkersToDoc(b, {
      m1: { ...baseMarker, checklistResponses: { line2: { selection: 'N' } } },
    }, { fieldMaps: true });

    sync(a, b);
    sync(b, a);

    const ma = docToSurveyMarkers(a).m1;
    const mb = docToSurveyMarkers(b).m1;
    assert.deepEqual(ma, mb);
    assert.deepEqual(ma.checklistResponses.line1, { selection: 'Y' });
    assert.deepEqual(ma.checklistResponses.line2, { selection: 'N' });
  });

  test(`(a) photo on checklist line 1 vs answer on line 2: both kept (${label})`, () => {
    const { a, b } = pair(idA, idB);
    syncSurveyMarkersToDoc(a, { m1: baseMarker }, { fieldMaps: true });
    sync(a, b);

    const line1Answer = {
      selection: 'N',
      note: { text: 'gap at sill', media: [{ id: 'p1', path: 'line1-photo.jpg' }] },
    };
    syncSurveyMarkersToDoc(a, {
      m1: { ...baseMarker, checklistResponses: { line1: line1Answer } },
    }, { fieldMaps: true });
    syncSurveyMarkersToDoc(b, {
      m1: { ...baseMarker, checklistResponses: { line2: { selection: 'Y' } } },
    }, { fieldMaps: true });

    sync(a, b);
    sync(b, a);

    const ma = docToSurveyMarkers(a).m1;
    const mb = docToSurveyMarkers(b).m1;
    assert.deepEqual(ma, mb);
    assert.deepEqual(ma.checklistResponses.line1, line1Answer);
    assert.deepEqual(ma.checklistResponses.line2, { selection: 'Y' });
  });

  test(`(a) same existing checklist line: selection vs photo both kept (${label})`, () => {
    const start = {
      ...baseMarker,
      checklistResponses: { line1: { selection: 'N' } },
    };
    const { a, b } = pair(idA, idB);
    syncSurveyMarkersToDoc(a, { m1: start }, { fieldMaps: true });
    sync(a, b);

    syncSurveyMarkersToDoc(a, {
      m1: { ...start, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });
    syncSurveyMarkersToDoc(b, {
      m1: {
        ...start,
        checklistResponses: {
          line1: { selection: 'N', note: { text: '', media: [{ id: 'p1', path: 'line1-photo.jpg' }] } },
        },
      },
    }, { fieldMaps: true });

    sync(a, b);
    sync(b, a);

    const ma = docToSurveyMarkers(a).m1;
    const mb = docToSurveyMarkers(b).m1;
    assert.deepEqual(ma, mb);
    assert.equal(ma.checklistResponses.line1.selection, 'Y');
    assert.deepEqual(ma.checklistResponses.line1.note.media, [{ id: 'p1', path: 'line1-photo.jpg' }]);
  });
}

// ---------------------------------------------------------------------------
// (b) Concurrent note text "closer sticks" vs adding a photo
// ---------------------------------------------------------------------------

for (const [label, idA, idB] of [['a < b', 10, 20], ['a > b', 20, 10]]) {
  test(`(b) note text "closer sticks" vs adding a photo: both kept (${label})`, () => {
    const { a, b } = pair(idA, idB);
    syncSurveyMarkersToDoc(a, { m1: baseMarker }, { fieldMaps: true });
    sync(a, b);

    syncSurveyMarkersToDoc(a, {
      m1: { ...baseMarker, note: { text: 'closer sticks' } },
    }, { fieldMaps: true });
    syncSurveyMarkersToDoc(b, {
      m1: { ...baseMarker, note: { text: '', media: [{ path: 'photo-1.jpg' }] } },
    }, { fieldMaps: true });

    sync(a, b);
    sync(b, a);

    const ma = docToSurveyMarkers(a).m1;
    const mb = docToSurveyMarkers(b).m1;
    assert.deepEqual(ma, mb);
    assert.equal(ma.note.text, 'closer sticks');
    assert.deepEqual(ma.note.media, [{ path: 'photo-1.jpg' }]);
  });

  test(`(b) note text vs photo on a freshly placed marker without initial note key (${label})`, () => {
    const withoutNote = {
      id: 'm1',
      name: 'Door 1',
      categoryId: 'c1',
      bounds: { x: 1, y: 2, width: 3, height: 4 },
      checklistResponses: {},
    };
    const { a, b } = pair(idA, idB);
    syncSurveyMarkersToDoc(a, { m1: withoutNote }, { fieldMaps: true });
    sync(a, b);

    syncSurveyMarkersToDoc(a, {
      m1: { ...withoutNote, note: { text: 'closer sticks' } },
    }, { fieldMaps: true });
    syncSurveyMarkersToDoc(b, {
      m1: { ...withoutNote, note: { text: '', media: [{ path: 'photo-1.jpg' }] } },
    }, { fieldMaps: true });

    sync(a, b);
    sync(b, a);

    const ma = docToSurveyMarkers(a).m1;
    const mb = docToSurveyMarkers(b).m1;
    assert.deepEqual(ma, mb);
    assert.equal(ma.note.text, 'closer sticks');
    assert.deepEqual(ma.note.media, [{ path: 'photo-1.jpg' }]);
  });
}

// ---------------------------------------------------------------------------
// (c) Whole-marker save with old/empty answer list does not wipe newer answers
// ---------------------------------------------------------------------------

test('(c) doc holding line 1 Yes, then a later whole-marker save changing only the note with an empty answer list keeps both', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    // Screen B loads the initial marker (empty checklistResponses).
    const bScreen = b.getSurveyMarkers();
    assert.deepEqual(bScreen.m1.checklistResponses, {});

    // Screen A saves line 1 Yes and syncs into Doc B before Screen B repaints.
    const aScreen = a.getSurveyMarkers();
    a.applySurveyMarkers({
      m1: { ...aScreen.m1, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });
    sync(a.doc, b.doc);
    assert.deepEqual(docToSurveyMarkers(b.doc).m1.checklistResponses, { line1: { selection: 'Y' } });

    // Screen B now sends a whole-marker save changing only the note, still
    // carrying its old empty answer list.
    const staleNoteEdit = { ...bScreen.m1, note: { text: 'closer sticks' } };
    const res = b.applySurveyMarkers({ m1: staleNoteEdit }, { fieldMaps: true });

    sync(b.doc, a.doc);
    sync(a.doc, b.doc);

    const ma = docToSurveyMarkers(a.doc).m1;
    const mb = docToSurveyMarkers(b.doc).m1;
    assert.deepEqual(ma, mb);
    assert.deepEqual(ma.checklistResponses, { line1: { selection: 'Y' } });
    assert.equal(ma.note.text, 'closer sticks');
    // Screen B receives a reconcile swap so its React state catches up.
    assert.ok(Array.isArray(res.reconcile) && res.reconcile.length === 1);
    assert.equal(res.reconcile[0].id, 'm1');
    assert.equal(res.reconcile[0].from, staleNoteEdit);
    assert.deepEqual(res.reconcile[0].to.checklistResponses, { line1: { selection: 'Y' } });
    assert.equal(res.reconcile[0].to.note.text, 'closer sticks');
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

test('(c) whole-marker save with an older answer list (missing line 2) keeps line 2 and new note', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    const withLine1 = { ...baseMarker, checklistResponses: { line1: { selection: 'Y' } } };
    a.applySurveyMarkers({ m1: withLine1 }, { fieldMaps: true });
    sync(a.doc, b.doc);

    // Screen B shows line 1 Yes and captures it.
    const bScreen = b.getSurveyMarkers();
    b.applySurveyMarkers(bScreen, { fieldMaps: true });

    // Screen A adds line 2 No and syncs into Doc B.
    const aScreen = a.getSurveyMarkers();
    a.applySurveyMarkers({
      m1: {
        ...aScreen.m1,
        checklistResponses: { ...aScreen.m1.checklistResponses, line2: { selection: 'N' } },
      },
    }, { fieldMaps: true });
    sync(a.doc, b.doc);

    // Screen B saves a note edit carrying its older answer list (only line 1).
    b.applySurveyMarkers({
      m1: { ...bScreen.m1, note: { text: 'hinge squeaks' } },
    }, { fieldMaps: true });

    sync(b.doc, a.doc);
    const merged = docToSurveyMarkers(a.doc).m1;
    assert.deepEqual(merged.checklistResponses, {
      line1: { selection: 'Y' },
      line2: { selection: 'N' },
    });
    assert.equal(merged.note.text, 'hinge squeaks');
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

test('(c) stale closure built from an older painted marker keeps newer answers', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    // Screen B paints v1 (empty answers) and an editor closes over v1.
    const v1 = b.getSurveyMarkers();
    b.applySurveyMarkers(v1, { fieldMaps: true });

    // Screen A sets line 1 Yes, syncs to B, and Screen B paints v2.
    const aScreen = a.getSurveyMarkers();
    a.applySurveyMarkers({
      m1: { ...aScreen.m1, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });
    sync(a.doc, b.doc);
    const v2 = b.getSurveyMarkers();
    b.applySurveyMarkers(v2, { fieldMaps: true });

    // The older closure still holding v1.m1 saves a note change.
    b.applySurveyMarkers({
      m1: { ...v1.m1, note: { text: 'late save from closure' } },
    }, { fieldMaps: true });

    const merged = docToSurveyMarkers(b.doc).m1;
    assert.deepEqual(merged.checklistResponses, { line1: { selection: 'Y' } });
    assert.equal(merged.note.text, 'late save from closure');
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

test('(c) intentional answer clear after screen showed line 1 Yes DOES remove line 1', async () => {
  const { a } = await openHandlePair(10, 20);
  try {
    const withLine1 = { ...baseMarker, checklistResponses: { line1: { selection: 'Y' } } };
    a.applySurveyMarkers({ m1: withLine1 }, { fieldMaps: true });
    // Now user intentionally clears line 1 on the screen that showed line 1 Yes.
    a.applySurveyMarkers({ m1: { ...withLine1, checklistResponses: {} } }, { fieldMaps: true });
    assert.deepEqual(docToSurveyMarkers(a.doc).m1.checklistResponses, {});
  } finally {
    await a.destroy();
  }
});

// ---------------------------------------------------------------------------
// (d) Name vs checklist answer still both kept
// ---------------------------------------------------------------------------

test('(d) name vs checklist answer: both kept on both docs', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    const aScreen = a.getSurveyMarkers();
    const bScreen = b.getSurveyMarkers();
    a.applySurveyMarkers({ m1: { ...aScreen.m1, name: 'Fire door' } }, { fieldMaps: true });
    b.applySurveyMarkers({
      m1: { ...bScreen.m1, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });

    sync(a.doc, b.doc);
    sync(b.doc, a.doc);

    const ma = docToSurveyMarkers(a.doc).m1;
    const mb = docToSurveyMarkers(b.doc).m1;
    assert.deepEqual(ma, mb);
    assert.equal(ma.name, 'Fire door');
    assert.deepEqual(ma.checklistResponses, { line1: { selection: 'Y' } });
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

// ---------------------------------------------------------------------------
// (e) Old whole-value markers load correctly & mixed fleet stays safe
// ---------------------------------------------------------------------------

test('(e) old whole-value marker (plain object) loads, is idempotent, and upgrades cleanly', () => {
  const oldMarker = {
    ...baseMarker,
    checklistResponses: { line1: { selection: 'Y' } },
    note: { text: 'old note', media: [{ path: 'old-photo.jpg' }] },
  };
  const doc = new Y.Doc();
  syncSurveyMarkersToDoc(doc, { m1: oldMarker }, { fieldMaps: false });
  assert.ok(!(getSurveyMarkersMap(doc).get('m1') instanceof Y.Map));
  assert.deepEqual(docToSurveyMarkers(doc).m1, oldMarker);

  // Unchanged re-apply with fieldMaps produces zero updates.
  let updates = 0;
  doc.on('update', () => { updates += 1; });
  assert.deepEqual(
    syncSurveyMarkersToDoc(doc, { m1: oldMarker }, { fieldMaps: true }),
    { added: 0, updated: 0, removed: 0 },
  );
  assert.equal(updates, 0);

  // First edit upgrades to nested Y.Maps without losing existing answers or photos.
  syncSurveyMarkersToDoc(doc, {
    m1: {
      ...oldMarker,
      checklistResponses: { ...oldMarker.checklistResponses, line2: { selection: 'N' } },
    },
  }, { fieldMaps: true });

  const fields = getSurveyMarkersMap(doc).get('m1');
  assert.ok(fields instanceof Y.Map);
  assert.ok(fields.get('checklistResponses') instanceof Y.Map);
  assert.ok(fields.get('note') instanceof Y.Map);
  assert.deepEqual(docToSurveyMarkers(doc).m1, {
    ...oldMarker,
    checklistResponses: { line1: { selection: 'Y' }, line2: { selection: 'N' } },
  });
});

test('(e) mixed fleet: old client writing whole-value checklistResponses/note onto a field-map marker does not crash or lose data on new client', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    // Screen B loads initial marker (empty answers).
    const bScreen = b.getSurveyMarkers();

    // Simulate an OLD client (running previous fieldMaps code) writing whole plain
    // objects directly into the top-level Y.Map for checklistResponses and note.
    a.doc.transact(() => {
      const fields = getSurveyMarkersMap(a.doc).get('m1');
      fields.set('checklistResponses', { line1: { selection: 'Y' } });
      fields.set('note', { text: 'from old client', media: [{ path: 'old.jpg' }] });
    }, 'old-client');

    sync(a.doc, b.doc);

    // New client reads it cleanly without crashing.
    const readOnB = docToSurveyMarkers(b.doc).m1;
    assert.deepEqual(readOnB.checklistResponses, { line1: { selection: 'Y' } });
    assert.deepEqual(readOnB.note, { text: 'from old client', media: [{ path: 'old.jpg' }] });

    // Screen B (which still held empty answers) edits line 2 No -> upgrades the
    // plain checklistResponses to a nested Y.Map WITHOUT losing line 1 from the old client.
    b.applySurveyMarkers({
      m1: { ...bScreen.m1, checklistResponses: { line2: { selection: 'N' } } },
    }, { fieldMaps: true });

    const after = docToSurveyMarkers(b.doc).m1;
    assert.deepEqual(after.checklistResponses, {
      line1: { selection: 'Y' },
      line2: { selection: 'N' },
    });
    assert.deepEqual(after.note, { text: 'from old client', media: [{ path: 'old.jpg' }] });
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

test('(e) mixed fleet: old client reading via Y.Map.toJSON() sees clean plain checklistResponses and note', () => {
  const doc = new Y.Doc();
  syncSurveyMarkersToDoc(doc, {
    m1: {
      ...baseMarker,
      checklistResponses: { line1: { selection: 'Y' } },
      note: { text: 'closer sticks', media: [{ path: 'photo-1.jpg' }] },
    },
  }, { fieldMaps: true });

  // Old clients call `value.toJSON()` directly in readSurveyMarkerValue.
  const oldRead = getSurveyMarkersMap(doc).get('m1').toJSON();
  assert.equal(oldRead.name, 'Door 1');
  assert.equal(oldRead.checklistResponses.line1.selection, 'Y');
  assert.deepEqual(oldRead.note, { text: 'closer sticks', media: [{ path: 'photo-1.jpg' }] });
});

test('handle.applySurveyMarkers merges concurrent (a) answers and (b) note text vs photo across two handles', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    const aScreen = a.getSurveyMarkers();
    const bScreen = b.getSurveyMarkers();

    a.applySurveyMarkers({
      m1: {
        ...aScreen.m1,
        checklistResponses: { line1: { selection: 'Y' } },
        note: { text: 'closer sticks' },
      },
    }, { fieldMaps: true });
    b.applySurveyMarkers({
      m1: {
        ...bScreen.m1,
        checklistResponses: { line2: { selection: 'N' } },
        note: { text: '', media: [{ path: 'photo-1.jpg' }] },
      },
    }, { fieldMaps: true });

    sync(a.doc, b.doc);
    sync(b.doc, a.doc);

    const ma = a.getSurveyMarkers().m1;
    const mb = b.getSurveyMarkers().m1;
    assert.deepEqual(ma, mb);
    assert.deepEqual(ma.checklistResponses, {
      line1: { selection: 'Y' },
      line2: { selection: 'N' },
    });
    assert.equal(ma.note.text, 'closer sticks');
    assert.deepEqual(ma.note.media, [{ path: 'photo-1.jpg' }]);
  } finally {
    await a.destroy();
    await b.destroy();
  }
});

test('applySurveyMarkerReconcile updates stale screen marker without clobbering a newer local edit, and re-applying reconciled state emits zero ops', async () => {
  const { a, b } = await openHandlePair(10, 20);
  try {
    a.applySurveyMarkers({ m1: baseMarker }, { fieldMaps: true });
    sync(a.doc, b.doc);

    const bScreen = b.getSurveyMarkers();
    const aScreen = a.getSurveyMarkers();
    a.applySurveyMarkers({
      m1: { ...aScreen.m1, checklistResponses: { line1: { selection: 'Y' } } },
    }, { fieldMaps: true });
    sync(a.doc, b.doc);

    const staleEdit = { ...bScreen.m1, note: { text: 'closer sticks' } };
    const res = b.applySurveyMarkers({ m1: staleEdit }, { fieldMaps: true });
    assert.equal(res.reconcile?.length, 1);

    // If screen still holds staleEdit, reconcile swaps in the merged copy.
    const reconciled = applySurveyMarkerReconcile({ m1: staleEdit }, res.reconcile);
    assert.deepEqual(reconciled.m1.checklistResponses, { line1: { selection: 'Y' } });
    assert.equal(reconciled.m1.note.text, 'closer sticks');

    // Re-applying reconciled state is a zero-op (no feedback loop).
    let updates = 0;
    b.doc.on('update', () => { updates += 1; });
    const noop = b.applySurveyMarkers(reconciled, { fieldMaps: true });
    assert.equal(updates, 0);
    assert.equal(noop.updated, 0);

    // If the screen already moved on to a newer local edit, reconcile leaves it alone.
    const newerLocal = { ...staleEdit, note: { text: 'newer local edit' } };
    const untouched = applySurveyMarkerReconcile({ m1: newerLocal }, res.reconcile);
    assert.equal(untouched.m1, newerLocal);
  } finally {
    await a.destroy();
    await b.destroy();
  }
});
