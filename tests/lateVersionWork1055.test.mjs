// KAL-1055, round 48: work done on a document's older version after its newer one took over goes on to the newer one.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';

const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: (k) => stored.delete(k) };

const store = await import('../src/services/annotationDocStore.js');
const { carryMarksToNewVersion } = await import('../src/services/documentVersionMarks.js');
const { carryLateVersionWork } = await import('../src/services/lateVersionWork.js');
const { lateVersionWork, noteLateVersionWork } = await import('../src/services/lateVersionNotes.js');
const sender = await import('../src/services/offlineMarksSender.js');
const { pgHexToBytes, bytesToPgHex } = await import('../src/services/annotationCheckpointCore.js');
const { PLAN_MOVES_META } = await import('../src/suite/planMove.js');

const at = (minute) => new Date(Date.UTC(2026, 11, 30, 10, minute)).toISOString();
const rect = (id, left, top) => ({ type: 'rect', id, left, top, width: 40, height: 20, stroke: '#e53935', strokeWidth: 2, data: { id } });
const marker = (id, x, y, more = {}) => ({ id, name: id, pageNumber: 1, bounds: { x, y, width: 10, height: 10 }, checklistResponses: {}, ...more });

/** The tables this reads and writes, with one Y.Doc of edits per document. */
function server(documents) {
  const updates = [];
  const reads = [];
  let seq = 0;
  const push = (id, bytes, minute, client = `c${seq}`) => updates.push({ document_id: id, seq: (seq += 1), client_id: client, data: bytesToPgHex(bytes), created_at: at(minute) });
  const client = {
    updates, reads, push, now: 5,
    from(table) {
      const eq = {}; let gt = -Infinity; let limit = Infinity; let up = true;
      const rows = () => {
        reads.push(table);
        if (table === 'documents') return documents.filter((d) => d.id === eq.id);
        if (table !== 'annotation_updates') return [];
        return updates.filter((r) => r.document_id === eq.document_id && r.seq > gt).sort((a, b) => (up ? a.seq - b.seq : b.seq - a.seq)).slice(0, limit);
      };
      const q = {
        select: () => q, eq: (c, v) => { eq[c] = v; return q; }, gt: (_c, v) => { gt = v; return q; }, limit: (n) => { limit = n; return q; },
        order: (_c, { ascending }) => { up = ascending; return q; },
        maybeSingle: () => Promise.resolve({ data: rows()[0] || null, error: null }),
        then: (ok, no) => Promise.resolve({ data: rows(), error: null }).then(ok, no),
      };
      return q;
    },
    rpc: async (_name, args) => { push(args.p_document_id, pgHexToBytes(args.p_data), client.now, args.p_client_id); return { data: [{ seq }], error: null }; },
  };
  return client;
}
/** Somebody has the document open: an edit is saved as the bytes it made. */
function open(client, id) {
  const doc = new Y.Doc();
  for (const row of client.updates.filter((r) => r.document_id === id)) Y.applyUpdate(doc, pgHexToBytes(row.data));
  return {
    doc,
    edit(minute, { marks, markers, meta } = {}) {
      const before = Y.encodeStateVector(doc);
      if (marks) store.syncByPageToDoc(doc, { 1: { objects: marks } }, { origin: 'local' });
      if (markers) store.syncSurveyMarkersToDoc(doc, markers, { origin: 'local', fieldMaps: true, base: store.docToSurveyMarkers(doc) });
      for (const [key, value] of Object.entries(meta || {})) store.setMetaValue(doc, key, value, 'local');
      client.push(id, Y.encodeStateAsUpdate(doc, before), minute);
    },
    marks: () => (store.docToByPage(doc)[1]?.objects || []).map((o) => [o.data?.id || o.id, Math.round(o.left), Math.round(o.top)]).sort(),
    markers: () => store.docToSurveyMarkers(doc),
    meta: (key) => store.getMetaValue(doc, key),
  };
}
const versions = () => [{ id: 'old', superseded_by: null, created_at: at(0) }, { id: 'new', superseded_by: null, created_at: at(5) }];

