// Tester #1931: offline in a clean browser the rollout flags are all off, and
// the viewer held the marks back from the left rail unless the Markups list,
// the properties panel or the author chip was on, so Pages thumbnails (#1687)
// showed no marks. Pages now gets its own flag-free copy of the marks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const viewer = read('src/PDFViewer.jsx');
const sidebar = read('src/PDFSidebar.jsx');

function leftRailApiBlock() {
  const start = viewer.indexOf('const nextLeftRailApi = {');
  assert.ok(start > 0, 'left rail API object found');
  return viewer.slice(start, viewer.indexOf('onLeftRailApiChange(', start));
}

test('the left rail carries a copy of the marks for Pages with no flag check', () => {
  assert.match(leftRailApiBlock(), /\n\s+pageMarksByPage: annotationsByPage,\n/);
});

test('Pages draws thumbnail marks from that copy', () => {
  assert.match(sidebar, /\n\s+pageMarksByPage = null,\n/);
  assert.match(sidebar, /<PagesPanel\s+pdfDoc=\{pdfDoc\}\s+annotationsByPage=\{pageMarksByPage \|\| annotationsByPage\}/);
});
