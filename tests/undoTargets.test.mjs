import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createToastStore } from '../src/utils/toastQueue.js';
import { canCommitSurveyMarkerErase } from '../src/lib/collab/permissionScope.js';
import {
  applySurveyMarkerHistoryAction, buildSurveyMarkerHistoryAction, invertSurveyMarkerHistoryAction, unplaceSurveyMarkerRecord,
} from '../src/utils/surveyMarkerFamily.js';
import { isCurrentMarkerDelete } from '../src/utils/markerDeleteUndo.js';
import { deleteLayer, addLayer, restoreLayer, setPdfOpacity, renameLayer } from '../src/utils/layers.js';
import { failureWords } from '../src/utils/failureWords.js';

// Use the actual action handlers and real queue, with local storage callbacks.
function handlers(file, from, to, bindings, names) {
  const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start !== -1 && end > start, file);
  return Function(...Object.keys(bindings), source.slice(start, end) + '\nreturn {' + names + '};')(...Object.values(bindings));
}

function setup(t) {
  const queue = createToastStore({ exitMs: () => 0, setTimeout: () => null });
  t.after(() => queue.dispose());
  const showToast = (message, type, options) => queue.add({ message, type, ...options });
  return { showToast, queue };
}

test('a marker offer targets one deletion, with no later edit or already restored marker', () => {
  const offer = { ids: ['a'], checkpointId: 3 };
  const state = { sequence: 3, legacy: { checkpointId: 3, reason: 'highlight:delete', context: { annotationId: 'a' } } };
  assert.ok(isCurrentMarkerDelete(offer, state));
  for (const patch of [
    { sequence: 4 }, { markers: { a: {} } }, { legacy: null },
    { local: { __historyMeta: { checkpointId: 4 } } },
    { legacy: { ...state.legacy, reason: 'highlight:create' } },
    { legacy: { ...state.legacy, context: { annotationId: 'b' } } },
  ]) assert.equal(isCurrentMarkerDelete(offer, { ...state, ...patch }), false);
});

test('bulk marker Undo must match every deleted marker and no unrelated operation', () => {
  const offer = { ids: ['b', 'a'], checkpointId: 4 };
  const local = { type: 'survey-marker:batch', __historyMeta: { checkpointId: 4 }, changes: ['a', 'b'].map(id => ({ id, before: { id }, after: null })) };
  const current = (patch) => isCurrentMarkerDelete(offer, { local, sequence: 4, ...patch });
  assert.ok(current());
  assert.equal(current({ legacy: { checkpointId: 5 } }), false);
  assert.equal(current({ markers: { a: { name: 'restored' } } }), false);
  assert.equal(current({ local: { ...local, changes: local.changes.slice(0, 1) } }), false);
  assert.equal(current({ local: { ...local, changes: [local.changes[0], local.changes[0]] } }), false);
  assert.equal(current({ local: { ...local, type: 'fabric:document-batch' } }), false);
});

test('undoing one layer deletion preserves later changes and resolves a reused name', () => {
  const state = { pdfOpacity: 1, layers: [
    { id: 'a', name: 'Power', visible: false },
    { id: 'b', name: 'Cameras' },
    { id: 'c', name: 'Fire' },
  ] };
  let next = deleteLayer(deleteLayer(state, 'a'), 'b');
  next = addLayer(next, { id: 'd', name: 'Power' }).state;
  next = renameLayer(setPdfOpacity(next, 0.25), 'c', 'Renamed');
  const restored = restoreLayer(next, state, 'a');
  assert.equal(restored.pdfOpacity, 0.25);
  assert.deepEqual(restored.layers.slice(1), [
    { id: 'a', name: 'Power 2', visible: false },
    { id: 'c', name: 'Renamed', visible: true },
    { id: 'd', name: 'Power', visible: true },
  ]);
  assert.deepEqual(restoreLayer(restored, state, 'a'), restored);
});

test('resolved threads have individual Undo actions even with identical notices', async t => {
  const { showToast, queue } = setup(t);
  const writes = [];
  const { setResolved } = handlers('sidebar/CommentsPanel.jsx', '  const setResolved = async', '  const copyLink =', {
    supabase: {}, applyLocal() {}, replyingTo: null, showToast,
    setMarkCommentResolved: async (_, record) => writes.push(record),
  }, 'setResolved');
  for (const id of ['a', 'b']) await setResolved({ id, root: { id } }, true);
  const actions = queue.getToasts();
  assert.equal(actions.length, 2);
  queue.runAction(actions[1].id);
  queue.runAction(actions[0].id);
  assert.deepEqual(writes.slice(2), [{ commentId: 'b', resolved: false }, { commentId: 'a', resolved: false }]);
});