beforeEach(() => stored.clear());

async function replaced({ first = {}, onNew = null } = {}) {
  const documents = versions();
  const client = server(documents);
  const crew = open(client, 'old');
  if (Object.keys(first).length) crew.edit(1, first);
  await carryMarksToNewVersion({ client, fromDocumentId: 'old', toDocumentId: 'new' });
  documents[0].superseded_by = 'new';
  if (onNew) open(client, 'new').edit(6, onNew);
  return { client, crew, documents };
}

test('an answer, a mark, a move and a delete made on the old version reach the new one, once', async () => {
  const { client, crew } = await replaced({
    first: { marks: [rect('a', 10, 10), rect('b', 50, 50)], markers: { C1: marker('C1', 5, 5), C2: marker('C2', 50, 50), C3: marker('C3', 90, 90) } },
    onNew: { marks: [rect('a', 10, 10), rect('b', 50, 50), rect('office', 80, 80)] },
  });
  crew.edit(20, {
    marks: [rect('b', 50, 50), rect('late', 30, 30)],
    markers: { C1: marker('C1', 5, 5, { checklistResponses: { s1: { selection: 'Y' } } }), C2: marker('C2', 57, 50) },
  });
  assert.equal(await carryLateVersionWork({ client, documentId: 'old' }), 'new');
  const now = open(client, 'new');
  assert.deepEqual(now.marks(), [['b', 50, 50], ['late', 30, 30], ['office', 80, 80]]);
  assert.equal(now.markers().C1.checklistResponses.s1.selection, 'Y');
  assert.equal(now.markers().C2.bounds.x, 57);
  assert.equal(now.markers().C3, undefined);
  const rows = client.updates.length;
  assert.equal(await carryLateVersionWork({ client, documentId: 'old' }), null, 'a second time brings nothing');
  assert.equal(client.updates.length, rows);
});

test('with nothing done since, no marks are read', async () => {
  const { client } = await replaced({ first: { marks: [rect('a', 10, 10)] } });
  client.reads.length = 0;
  assert.equal(await carryLateVersionWork({ client, documentId: 'old' }), null);
  assert.deepEqual(client.reads, ['documents', 'documents', 'annotation_updates']);
});

test('the first mark ever on a drawing comes along; marks that were left behind on purpose do not', async () => {
  const empty = await replaced();
  empty.crew.edit(20, { marks: [rect('late', 30, 30)] });
  assert.equal(await carryLateVersionWork({ client: empty.client, documentId: 'old' }), 'new');
  assert.deepEqual(open(empty.client, 'new').marks(), [['late', 30, 30]]);

  const documents = versions(); documents[0].superseded_by = 'new';
  const client = server(documents);
  const crew = open(client, 'old');
  crew.edit(1, { marks: [rect('a', 10, 10)] });
  crew.edit(20, { marks: [rect('a', 10, 10), rect('b', 50, 50)] });
  assert.equal(await carryLateVersionWork({ client, documentId: 'old' }), null);
});

test('it goes to the newest version, past the ones between', async () => {
  const { client, crew, documents } = await replaced({ first: { marks: [rect('a', 10, 10)] } });
  documents.push({ id: 'newest', superseded_by: null, created_at: at(8) });
  await carryMarksToNewVersion({ client, fromDocumentId: 'new', toDocumentId: 'newest' });
  documents[1].superseded_by = 'newest';
  crew.edit(20, { marks: [rect('a', 10, 10), rect('late', 30, 30)] });
  assert.equal(await carryLateVersionWork({ client, documentId: 'old' }), 'newest');
  assert.deepEqual(open(client, 'newest').marks(), [['a', 10, 10], ['late', 30, 30]]);
});

