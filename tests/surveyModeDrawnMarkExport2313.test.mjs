// #2313: a mark drawn in Survey mode (a Cloud with moduleId) went missing
// from Export annotated PDF and XFDF, though the export dialog counted it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfExportAnnotationPlan } from '../src/utils/pdfAnnotationsPdfLib.js';

const page = () => ({
  1: {
    objects: [
      { id: 'regular', type: 'rect', left: 10, top: 10, width: 20, height: 20 },
      { id: 'cloud', type: 'path', path: [['M', 40, 10], ['L', 60, 10], ['L', 60, 30], ['Z']], moduleId: 'module-a', data: { type: 'cloud' } },
      { id: 'other-module', type: 'circle', left: 80, top: 10, radius: 8, moduleId: 'module-b' },
      { id: 'region', type: 'line', x1: 10, y1: 60, x2: 50, y2: 60, regionId: 'region-a' },
      { id: 'survey-region', type: 'textbox', left: 10, top: 80, width: 60, height: 20, text: 'SR', moduleId: 'module-a', regionId: 'region-a' },
    ],
  },
});
const plan = (activeModuleId) => buildPdfExportAnnotationPlan({
  pageSizes: { 1: { width: 200, height: 200 } },
  spaces: [{ id: 'space-a', assignedPages: [{ pageId: 1, regions: [{ regionId: 'region-a' }] }] }],
  annotationsByPage: page(),
  activeModuleId,
});
const ids = (p) => p.items.map((item) => item.id).sort();

test('in Survey mode, a mark drawn in the open module exports; another module\'s does not', () => {
  assert.deepEqual(ids(plan('module-a')), ['cloud', 'regular']);
});

test('outside Survey mode (every module), marks drawn in Survey mode export', () => {
  assert.deepEqual(ids(plan('*')), ['cloud', 'other-module', 'regular']);
});

test('region-scoped marks stay out, and with no module in play only regular marks go', () => {
  assert.ok(!ids(plan('*')).includes('region'));
  assert.ok(!ids(plan('*')).includes('survey-region'));
  assert.deepEqual(ids(plan(null)), ['regular']);
});
