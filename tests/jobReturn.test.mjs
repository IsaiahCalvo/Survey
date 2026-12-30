// KAL-758: a Project that came from a Plot job, sent back as a .kvjob so
// Plot shows what the field changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { jobToWalk, openJobFile } from '../src/suite/jobPackage.js';
import { buildWalkMarkers, pageToPoint } from '../src/suite/walkthruHandoff.js';
import { buildReturnManifest, pointToPage, returnFileName, writeReturnJob } from '../src/suite/jobReturn.js';

const manifest = {
  format: 'kalvoe.job',
  version: 1,
  sourceApp: 'plot',
  exportedAt: '2026-11-17T12:00:00Z',
  job: { suiteJobId: 'job-1', name: 'Hoboken', source: { app: 'plot', nativeId: 'job-1' } },
  pages: [{ pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 0, widthPt: 1000, heightPt: 500, title: 'B01 First Floor', source: { app: 'plot', nativeId: 'sheet-1' } }],
  items: [
    { suiteId: 'cam-1', tag: 'C-1-01', library: { categoryEntryId: 'e-cam', categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.1, y: 0.2 }, location: 'Lobby', mediaIds: [], source: { app: 'plot', nativeId: 'd1', version: 1 } },
    { suiteId: 'cam-2', tag: 'C-1-02', library: { categoryEntryId: 'e-cam', categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.5, y: 0.5 }, mediaIds: [], source: { app: 'plot', nativeId: 'd2', version: 1 } },
    { suiteId: 'cam-3', tag: 'C-1-03', library: { categoryEntryId: 'e-cam', categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.7, y: 0.7 }, mediaIds: [], source: { app: 'plot', nativeId: 'd3', version: 1 } },
    { suiteId: 'ap-1', tag: 'W-1-01', library: { categoryName: 'Access point' }, pageId: 'B01', position: { x: 0.9, y: 0.9 }, mediaIds: [], source: { app: 'plot', nativeId: 'd4', version: 1 } },
  ],
  annotations: [{ tag: 'Desk', typeName: 'Desk', pageId: 'B01', position: { x: 0.3, y: 0.3 }, source: { app: 'plot', nativeId: 'd5' } }],
  media: [],
};
const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', libraryEntryId: 'e-cam' }] }] };
const PAGE = { width: 1000, height: 500, rotation: 0 };

function arrive(jobManifest = manifest, library = []) {
  const walk = jobToWalk(jobManifest, library);
  let n = 0;
  const outline = { type: 'Polygon', coordinates: [[[90, 90], [130, 90], [130, 110], [90, 110]]] };
  const out = buildWalkMarkers({
    nodes: walk.floors[0].nodes, nodeTypes: walk.nodeTypes, template, moduleId: 'm1',
    categoryFor: { 'entry:e-cam': 'c-cam' }, pageSize: () => PAGE, newId: () => `mk-${++n}`,
    outlineFor: (node) => (node.title === 'C-1-01' ? outline : null),
  });
  return out.markers;
}
const byId = (markers, suiteId) => Object.values(markers).find((m) => m.suiteId === suiteId);
const shift = (bounds, dx, dy) => ({ ...bounds, x: bounds.x + dx, y: bounds.y + dy });

test('pointToPage undoes pageToPoint on every page turn', () => {
  for (const rotation of [0, 90, 180, 270]) {
    const page = { width: rotation % 180 ? 500 : 1000, height: rotation % 180 ? 1000 : 500, rotation };
    const [px, py] = pageToPoint(0.25, 0.8, page);
    const back = pointToPage(px, py, page);
    assert.ok(Math.abs(back.x - 0.25) < 1e-9 && Math.abs(back.y - 0.8) < 1e-9, `rotation ${rotation}`);
  }
});

test('a marker from a job remembers where it arrived', () => {
  const cam = byId(arrive(), 'cam-1');
  assert.equal(cam.suiteOrigin.pageId, 'B01');
  assert.deepEqual([cam.suiteOrigin.x, cam.suiteOrigin.y], [0.1, 0.2]);
  assert.equal(cam.suiteOrigin.tag, 'C-1-01');
  assert.deepEqual(cam.suiteOrigin.center, { x: 110, y: 100 }, 'the middle of the tag outline it landed on');
  assert.deepEqual(cam.suiteOrigin.page, PAGE);
});

