// Issues #1976 & #1977:
// - #1976: concurrent first edits to an older Survey Marker (legacy whole-marker
//   plain object OR legacy field-map with plain-object checklistResponses/note)
//   must keep both edits in both clientID orders, while old readers (Y.Map.toJSON)
//   still see plain objects.
// - #1977: two concurrent photo uploads (distinct attachment IDs) to one marker's
//   note.media must both survive in both clientID orders, deletes must still work,
//   old readers must still see an array, and two concurrent first writes to the
//   same previously blank checklist line (selection vs nested line-note photo)
//   must both survive.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {
  docToSurveyMarkers,
  getSurveyMarkersMap,
  syncSurveyMarkersToDoc,
} from '../supabase/functions/_shared/surveyMarkerDocSync.js';
import { openAnnotationDoc } from '../src/services/annotationDocSync.js';

const baseMarker = {
  id: 'door',
  pageNumber: 1,
  name: 'Door 1',
  categoryId: 'door-category',
  bounds: { x: 1, y: 2, width: 30, height: 40 },
  checklistResponses: {},
  note: { text: '' },
};

const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
const sortMedia = (arr) => [...(arr || [])].sort((a, b) => String(a.id || a.path).localeCompare(String(b.id || b.path)));

function seedLegacyMarker(doc, marker, oldFormat) {
  const map = getSurveyMarkersMap(doc);
  if (oldFormat === 'whole') {
    // Format 1: whole plain object (fieldMaps: false).
    syncSurveyMarkersToDoc(doc, { door: structuredClone(marker) }, { fieldMaps: false });
    assert.ok(!(map.get('door') instanceof Y.Map));
    return;
  }
  // Format 2: legacy field map (top-level Y.Map with plain-object checklistResponses & note).
  doc.transact(() => {
    const fields = new Y.Map();
    for (const [k, v] of Object.entries(structuredClone(marker))) {
      fields.set(k, v);
    }
    map.set('door', fields);
  }, 'legacy-field-map-seed');
  assert.ok(map.get('door') instanceof Y.Map);
  assert.ok(!(map.get('door').get('checklistResponses') instanceof Y.Map));
  assert.ok(!(map.get('door').get('note') instanceof Y.Map));
}

async function openPair({ ids, seed, oldFormat = null }) {
  const seedDoc = new Y.Doc();
  seedDoc.clientID = 100;
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  docA.clientID = ids[0];
  docB.clientID = ids[1];

  const config = { documentId: 'doc-1976-1977', supabase: null, enableLocal: false, enableRealtime: false };
  const a = await openAnnotationDoc({ ...config, doc: docA, clientId: 'client-a', actorUserId: 'user-a' });
  const b = await openAnnotationDoc({ ...config, doc: docB, clientId: 'client-b', actorUserId: 'user-b' });
  const s = await openAnnotationDoc({ ...config, doc: seedDoc, clientId: 'seed', actorUserId: 'seed' });

  if (oldFormat) {
    seedLegacyMarker(seedDoc, seed, oldFormat);
  } else {
    s.applySurveyMarkers({ door: structuredClone(seed) }, { fieldMaps: true });
  }
  sync(seedDoc, docA);
  sync(seedDoc, docB);

  const sa = a.getSurveyMarkers();
  a.applySurveyMarkers(sa, { fieldMaps: true });
  const sb = b.getSurveyMarkers();
  b.applySurveyMarkers(sb, { fieldMaps: true });

  return {
    a,
    b,
    sa: sa.door,
    sb: sb.door,
    docA,
    docB,
    async close() {
      await Promise.all([a.destroy(), b.destroy(), s.destroy()]);
      for (const d of [docA, docB, seedDoc]) d.destroy();
    },
  };
}

// ---------------------------------------------------------------------------
// #1976: Concurrent first edits to older markers (both legacy formats, both ID orders)
// ---------------------------------------------------------------------------

