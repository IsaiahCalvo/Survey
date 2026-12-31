// KAL-1005: a device with no Category is never hidden, connects by itself, and
// a document opened from an import opens with Survey on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { connectWaiting, moduleToOpen, waitingGroups, waitingWords } from '../src/suite/templateRule.js';
import { isWaitingMarker, withWaitingFor } from '../src/suite/walkthruHandoff.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';
import { isAnnotationVisibleInSurveyMode } from '../src/utils/annotationVisibilityRules.js';
import { patchSurveyMarkerRenderPages } from '../src/utils/surveyMarkerFamily.js';
import { keepSurveyOnInProject, openWithSurvey, surveyIsOnInProject, takeOpenWithSurvey } from '../src/utils/surveyLastTemplate.js';
import { canOpenSharedWalk } from '../src/utils/collaborativeSpaceAccess.js';
import { claimProjectTemplates } from '../src/services/sharedTemplates.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const waiting = (id, name) => ({ id, name: id, categoryId: `suite:name:${name}`, moduleId: 'suite-transfer', pageNumber: 1, bounds: { x: 1, y: 1, width: 9, height: 9 } });
const template = { id: 't', modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Reader' }] }, { id: 'm2', categories: [{ id: 'c2', name: 'Cameras' }] }] };

test('the panel says how many wait and for what', () => {
  const drops = { a: waiting('a', 'Network drop'), b: waiting('b', 'network drop'), c: { ...waiting('c', 'Door'), deleted: true } };
  assert.equal(waitingWords(waitingGroups(drops)), '2 devices wait for a Category: Network drop');
  assert.equal(waitingWords(waitingGroups({ a: waiting('a', 'Door') })), '1 device waits for a Category: Door');
  assert.equal(waitingWords(waitingGroups({ a: { id: 'a', categoryId: 'suite:5f', moduleId: 'suite-transfer' } })), '1 device waits for a Category');
  assert.equal(waitingWords(waitingGroups({})), '');
  assert.equal(waitingGroups({ key: { ...waiting('x', 'Door'), id: undefined } })[0].markers[0].id, 'key');
});

test('a Template back from the Archive gets its old devices again, with or without a name', () => {
  // From before KAL-1005: no Category name and no library link, only the Category itself.
  const old = { id: 'a', suiteId: 'd1', categoryId: 'c2', moduleId: 'm2', suiteWalkBaseline: {}, checklistResponses: { up: { selection: 'Y' } } };
  const { a: gone } = withWaitingFor({ a: old }, new Set(['c2']));
  assert.ok(isWaitingMarker(gone));
  assert.deepEqual(suiteFieldsFromRowData(gone).suiteLeft, { categoryId: 'c2', moduleId: 'm2' }, 'kept with the marker');
  const other = { id: 'o', modules: [{ id: 'm9', categories: [{ id: 'c9', name: 'Door' }] }] };
  assert.deepEqual(connectWaiting({ a: gone }, other), {}, 'another Template does not take it');
  const { a: back } = connectWaiting({ a: gone }, template);
  assert.deepEqual([back.categoryId, back.moduleId, back.checklistResponses.up.selection], ['c2', 'm2', 'Y']);
  assert.equal('suiteLeft' in back, false);
});

test('a waiting device is on the page in every Module', () => {
  const see = (moduleId, showSurveyPanel = true) => isAnnotationVisibleInSurveyMode({ moduleId, showSurveyPanel, selectedModuleId: 'm1' });
  assert.equal(see('suite-transfer'), true);
  assert.equal(see('m2'), false);
  assert.equal(see('suite-transfer', false), false);
  const pages = patchSurveyMarkerRenderPages({}, { a: waiting('a', 'Door'), b: { ...waiting('b', 'x'), categoryId: 'c2', moduleId: 'm2' } }, ['a', 'b'], { selectedModuleId: 'm1' });
  assert.deepEqual(pages[1].map((entry) => entry.annotationId), ['a']);
});

test('Survey opens on the Module that has the devices', () => {
  assert.equal(moduleToOpen(template, {}), 'm1');
  assert.equal(moduleToOpen(template, { a: { categoryId: 'c2', moduleId: 'm2' } }), 'm2');
  assert.equal(moduleToOpen(template, { a: waiting('a', 'Camera') }), 'm2', 'devices about to connect count');
  assert.equal(moduleToOpen(template, { a: { categoryId: 'c2', moduleId: 'm2' }, b: { categoryId: 'c1', moduleId: 'm1' } }), 'm1');
  assert.equal(moduleToOpen({ modules: [] }, {}), null);
  assert.equal(moduleToOpen({ modules: [] }, { a: waiting('a', 'Camera') }), 'suite-transfer', 'a Template with no Module still shows the dots');
});

test('a document opened from an import turns Survey on once', () => {
  openWithSurvey('d1');
  assert.equal(takeOpenWithSurvey('d2'), false);
  assert.equal(takeOpenWithSurvey('d1'), true);
  assert.equal(takeOpenWithSurvey('d1'), false);
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /const fromImport = takeOpenWithSurvey\(pdfFile\?\.id\);\s*if \(!fromImport && !onInProject\) return;[\s\S]{0,200}handleSurveyToggle\(\);/);
  assert.match(viewer, /setActiveTool\(surveyOpensToLookRef\.current \? 'select' : 'survey-marker'\)/, 'with Select, so a tap beside a device adds nothing');
});