test('sent back: moves, retags and Locations change; nothing else does', () => {
  const markers = arrive();
  const cam1 = byId(markers, 'cam-1');
  const cam2 = byId(markers, 'cam-2');
  cam1.bounds = shift(cam1.bounds, 100, 50); // moved 0.1 across, 0.1 down
  cam2.name = 'C-1-02A';
  cam2.location = 'Stair 2';
  markers['mk-new'] = {
    id: 'mk-new', name: 'C-1-09', categoryId: 'c-cam', libraryEntryId: 'e-cam', suiteId: 'mk-new',
    pageNumber: 1, bounds: { x: 395, y: 245, width: 10, height: 10 }, location: 'Hall',
  };
  const { manifest: back, counts } = buildReturnManifest({
    manifest,
    documents: [{ documentId: 'doc-1', markers }],
    libraryOf: (m) => (m.categoryId === 'c-cam' ? { categoryName: 'Camera' } : null),
    now: '2026-11-18T09:00:00Z',
  });
  assert.equal(back.sourceApp, 'survey');
  assert.equal(back.exportedAt, '2026-11-18T09:00:00Z');
  assert.deepEqual(back.pages, manifest.pages, 'pages go back as Plot sent them');
  const item = (id) => back.items.find((i) => i.suiteId === id);
  assert.deepEqual(item('cam-1').position, { x: 0.2, y: 0.3 }, 'Plot\'s own spot, moved by what the marker moved');
  assert.equal(item('cam-1').tag, 'C-1-01');
  assert.equal(item('cam-1').location, 'Lobby');
  assert.deepEqual(item('cam-2').position, { x: 0.5, y: 0.5 }, 'not moved: Plot\'s spot to the digit');
  assert.equal(item('cam-2').tag, 'C-1-02A');
  assert.equal(item('cam-2').location, 'Stair 2');
  assert.deepEqual(item('cam-3'), manifest.items[2], 'untouched: exactly as sent');
  assert.deepEqual(item('ap-1'), manifest.items[3], 'not in Survey (no Category in the Module): as sent, never removed');
  const added = item('mk-new');
  assert.equal(added.pageId, 'B01');
  assert.deepEqual(added.position, { x: 0.4, y: 0.5 });
  assert.deepEqual(added.library, { categoryEntryId: 'e-cam', categoryName: 'Camera' });
  assert.equal(added.source.app, 'survey');
  assert.deepEqual(counts, { moved: 1, retagged: 1, relocated: 1, added: 1, unchanged: 1, notInSurvey: 1, markups: 0, notPlaced: 0 });
  assert.deepEqual(back.annotations, manifest.annotations);
});

test('a job return preserves 25 checklist answer IDs and eight coordinate decimals', async () => {
  const markers = arrive();
  const camera = byId(markers, 'cam-1');
  camera.bounds = shift(camera.bounds, 12.34567, 0);
  const answers = Array.from({ length: 25 }, (_, index) => ({
    id: `check-${index + 1}`,
    label: `Inspection item ${index + 1}`,
    selection: `Verified at station ${index + 1}`,
  }));
  camera.checklistResponses = Object.fromEntries(answers.map(({ id, selection }) => [id, { selection }]));
  const labels = new Map(answers.map(({ id, label }) => [id, label]));
  const { manifest: returned, counts } = buildReturnManifest({
    manifest,
    documents: [{ documentId: 'doc-1', markers }],
    checklistLabelOf: (_marker, id) => labels.get(id),
  });

  const zip = new JSZip();
  zip.file('pages/B01.pdf', '%PDF-1.4 one');
  const blob = await writeReturnJob(zip, returned);
  const { manifest: reopened } = await openJobFile(await blob.arrayBuffer());
  const item = reopened.items.find(({ suiteId }) => suiteId === 'cam-1');
  assert.equal(counts.moved, 1);
  assert.deepEqual(item.position, { x: 0.11234567, y: 0.2 });
  assert.deepEqual(item.checklistAnswers, answers);
  assert.equal(item.checklist, answers.map(({ label, selection }) => `${label}: ${selection}`).join('; '));
});

test('red lines go in annotations as markup, only on the job\'s pages', () => {
  const line = { kind: 'markup', shape: 'line', pageId: 'B01', points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }], color: '#ff0000' };
  const { manifest: back, counts } = buildReturnManifest({ manifest, documents: [{ documentId: 'd', markers: arrive() }], markups: [line, { ...line, pageId: 'ZZ' }] });
  assert.deepEqual(back.annotations.at(-1), line);
  assert.equal(counts.markups, 1);
});

test('the file is Plot\'s job with the new package.json', async () => {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify(manifest));
  zip.file('pages/B01.pdf', '%PDF-1.4 one');
  const { manifest: back } = buildReturnManifest({ manifest, documents: [] });
  const blob = await writeReturnJob(zip, back);
  assert.ok(blob instanceof Blob);
  const out = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.equal(JSON.parse(await out.file('package.json').async('string')).sourceApp, 'survey');
  assert.equal(await out.file('pages/B01.pdf').async('string'), '%PDF-1.4 one');
  assert.equal(returnFileName(manifest, new Date('2026-11-18T09:00:00Z')), 'Hoboken field changes 2026-11-18.kvjob');
  // Local calendar date, never UTC (#1792): e.g. 9:59 PM ET on Nov 26 (Nov 27 UTC).
  const fakeLocalDate = {
    getFullYear: () => 2026,
    getMonth: () => 10,
    getDate: () => 26,
    toISOString: () => '2026-11-27T02:59:30.208Z',
  };
  assert.equal(returnFileName(manifest, fakeLocalDate), 'Hoboken field changes 2026-11-26.kvjob');
  assert.throws(() => buildReturnManifest({ manifest: { format: 'x' } }), /not a Kal Voe job file/);
});

