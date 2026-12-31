// KAL-1001: the Share menu of an open file is one list in one order in Survey,
// Walkthru and Plot, with one picture for a row.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shareMenuRows } from '../src/utils/shareMenuRows.js';
import { surveyTemplateForShare } from '../src/utils/surveyForShare.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ids = ['share', 'sendWalkthru', 'sendPlot', 'exportPdf', 'print', 'exportPptx', 'exportXlsx', 'surveyReport', 'exportXfdf', 'exportZip', 'pdfTools', 'saveOneDrive', 'saveGoogle', 'driveSync', 'liveSheet', 'jobFile'];
const all = Object.fromEntries(ids.map((id) => [id, () => id]));

test('every row, in the shared order and words, with a line between the groups', () => {
  const rows = shareMenuRows(all, { driveSync: { label: 'Sync to OneDrive…', icon: 'oneDrive' } });
  assert.deepEqual(rows.map((row) => row.label), [
    'Invite people or copy link…', 'Send to Walkthru', 'Send to Plot',
    'Export PDF…', 'Print…', 'Export PowerPoint (.pptx)', 'Export Excel (.xlsx)', 'Export survey report…', 'Export annotations (XFDF)', 'Export review package (ZIP)', 'PDF tools…',
    'Save to OneDrive…', 'Save to Google Drive…', 'Sync to OneDrive…', 'Sync Excel or Google Sheets…', 'Save a copy of this document',
  ]);
  assert.deepEqual(rows.filter((row) => row.separatorBefore).map((row) => row.id), ['share', 'sendWalkthru', 'exportPdf', 'saveOneDrive', 'jobFile']);
  assert.equal(rows.at(-1).onSelect(), 'jobFile');
});

test('two rows share a picture only when both are the same maker’s, and every icon exists', () => {
  const rows = shareMenuRows(all, { driveSync: { label: 'Sync to OneDrive…', icon: 'oneDrive' } });
  // Save to OneDrive and Sync to OneDrive both wear OneDrive's logo, and the two
  // Excel rows wear Excel's (KAL-1072).
  const others = rows.filter((row) => !['driveSync', 'liveSheet'].includes(row.id));
  assert.equal(new Set(others.map((row) => row.icon)).size, others.length);
  const icons = read('src/Icons.jsx');
  for (const row of rows) assert.match(icons, new RegExp(`\\n {4,6}${row.icon}: (\\(|logo)`), row.icon);
});

test('a row that cannot work is left out, and its group keeps its line', () => {
  const rows = shareMenuRows({ ...all, share: null, exportPdf: undefined, driveSync: null });
  assert.equal(rows.some((row) => ['share', 'exportPdf', 'driveSync'].includes(row.id)), false);
  assert.equal(rows.find((row) => row.id === 'print').separatorBefore, true);
});

test('a row that is off for now stays, with its reason', () => {
  const rows = shareMenuRows(all, { exportXlsx: { offReason: 'Add a survey item to export' } });
  assert.equal(rows.find((row) => row.id === 'exportXlsx').offReason, 'Add a survey item to export');
  for (const file of ['src/components/ExportMenu.jsx', 'src/mobile/ShareSheet.jsx']) {
    assert.match(read(file), /activateOrExplain\((item|row)\.offReason, \1\.onSelect\)/, file);
  }
});

const door = { id: 't1', modules: [{ id: 'm1' }] };
const lock = { id: 't2', modules: [{ id: 'm2' }] };
const memory = (value) => ({ getItem: () => value, setItem() { assert.fail('reads only'); }, removeItem() { assert.fail('reads only'); } });

test('Share exports the open Template, and with Survey off the one Survey would open with', () => {
  const markers = { a: { moduleId: 'm1' }, b: { moduleId: 'm1' }, c: { moduleId: 'm2' } };
  const templates = [door, lock];
  const pick = (over) => surveyTemplateForShare({ templates, markers, documentKey: 'doc', storage: memory(null), ...over });
  assert.equal(pick({ selected: lock }), lock);
  assert.equal(pick({ storage: memory('t2') }), lock);
  assert.equal(pick({}), door); // the one most of its items belong to
  assert.equal(pick({ storage: memory('gone') }), door); // a deleted Template
  const kept = { ...door, name: 'the version this document keeps' };
  assert.equal(pick({ versionOf: (template) => (template === door ? kept : template) }), kept);
});

test('no survey item, no survey to export', () => {
  const storage = memory(null);
  assert.equal(surveyTemplateForShare({ templates: [door], markers: {}, storage }), null);
  assert.equal(surveyTemplateForShare({ templates: [door], markers: { a: { moduleId: 'other' } }, storage }), null);
  assert.equal(surveyTemplateForShare({ selected: door, templates: [door, lock], markers: { a: { moduleId: 'm2' } }, storage }), null);
});

test('the desktop menu and the phone rail draw the same rows', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /items=\{shareRows\}/);
  assert.match(shell, /shareRows=\{shareRows\}/);
  // Send left the export dialog once the menu had it.
  assert.doesNotMatch(read('src/components/ExportPdfDialog.jsx'), /Send to|onSend/);
});

test('the job file is the package a send uploads', () => {
  const dash = read('src/Dashboard.jsx');
  // The third call keeps no file: it reads what a drawing that was locked sent (KAL-1055).
  assert.equal((dash.match(/await packJobFile\(\{[^\n]*quiet: true/g) || []).length, 1);
  assert.equal((dash.match(/await packJobFile\(/g) || []).length, 3);
  assert.equal((dash.match(/exportSurveyJob\(/g) || []).length, 1);
});

test('someone who can only view gets no Share, Send, live sheet or saved copy', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /const shareViewOnly = bottomToolbarApi\?\.viewOnly === true;/);
  for (const start of ['share: !shareViewOnly &&', 'sendWalkthru: shareViewOnly ? null :', 'sendPlot: shareViewOnly ? null :', 'jobFile: !shareViewOnly &&']) {
    assert.ok(shell.includes(start), start);
  }
  assert.match(shell, /liveSheet: shareSurveyTemplate && sheetSyncOn && !shareViewOnly/);
  assert.match(read('src/PDFViewer.jsx'), /const viewOnly = Boolean\(pdfFile\?\.id\) && yjsDocRole === 'viewer'/);
});

test('the phone\'s Share drawer keeps every row of the web menu, in its order', async () => {
  const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/mobile/ShareSheet.jsx', import.meta.url), 'utf8'));
  const inDrawer = [...source.slice(source.indexOf('SHARE_GROUPS'), source.indexOf(']);')).matchAll(/ids: \[([^\]]+)\]/g)]
    .flatMap((match) => match[1].match(/\w+/g));
  const every = new Proxy({}, { get: () => () => {} });
  assert.deepEqual(inDrawer, shareMenuRows(every).map((row) => row.id));
});