test('an evicted Leave action never sends. A failed project Undo keeps the last confirmed state', async t => {
  const { showToast, queue } = setup(t);
  const leaving = new Set();
  let hidden = new Set();
  const timers = [];
  const updates = [];
  const api = {
    leaveProject: async id => { leaving.add(id); return {}; },
    setProjectClosed: async (_, closed) => { if (!closed) throw new Error('Offline'); return {}; },
  };
  const { leaveProjectNow, setClosed } = handlers('home/ProjectsFolderTree.jsx', '  const setClosed = async', '  /* Owner 2026-10-27: slide a project', {
    showToast, failureWords, user: { id: 'me' }, loadProjectSettings: async () => api,
    patchProject: (id, patch) => updates.push(patch.closed_at),
    setLeavingIds: update => { hidden = update(hidden); },
    afterUndoWindow: callback => timers.push(callback), dismissToast: queue.dismiss, onProjectsChanged() {},
  }, 'leaveProjectNow, setClosed');
  for (const id of ['a', 'b', 'c', 'd', 'e']) leaveProjectNow({ id, name: 'Same name' });
  assert.deepEqual([...hidden], ['b', 'c', 'd', 'e']);
  queue.runAction(queue.getToasts()[1].id);
  for (const fire of timers) await fire();
  assert.deepEqual([...leaving], ['b', 'd', 'e']);
  assert.equal(hidden.size, 0);
  await setClosed({ id: 'a', name: 'Office', closed_at: null }, true);
  await queue.getToasts()[0].action.onClick();
  assert.ok(updates[0]);
  assert.deepEqual(updates, [updates[0], null, updates[0]]);
});

test('two versions with the same label each restore their own receipt', async t => {
  const { showToast, queue } = setup(t);
  const restored = [];
  const { deleteVersion } = handlers('components/DocumentVersionsButton.jsx', '  const deleteVersion = useCallback', '  const compareWith =', {
    supabase: {}, useCallback: fn => fn, openVersion() {}, versions: [],
    openIdRef: { current: null }, loadRef: { current: null },
    removeDocumentVersion: async (_, documentId) => ({ documentId, previous: [] }),
    restoreDocumentVersion: async (_, receipt) => restored.push(receipt.documentId),
    versionDeletedText: () => 'Deleted v2.', showToast,
  }, 'deleteVersion');
  await deleteVersion({ id: 'a' });
  await deleteVersion({ id: 'b' });
  for (const toast of queue.getToasts()) await toast.action.onClick();
  assert.deepEqual(restored, ['a', 'b']);
});

test('two like-named library deletions restore both original payloads', async t => {
  const { showToast, queue } = setup(t);
  const restored = [];
  const { deleteItems } = handlers('markLibrary/MarkLibraryPanel.jsx', '  const deleteItems = useCallback', '  const duplicate =', {
    useCallback: fn => fn, setSelected() {}, showToast,
    markLibraryStore: {
      deleteItems: async ids => ids.map(id => ({ id, name: 'Plan', payload: { id } })),
      addItems: async items => restored.push(...items.map(it => it.payload.id)),
    },
    run: async (work, done) => {
      const value = await work();
      return done?.(value);
    },
  }, 'deleteItems');
  await deleteItems(['a']);
  await deleteItems(['b']);
  for (const toast of queue.getToasts()) await toast.action.onClick();
  assert.deepEqual(restored, ['a', 'b']);
});