test('two job returns preserve field evidence, marker edits and redline IDs', async () => {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify(manifest));
  zip.file('pages/B01.pdf', '%PDF-1.4 one');

  const evidence = {
    notes: 'Existing conduit is blocked.',
    description: 'Use the west wall mount.',
    checklist: 'Cable path: Verified',
    checklistAnswers: [{ id: 'cablePath', label: 'Cable path', selection: 'Verified' }],
  };
  const redlines = [
    {
      id: 'redline-1', kind: 'markup', shape: 'line', pageId: 'B01',
      points: [{ x: 0.1, y: 0.2 }, { x: 0.2, y: 0.3 }], color: '#ff0000',
    },
    {
      id: 'redline-2', kind: 'markup', shape: 'arrow', pageId: 'B01',
      points: [{ x: 0.2, y: 0.3 }, { x: 0.3, y: 0.4 }], color: '#ff0000',
    },
  ];
  const edits = [
    { tag: 'C-1-01A', position: { x: 0.2, y: 0.3 } },
    { tag: 'C-1-01B', position: { x: 0.3, y: 0.4 } },
  ];

  let opened = await openJobFile(await zip.generateAsync({ type: 'arraybuffer' }));
  for (const [hop, edit] of edits.entries()) {
    const markers = arrive(opened.manifest, opened.library);
    const camera = byId(markers, 'cam-1');
    assert.equal(camera.name, hop === 0 ? manifest.items[0].tag : edits[hop - 1].tag);
    camera.name = edit.tag;
    camera.bounds = shift(camera.bounds, 100, 50);
    if (hop === 0) {
      camera.note = { text: evidence.notes };
      camera.description = evidence.description;
      camera.checklistResponses = { cablePath: { selection: 'Verified' } };
    }

    const { manifest: returned, counts } = buildReturnManifest({
      manifest: opened.manifest,
      documents: [{ documentId: 'doc-1', markers }],
      checklistLabelOf: () => 'Cable path',
      markups: [redlines[hop]],
    });
    assert.equal(counts.moved, 1);
    assert.equal(counts.retagged, 1);
    assert.equal(counts.markups, 1);

    const blob = await writeReturnJob(opened.zip, returned);
    opened = await openJobFile(await blob.arrayBuffer());
    assert.deepEqual(opened.manifest.items, [
      // The first trip says what the note and answers were before; the second changed neither.
      { ...manifest.items[0], ...evidence, ...edit, ...(hop === 0 ? { was: { notes: '', answers: {} } } : {}) },
      ...manifest.items.slice(1),
    ]);
    assert.deepEqual(opened.manifest.annotations, [
      ...manifest.annotations,
      ...redlines.slice(0, hop + 1),
    ]);
  }
});

test('a page\'s drawn marks become markup; markers and highlights stay out', async () => {
  const { markupsFromPage, jobPagesOf } = await import('../src/suite/jobReturn.js');
  const marks = markupsFromPage([
    { type: 'line', left: 0, top: 0, x1: 100, y1: 50, x2: 200, y2: 100, stroke: '#ff0000' },
    { type: 'arrow', left: 0, top: 0, x1: 0, y1: 0, x2: 500, y2: 250 },
    { type: 'rect', left: 100, top: 100, width: 100, height: 50 },
    { type: 'cloud', points: [[0, 0], [1000, 0], [1000, 500]] },
    { type: 'callout', left: 500, top: 250, width: 100, height: 20, text: 'No power here', author: 'Sam' },
    { type: 'path', left: 0, top: 0, path: [['M', 100, 100], ['Q', 150, 150, 200, 100]] },
    { type: 'ellipse', left: 100, top: 50, width: 200, height: 100 },
    { type: 'surveyMarker', left: 1, top: 1, width: 5, height: 5 },
    { type: 'highlight', left: 1, top: 1, width: 5, height: 5 },
  ], { pageId: 'B01', page: PAGE });
  assert.deepEqual(marks.map((m) => m.shape), ['line', 'arrow', 'rectangle', 'cloud', 'text', 'pen', 'ellipse']);
  assert.deepEqual(marks[0], { kind: 'markup', shape: 'line', pageId: 'B01', points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }], color: '#ff0000' });
  assert.equal(marks[4].text, 'No power here');
  assert.equal(marks[4].author, 'Sam');
  assert.deepEqual(marks[5].points.map((p) => [p.x, p.y]), [[0.1, 0.2], [0.125, 0.2375], [0.15, 0.25], [0.175, 0.2375], [0.2, 0.2]], 'every point of the stroke, the curve walked');
  assert.deepEqual(marks[6].points, [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }], 'an ellipse: its two box corners');
  const pages = jobPagesOf([{ documentId: 'doc-1', markers: arrive() }]);
  assert.deepEqual([...pages.values()].map((p) => [p.pageId, p.pageNumber]), [['B01', 1]]);
});