test('the plan sits elsewhere on the new version: only late work follows it there', async () => {
  const page = { width: 100, height: 100 };
  const move = { pageNumber: 1, from: { left: 0, top: 0, ...page, page }, to: { left: 20, top: 10, width: 50, height: 50, turn: 0, page: { width: 200, height: 200 } } };
  const { client, crew } = await replaced({
    first: { marks: [rect('a', 10, 10)], markers: { C1: marker('C1', 40, 40), C2: marker('C2', 60, 60) } },
    onNew: { marks: [rect('a', 25, 15)], markers: { C1: marker('C1', 40, 30, { bounds: { x: 40, y: 30, width: 5, height: 5 } }), C2: marker('C2', 50, 40, { bounds: { x: 50, y: 40, width: 5, height: 5 } }) }, meta: { [PLAN_MOVES_META]: [move] } },
  });
  crew.edit(20, { marks: [rect('a', 10, 10), rect('late', 40, 40)], markers: { C1: marker('C1', 50, 40), C2: marker('C2', 60, 60), C9: marker('C9', 20, 20) } });
  await carryLateVersionWork({ client, documentId: 'old' });
  const now = open(client, 'new');
  assert.deepEqual(now.marks(), [['a', 25, 15], ['late', 40, 30]]);
  const spots = Object.fromEntries(Object.entries(now.markers()).map(([id, m]) => [id, [Math.round(m.bounds.x), Math.round(m.bounds.y)]]));
  assert.deepEqual(spots, { C1: [45, 30], C2: [50, 40], C9: [30, 20] });
});

test('a setting: late wins where nobody changed it on the new version, and both keep their layers', async () => {
  const layers = (...names) => ({ layers: names.map((id) => ({ id, name: id, visible: true })) });
  const { client, crew } = await replaced({
    first: { marks: [rect('a', 10, 10)], meta: { scale: 1, place: 'A', annotationLayers: layers('default') } },
    onNew: { meta: { place: 'B', annotationLayers: layers('default', 'office') } },
  });
  crew.edit(20, { meta: { scale: 2, place: 'C', annotationLayers: layers('default', 'crew'), pageRecords: { base: { sha: 'x' } } } });
  await carryLateVersionWork({ client, documentId: 'old' });
  const now = open(client, 'new');
  assert.equal(now.meta('scale'), 2);
  assert.equal(now.meta('place'), 'B');
  assert.equal(now.meta('pageRecords') ?? null, null, "its pages are its own file's");
  assert.deepEqual(now.meta('annotationLayers').layers.map((l) => l.id).sort(), ['crew', 'default', 'office']);
});

test('marks sent late from this device go on to the newer version, and a failed try is kept', async () => {
  const supabase = { from: () => ({ select: () => ({ eq: (_c, id) => ({ limit: async () => ({ data: [{ id, locked_at: null, superseded_by: 'new' }] }) }) }) }) };
  sender.noteUnsentMarks('u', 'old');
  const tries = [];
  const run = (ok) => sender.sendUnsentMarks({ supabase, actorId: 'u', send: async () => true, carryLate: async ({ documentId }) => { tries.push(documentId); if (!ok) throw new Error('offline'); } });
  await run(false);
  assert.deepEqual([tries, lateVersionWork('u')], [['old'], ['old']]);
  await run(true);
  assert.deepEqual(tries, ['old'], 'it rests before the next try');

  noteLateVersionWork('u', 'other');
  await run(true);
  assert.deepEqual([tries, lateVersionWork('u')], [['old', 'other'], ['old']]);
});

test('an open tab notes its document only when somebody worked in it here', () => {
  sender.noteWorkOnOlderVersion('u', 'read-only');
  assert.deepEqual(lateVersionWork('u'), []);
  sender.noteUnsentMarks('u', 'worked');
  sender.forgetUnsentMarks('u', 'worked');
  sender.noteWorkOnOlderVersion('u', 'worked');
  assert.deepEqual(lateVersionWork('u'), ['worked']);
});
