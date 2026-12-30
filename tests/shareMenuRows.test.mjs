// KAL-1001: the Share menu of an open file is one list in one order in Survey,
// Walkthru and Plot, with one picture for a row.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shareMenuRows } from '../src/utils/shareMenuRows.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ids = ['share', 'sendWalkthru', 'sendPlot', 'exportPdf', 'print', 'exportPptx', 'exportXlsx', 'exportXfdf', 'exportZip', 'pdfTools', 'saveOneDrive', 'saveGoogle', 'driveSync', 'jobFile'];
const all = Object.fromEntries(ids.map((id) => [id, () => id]));

test('every row, in the shared order and words, with a line between the groups', () => {
  const rows = shareMenuRows(all, { driveSync: { label: 'Sync to OneDrive…', icon: 'oneDrive' } });
  assert.deepEqual(rows.map((row) => row.label), [
    'Invite people or copy link…', 'Send to Walkthru', 'Send to Plot',
    'Export PDF…', 'Print…', 'Export PowerPoint (.pptx)', 'Export Excel (.xlsx)', 'Export annotations (XFDF)', 'Export review package (ZIP)', 'PDF tools…',
    'Save to OneDrive…', 'Save to Google Drive…', 'Sync to OneDrive…', 'Download job file (.kvjob)',
  ]);
  assert.deepEqual(rows.filter((row) => row.separatorBefore).map((row) => row.id), ['share', 'sendWalkthru', 'exportPdf', 'saveOneDrive', 'jobFile']);
  assert.equal(rows.at(-1).onSelect(), 'jobFile');
});

test('two rows share a picture only when both go to the same drive, and every icon exists', () => {
  const rows = shareMenuRows(all, { driveSync: { label: 'Sync to OneDrive…', icon: 'oneDrive' } });
  // Save to OneDrive and Sync to OneDrive both wear OneDrive's logo (KAL-1072).
  const others = rows.filter((row) => row.id !== 'driveSync');
  assert.equal(new Set(others.map((row) => row.icon)).size, others.length);
  const icons = read('src/Icons.jsx');
  for (const row of rows) assert.match(icons, new RegExp(`\\n {4,6}${row.icon}: (\\(|logo)`), row.icon);
});

test('a row that cannot work is left out, and its group keeps its line', () => {
  const rows = shareMenuRows({ ...all, share: null, exportPdf: undefined, driveSync: null });
  assert.equal(rows.some((row) => ['share', 'exportPdf', 'driveSync'].includes(row.id)), false);
  assert.equal(rows.find((row) => row.id === 'print').separatorBefore, true);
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

test('someone who can only view gets no Share, Send or job file', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /const shareViewOnly = bottomToolbarApi\?\.viewOnly === true;/);
  for (const start of ['share: !shareViewOnly &&', 'sendWalkthru: shareViewOnly ? null :', 'sendPlot: shareViewOnly ? null :', 'jobFile: !shareViewOnly &&']) {
    assert.ok(shell.includes(start), start);
  }
  assert.match(read('src/PDFViewer.jsx'), /const viewOnly = Boolean\(pdfFile\?\.id\) && yjsDocRole === 'viewer'/);
});
