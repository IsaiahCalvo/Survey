import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { addSummarySheet } from '../src/services/excelSummarySheet.js';
import { summarizeSurvey } from '../src/services/surveySummary.js';

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Pass', tone: 'good' }, { value: 'Fail', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  modules: [{
    id: 'mod-1',
    name: 'Level 1',
    categories: [
      { id: 'cat-door', name: 'Door', checklist: [{ id: 'c1', text: 'Lock' }, { id: 'c2', text: 'Reader' }, { id: 'c3', text: 'Old', archived: true }] },
      { id: 'cat-cam', name: 'Camera', checklist: [{ id: 'k1', text: 'Mounted' }] },
      { id: 'cat-empty', name: 'Empty', checklist: [{ id: 'e1', text: 'X' }] },
    ],
  }],
};
const MARKERS = {
  a: { name: 'D-10', moduleId: 'mod-1', categoryId: 'cat-door', pageNumber: 1, checklistResponses: { c1: { selection: 'Pass' }, c2: { selection: 'Fail' } } },
  b: { name: 'D-2', moduleId: 'mod-1', categoryId: 'cat-door', pageNumber: 2, checklistResponses: { c1: { selection: 'Pass' }, c2: { selection: 'Pass' } } },
  c: { name: 'D-3', moduleId: 'mod-1', categoryId: 'cat-door', pageNumber: 1, checklistResponses: { c1: { selection: 'N/A' } } },
  d: { name: 'CAM-1', moduleId: 'mod-1', categoryId: 'cat-cam', pageNumber: 1, checklistResponses: {} },
};

test('the summary counts done, partly done, not started and issues per category', () => {
  const s = summarizeSurvey({ template: TEMPLATE, markers: MARKERS });
  assert.deepEqual(s.totals, { items: 4, done: 2, partly: 1, notStarted: 1, withIssues: 1 });
  assert.deepEqual(s.categories.map((c) => c.name), ['Door', 'Camera'], 'empty categories left out');
  assert.deepEqual(s.categories[0].issues, [{ id: 'a', name: 'D-10', lines: [{ text: 'Reader', answer: 'Fail' }] }]);
  assert.equal(summarizeSurvey({ template: TEMPLATE, markers: MARKERS, page: 2 }).totals.items, 1);
  assert.equal(summarizeSurvey({ template: TEMPLATE, markers: MARKERS, itemIds: ['c', 'd'] }).totals.items, 2);
});

test('the Summary sheet goes last, with a table per category and the issues, and survives a save', async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('_SurveyMetadata', { state: 'veryHidden' });
  workbook.addWorksheet('Door - Level 1');
  const name = addSummarySheet(workbook, { template: TEMPLATE, markers: MARKERS, when: new Date(2026, 9, 21, 9, 30) });
  assert.equal(name, 'Summary');
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await workbook.xlsx.writeBuffer());
  assert.deepEqual(back.worksheets.map((w) => w.name), ['_SurveyMetadata', 'Door - Level 1', 'Summary']);
  const rows = [];
  back.getWorksheet('Summary').eachRow((row) => rows.push(row.values.slice(1)));
  assert.deepEqual(rows[0], ['Security: summary']);
  assert.deepEqual(rows[2], ['4 items: 2 done, 1 partly done, 1 not started, 1 with issues.']);
  assert.deepEqual(rows.slice(3, 7), [
    ['Category', 'Items', 'Done', 'Partly done', 'Not started', 'With issues'],
    ['Door', 3, 2, 1, 0, 1],
    ['Camera', 1, 0, 0, 1, 0],
    ['Total', 4, 2, 1, 1, 1],
  ]);
  assert.deepEqual(rows.slice(7), [['Category', 'Item', 'Checklist line', 'Answer'], ['Door', 'D-10', 'Reader', 'Fail']]);

  const again = addSummarySheet(back, { template: TEMPLATE, markers: {} });
  assert.equal(again, 'Survey summary', 'never two sheets with one name');
});

