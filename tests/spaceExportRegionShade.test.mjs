import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// The exported space PDF came out grey inside its region: the shade was cut out
// of the page's own canvas, which wiped the drawing with it. The cut must only
// ever happen on the shade's own canvas.
const SHARED = readFileSync(new URL('../src/viewerShared.js', import.meta.url), 'utf8');
const VIEWER = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');

test('the region shade never erases the page it is laid over', () => {
  const start = SHARED.indexOf('export const applyRegionMaskToCanvasContext');
  const body = SHARED.slice(start, SHARED.indexOf('\n};', start));
  assert.doesNotMatch(body, /\bcontext\.globalCompositeOperation = 'destination-out'/);
  assert.match(body, /\bctx\.globalCompositeOperation = 'destination-out'/);
  assert.match(body, /context\.drawImage\(cover, 0, 0\)/);
});

test('the space PDF draws its pages sharper than 72 dots per inch', () => {
  const start = VIEWER.indexOf('const handleExportSpaceToPDF');
  const body = VIEWER.slice(start, VIEWER.indexOf('const handleSpaceDelete', start));
  assert.match(body, /getViewport\(\{ scale: dotsPerPoint \}\)/);
  assert.match(body, /applyRegionMaskToCanvasContext\(context, pageEntry\.regions, dotsPerPoint\)/);
});