test('Survey stays on in the next document of the Project, until the person leaves it', () => {
  const kept = new Map();
  const visit = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
  assert.equal(surveyIsOnInProject('p1', visit), false);
  keepSurveyOnInProject('p1', true, visit);
  assert.equal(surveyIsOnInProject('p1', visit), true);
  assert.equal(surveyIsOnInProject('p2', visit), false, 'not in another Project');
  keepSurveyOnInProject('p2', false, visit);
  assert.equal(surveyIsOnInProject('p1', visit), true);
  keepSurveyOnInProject('p1', false, visit);
  assert.equal(surveyIsOnInProject('p1', visit), false);
  assert.equal(surveyIsOnInProject(null, visit), false, 'a document in no Project');
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /const handleCloseSurveyMode = useCallback\(\(\) => \{\s*keepSurveyOnInProject\(pdfFile\?\.projectId, false\);/);
  assert.match(viewer, /if \(showSurveyPanel && isActive\) keepSurveyOnInProject\(pdfFile\?\.projectId, true\);/);
});

test('the viewer connects waiting devices and opens one with no Template', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /useWaitingDevices\(\{\s*ready: annotationHydratedForDocument, canEdit: canRestoreFromHistory/);
  assert.match(viewer, /if \(!surveyMarker \|\| \(!selectedTemplate && !waiting\)\) return;/);
  const rail = read('src/SurveySpacesRail.jsx');
  assert.equal(rail.split('{waitingDevices}').length - 1, 2, 'in the open Survey and in the Template list');
});

test('a walk you add to the lead\'s Project opens on Free, with the lead\'s Template', () => {
  const mine = {
    documentOwnerId: 'me', viewerId: 'me', documentRole: 'owner', inProject: true,
    markers: { a: { categoryId: 'c1', moduleId: 'm1' } }, templates: [{ ...template, sharedFrom: { ownerId: 'lead' } }],
  };
  assert.equal(canOpenSharedWalk(mine), true);
  assert.equal(canOpenSharedWalk({ ...mine, templates: [template] }), false, 'their own Template needs their own Pro');
  assert.equal(canOpenSharedWalk({ ...mine, inProject: false }), false);
  assert.equal(canOpenSharedWalk({ ...mine, markers: {} }), false);
});

test('a file with no Template linked takes what its Project uses', async () => {
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
  const claimed = [];
  const client = {
    from: (table) => {
      const query = { maybeSingle: async () => ({ data: { project_id: id(9) } }), then: (resolve) => resolve({ data: [{ document_id: id(2), template_id: 't1' }, { document_id: id(2), template_id: 't2' }] }) };
      query.select = () => query;
      query.eq = (column, value) => { if (table === 'document_templates') assert.deepEqual([column, value], ['documents.project_id', id(9)]); return query; };
      return query;
    },
    rpc: async (name, args) => { claimed.push(args.p_document_id); return { data: 1, error: null }; },
  };
  assert.equal(await claimProjectTemplates({ client, documentId: id(1) }), 1);
  assert.deepEqual(claimed, [id(2)]);
  assert.equal(await claimProjectTemplates({ client: { from: () => { throw new Error('offline'); } }, documentId: id(1) }), 0);
});

test('with no plan for checklists, devices that wait still open, and the Pro words stand where a checklist would', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /const waitingOnly = useMemo\(\(\) => !features\?\.advancedSurvey && !sharedWalkOpen && waitingGroups\(shownSurveyMarkers\)\.length > 0/);
  assert.match(viewer, /if \(!features\?\.advancedSurvey && !sharedWalkOpenRef\.current && !waitingOnlyRef\.current\) \{\s+showSurveyNeedsPro\(\);\s+return;/);
  // To look only: no Template is chosen for them, so no checklist opens.
  assert.match(viewer, /const remembered = waitingOnlyRef\.current \? null/);
  const rail = read('src/SurveySpacesRail.jsx');
  const picker = rail.slice(rail.indexOf('{features?.waitingOnly ? (\n'));
  assert.ok(picker.indexOf('needsPro.message') < picker.indexOf('availableSurveyTemplates.length === 0'));
});

test('the list draws with a device open: the markers are kept by id, not in a row', async () => {
  const [{ createServer }, React, { renderToStaticMarkup }] = await Promise.all([import('vite'), import('react'), import('react-dom/server')]);
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { default: WaitingDevices } = await vite.ssrLoadModule('/src/survey/WaitingDevices.jsx');
    const html = renderToStaticMarkup(React.createElement(WaitingDevices, {
      markers: { a: waiting('a', 'Door'), b: waiting('b', 'Door') }, phone: true, openIds: { b: true },
      noteInfo: () => ({ text: '', mediaCount: 0 }), onToggle() {}, onLocate() {}, renderDetail: (id) => `place of ${id}`,
    }));
    assert.match(html, /2 devices wait for a Category: Door/);
    assert.match(html, /place of b/);
    assert.doesNotMatch(html, /place of a/);
  } finally { await vite.close(); }
});