// r5a #4 (2026-11-24): "Power available" read "Power availabl" in a 12-wide
// column, and left-aligned headers put each count under the wrong one.
test('the Summary sheet fits its columns and lines counts up under their headers', () => {
  const workbook = new ExcelJS.Workbook();
  const template = {
    ...TEMPLATE,
    modules: [{ ...TEMPLATE.modules[0], categories: [{ id: 'cat-door', name: 'Door', checklist: [{ id: 'c1', text: 'Door hardware compatible' }] }] }],
  };
  addSummarySheet(workbook, { template, markers: { a: { name: 'D-1', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: { c1: { selection: 'Fail' } } } } });
  const ws = workbook.getWorksheet('Summary');
  assert.ok(ws.getColumn(3).width >= 'Door hardware compatible'.length, 'the checklist line fits');
  assert.ok(ws.getColumn(1).width < 40, 'the long title row does not stretch column A');
  const head = ws.getRow(5);
  assert.equal(head.getCell(1).value, 'Category');
  assert.equal(head.getCell(2).alignment?.horizontal, 'right');
  assert.equal(ws.pageSetup.fitToWidth, 1);
});

test('counts marker tracking status Done and In progress even without checklist items (#1711)', () => {
  const noChecklistTemplate = {
    name: 'QA Template',
    modules: [{
      id: 'mod-sec',
      name: 'Security',
      categories: [
        { id: 'cat-cam', name: 'Camera', checklist: [] },
        { id: 'cat-door', name: 'Door', checklist: [] },
        { id: 'cat-ic', name: 'Intercom', checklist: [] },
      ],
    }],
  };
  const markers = {
    m1: { name: 'Lobby Cam Quokka', moduleId: 'mod-sec', categoryId: 'cat-cam', tracking: { status: 'done' } },
    m2: { name: 'Main Door', moduleId: 'mod-sec', categoryId: 'cat-door', tracking: { status: 'in-progress' } },
    m3: { name: 'Front Intercom', moduleId: 'mod-sec', categoryId: 'cat-ic', tracking: { status: 'open' } },
  };
  const summary = summarizeSurvey({ template: noChecklistTemplate, markers, rows: true });
  assert.deepEqual(summary.totals, { items: 3, done: 1, partly: 1, notStarted: 1, withIssues: 0 });
  const cam = summary.categories.find((c) => c.name === 'Camera');
  assert.equal(cam.done, 1);
  assert.equal(cam.notStarted, 0);
  assert.equal(cam.rows[0].status, 'done');
});

test('Export data filename and summary heading prefer Project name over template name (#1714)', async () => {
  const { surveyExportBaseName } = await import('../src/services/excelSummarySheet.js');
  assert.equal(
    surveyExportBaseName({ projectName: 'Pass14 South Amboy Chain', documentName: 'Plan.pdf', templateName: 'QA Template' }),
    'Pass14 South Amboy Chain',
  );
  assert.equal(
    surveyExportBaseName({ projectName: '', documentName: 'Pass14 Plot Roundtrip.pdf', templateName: 'QA Template' }),
    'Pass14 Plot Roundtrip',
  );
  assert.equal(
    surveyExportBaseName({ projectName: '', documentName: '', templateName: 'QA Template' }),
    'QA Template',
  );

  const workbook = new ExcelJS.Workbook();
  addSummarySheet(workbook, { template: TEMPLATE, markers: MARKERS, title: 'Pass14 South Amboy Chain' });
  const rows = [];
  workbook.getWorksheet('Summary').eachRow((row) => rows.push(row.values.slice(1)));
  assert.deepEqual(rows[0], ['Pass14 South Amboy Chain: summary']);
});

test('two Modules with a Door: the summary says which Door, as the Excel tabs do', () => {
  const twice = { name: 'Walk', modules: [
    { id: 'm1', name: 'Rough-in', categories: [{ id: 'd1', name: 'Door', checklist: [{ id: 'a', text: 'Cables pulled' }] }, { id: 'c', name: 'Camera', checklist: [] }] },
    { id: 'm2', name: 'Final', categories: [{ id: 'd2', name: 'door', checklist: [{ id: 'b', text: 'Lock installed' }] }] },
  ] };
  const summary = summarizeSurvey({ template: twice, markers: { x: { name: '101', categoryId: 'd1', checklistResponses: { a: { selection: 'N' } } }, y: { name: '101', categoryId: 'd2' }, z: { name: 'C1', categoryId: 'c' } } });
  assert.deepEqual(summary.categories.map((c) => c.name), ['Door - Rough-in', 'Camera', 'door - Final']);
});
