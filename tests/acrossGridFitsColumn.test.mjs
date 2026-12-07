// #2052: Across + Grid stacks N pages down each column (KAL-716, Drawboard
// picture 44), so a fit measures the page's column, as Down fits its row,
// and the View card calls the number rows, not columns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeSpreadPages, stripColumnBox, stripColumnPageCount } from '../src/utils/pageSpreads.js';

const page = (w = 100, h = 150) => ({ w, h });

test('a fit in Across measures the column the page stands in', () => {
  const dims = [page(), page(), page(), page(), page()];
  const grid = placeSpreadPages(dims, 'strip-grid-3', 10);
  assert.deepEqual(stripColumnBox(grid, dims, 0), { w: 100, h: 470 }, 'three pages and two gaps');
  assert.deepEqual(stripColumnBox(grid, dims, 2), { w: 100, h: 470 });
  assert.deepEqual(stripColumnBox(grid, dims, 4), { w: 100, h: 310 }, 'the short last column');
  const cover = placeSpreadPages(dims, 'strip-cover', 10);
  assert.deepEqual(stripColumnBox(cover, dims, 0), { w: 100, h: 310 }, "Cover's lone page 1 keeps its low slot");
  assert.equal(stripColumnBox(placeSpreadPages(dims, 'strip', 10), dims, 0), null, 'Single across fits the page');
  assert.equal(stripColumnBox(placeSpreadPages(dims, 'grid-3', 10), dims, 0), null, 'Down fits the row');
  assert.equal(stripColumnBox(null, dims, 0), null);
});

test('the fit on open counts the pages a column holds', () => {
  assert.equal(stripColumnPageCount('strip-grid-3', 10), 3);
  assert.equal(stripColumnPageCount('strip-grid-6', 4), 4);
  assert.equal(stripColumnPageCount('strip-grid-auto', 30), 6);
  assert.equal(stripColumnPageCount('strip-double', 10), 2);
  assert.equal(stripColumnPageCount('strip-cover', 1), 1);
  assert.equal(stripColumnPageCount('strip', 10), 0);
  assert.equal(stripColumnPageCount('grid-3', 10), 0);
});

test('the viewer fits and lands the column, and the card says rows in Across', () => {
  const viewer = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const columnDim = stripColumnBox\(spreadPlaceRef\.current, dimsPtRef\.current, pageIndex\);\n\s+const pageDim = columnDim \|\|/);
  assert.match(viewer, /pageTop: topAt\(pageIndex, s\) - columnLift,/);
  assert.match(viewer, /stripViewRef\.current \? stripColumnPageCount\(stripSpreadMode\(spreadModeRef\.current\), pdf\.numPages\) : 0/);
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /const gridAcross = gridOn && scroll === 'across';/);
  assert.match(shell, /row\('view-card-columns', gridAcross \? 'Rows' : 'Columns'/);
  assert.match(shell, /`\$\{columns\} \$\{gridAcross \? 'down' : 'across'\}`/);
});