test('where a marker arrived survives live editing, the row copy and a reload', async () => {
  const Y = await import('yjs');
  const { docToSurveyMarkers, syncSurveyMarkersToDoc } = await import('../src/services/annotationDocStore.js');
  const { buildSurveyMarkerRow, mapSurveyMarkerRowToLocalAnnotation } = await import('../src/services/documentSurveyMarkerMapper.js');
  const cam = byId(arrive(), 'cam-1');
  for (const fieldMaps of [false, true]) {
    const a = new Y.Doc();
    syncSurveyMarkersToDoc(a, { [cam.id]: cam }, { fieldMaps });
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(a));
    assert.deepEqual(docToSurveyMarkers(reloaded)[cam.id].suiteOrigin, cam.suiteOrigin, `fieldMaps=${fieldMaps}`);
  }
  const row = buildSurveyMarkerRow({ documentId: 'd', userId: 'u', annotationId: cam.id, annotation: cam });
  assert.deepEqual(mapSurveyMarkerRowToLocalAnnotation({ ...row, id: 'r1' }).suiteOrigin, cam.suiteOrigin);
  const dash = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dash, /onSendBackToPlot=\{user && !user\.is_anonymous \? sendBackToPlot : null\}/);
  const tree = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(tree, /data-project-send-plot/);
});