for (const oldFormat of ['whole', 'legacy-field-map']) {
  for (const ids of [[10, 20], [20, 10]]) {
    const label = `${oldFormat}, ids=${ids.join('/')}`;

    test(`#1976 (${label}): concurrent first checklist edits keep original and both new answers`, async () => {
      const seed = {
        ...baseMarker,
        checklistResponses: { original: { selection: 'N/A' } },
      };
      const ctx = await openPair({ ids, seed, oldFormat });
      try {
        ctx.a.applySurveyMarkers({
          door: { ...ctx.sa, checklistResponses: { ...ctx.sa.checklistResponses, line1: { selection: 'Y' } } },
        }, { fieldMaps: true });
        ctx.b.applySurveyMarkers({
          door: { ...ctx.sb, checklistResponses: { ...ctx.sb.checklistResponses, line2: { selection: 'N' } } },
        }, { fieldMaps: true });

        sync(ctx.docA, ctx.docB);
        sync(ctx.docB, ctx.docA);

        const ma = docToSurveyMarkers(ctx.docA).door;
        const mb = docToSurveyMarkers(ctx.docB).door;
        assert.deepEqual(ma, mb);
        assert.deepEqual(ma.checklistResponses, {
          original: { selection: 'N/A' },
          line1: { selection: 'Y' },
          line2: { selection: 'N' },
        });

        // Old reader (Y.Map.toJSON) still sees plain objects.
        const raw = getSurveyMarkersMap(ctx.docA).get('door').toJSON();
        assert.equal(Object.getPrototypeOf(raw.checklistResponses), Object.prototype);
        assert.equal(Object.getPrototypeOf(raw.note), Object.prototype);
      } finally {
        await ctx.close();
      }
    });

    test(`#1976 (${label}): concurrent first note text vs photo edits keep both`, async () => {
      const ctx = await openPair({ ids, seed: baseMarker, oldFormat });
      try {
        ctx.a.applySurveyMarkers({
          door: { ...ctx.sa, note: { text: 'closer sticks' } },
        }, { fieldMaps: true });
        ctx.b.applySurveyMarkers({
          door: { ...ctx.sb, note: { text: '', media: [{ path: 'photo-1.jpg' }] } },
        }, { fieldMaps: true });

        sync(ctx.docA, ctx.docB);
        sync(ctx.docB, ctx.docA);

        const ma = docToSurveyMarkers(ctx.docA).door;
        const mb = docToSurveyMarkers(ctx.docB).door;
        assert.deepEqual(ma, mb);
        assert.equal(ma.note.text, 'closer sticks');
        assert.deepEqual(ma.note.media, [{ path: 'photo-1.jpg' }]);

        const raw = getSurveyMarkersMap(ctx.docA).get('door').toJSON();
        assert.equal(Object.getPrototypeOf(raw.note), Object.prototype);
        assert.ok(raw.note.media === undefined || Array.isArray(raw.note.media));
      } finally {
        await ctx.close();
      }
    });

    test(`#1976 (${label}): concurrent first name edit vs checklist answer keep both`, async () => {
      const ctx = await openPair({ ids, seed: baseMarker, oldFormat });
      try {
        ctx.a.applySurveyMarkers({
          door: { ...ctx.sa, name: 'Fire door' },
        }, { fieldMaps: true });
        ctx.b.applySurveyMarkers({
          door: { ...ctx.sb, checklistResponses: { line1: { selection: 'Y' } } },
        }, { fieldMaps: true });

        sync(ctx.docA, ctx.docB);
        sync(ctx.docB, ctx.docA);

        const ma = docToSurveyMarkers(ctx.docA).door;
        const mb = docToSurveyMarkers(ctx.docB).door;
        assert.deepEqual(ma, mb);
        assert.equal(ma.name, 'Fire door');
        assert.deepEqual(ma.checklistResponses, { line1: { selection: 'Y' } });
      } finally {
        await ctx.close();
      }
    });

    test(`#1976 (${label}): intentional clear of line 1 after concurrent upgrade removes line 1 and keeps line 2`, async () => {
      const ctx = await openPair({ ids, seed: baseMarker, oldFormat });
      try {
        ctx.a.applySurveyMarkers({
          door: { ...ctx.sa, checklistResponses: { line1: { selection: 'Y' } } },
        }, { fieldMaps: true });
        ctx.b.applySurveyMarkers({
          door: { ...ctx.sb, checklistResponses: { line2: { selection: 'N' } } },
        }, { fieldMaps: true });
        sync(ctx.docA, ctx.docB);
        sync(ctx.docB, ctx.docA);

        const merged = ctx.b.getSurveyMarkers();
        ctx.b.applySurveyMarkers(merged, { fieldMaps: true });
        assert.deepEqual(merged.door.checklistResponses, {
          line1: { selection: 'Y' },
          line2: { selection: 'N' },
        });

        ctx.b.applySurveyMarkers({
          door: { ...merged.door, checklistResponses: { line2: { selection: 'N' } } },
        }, { fieldMaps: true });
        sync(ctx.docB, ctx.docA);

        assert.deepEqual(docToSurveyMarkers(ctx.docA).door.checklistResponses, { line2: { selection: 'N' } });
        assert.deepEqual(docToSurveyMarkers(ctx.docB).door.checklistResponses, { line2: { selection: 'N' } });
      } finally {
        await ctx.close();
      }
    });
  }
}

