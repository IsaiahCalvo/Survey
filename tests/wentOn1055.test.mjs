// KAL-1055 round 49: a crew works on a drawing with no internet while the office sends a job that moves its devices,
// or its whole page, to another drawing. What they did there goes after the devices.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';

const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: (k) => stored.delete(k) };

const { openAnnotationDoc } = await import('../src/services/annotationDocSync.js');
const { docToSurveyMarkers, docToMarkersGoneOn } = await import('../src/services/annotationDocStore.js');
const { mergeLateWork } = await import('../src/services/lateVersionWork.js');
const { lateVersionWork } = await import('../src/services/lateVersionNotes.js');
const sender = await import('../src/services/offlineMarksSender.js');
const { carryWentOn } = await import('../src/suite/wentOn.js');
const { carryLateWentOn } = await import('../src/suite/lateWentOn.js');
const { openWalkPages } = await import('../src/suite/planMove.js');
const { WENT_ON_META, goneOn, hasLateWork, withDevicesGone } = await import('../supabase/functions/_shared/suite/wentOn.js');

const device = (id, more = {}) => ({ id, suiteId: `s-${id}`, name: id, pageNumber: 1, bounds: { x: 100, y: 100, width: 10, height: 10 }, checklistResponses: {}, ...more });
const yes = { selection: 'Y' };

/** Drawings as Survey keeps them. A person who is away has a copy of one. */
function drawings(...ids) {
  const docs = new Map(ids.map((id) => [id, new Y.Doc()]));
  const openDoc = (id, doc = docs.get(id), more = { writesWhole: true }) => openAnnotationDoc({ documentId: id, supabase: null, actorUserId: 'u', enableLocal: false, enableRealtime: false, doc, ...more });
  return {
    docs, openDoc,
    markers: (id) => docToSurveyMarkers(docs.get(id)),
    write: async (id, change, doc = docs.get(id)) => {
      const handle = await openDoc(id, doc);
      try { await change(handle); } finally { await handle.destroy(); }
    },
    away: async (id, change) => {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(docs.get(id)));
      const handle = await openDoc(id, copy);
      await change(handle);
      await handle.destroy();
      return () => Y.applyUpdate(docs.get(id), Y.encodeStateAsUpdate(copy)); // the internet is back
    },
  };
}
const edit = (id, change) => (handle) => {
  const markers = handle.getSurveyMarkers();
  handle.applySurveyMarkers({ ...markers, [id]: { ...markers[id], ...change(markers[id]) } });
};
const remove = (id) => (handle) => {
  const { [id]: _gone, ...rest } = handle.getSurveyMarkers();
  handle.applySurveyMarkers(rest);
};
/** The office's send: C1 and C2 go from drawing a to drawing b. */
async function sent(room, keys = ['C1', 'C2']) {
  const old = await room.openDoc('a');
  const to = await room.openDoc('b');
  const markers = old.getSurveyMarkers();
  to.applySurveyMarkers({ ...to.getSurveyMarkers(), ...Object.fromEntries(keys.map((key) => [key, { ...markers[key], bounds: { ...markers[key].bounds, x: 500 } }])) });
  const there = to.getSurveyMarkers();
  old.applySurveyMarkers({ ...markers, ...Object.fromEntries(keys.map((key) => [key, goneOn(markers[key], { documentId: 'b' })])) });
  old.setMeta(WENT_ON_META, withDevicesGone(old.getMeta(WENT_ON_META), new Date().toISOString(), keys.map((key) => [key, 'b', there[key]])));
  await old.destroy();
  await to.destroy();
}
async function room() {
  const all = drawings('a', 'b');
  await all.write('a', (handle) => handle.applySurveyMarkers(Object.fromEntries(['C1', 'C2', 'C3'].map((id) => [id, device(id, { checklistResponses: { one: yes } })]))));
  return all;
}

beforeEach(() => stored.clear());

test('a hand-off that leaves out what it read deletes it; a screen that painted nothing yet does not', async () => {
  const all = await room();
  await all.write('a', remove('C3'));
  assert.deepEqual(Object.keys(all.markers('a')).sort(), ['C1', 'C2']);

  const screen = await all.openDoc('a', undefined, {});
  remove('C2')(screen);
  await screen.destroy();
  assert.deepEqual(Object.keys(all.markers('a')).sort(), ['C1', 'C2']);
});