test('Send back to Plot shows only on a Project whose Plot job has no id to find it by', async () => {
  const { rememberJobProject, isJobProject } = await import('../src/suite/jobProjects.js');
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(isJobProject('p1', storage), false);
  const noId = { source: 'Plot', walk: { id: null } };
  rememberJobProject('p1', noId, storage);
  rememberJobProject('p2', noId, storage);
  rememberJobProject('p1', noId, storage);
  rememberJobProject('p3', { source: 'Plot', walk: { id: 'j1' } }, storage);
  rememberJobProject('p3', { source: 'Walkthru', walk: { id: null } }, storage);
  assert.equal(isJobProject('p1', storage), true);
  assert.equal(isJobProject('p3', storage), false);
  assert.deepEqual(JSON.parse(data.get('survey.suite.jobsWithNoId')), ['p1', 'p2']);
  const tree = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(tree, /onSendBackToPlot && projectRoleFor\(open\) !== \'viewer\' && isJobProject\(open\?\.id\)/);
  assert.match(tree, /onSendBackToPlot && isJobProject\(proj\.id\) \? \[\{ label: 'Send back to Plot'/);
});

test('#1594: field-added markers on a job page with no Plot-origin marker are included, not dropped as notPlaced', async () => {
  const { jobPagesOf } = await import('../src/suite/jobReturn.js');
  // Case 1: two separate PDFs (B01 has Plot-origin markers, B02 was empty when sent from Plot).
  const twoPdfManifest = {
    ...manifest,
    pages: [
      { pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 0, widthPt: 1000, heightPt: 500, title: 'B01 First Floor', source: { app: 'plot', nativeId: 'sheet-1' } },
      { pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 0, widthPt: 1200, heightPt: 600, title: 'B02 Second Floor', source: { app: 'plot', nativeId: 'sheet-2' } },
    ],
  };
  const doc1Markers = arrive();
  const doc2Markers = {
    'mk-b02': {
      id: 'mk-b02', name: 'C-2-01', categoryId: 'c-cam', libraryEntryId: 'e-cam', suiteId: 'mk-b02',
      pageNumber: 1, bounds: { x: 295, y: 145, width: 10, height: 10 }, location: 'Hall 2',
    },
  };
  const docs = [
    { documentId: 'doc-1', name: 'Hoboken - B01 First Floor.pdf', markers: doc1Markers },
    { documentId: 'doc-2', name: 'Hoboken - B02 Second Floor.pdf', markers: doc2Markers },
  ];
  const pagesMap = jobPagesOf(docs, twoPdfManifest);
  assert.equal(pagesMap.get('doc-2\x001')?.pageId, 'B02');

  const { manifest: back, counts } = buildReturnManifest({
    manifest: twoPdfManifest,
    documents: docs,
    libraryOf: (m) => (m.categoryId === 'c-cam' ? { categoryName: 'Camera' } : null),
  });
  assert.equal(counts.added, 1);
  assert.equal(counts.notPlaced, 0);
  const added = back.items.find((i) => i.suiteId === 'mk-b02');
  assert.equal(added?.pageId, 'B02');
  assert.deepEqual(added?.position, { x: 0.25, y: 0.25 });

  // Case 2: multi-page single PDF where page 1 has Plot-origin markers and page 2 has a field-added marker.
  const multiPageManifest = {
    ...manifest,
    pages: [
      { pageId: 'B01', file: 'pages/set.pdf', pageIndex: 0, widthPt: 1000, heightPt: 500, title: 'B01 First Floor', source: { app: 'plot', nativeId: 'sheet-1' } },
      { pageId: 'B02', file: 'pages/set.pdf', pageIndex: 1, widthPt: 1200, heightPt: 600, title: 'B02 Second Floor', source: { app: 'plot', nativeId: 'sheet-2' } },
    ],
  };
  const combinedMarkers = {
    ...arrive(),
    'mk-p2': {
      id: 'mk-p2', name: 'C-2-02', categoryId: 'c-cam', libraryEntryId: 'e-cam', suiteId: 'mk-p2',
      pageNumber: 2, bounds: { x: 595, y: 295, width: 10, height: 10 },
    },
  };
  const res2 = buildReturnManifest({
    manifest: multiPageManifest,
    documents: [{ documentId: 'doc-set', markers: combinedMarkers }],
    libraryOf: (m) => (m.categoryId === 'c-cam' ? { categoryName: 'Camera' } : null),
  });
  assert.equal(res2.counts.added, 1);
  assert.equal(res2.counts.notPlaced, 0);
  const added2 = res2.manifest.items.find((i) => i.suiteId === 'mk-p2');
  assert.equal(added2?.pageId, 'B02');
  assert.deepEqual(added2?.position, { x: 0.5, y: 0.5 });
});

test('#1602: getByPage() { objects } page shape, live pen strokes, and drawn rings survive Send back to Plot', async () => {
  const Y = await import('yjs');
  const { docToByPage, syncByPageToDoc } = await import('../src/services/annotationDocStore.js');
  const { buildBoundaryShapeCommitJSON, buildFreehandCommitJSON, buildLineCommitJSON, buildPolyShapeCommitJSON } = await import('../src/utils/annotationCreationCommit.js');
  const { markupsFromPage } = await import('../src/suite/jobReturn.js');

  const penStroke = buildFreehandCommitJSON({
    tool: 'pen',
    id: 'pen-1',
    points: [{ x: 100, y: 100 }, { x: 200, y: 150 }, { x: 300, y: 100 }],
    strokeColor: '#d32f2f',
    strokeOpacity: 100,
    strokeWidth: 3,
  });
  const highlighterStroke = buildFreehandCommitJSON({
    tool: 'highlighter',
    id: 'hi-1',
    points: [{ x: 50, y: 50 }, { x: 250, y: 50 }],
    highlightColor: '#ffeb3b',
    strokeWidth: 12,
  });
  const redRing = buildBoundaryShapeCommitJSON({
    tool: 'ellipse',
    id: 'ring-1',
    start: { x: 400, y: 100 },
    end: { x: 600, y: 200 },
    strokeColor: '#d32f2f',
    strokeOpacity: 100,
    fillColor: 'transparent',
    fillOpacity: 0,
    strokeWidth: 2,
  });
  const arrow = buildLineCommitJSON({
    tool: 'arrow',
    id: 'arr-1',
    start: { x: 100, y: 250 },
    end: { x: 500, y: 350 },
    strokeColor: '#e53935',
    strokeOpacity: 100,
    strokeWidth: 2,
    arrowheadStyle: 'solidTriangle',
  });
  const polygon = buildPolyShapeCommitJSON({
    tool: 'polygon',
    id: 'poly-1',
    points: [{ x: 200, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 200 }],
    strokeColor: '#d32f2f',
    strokeOpacity: 100,
    fillColor: 'transparent',
    fillOpacity: 0,
    strokeWidth: 2,
  });

  // Round-trip through Y.Doc + docToByPage (exact handle.getByPage() shape).
  const ydoc = new Y.Doc();
  syncByPageToDoc(ydoc, { 1: { objects: [penStroke, highlighterStroke, redRing, arrow, polygon] } });
  const byPage = docToByPage(ydoc);
  assert.ok(Array.isArray(byPage[1]?.objects), 'docToByPage returns { [page]: { objects: [...] } }');

  // Both passing the page record directly and passing page.objects work.
  const fromPageObj = markupsFromPage(byPage[1], { pageId: 'B01', page: PAGE });
  const fromArray = markupsFromPage(byPage[1].objects, { pageId: 'B01', page: PAGE });
  assert.deepEqual(fromPageObj, fromArray);
  assert.deepEqual(fromPageObj.map((m) => m.shape), ['pen', 'ellipse', 'arrow', 'polygon'], 'highlighter skipped; pen, ring, arrow, polygon kept');

  // Pen stroke uses centerline points (not the closed outline ribbon) and preserves fill red hex.
  const penMark = fromPageObj[0];
  assert.equal(penMark.kind, 'markup');
  assert.equal(penMark.color, '#d32f2f');
  // The saved centerline is the smoothed curve through the samples
  // (inkSmoothing.js): every sample is on it, in order, and it is one open
  // line, not the ribbon's closed loop back to the start.
  const samples = [{ x: 0.1, y: 0.2 }, { x: 0.2, y: 0.3 }, { x: 0.3, y: 0.2 }];
  let from = 0;
  for (const sample of samples) {
    const at = penMark.points.findIndex((pt, i) => i >= from
      && Math.abs(pt.x - sample.x) < 1e-6 && Math.abs(pt.y - sample.y) < 1e-6);
    assert.ok(at >= 0, `sample ${JSON.stringify(sample)} is on the pen centerline`);
    from = at + 1;
  }
  assert.deepEqual(penMark.points[0], samples[0]);
  assert.deepEqual(penMark.points[penMark.points.length - 1], samples[2]);
  assert.ok(penMark.points.every((pt) => pt.x >= 0.1 - 1e-9 && pt.x <= 0.3 + 1e-9 && pt.y >= 0.2 - 1e-9 && pt.y <= 0.32));

  // Drawn ring converts rgba() stroke to #d32f2f and stays near [0.4, 0.2] -> [0.6, 0.4].
  const ringMark = fromPageObj[1];
  assert.equal(ringMark.color, '#d32f2f');
  assert.equal(ringMark.points.length, 2);
  assert.ok(Math.abs(ringMark.points[0].x - 0.4) < 0.01 && Math.abs(ringMark.points[1].x - 0.6) < 0.01);
  assert.ok(Math.abs(ringMark.points[0].y - 0.2) < 0.01 && Math.abs(ringMark.points[1].y - 0.4) < 0.01);

  // Arrow uses center-relative Fabric Line endpoints accurately.
  const arrowMark = fromPageObj[2];
  assert.equal(arrowMark.color, '#e53935');
  assert.deepEqual(arrowMark.points, [{ x: 0.1, y: 0.5 }, { x: 0.5, y: 0.7 }]);

  // Polygon offsets local points by left/top accurately.
  const polyMark = fromPageObj[3];
  assert.equal(polyMark.color, '#d32f2f');
  assert.deepEqual(polyMark.points, [{ x: 0.2, y: 0.2 }, { x: 0.4, y: 0.2 }, { x: 0.4, y: 0.4 }]);

  // Partially erased pen stroke with paperCenterlineRuns emits each remaining run.
  const splitPen = {
    ...penStroke,
    paperCenterlineRuns: [
      [{ x: 100, y: 100 }, { x: 200, y: 100 }],
      [{ x: 400, y: 100 }, { x: 500, y: 100 }],
    ],
  };
  const splitMarks = markupsFromPage([splitPen], { pageId: 'B01', page: PAGE });
  assert.equal(splitMarks.length, 2);
  assert.deepEqual(splitMarks[0].points, [{ x: 0.1, y: 0.2 }, { x: 0.2, y: 0.2 }]);
  assert.deepEqual(splitMarks[1].points, [{ x: 0.4, y: 0.2 }, { x: 0.5, y: 0.2 }]);

  // Full manifest carries the markups and counts.markups reflects them.
  const { manifest: back, counts } = buildReturnManifest({
    manifest,
    documents: [{ documentId: 'doc-1', markers: arrive() }],
    markups: fromPageObj,
  });
  assert.equal(counts.markups, 4);
  assert.equal(back.annotations.filter((a) => a.kind === 'markup').length, 4);

  // Both ways to send back route the page records to the same serializer tested above.
  const send = readFileSync(new URL('../src/suite/plotReturn.js', import.meta.url), 'utf8');
  assert.match(send, /collectJobMarkups\(documents, manifest, marksByDoc, matchedPages\)/);
  assert.match(send, /collectJobMarkups\(own, manifest, marksByDoc\)/);
});



test('Plot markup opens as native marks and returns edits, new marks and deletions', async () => {
  const Y = await import('yjs');
  const { syncByPageToDoc, docToByPage, getMetaValue, setMetaValue } = await import('../src/services/annotationDocStore.js');
  const { sendWalkToProject } = await import('../src/suite/walkthruHandoffRun.js');
  const { importJobMarkups } = await import('../src/suite/jobMarkupImport.js');
  const { collectJobMarkups, JOB_MARKUPS_META } = await import('../src/suite/jobReturn.js');
  const { buildLineCommitJSON } = await import('../src/utils/annotationCreationCommit.js');
  const origin = { x: 0.2, y: 0.3 };
  const end = { x: 0.4, y: 0.5 };
  const markup = (id, shape, points, text) => ({ kind: 'markup', id, shape, pageId: 'B02', points, text, color: '#b84c20' });
  const legacy = manifest.annotations[0];
  const line = markup('field-mark-line', 'line', [origin, end]);
  const note = markup('field-mark-note', 'text', [origin], 'Check the ceiling');
  const pin = markup('field-mark-pin', 'text', [end], 'Pin');
  const callout = markup('field-mark-callout', 'callout', [origin, { x: 0.3, y: 0.5 }, end], 'Door');
  const { text: _unusedText, ...uninspected } = { ...line, pageId: 'B03' };
  const source = {
    ...manifest,
    inspectedMarkups: [{ pageId: 'B03', id: line.id }],
    pages: [
      manifest.pages[0],
      { ...manifest.pages[0], pageId: 'B02', pageIndex: 1 },
      { ...manifest.pages[0], pageId: 'B03', file: 'pages/B03.pdf' },
    ],
    items: [],
    annotations: [legacy, line, note, pin, callout, { ...line }, uninspected],
  };
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify(source));
  zip.file('pages/B01.pdf', '%PDF-1.4 two');
  const opened = await openJobFile(await zip.generateAsync({ type: 'arraybuffer' }));
  const walk = jobToWalk(opened.manifest);
  assert.equal(walk.floors[0].nodes.length, 1);
  assert.deepEqual(walk.floors[0].markups.map((m) => m.pageNumber), [2, 2, 2, 2, 2]);

  const ydoc = new Y.Doc();
  const handle = {
    getByPage: () => docToByPage(ydoc),
    applyByPage: (byPage, opts) => syncByPageToDoc(ydoc, byPage, opts),
    getMeta: (key) => getMetaValue(ydoc, key),
    setMeta: (key, value) => setMetaValue(ydoc, key, value),
    getSurveyMarkers: () => ({}),
    applySurveyMarkers: () => {},
  };
  let nextId = 0;
  const rotatedPage = { width: 500, height: 1000, rotation: 90 };
  const run = () => sendWalkToProject({
    walk, template, moduleId: 'm1', importMarkups: importJobMarkups,
    download: async (path) => {
      const file = opened.zip.file(path);
      return file ? { data: await file.async('blob') } : { error: { message: 'Missing PDF' } };
    },
    addPdfToProject: async () => ({ id: 'doc' }),
    pageSizes: async () => (pageNumber) => pageNumber === 2 ? rotatedPage : PAGE,
    openDoc: async () => handle, newId: () => 'native-' + ++nextId,
  });
  await run();
  const documents = [{ documentId: 'doc', markers: {}, importedMarkups: handle.getMeta(JOB_MARKUPS_META) }];
  const local = handle.getByPage();
  assert.deepEqual(local[2].objects.map((m) => m.type.toLowerCase()), ['line', 'textbox', 'textbox', 'group']);
  const collect = () => collectJobMarkups(documents, opened.manifest, new Map([['doc', handle.getByPage()]]));
  assert.deepEqual(collect(), [line, note, pin, callout].map(({ text, ...mark }) => text ? { ...mark, text } : mark));

  const [nativeLine, nativeNote, , nativeCallout] = local[2].objects;
  handle.applyByPage({ 2: { objects: [
    { ...nativeLine, top: nativeLine.top + 100 },
    { ...nativeNote, text: 'Ceiling checked' },
    nativeCallout,
    buildLineCommitJSON({
      id: 'new-line', tool: 'line', start: { x: 100, y: 150 }, end: { x: 200, y: 250 },
      strokeColor: '#000000', strokeWidth: 1, strokeOpacity: 100,
    }),
  ] } });
  await run(); // A repeated import into the same document must keep edits and deletion.

  const { manifest: back } = buildReturnManifest({ manifest: opened.manifest, documents, markups: collect() });
  const blob = await writeReturnJob(opened.zip, back);
  const { manifest: returned } = await openJobFile(await blob.arrayBuffer());
  assert.deepEqual(returned.annotations[0], legacy);
  assert.deepEqual(returned.annotations[1], uninspected);
  assert.deepEqual(returned.inspectedMarkups,
    [line, note, pin, callout].map(({ pageId, id }) => ({ pageId, id })));
  assert.deepEqual(returned.annotations.slice(2).map((mark) => mark.id).sort(),
    [line.id, note.id, callout.id, 'new-line'].sort());
  assert.deepEqual(returned.annotations.find((mark) => mark.id === line.id && mark.pageId === line.pageId).points,
    [{ x: 0.3, y: 0.3 }, { x: 0.5, y: 0.5 }]);
  assert.equal(returned.annotations.find((mark) => mark.id === note.id).text, 'Ceiling checked');
  assert.deepEqual(returned.annotations.find((mark) => mark.id === callout.id), callout);
  ydoc.destroy();
});

test('a job with one redline and no pins opens an editable annotation document', async () => {
  const { sendWalkToProject } = await import('../src/suite/walkthruHandoffRun.js');
  const { importJobMarkups } = await import('../src/suite/jobMarkupImport.js');
  const { JOB_MARKUPS_META } = await import('../src/suite/jobReturn.js');
  const line = {
    kind: 'markup', id: 'field-mark-only', shape: 'line', pageId: 'B01',
    points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }], color: '#ff0000',
  };
  const walk = jobToWalk({ ...manifest, items: [], annotations: [line] });
  assert.deepEqual(walk.floors[0].nodes, []);
  let byPage = {};
  const meta = new Map();
  const opened = [];
  const result = await sendWalkToProject({
    walk, template, moduleId: 'm1', importMarkups: importJobMarkups,
    download: async () => ({ data: new Blob(['%PDF-1.4 one']) }),
    addPdfToProject: async () => ({ id: 'redline-document' }),
    pageSizes: async () => (pageNumber) => pageNumber === 1 ? PAGE : null,
    openDoc: async (id) => {
      opened.push(id);
      return {
        getByPage: () => byPage,
        applyByPage: (next) => { byPage = next; },
        getMeta: (key) => meta.get(key),
        setMeta: (key, value) => meta.set(key, value),
      };
    },
    newId: () => 'native-line',
  });
  assert.deepEqual(opened, ['redline-document']);
  assert.equal(result.documents[0].added, 0);
  assert.equal(byPage[1].objects.length, 1);
  assert.equal(byPage[1].objects[0].type, 'Line');
  assert.equal(byPage[1].objects[0].data.id, 'native-line');
  assert.equal(meta.get(JOB_MARKUPS_META)[0].sourceId, line.id);
});