// ---------------------------------------------------------------------------
// #1977: Two concurrent photo uploads & concurrent first writes to blank line
// ---------------------------------------------------------------------------

for (const ids of [[10, 20], [20, 10]]) {
  const label = `ids=${ids.join('/')}`;

  test(`#1977 (${label}): two concurrent photo uploads to one marker keep both photos and expose array to old readers`, async () => {
    const photoA = { id: 'attachment-1', path: 'photo-1.jpg', kind: 'photo' };
    const photoB = { id: 'attachment-2', path: 'photo-2.jpg', kind: 'photo' };
    const ctx = await openPair({ ids, seed: baseMarker });
    try {
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, note: { ...ctx.sa.note, media: [photoA] } },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, note: { ...ctx.sb.note, media: [photoB] } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      const ma = docToSurveyMarkers(ctx.docA).door;
      const mb = docToSurveyMarkers(ctx.docB).door;
      assert.deepEqual(ma, mb);
      assert.deepEqual(sortMedia(ma.note.media), [photoA, photoB]);

      // Old reader calling Y.Map.toJSON() still sees an array for note.media.
      const raw = getSurveyMarkersMap(ctx.docA).get('door').toJSON();
      assert.ok(Array.isArray(raw.note.media), 'old readers must still see note.media as an array');
    } finally {
      await ctx.close();
    }
  });

  test(`#1977 (${label}): photo delete after concurrent uploads removes only the deleted photo`, async () => {
    const photoA = { id: 'attachment-1', path: 'photo-1.jpg', kind: 'photo' };
    const photoB = { id: 'attachment-2', path: 'photo-2.jpg', kind: 'photo' };
    const ctx = await openPair({ ids, seed: baseMarker });
    try {
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, note: { ...ctx.sa.note, media: [photoA] } },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, note: { ...ctx.sb.note, media: [photoB] } },
      }, { fieldMaps: true });
      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      // Screen A sees both photos, then deletes photoA.
      const afterMerge = ctx.a.getSurveyMarkers();
      assert.deepEqual(sortMedia(afterMerge.door.note.media), [photoA, photoB]);
      ctx.a.applySurveyMarkers(afterMerge, { fieldMaps: true });
      ctx.a.applySurveyMarkers({
        door: { ...afterMerge.door, note: { ...afterMerge.door.note, media: [photoB] } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      assert.deepEqual(docToSurveyMarkers(ctx.docA).door.note.media, [photoB]);
      assert.deepEqual(docToSurveyMarkers(ctx.docB).door.note.media, [photoB]);
      assert.deepEqual(getSurveyMarkersMap(ctx.docB).get('door').toJSON().note.media, [photoB]);
    } finally {
      await ctx.close();
    }
  });

  test(`#1977 (${label}): concurrent delete of photoA vs upload of photoB deletes photoA and keeps photoB`, async () => {
    const photoA = { id: 'attachment-1', path: 'photo-1.jpg', kind: 'photo' };
    const photoB = { id: 'attachment-2', path: 'photo-2.jpg', kind: 'photo' };
    const seed = { ...baseMarker, note: { text: '', media: [photoA] } };
    const ctx = await openPair({ ids, seed });
    try {
      // A deletes photoA while B concurrently adds photoB.
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, note: { ...ctx.sa.note, media: [] } },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, note: { ...ctx.sb.note, media: [photoA, photoB] } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      const ma = docToSurveyMarkers(ctx.docA).door;
      const mb = docToSurveyMarkers(ctx.docB).door;
      assert.deepEqual(ma, mb);
      assert.deepEqual(ma.note.media, [photoB]);
    } finally {
      await ctx.close();
    }
  });

  test(`#1977 (${label}): two concurrent photo uploads on legacy whole marker and legacy field map keep both`, async () => {
    const photoA = { id: 'attachment-1', path: 'photo-1.jpg', kind: 'photo' };
    const photoB = { id: 'attachment-2', path: 'photo-2.jpg', kind: 'photo' };
    for (const oldFormat of ['whole', 'legacy-field-map']) {
      const ctx = await openPair({ ids, seed: baseMarker, oldFormat });
      try {
        ctx.a.applySurveyMarkers({
          door: { ...ctx.sa, note: { ...ctx.sa.note, media: [photoA] } },
        }, { fieldMaps: true });
        ctx.b.applySurveyMarkers({
          door: { ...ctx.sb, note: { ...ctx.sb.note, media: [photoB] } },
        }, { fieldMaps: true });

        sync(ctx.docA, ctx.docB);
        sync(ctx.docB, ctx.docA);

        const ma = docToSurveyMarkers(ctx.docA).door;
        const mb = docToSurveyMarkers(ctx.docB).door;
        assert.deepEqual(ma, mb, oldFormat);
        assert.deepEqual(sortMedia(ma.note.media), [photoA, photoB], oldFormat);
      } finally {
        await ctx.close();
      }
    }
  });

  test(`#1977 (${label}): two first writes to the same blank checklist line (selection vs line-note photo) both survive`, async () => {
    const photo = { path: 'photo-1.jpg' };
    const ctx = await openPair({ ids, seed: baseMarker });
    try {
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, checklistResponses: { line1: { selection: 'Y' } } },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, checklistResponses: { line1: { note: { media: [photo] } } } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      const ma = docToSurveyMarkers(ctx.docA).door;
      const mb = docToSurveyMarkers(ctx.docB).door;
      assert.deepEqual(ma, mb);
      assert.deepEqual(ma.checklistResponses.line1, {
        selection: 'Y',
        note: { media: [photo] },
      });
    } finally {
      await ctx.close();
    }
  });

  test(`#1977 (${label}): two concurrent photo uploads on the same checklist line note keep both photos`, async () => {
    const photoA = { id: 'line-att-1', path: 'line-photo-1.jpg', kind: 'photo' };
    const photoB = { id: 'line-att-2', path: 'line-photo-2.jpg', kind: 'photo' };
    const ctx = await openPair({ ids, seed: baseMarker });
    try {
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, checklistResponses: { line1: { note: { media: [photoA] } } } },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, checklistResponses: { line1: { note: { media: [photoB] } } } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      const ma = docToSurveyMarkers(ctx.docA).door;
      const mb = docToSurveyMarkers(ctx.docB).door;
      assert.deepEqual(ma, mb);
      assert.deepEqual(sortMedia(ma.checklistResponses.line1.note.media), [photoA, photoB]);
    } finally {
      await ctx.close();
    }
  });
}

