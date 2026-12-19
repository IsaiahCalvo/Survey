import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checklistLabelsFrom, fieldEvidence, markupsFromPage } from '../src/suite/jobReturn.js';

// Survey #2369: Plot's own PDF link boxes (Typical codes linked to detail
// Sheets) are not field red lines.
test('PDF link boxes never go back to Plot as red lines (#2369)', () => {
  const PAGE_LINKS = { width: 1000, height: 800 };
  const marks = markupsFromPage([
    { id: '57R', type: 'rect', left: 10, top: 10, width: 30, height: 12, stroke: '#2563eb', pdfAnnotationType: 'Link', exportType: 'link', isPdfImported: true },
    { id: '60R', type: 'rect', left: 50, top: 10, width: 30, height: 12, stroke: '#2563eb', data: { pdfAnnotationType: 'Link' } },
    { id: 'own-link', type: 'rect', left: 90, top: 10, width: 30, height: 12, stroke: '#2563eb', data: { link: { kind: 'page', page: 2 } } },
    { id: 'cloud-1', type: 'rect', left: 200, top: 200, width: 80, height: 40, stroke: '#ff0000' },
  ], { pageId: 'B01', page: PAGE_LINKS });
  assert.deepEqual(marks.map((m) => m.id), ['cloud-1']);
});

// Survey #2370: checklist answers go back with the item's words.
test('checklist answers are labelled with the item words from the templates (#2370)', () => {
  const templates = [{
    config: {
      modules: [
        { id: 'm-other', categories: [{ id: 'cam', checklist: [{ id: 'ho-cl1', text: 'Other words' }] }] },
        { id: 'm1', categories: [{ id: 'cam', checklist: [{ id: 'ho-cl1', text: 'Mounted' }, { id: 'ho-cl2', name: 'Aimed' }] }] },
      ],
    },
  }];
  const labelOf = checklistLabelsFrom(templates);
  const marker = { categoryId: 'cam', moduleId: 'm1', checklistResponses: { 'ho-cl1': { selection: true }, 'ho-cl2': { selection: false }, gone: { selection: true } } };
  assert.equal(labelOf(marker, 'ho-cl1'), 'Mounted');
  assert.equal(labelOf(marker, 'ho-cl2'), 'Aimed');
  assert.equal(labelOf(marker, 'gone'), null);
  assert.equal(labelOf({ ...marker, moduleId: null }, 'ho-cl1'), 'Other words');
  assert.equal(fieldEvidence(marker, labelOf).checklist, 'Mounted: true; Aimed: false; gone: true');
  assert.equal(checklistLabelsFrom(null)(marker, 'ho-cl1'), null);
});

test('Send back to Plot passes the checklist words (#2370)', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(src, /buildReturnManifest\(\{[\s\S]{0,200}checklistLabelOf: ret\.checklistLabelsFrom\(templates\)/);
});

// Hand-off words: the shared word is "Default node"; one name per action.
test('hand-off words: Default node, and Add from Walkthru / Add from a job file', () => {
  const dialog = readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/projectItems/ProjectWalkthruPanel.jsx', import.meta.url), 'utf8');
  const tree = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /plural\(preview\.plainNodes, 'Default node'\)/);
  assert.doesNotMatch(dialog + panel, /plainNodes\} plain/);
  assert.match(panel, /'Default node' : 'Default nodes'/);
  assert.match(dialog, /fromJob \? 'Add from a job file' : 'Add from Walkthru'/);
  assert.match(tree, /label: 'Add from Walkthru'/);
  assert.match(tree, /label: 'Add from a job file'/);
  assert.match(tree, />From Walkthru</);
  assert.match(tree, />From a job file</);
});