test("Survey's own job file opened on its own drawing does not stack a second copy of its marks", async () => {
  const { importJobMarkups } = await import('../src/suite/jobMarkupImport.js');
  const mark = {
    kind: 'markup', id: 'mine', shape: 'rectangle', pageId: 'B01', color: '#ff0000',
    points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.4 }, { x: 0.1, y: 0.4 }],
  };
  const run = (byPage, newId) => {
    const meta = new Map();
    let pages = byPage;
    importJobMarkups({
      handle: { getByPage: () => pages, applyByPage: (next) => { pages = next; }, getMeta: (key) => meta.get(key), setMeta: (key, value) => meta.set(key, value) },
      floor: { markups: [{ mark, pageNumber: 1 }] }, pageSize: () => PAGE, jobId: 'job', newId: () => newId,
    });
    return pages[1].objects;
  };
  const [first] = run({}, 'mine');
  assert.equal(run({ 1: { objects: [first] } }, 'copy').length, 1);
  // Moved since: the job's place still comes in beside it.
  assert.equal(run({ 1: { objects: [{ ...first, left: first.left + 50 }] } }, 'copy').length, 2);
});

test('a job file opened again on the file it came from adds no second copy of a mark', async () => {
  const { importJobMarkups } = await import('../src/suite/jobMarkupImport.js');
  const points = [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }];
  const markup = (id) => ({ kind: 'markup', id, shape: 'line', pageId: 'doc:1', points, color: '#ff0000' });
  let byPage = { 1: { objects: [
    { type: 'Line', data: { id: 'own-line' } },
    { type: 'Line', id: 'on-hidden-layer', data: { layerId: 'secret' } },
    { type: 'Path', data: { id: 'own-pen' } },
  ] } };
  const meta = new Map();
  importJobMarkups({
    handle: { getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getMeta: (key) => meta.get(key), setMeta: (key, value) => meta.set(key, value) },
    floor: { markups: ['own-line', 'on-hidden-layer', 'own-pen', 'own-pen:run:1', 'from-elsewhere'].map((id) => ({ mark: markup(id), pageNumber: 1 })) },
    pageSize: () => PAGE, jobId: 'job', newId: () => 'new-line',
  });
  assert.deepEqual(byPage[1].objects.map((object) => object.data.id || object.id), ['own-line', 'on-hidden-layer', 'own-pen', 'new-line']);
});

