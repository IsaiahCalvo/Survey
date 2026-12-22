// KAL-971: an answer typed in Excel for a line nobody had answered in the app
// was held as "changed in both Excel and the app" instead of landing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { materializeAcceptedOps } from '../src/services/excelSyncClient.js';
import { computeRowFingerprints } from '../src/services/rowFingerprint.js';

const exported = async (answers) => ({ fields: (await computeRowFingerprints({
  changedBy: '', changedDate: '', item: 'Stair 2', entity: '', notes: '', answers,
})).fieldFingerprints });

async function pull(marker, base, excel) {
  const markers = { m1: marker };
  const meta = new Map();
  const result = await materializeAcceptedOps({
    ops: [{ op_uuid: 'u1', excel_revision: 1, marker_annotation_id: 'm1', op_type: 'apply', op_status: 'accepted',
      patch_payload: { changedFieldKeys: ['answer:l1'], fields: { answers: { l1: excel } }, baseFingerprints: base } }],
    templateId: 't', getMarkers: () => markers, writeMarker: (id, next) => { markers[id] = next; },
    getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v),
  });
  return { conflicts: result.conflicts.length, answer: markers.m1.checklistResponses?.l1?.selection };
}

test('the first answer to a line, typed in Excel, lands in the app', async () => {
  const blank = await exported({ l1: '' });
  assert.deepEqual(await pull({ id: 'm1', name: 'Stair 2', checklistResponses: {} }, blank, 'Y'), { conflicts: 0, answer: 'Y' });
  assert.deepEqual(await pull({ id: 'm1', name: 'Stair 2' }, blank, 'Y'), { conflicts: 0, answer: 'Y' });
});

test('an answer given or cleared in the app since the export still asks', async () => {
  const given = { id: 'm1', name: 'Stair 2', checklistResponses: { l1: { selection: 'N' } } };
  assert.deepEqual(await pull(given, await exported({ l1: '' }), 'Y'), { conflicts: 1, answer: 'N' });
  assert.deepEqual(await pull({ id: 'm1', name: 'Stair 2', checklistResponses: {} }, await exported({ l1: 'N' }), 'Y'), { conflicts: 1, answer: undefined });
});
