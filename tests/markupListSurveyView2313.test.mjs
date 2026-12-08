// #2313: outside Survey mode the Annotations list showed a Cloud drawn in
// Survey mode, which the page doesn't draw there. The list now follows the
// page's own rule (isAnnotationVisibleInSurveyMode) when given surveyView.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkupRows } from '../src/utils/markupList.js';

const cloud = { type: 'path', data: { type: 'cloud', id: 'c1' }, moduleId: 'mod-a' };
const rect = { type: 'rect', data: { id: 'r1' } };
const otherModule = { type: 'rect', data: { id: 'r2' }, moduleId: 'mod-b' };
const byPage = { 1: { objects: [cloud, rect, otherModule] } };
const ids = (rows) => rows.map((r) => r.id).sort();

test('without surveyView every mark is listed, as before', () => {
  assert.equal(buildMarkupRows(byPage).length, 3);
});

test('outside Survey mode a module mark is not listed, as it is not drawn', () => {
  const rows = buildMarkupRows(byPage, { surveyView: { showSurveyPanel: false, selectedModuleId: null } });
  assert.deepEqual(ids(rows), ['r1']);
});

test('in Survey mode only the open module\'s marks are listed, as on the page', () => {
  assert.deepEqual(ids(buildMarkupRows(byPage, { surveyView: { showSurveyPanel: true, selectedModuleId: 'mod-a' } })), ['c1']);
  assert.deepEqual(ids(buildMarkupRows(byPage, { surveyView: { showSurveyPanel: true, selectedModuleId: 'mod-b' } })), ['r2']);
});