test('job notes and descriptions hydrate on editable markers and survive a return', async () => {
  const { buildSurveyMarkerRow, mapSurveyMarkerRowToLocalAnnotation } = await import('../src/services/documentSurveyMarkerMapper.js');
  for (const [sourceApp, notes, text] of [
    ['plot', 'Original audio note', 'Original audio note'],
    ['walkthru', ['Line 1', 'Line 2'], 'Line 1\n\nLine 2'],
  ]) {
    const original = structuredClone(manifest);
    original.sourceApp = sourceApp;
    const item = original.items[0];
    item.notes = notes;
    item.description = '  Mount above the door.  ';
    const zip = new JSZip();
    zip.file('package.json', JSON.stringify(original));
    zip.file('pages/B01.pdf', 'test PDF contents');
    const opened = await openJobFile(await zip.generateAsync({ type: 'uint8array' }));
    const markers = arrive(opened.manifest);
    const hydrated = byId(markers, item.suiteId);
    const row = buildSurveyMarkerRow({ annotationId: hydrated.id, annotation: hydrated });
    const camera = mapSurveyMarkerRowToLocalAnnotation(row);
    markers[hydrated.id] = camera;
    assert.equal(camera.note.text, text);
    assert.equal(camera.description, 'Mount above the door.');

    const returned = () => buildReturnManifest({
      manifest: opened.manifest,
      documents: [{ markers }],
    }).manifest;
    assert.deepEqual(returned().items[0], item);

    camera.notes = text;
    camera.note = { ...camera.note, text: camera.note.text + '\nField tech note' };
    const blob = await writeReturnJob(opened.zip, returned());
    const reopened = await openJobFile(new Uint8Array(await blob.arrayBuffer()));
    assert.equal(reopened.manifest.items[0].notes, text + '\nField tech note');
    assert.equal(reopened.manifest.items[0].description, item.description);
  }
});
