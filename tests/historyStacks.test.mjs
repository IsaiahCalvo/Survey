import test from 'node:test';
import { equal } from 'node:assert/strict';

import {
  getHistoryOrder,
  shouldRedoLocalBeforeLegacy,
  shouldUndoLocalBeforeLegacy,
} from '../src/utils/historyStacks.js';
import { isLegacyAnnotationHistoryMeta } from '../src/utils/historyHelpers.js';

test('undo chooses the newest action across local and legacy history', () => {
  const local = { __historyMeta: { checkpointId: 4 } };
  const legacy = { checkpointId: 3 };

  equal(shouldUndoLocalBeforeLegacy(local, legacy), true);
});

test('undo keeps legacy first when legacy is newer than local history', () => {
  const local = { __historyMeta: { checkpointId: 2 } };
  const legacy = { checkpointId: 5 };

  equal(shouldUndoLocalBeforeLegacy(local, legacy), false);
});

test('redo chooses the oldest undone action across local and legacy history', () => {
  const local = { __historyMeta: { checkpointId: 7 } };
  const legacy = { checkpointId: 4 };

  equal(shouldRedoLocalBeforeLegacy(local, legacy), false);
});

test('history order falls back to timestamps when checkpoint id is missing', () => {
  equal(getHistoryOrder({ createdAt: '2026-05-08T22:00:00.000Z' }), 1778277600000);
});

test('atomic eraser checkpoints stay eligible for the legacy undo/redo lane', () => {
  equal(isLegacyAnnotationHistoryMeta({ reason: 'eraser:gesture' }), true);
});

test('survey marker move checkpoints stay eligible for the legacy undo/redo lane', () => {
  equal(isLegacyAnnotationHistoryMeta({ reason: 'survey-marker:move' }), true);
});

test('space checkpoints stay eligible for the legacy undo/redo lane', () => {
  equal(isLegacyAnnotationHistoryMeta({ reason: 'space:delete' }), true);
});

test('undoing a rename, status or note puts back that detail only (KAL-971)', async () => {
  const { scopeLegacyRestoreToOwnSlices } = await import('../src/utils/historyStacks.js');
  const { deepEqual } = await import('node:assert/strict');
  const undo = (what, before, now) => scopeLegacyRestoreToOwnSlices(
    { reason: `survey-marker:${what}`, context: { annotationId: 'm1' } },
    { surveyMarkers: { m1: now, m2: { name: 'theirs' } } },
    { surveyMarkers: { m1: before } },
    { direction: 'undo' },
  ).surveyMarkers;
  // The marker moved after the rename: it stays where it is now.
  deepEqual(undo('rename', { name: 'Door 1', bounds: { x: 1 } }, { name: 'Lobby', bounds: { x: 9 } }),
    { m1: { name: 'Door 1', bounds: { x: 9 } }, m2: { name: 'theirs' } });
  deepEqual(undo('tracking', {}, { tracking: { status: 'done' }, name: 'Lobby' }).m1, { name: 'Lobby' });
  deepEqual(undo('entity', { entityId: 'gc' }, { entityId: 'ti', entityName: 'TI', name: 'a' }).m1, { entityId: 'gc', name: 'a' });
  // A reorder puts every row of the category back in its place.
  const reorder = { reason: 'survey-marker:reorder', context: { annotationId: 'a', annotationIds: ['a', 'b'] } };
  deepEqual(scopeLegacyRestoreToOwnSlices(reorder,
    { surveyMarkers: { a: { surveyMarkerOrder: 2, name: 'new' }, b: { surveyMarkerOrder: 1 }, c: { surveyMarkerOrder: 5 } } },
    { surveyMarkers: { a: { surveyMarkerOrder: 1 }, b: {}, c: { surveyMarkerOrder: 3 } } }).surveyMarkers,
  { a: { surveyMarkerOrder: 1, name: 'new' }, b: {}, c: { surveyMarkerOrder: 5 } });
  // Photos added after the note's words stay; ones removed stay removed.
  deepEqual(undo('note', { note: { text: 'a' } }, { note: { text: 'ab', media: [{ id: 'p' }] } }).m1, { note: { text: 'a', media: [{ id: 'p' }] } });
  deepEqual(undo('note', { note: { text: 'a', media: [{ id: 'p' }] } }, { note: { text: 'ab' } }).m1, { note: { text: 'a' } });
});

test('undoing an answer puts back the answers but keeps the Complete it set', async () => {
  const { scopeLegacyRestoreToOwnSlices } = await import('../src/utils/historyStacks.js');
  const { deepEqual } = await import('node:assert/strict');
  const meta = { reason: 'survey-marker:answer', context: { annotationId: 'm1' } };
  const before = {
    surveyMarkers: { m1: { name: 'Door 1', entityId: 'open' }, m2: { name: 'Door 2' } },
    pendingSurveyMarkerUi: { newSurveyMarkersByPage: { 1: [{ annotationId: 'm1', color: 'grey' }] } },
  };
  const now = {
    surveyMarkers: {
      m1: { name: 'Door 1', entityId: 'done', checklistResponses: { c1: { selection: 'Y' } } },
      m2: { name: 'Door 2 renamed' },
    },
    pendingSurveyMarkerUi: { newSurveyMarkersByPage: { 1: [{ annotationId: 'm1', color: 'green' }] } },
  };
  const undone = scopeLegacyRestoreToOwnSlices(meta, now, before, { direction: 'undo' });
  deepEqual(undone.surveyMarkers, { m1: { name: 'Door 1', entityId: 'done' }, m2: { name: 'Door 2 renamed' } });
  deepEqual(undone.pendingSurveyMarkerUi, now.pendingSurveyMarkerUi);
  const redone = scopeLegacyRestoreToOwnSlices(meta, undone, now, { direction: 'redo' });
  deepEqual(redone.surveyMarkers.m1, now.surveyMarkers.m1);
});
