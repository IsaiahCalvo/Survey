import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import { docToByPage, syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { createTextMarkupAnnotation } from '../src/utils/pdfTextMarkup.js';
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

// Survey #2447: the shape a Plot page's links have once Survey opened the page
// (pdfAnnotationImporter.js), read back from the saved marks, as the project
// page's Send to Plot reads them.
test('a stored Plot page sends back only what a person drew (#2447)', () => {
  const box = (id, x, markupType, extra) => createTextMarkupAnnotation({
    id, pageNumber: 1, markupType, selectedText: 'N1',
    quads: [{ x1: x, y1: 10, x2: x + 12, y2: 10, x3: x, y3: 18, x4: x + 12, y4: 18 }], ...extra,
  });
  const pageLink = box('34R', 10, 'link', { linkPageNumber: 1 });
  const webLink = box('60R', 40, 'link', { linkUrl: 'https://example.com' });
  // A mark saved by an older build kept only its data.
  const { pdfAnnotationType: _type, exportType: _export, ...olderLink } = box('61R', 70, 'link', { linkPageNumber: 1 });
  const highlight = box('my-highlight', 100, 'highlight');
  const rectangle = { id: 'my-rect', type: 'rect', left: 200, top: 200, width: 80, height: 40, stroke: '#2563eb', data: { id: 'my-rect' } };
  const doc = new Y.Doc();
  syncByPageToDoc(doc, { 1: { objects: [pageLink, webLink, olderLink, highlight, rectangle] } });
  const stored = docToByPage(doc)[1];
  assert.equal(stored.objects.length, 5);
  const marks = markupsFromPage(stored, { pageId: 'B02', page: { width: 1224, height: 792 } });
  assert.deepEqual(marks.map((m) => [m.id, m.shape]), [['my-rect', 'rectangle']]);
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
  const src = readFileSync(new URL('../src/suite/plotReturn.js', import.meta.url), 'utf8');
  assert.equal(src.match(/buildReturnManifest\(\{[\s\S]{0,200}?checklistLabelOf: checklistLabelsFrom\(templates\)/g)?.length, 2);
  const dash = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dash, /ret\.buildPlotReturn\(\{[\s\S]{0,200}?templates,/);
});

// Hand-off words: the shared word is "Default node"; one name per action.
test('hand-off words: Default node, and Add from Walkthru / Add from a job file', () => {
  const dialog = readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/projectItems/ProjectWalkthruPanel.jsx', import.meta.url), 'utf8');
  const tree = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /plural\(preview\.plainNodes, 'Default node'\)/);
  assert.doesNotMatch(dialog + panel, /plainNodes\} plain/);
  assert.match(panel, /'Default node' : 'Default nodes'/);
  assert.match(dialog, /jobWords \? 'Add from a job file' : 'Add from Walkthru'/);
  assert.match(tree, /label: 'Add from Walkthru'/);
  assert.match(tree, /label: 'Add from a job file'/);
  assert.match(tree, />From Walkthru</);
  assert.match(tree, />From a job file</);
});