// ---------------------------------------------------------------------------
// Mixed fleet: old client overwriting after new client wrote parts
// ---------------------------------------------------------------------------

test('mixed fleet: old client overwriting note/checklistResponses after new client edits is not reverted by stale parts', async () => {
  const ctx = await openPair({ ids: [10, 20], seed: baseMarker });
  try {
    // New client A sets note text and line 1 Yes.
    ctx.a.applySurveyMarkers({
      door: {
        ...ctx.sa,
        checklistResponses: { line1: { selection: 'Y' } },
        note: { text: 'from new client' },
      },
    }, { fieldMaps: true });
    sync(ctx.docA, ctx.docB);

    // Old client (knowing nothing about surveyMarkerParts) later overwrites note
    // and checklistResponses with plain objects.
    ctx.docA.transact(() => {
      const fields = getSurveyMarkersMap(ctx.docA).get('door');
      fields.set('note', { text: 'from old client', media: [{ id: 'old-1', path: 'old.jpg' }] });
      fields.set('checklistResponses', { line1: { selection: 'N' } });
    }, 'old-client');
    sync(ctx.docA, ctx.docB);

    const onB = ctx.b.getSurveyMarkers();
    ctx.b.applySurveyMarkers(onB, { fieldMaps: true });
    assert.deepEqual(onB.door.note, { text: 'from old client', media: [{ id: 'old-1', path: 'old.jpg' }] });
    assert.deepEqual(onB.door.checklistResponses, { line1: { selection: 'N' } });

    // New client B adds a second photo -> must keep old client's text & photo,
    // and must NOT resurrect 'from new client' or line1='Y'.
    const newPhoto = { id: 'new-2', path: 'new.jpg' };
    ctx.b.applySurveyMarkers({
      door: {
        ...onB.door,
        note: { ...onB.door.note, media: [...onB.door.note.media, newPhoto] },
      },
    }, { fieldMaps: true });
    sync(ctx.docB, ctx.docA);

    const after = docToSurveyMarkers(ctx.docA).door;
    assert.equal(after.note.text, 'from old client');
    assert.deepEqual(sortMedia(after.note.media), [newPhoto, { id: 'old-1', path: 'old.jpg' }]);
    assert.deepEqual(after.checklistResponses, { line1: { selection: 'N' } });
  } finally {
    await ctx.close();
  }
});