test('a hand-off takes marks off the pages it names, and no others', async () => {
  const all = drawings('a');
  const mark = (id) => ({ type: 'Rect', left: 1, top: 1, width: 5, height: 5, id, data: { id } });
  await all.write('a', (handle) => handle.applyByPage({ 1: { objects: [mark('m1'), mark('m2')] }, 2: { objects: [mark('m3')] } }));
  await all.write('a', (handle) => handle.applyByPage({ 1: { objects: [handle.getByPage()[1].objects[0]] } }, { onlyPages: ['1'] }));
  await all.write('a', (handle) => {
    const pages = handle.getByPage();
    assert.deepEqual([pages[1].objects.length, pages[2].objects.length], [1, 1]);
  });
});

test('a device that went on is out of sight where it was', async () => {
  const all = await room();
  await sent(all);
  assert.deepEqual(Object.keys(all.markers('a')), ['C3']);
  assert.deepEqual(Object.keys(docToMarkersGoneOn(all.docs.get('a'))).sort(), ['C1', 'C2']);
  assert.ok(Object.values(docToMarkersGoneOn(all.docs.get('a'))).every((marker) => !hasLateWork(marker)));
  // A screen that saves what it sees leaves them there.
  await all.write('a', edit('C3', () => ({ name: 'C3b' })));
  assert.equal(Object.keys(docToMarkersGoneOn(all.docs.get('a'))).length, 2);
});

test('an answer and a photo from the old drawing go to the new one, once, and keep what is there', async () => {
  const all = await room();
  const back = await all.away('a', edit('C1', (marker) => ({ checklistResponses: { ...marker.checklistResponses, two: yes }, note: { text: 'High up', media: [{ id: 'p1' }] } })));
  await sent(all);
  await all.write('b', edit('C1', (marker) => ({ checklistResponses: { ...marker.checklistResponses, three: yes } })));
  back();
  assert.equal(await carryWentOn({ openDoc: all.openDoc, documentId: 'a' }), 1);
  const { C1 } = all.markers('b');
  assert.deepEqual(Object.keys(C1.checklistResponses).sort(), ['one', 'three', 'two']);
  assert.deepEqual([C1.note.text, C1.note.media.map(({ id }) => id), C1.bounds.x], ['High up', ['p1'], 500]);
  assert.equal(await carryWentOn({ openDoc: all.openDoc, documentId: 'a' }), 0, 'nothing twice');
});

test('one deleted with no internet goes from its new drawing, unless somebody did more on it there', async () => {
  const all = await room();
  const back = await all.away('a', (handle) => { remove('C1')(handle); remove('C2')(handle); });
  await sent(all);
  await all.write('b', edit('C2', (marker) => ({ checklistResponses: { ...marker.checklistResponses, three: yes } })));
  back();
  await carryWentOn({ openDoc: all.openDoc, documentId: 'a' });
  assert.deepEqual(Object.keys(all.markers('b')), ['C2']);
});

test('a drawing that can’t be written keeps the work for the next time', async () => {
  const all = await room();
  const back = await all.away('a', (handle) => { edit('C1', (marker) => ({ checklistResponses: { ...marker.checklistResponses, two: yes } }))(handle); remove('C2')(handle); });
  await sent(all);
  back();
  await carryWentOn({ openDoc: all.openDoc, documentId: 'a', newestOf: async () => null });
  assert.deepEqual(Object.keys(all.markers('b')).sort(), ['C1', 'C2']);
  const refuses = async (id) => {
    const handle = await all.openDoc(id);
    return id === 'b' ? Object.assign(Object.create(handle), { getSyncStatus: () => ({ healthy: false, queueSize: 1 }), applySurveyMarkers() {} }) : handle;
  };
  await assert.rejects(carryWentOn({ openDoc: refuses, documentId: 'a' }));
  assert.equal(await carryWentOn({ openDoc: all.openDoc, documentId: 'a' }), 2);
  assert.deepEqual(Object.keys(all.markers('b')), ['C1']);
  assert.ok(all.markers('b').C1.checklistResponses.two);
});

test('a newer version keeps a device that only its older version says went on', async () => {
  const all = await room();
  const next = new Y.Doc();
  Y.applyUpdate(next, Y.encodeStateAsUpdate(all.docs.get('a')));
  await all.write('a', edit('C1', (marker) => goneOn({ ...marker, checklistResponses: { ...marker.checklistResponses, two: yes } }, { documentId: 'b' })));
  assert.ok(mergeLateWork(next, all.docs.get('a')));
  assert.deepEqual(Object.keys(docToSurveyMarkers(next)).sort(), ['C1', 'C2', 'C3']);
  assert.ok(docToSurveyMarkers(next).C1.checklistResponses.two);
});

