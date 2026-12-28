import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRegionMaskToCanvasContext } from '../src/viewerShared.js';
import { spacePdfPageScale } from '../src/utils/spacePdfPageRender.js';

// KAL-445 (2026-08-19): "exporting a space appears to hang the app".
//
// The space PDF export used to call `sourcePage.render({ canvasContext, viewport })`
// directly, i.e. with pdf.js's default `intent: 'display'`. pdf.js steps a
// display render forward with requestAnimationFrame, and browsers stop issuing
// animation frames when the window is hidden, minimised or fully covered. The
// export paints an OFF-SCREEN canvas, so nothing else forces frames either — the
// render stopped part-way and its promise never settled. The user got no file,
// no error and no message: a paid feature that looked frozen.
//
// These are source-text guards: both handlers live inside the 34k-line
// PDFViewer component and are not unit-mountable here.
const VIEWER_SOURCE = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');

function spacePdfExportBody() {
  const start = VIEWER_SOURCE.indexOf('const handleExportSpaceToPDF');
  assert.notEqual(start, -1, 'handleExportSpaceToPDF must still exist');
  const end = VIEWER_SOURCE.indexOf('const handleSpaceDelete', start);
  assert.notEqual(end, -1, 'expected handleSpaceDelete to follow handleExportSpaceToPDF');
  return VIEWER_SOURCE.slice(start, end);
}

function spaceCsvExportBody() {
  const start = VIEWER_SOURCE.indexOf('const handleExportSpaceToCSV');
  assert.notEqual(start, -1, 'handleExportSpaceToCSV must still exist');
  const end = VIEWER_SOURCE.indexOf('const handleExportSpaceToPDF', start);
  assert.notEqual(end, -1, 'expected handleExportSpaceToPDF to follow handleExportSpaceToCSV');
  return VIEWER_SOURCE.slice(start, end);
}

test('space PDF export goes through the off-screen page renderer', () => {
  const body = spacePdfExportBody();

  assert.match(
    body,
    /await renderPdfPageForExport\(\{/,
    'the export must use the shared off-screen renderer (print intent + timeout)'
  );
  assert.match(
    VIEWER_SOURCE,
    /import \{ renderPdfPageForExport[^}]*\} from '\.\/utils\/spacePdfPageRender\.js';/
  );
});

test('space PDF export never renders a page with the animation-frame-driven default intent', () => {
  const body = spacePdfExportBody();

  // The exact call shape that caused the freeze must not come back.
  assert.doesNotMatch(
    body,
    /\.render\(\s*\{[^}]*\}\s*\)\s*\.promise/s,
    'a bare sourcePage.render({...}).promise here hangs whenever the window is not producing animation frames'
  );
});

test('space PDF export tells the user it started, finished, or failed', () => {
  const body = spacePdfExportBody();

  assert.match(body, /showToast\('Preparing the space PDF/, 'the user must see the export start');
  assert.match(body, /showToast\(`Exported \$\{link\.download\}`, 'success'\)/, 'the user must see the export finish');
  assert.match(body, /showToast\('Unable to export this space to PDF[^']*', 'error'\)/, 'a failure must be visible, never silent');
  assert.match(body, /\} finally \{\s*\n\s*spacePdfExportInFlightRef\.current = false;/, 'the in-flight guard must always be released');
});

test('space CSV export reports success and failure instead of finishing in silence', () => {
  const body = spaceCsvExportBody();

  assert.match(body, /showToast\(`Exported \$\{link\.download\}`, 'success'\)/);
  assert.match(body, /showToast\('Unable to export this space to CSV[^']*', 'error'\)/);
});

test('a space PDF page is drawn sharp, and never over what an iPhone can draw', () => {
  assert.equal(spacePdfPageScale(612, 792), 3);
  for (const [w, h] of [[1224, 792], [2592, 1728], [3456, 2592], [14400, 14400]]) {
    const scale = spacePdfPageScale(w, h);
    assert.ok(w * scale * h * scale <= 16_700_000, `${w} by ${h}`);
  }
  assert.ok(spacePdfPageScale(2592, 1728) > 1.8);
});

test('greying out a page never cuts the drawing out of the picked area (KAL-1018)', () => {
  const makeContext = (canvas) => {
    const calls = [];
    const target = { canvas, calls };
    return new Proxy(target, {
      get: (t, key) => (key in t ? t[key] : (...args) => {
        calls.push([key, t.globalCompositeOperation || 'source-over', ...args]);
        return key === 'createPattern' ? {} : undefined;
      }),
      set: (t, key, value) => { t[key] = value; return true; },
    });
  };
  const before = globalThis.document;
  const made = [];
  globalThis.document = {
    createElement: () => {
      const canvas = {};
      const context = makeContext(canvas);
      canvas.getContext = () => context;
      made.push(context);
      return canvas;
    },
  };
  try {
    const page = makeContext({ width: 300, height: 300 });
    applyRegionMaskToCanvasContext(page, [{ regionId: 'a', regionType: 'rectangular', coordinates: [10, 10, 50, 10, 50, 50, 10, 50] }], 3);
    assert.ok(page.calls.some(([name]) => name === 'drawImage'), 'the cover is laid over the page');
    assert.ok(!page.calls.some(([, mode]) => mode === 'destination-out'), 'nothing is cut out of the page');
    const cut = made[0].calls.filter(([name, mode]) => name === 'fill' && mode === 'destination-out');
    assert.equal(cut.length, 1, 'the area is cut out of the cover');
    assert.deepEqual(made[0].calls.find(([name]) => name === 'moveTo').slice(2), [30, 30]);
  } finally {
    globalThis.document = before;
  }
});
