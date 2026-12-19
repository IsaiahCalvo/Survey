/* #2282: in Across + Grid a typed jump runs Fit page on the page's column.
   With 40 pages in 3 rows the last column holds page 40 alone, so the fit
   measured one page and zoomed 28% to 84%, losing the grid. Every column now
   fits at the one zoom of the tallest column. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeSpreadPages, stripColumnBox, stripFullColumnBox } from '../src/utils/pageSpreads.js';

const pages = (n, w = 100, h = 150) => Array.from({ length: n }, () => ({ w, h }));

// What the viewer fits for a page in a turned view (PdfjsViewerContainer).
const fitBox = (place, dims, index) => {
  const columnDim = stripColumnBox(place, dims, index);
  return (columnDim && stripFullColumnBox(place, dims)) || columnDim || dims[index];
};

test('a page alone in the last column fits the same box as a full column', () => {
  const dims = pages(40);
  const grid = placeSpreadPages(dims, 'strip-grid-3', 10);
  const full = { w: 100, h: 470 };
  assert.deepEqual(fitBox(grid, dims, 39), full, 'page 40, alone in its column');
  for (const i of [0, 7, 24, 36, 37, 38]) assert.deepEqual(fitBox(grid, dims, i), full, `page ${i + 1}`);
});

test("Cover's lone page 1 and Double's odd last page fit like the rest", () => {
  const dims = pages(5);
  const cover = placeSpreadPages(dims, 'strip-cover', 10);
  assert.deepEqual(fitBox(cover, dims, 0), fitBox(cover, dims, 1));
  const double = placeSpreadPages(dims, 'strip-double', 10);
  assert.deepEqual(fitBox(double, dims, 4), fitBox(double, dims, 0));
});

test('the full column takes the widest and tallest column, and only turned views have one', () => {
  const dims = [{ w: 100, h: 150 }, { w: 100, h: 150 }, { w: 200, h: 120 }];
  const grid = placeSpreadPages(dims, 'strip-grid-2', 10);
  assert.deepEqual(stripFullColumnBox(grid, dims), { w: 200, h: 310 });
  assert.equal(stripFullColumnBox(placeSpreadPages(dims, 'strip', 10), dims), null);
  assert.equal(stripFullColumnBox(placeSpreadPages(dims, 'grid-2', 10), dims), null);
  assert.equal(stripFullColumnBox(null, dims), null);
});

test('the viewer fits the full column whenever the page stands in a column', () => {
  const viewer = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const fitDim = \(columnDim && stripFullColumnBox\(spreadPlaceRef\.current, dimsPtRef\.current\)\) \|\| pageDim;/);
  assert.match(viewer, /const d = \{ \.\.\.fitDim, w: resolveFitPageWidth\(\{ phone: phoneLayout, mode: target, pageWidth: fitDim\.w,/);
});