const size = () => ({ width: 1000, height: 800 });
const plotPages = [{ pageNumber: 1, walk: { box: { x: 0.1, y: 0.25, width: 0.5, height: 0.5 }, widthPt: 1000, heightPt: 800 } }];
const takes = async (all, newestOf, more = {}) => {
  const files = [{ id: 'a', markers: Object.fromEntries(Object.entries(all.markers('a')).map(([id, marker]) => [id, { ...marker, suiteWalkBaseline: { from: id } }])) }];
  const floor = { nodes: ['C1', 'C2', 'C3'].map((id) => ({ suite_device_id: `s-${id}` })) };
  const takePage = openWalkPages({ floors: [floor], files, openDoc: all.openDoc, jobId: 'job', ...(newestOf ? { newestOf } : {}), ...more });
  const handle = await all.openDoc('b');
  const leave = await takePage({ floor, handle, documentId: 'b', plotPages, pageSize: size });
  return { leave: async () => { await leave?.(); await handle.destroy(); }, takePage, left: Boolean(leave) };
};

test('a page that goes to Plot’s sheet: an answer, a move and a new device from before the internet came back go too', async () => {
  const all = await room();
  const back = await all.away('a', (handle) => {
    const markers = handle.getSurveyMarkers();
    const { C3: _gone, ...rest } = markers;
    handle.applySurveyMarkers({
      ...rest,
      C1: { ...markers.C1, checklistResponses: { ...markers.C1.checklistResponses, two: yes } },
      C2: { ...markers.C2, bounds: { ...markers.C2.bounds, x: 300 } },
      N1: device('N1'),
    });
  });
  const { leave } = await takes(all);
  const was = all.markers('b').C2.bounds.x;
  await leave();
  assert.deepEqual(all.markers('a'), {});
  back();
  await carryWentOn({ openDoc: all.openDoc, documentId: 'a' });
  const there = all.markers('b');
  assert.deepEqual(Object.keys(there).sort(), ['C1', 'C2', 'N1']);
  assert.ok(there.C1.checklistResponses.two);
  assert.equal(there.C2.bounds.x - was, 100, '200 on the walk’s page is 100 on the sheet');
  assert.deepEqual(all.markers('a'), {});
});

test('work from before the internet came back goes to the version of the sheet in use now', async () => {
  const all = await room();
  const back = await all.away('a', (handle) => { handle.applySurveyMarkers({ ...handle.getSurveyMarkers(), N1: device('N1') }); });
  const { leave, takePage } = await takes(all, null, { newestVersion: async (id) => (id === 'b' ? 'b2' : id) });
  await leave();
  const next = new Y.Doc();
  Y.applyUpdate(next, Y.encodeStateAsUpdate(all.docs.get('b')));
  all.docs.set('b2', next);
  back();
  await takePage.done();
  assert.ok(all.markers('b2').N1);
  assert.equal(all.markers('b').N1, undefined, 'the older version is left as it was');
});

test('a sheet that took its own drawing’s place leaves the older version as it is', async () => {
  const all = await room();
  const { leave, left } = await takes(all, (id) => (id === 'a' ? 'b' : id));
  await leave();
  assert.equal(left, false);
  assert.deepEqual(Object.keys(all.markers('a')).sort(), ['C1', 'C2', 'C3']);
});

test('late work starts from the version in use now', async () => {
  const rows = { a: { id: 'a', superseded_by: 'a2' }, a2: { id: 'a2' }, shut: { id: 'shut', locked_at: 'x' } };
  const client = { from: () => ({ select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: rows[id] || null }) }) }) }) };
  const asked = [];
  const carry = async ({ documentId, newestOf }) => { asked.push(documentId, await newestOf('a'), await newestOf('shut'), await newestOf('none')); return 1; };
  assert.equal(await carryLateWentOn({ client, actorId: 'u', documentId: 'a', carry }), 1);
  assert.deepEqual(asked, ['a2', 'a2', null, null]);
  assert.equal(await carryLateWentOn({ client, actorId: 'u', documentId: 'shut', carry }), 0);
});

test('an open drawing notes the work done on it around the time its devices went on, and only that', () => {
  const at = (ms) => ({ getMeta: (key) => (key === WENT_ON_META ? { at: new Date(Date.now() + ms).toISOString() } : null) });
  const worked = (id) => { sender.noteUnsentMarks('u', id); sender.forgetUnsentMarks('u', id); };
  sender.noteWorkGoneOn('u', 'read', at(0));
  worked('long-ago');
  sender.noteWorkGoneOn('u', 'long-ago', at(-3_600_000));
  worked('nothing-went');
  sender.noteWorkGoneOn('u', 'nothing-went', { getMeta: () => null });
  assert.deepEqual(lateVersionWork('u'), []);
  worked('late');
  sender.noteWorkGoneOn('u', 'late', at(-1000));
  assert.deepEqual(lateVersionWork('u'), ['late']);
});
