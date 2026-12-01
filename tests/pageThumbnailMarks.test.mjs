// Tester #1687: a page thumbnail shows the marks on that page, not a blank sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageMarksPaintPlan } from '../src/sidebar/pageMarksPaintPlan.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const markup = { objects: [{ type: 'rect' }], callouts: [] };

test('#1687: a page with no marks paints nothing', () => {
  assert.equal(pageMarksPaintPlan({ pageWidth: 612, pageHeight: 792, boxWidth: 120, markup: { objects: [], callouts: [] } }), null);
  assert.equal(pageMarksPaintPlan({ pageWidth: 0, pageHeight: 792, boxWidth: 120, markup }), null);
  assert.equal(pageMarksPaintPlan({ pageWidth: 612, pageHeight: 792, boxWidth: 0, markup }), null);
});

test('#1687: the marks canvas fills the thumbnail box at the page shape', () => {
  const plan = pageMarksPaintPlan({ pageWidth: 612, pageHeight: 792, boxWidth: 120, dpr: 2, markup });
  assert.equal(plan.width, 240);
  assert.equal(plan.height, Math.round(240 * 792 / 612));
  assert.equal(plan.options.drawScale, 240 / 612);
  assert.equal(plan.options.drawScaleY, plan.height / 792);
  assert.equal(plan.options.objects, markup.objects);
});

test('#1687: a sharp screen paints at most twice the box size', () => {
  const plan = pageMarksPaintPlan({ pageWidth: 612, pageHeight: 792, boxWidth: 100, dpr: 3, markup });
  assert.equal(plan.width, 200);
});

test('#1687: the Pages panel lays the marks over each thumbnail', () => {
  const panel = read('src/sidebar/PagesPanel.jsx');
  assert.match(panel, /<PageMarksOverlay[\s\S]*?pageAnnotations=\{annotationsByPage\[pageNumber\]\}/);
  assert.match(read('src/PDFSidebar.jsx'), /<PagesPanel[\s\S]*?annotationsByPage=\{annotationsByPage\}/);
});