test('pin Undo follows the pin at the time of Resolve even after opening another pin', async t => {
  const { showToast, queue } = setup(t);
  const source = readFileSync(new URL('../src/components/pins/PagePinsHost.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('async (resolved) => {');
  const end = source.indexOf('onDeleteReply=', start);
  const callback = source.slice(start, end).trim().slice(0, -1);
  const writes = [];
  const bindings = {
    supabase: {}, showToast, applyLocal() {}, setPagePinsState() {},
    setMarkCommentResolved: async (_, record) => writes.push(record),
  };
  const resolvePin = Function(...Object.keys(bindings), 'openPin', 'return ' + callback);
  for (const id of ['a', 'b']) await resolvePin(...Object.values(bindings), { id })(true);
  for (const toast of queue.getToasts()) queue.runAction(toast.id);
  assert.deepEqual(writes.slice(2), [{ commentId: 'a', resolved: false }, { commentId: 'b', resolved: false }]);
});

function deleteFromRail(records, ids, canEdit = true) {
  const surveyMarkersRef = { current: records };
  const historyCheckpointSeqRef = { current: 0 };
  const state = { pages: [], history: [], offer: null };
  const common = {
    useCallback: fn => fn, surveyMarkersRef, user: { id: 'owner' }, documentOwnerId: 'owner', markDocumentOwnerId: 'owner', markViewerId: 'owner',
    canCommitSurveyMarkerErase, buildSurveyMarkerHistoryAction,
    applySurveyMarkerFamilyAction(action) {
      surveyMarkersRef.current = applySurveyMarkerHistoryAction(surveyMarkersRef.current, action).markers;
    },
  };
  const { commitSurveyMarkerFamilyPatch } = handlers('PDFViewer.jsx', 'const commitSurveyMarkerFamilyPatch = useCallback(',
    'commitSurveyMarkerFamilyPatchRef.current = commitSurveyMarkerFamilyPatch', common, 'commitSurveyMarkerFamilyPatch');
  function pushLocalAnnotationHistoryAction(action) {
    if (action) state.history.push({ ...action, __historyMeta: { checkpointId: ++historyCheckpointSeqRef.current } });
  }
  const { deleteRailMarkers } = handlers('PDFViewer.jsx', 'const handleDeleteSurveyMarkers = useCallback(',
    'const markerStepCurrent = useCallback(', {
      ...common, historyCheckpointSeqRef, pushLocalAnnotationHistoryAction,
      isUndoingRef: { current: false }, annotationsByPageRef: { current: {} },
      canRestoreFromHistoryRef: { current: canEdit },
      commitSurveyMarkerFamilyPatchRef: { current: commitSurveyMarkerFamilyPatch },
      useState: () => [null, offer => { state.offer = offer; }],
      documentLocked: false, yjsDocRole: 'owner', pdfFile: { id: 'document' },
      handleDeleteSurveyMarker() { assert.fail('batch should not delete one at a time'); },
      handleSaveAnnotations(page, _content, context) {
        state.pages.push(page);
        pushLocalAnnotationHistoryAction(commitSurveyMarkerFamilyPatch(context.surveyMarkerFamily));
      },
    }, 'deleteRailMarkers');
  deleteRailMarkers(ids, '2 Survey Markers');
  return { ...state, markers: surveyMarkersRef.current };
}

const placed = { pageNumber: 3, bounds: { x: 5, y: 6, width: 12, height: 12 }, answers: ['Yes'] };
const cut = unplaceSurveyMarkerRecord({ ...placed, answers: ['No'] });
for (const [name, records, pages] of [
  ['cut first', { a: cut, b: placed }, [3]],
  ['placed first', { a: placed, b: cut }, [3]],
  ['all cut', { a: cut, b: { ...cut, answers: ['Review'] } }, []],
]) {
  test('rail batch deletion and one Undo preserve marker placement and answers, ' + name, () => {
    const { pages: saved, history, offer, markers } = deleteFromRail(records, ['a', 'b']);
    assert.deepEqual(markers, {});
    assert.deepEqual(saved, pages);
    assert.equal(history.length, 1);
    assert.ok(isCurrentMarkerDelete(offer, { local: history[0], sequence: 1, markers }));
    const undo = invertSurveyMarkerHistoryAction(history[0]);
    assert.deepEqual(applySurveyMarkerHistoryAction(markers, undo).markers, records);
  });
}

test('someone who can only look deletes no markers', () => {
  const records = { a: placed, b: cut };
  const { history, markers } = deleteFromRail(records, ['a', 'b'], false);
  assert.deepEqual(markers, records);
  assert.equal(history.length, 0);
});

test('a new lock before a rail batch reaches the viewer prevents partial deletion', () => {
  const records = { a: placed, b: { ...cut, lockedBy: 'owner' } };
  const { history, offer, markers } = deleteFromRail(records, ['a', 'b']);
  assert.deepEqual(markers, records);
  assert.equal(history.length, 0);
  assert.equal(offer, null);
});