for (const ids of [[10, 20], [20, 10]]) {
  const label = `ids=${ids.join('/')}`;
  test(`#1976 (${label}): reverting a top-level field back to its pre-upgrade value after concurrent whole-marker upgrade sticks`, async () => {
    const ctx = await openPair({ ids, seed: baseMarker, legacyFormat: 'whole' });
    try {
      ctx.a.applySurveyMarkers({
        door: { ...ctx.sa, name: 'Door 101 Renamed' },
      }, { fieldMaps: true });
      ctx.b.applySurveyMarkers({
        door: { ...ctx.sb, checklistResponses: { line1: { selection: 'Y' } } },
      }, { fieldMaps: true });

      sync(ctx.docA, ctx.docB);
      sync(ctx.docB, ctx.docA);

      const mergedOnB = ctx.b.getSurveyMarkers();
      assert.equal(mergedOnB.door.name, 'Door 101 Renamed');
      assert.deepEqual(mergedOnB.door.checklistResponses, { line1: { selection: 'Y' } });

      // Client B now reverts `name` back to the original pre-upgrade value.
      ctx.b.applySurveyMarkers({
        door: { ...mergedOnB.door, name: baseMarker.name },
      }, { fieldMaps: true });
      sync(ctx.docB, ctx.docA);

      assert.equal(docToSurveyMarkers(ctx.docA).door.name, baseMarker.name);
      assert.equal(docToSurveyMarkers(ctx.docB).door.name, baseMarker.name);
      assert.deepEqual(docToSurveyMarkers(ctx.docA).door.checklistResponses, { line1: { selection: 'Y' } });
    } finally {
      await ctx.close();
    }
  });
}
