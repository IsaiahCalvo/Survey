// Excel sync read again (2026-12-27): an edit to a row Excel sent without its Row
// ID was marked as read and lost, and an item deleted here while its conflict was
// still open held every later pull.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScopeImportPlans } from '../src/services/buildScopeImportPlans.js';
import { buildMarkerIdentityRecord } from '../src/services/excelIdentityRecord.js';
import { materializeAcceptedOps } from '../src/services/excelSyncClient.js';

const category = { id: 'cat1', name: 'Doors', checklist: [{ id: 'l1', text: 'Lock works' }] };
const template = { id: 't', entities: [], modules: [{ id: 'mod1', name: 'Security', categories: [category] }] };
const header = ['Row ID', 'Changed By', 'Changed Date', 'Item', 'Entity', 'Notes', 'Lock works'];
const values = { changedBy: '', changedDate: '', item: 'NEW-9', entity: '', notes: 'typed', answers: { l1: '' } };

const planFor = async (row) => {
  const excelSync = { ...(await buildMarkerIdentityRecord({ values, origin: 'import' })), lastSeenRowNumber: 2, lastIngestSeq: 1 };
  const rows = [header, row].map((cells, i) => Object.assign([...cells], { sheetRowNumber: i + 1 }));
  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ sheetName: 'Doors', matchedModuleId: 'mod1', matchedCategory: category, headerRow: header, jsonData: rows }],
    surveyMarkers: { m1: { id: 'm1', name: 'NEW-9', moduleId: 'mod1', categoryId: 'cat1', excelSync } },
    templateToUse: template, documentId: 'd', resolveSecret: () => null, ingestSeq: 2, logger: () => {},
  });
  return [...[...plans.values()][0].byRowIndex.values()];
};

test('an edit to a row that has no Row ID yet names the cells that changed', async () => {
  const [d] = await planFor(['', '', '', 'NEW-9', '', 'typed more', 'Y']);
  assert.equal(d.markerId, 'm1');
  assert.deepEqual(d.changedFields, ['answer:l1', 'notes']);
});

test('the same row read again changes nothing and makes no twin', async () => {
  const [d, ...rest] = await planFor(['', '', '', 'NEW-9', '', 'typed', '']);
  assert.equal(rest.length, 0);
  assert.equal(d.action, 'apply');
  assert.deepEqual(d.changedFields, []);
});

const op = (n, id, notes) => ({
  op_uuid: `op${n}`, excel_revision: n, marker_annotation_id: id, op_type: 'apply', op_status: 'accepted',
  patch_payload: { opType: 'apply', changedFieldKeys: ['notes'], fields: { notes } },
});
const store = (markers, waiting) => {
  const meta = new Map([['excelSyncReview:t', { op1: { revision: 1, markerAnnotationId: 'gone', status: waiting } }]]);
  return {
    templateId: 't', getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v),
    getMarkers: () => markers, writeMarker: (id, m) => { markers[id] = m; },
  };
};
const ops = [{ ...op(1, 'gone', 'Excel'), op_status: 'client_conflict_review' }, op(2, 'stays', 'next edit')];

test('an item deleted here while its conflict was open no longer holds the pull', async () => {
  const markers = { stays: { id: 'stays', note: { text: '' } } };
  const r = await materializeAcceptedOps({ ...store(markers, 'client_conflict_review'), ops });
  assert.equal(r.frontier, 2);
  assert.equal(r.halted, false);
  assert.equal(markers.gone, undefined);
  assert.equal(markers.stays.note.text, 'next edit');
});

test('the conflict still waits while the item is there, or while the items are loading', async () => {
  const there = await materializeAcceptedOps({ ...store({ gone: { id: 'gone' }, stays: { id: 'stays' } }, 'client_conflict_review'), ops });
  assert.deepEqual([there.frontier, there.halted], [0, true]);
  const loading = await materializeAcceptedOps({ ...store({}, 'client_conflict_review'), ops, markersReady: () => false });
  assert.deepEqual([loading.frontier, loading.halted], [0, true]);
});
