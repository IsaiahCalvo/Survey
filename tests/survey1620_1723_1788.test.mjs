import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName } from 'pdf-lib';
import { smoothVariableCenterline, directVariableRing, variableWidthPolygon } from '../src/utils/penWidthInk.js';
import { penWidthFactors, proSpeedFactor } from '../src/utils/penTypes.js';
import { buildFreehandCommitJSON } from '../src/utils/annotationCreationCommit.js';
import { polygonSetToCommands } from '../src/utils/paperAnnotationGeometry.js';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
  buildPrintableRegularAnnotationPayload,
} from '../src/utils/pdfAnnotationsPdfLib.js';
import {
  createTabSessionController,
  readTabSession,
} from '../src/tabs/tabStrip.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeSparseWave(yOffset, { steps = 14, slowFirstHalf = false } = {}) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = 80 + t * 360;
    const y = yOffset + Math.sin(t * Math.PI * 2) * 65;
    const dt = slowFirstHalf ? (i <= steps / 2 ? 55 : 6) : 16;
    const prevT = i === 0 ? 1000 : pts[i - 1].t;
    pts.push({ x, y, t: prevT + dt, p: 0.5, k: 'mouse' });
  }
  return pts;
}

test('#1620: smoothVariableCenterline subdivides curves smoothly while leaving straight lines unchanged', () => {
  const straightPts = Array.from({ length: 10 }, (_, i) => ({ x: i * 15, y: 40 }));
  const straightRadii = straightPts.map(() => 2);
  const straightRes = smoothVariableCenterline(straightPts, straightRadii);
  assert.equal(straightRes.points.length, straightPts.length, 'collinear straight span adds no extra vertices');

  const wave = makeSparseWave(200, { steps: 12 });
  const radii = wave.map((_, i) => 1 + (i % 4) * 0.5);
  const smooth = smoothVariableCenterline(wave, radii);
  assert.ok(smooth.points.length > wave.length * 3, `curved wave should subdivide smoothly (got ${smooth.points.length} from ${wave.length})`);
  assert.equal(smooth.radii.length, smooth.points.length);
  const minR = Math.min(...radii);
  const maxR = Math.max(...radii);
  for (const r of smooth.radii) {
    assert.ok(r >= minR - 1e-9 && r <= maxR + 1e-9, `interpolated radius ${r} stays within [${minR}, ${maxR}]`);
  }
});

test('#1620: Pro pen with mouse varies width at architectural-sheet speeds instead of clamping flat', () => {
  // 1.2–2.2 pt/ms is typical mouse speed on an 11x17 or 24x36 sheet zoomed to fit
  assert.ok(proSpeedFactor(1.5) > 0.65 && proSpeedFactor(1.5) < 0.9, 'medium architectural speed is between thick and thin');
  const curve = makeSparseWave(240, { steps: 18, slowFirstHalf: true });
  const factors = penWidthFactors(curve, 'pro', 4);
  const spread = Math.max(...factors) - Math.min(...factors);
  assert.ok(spread > 0.3, `Pro mouse curve should have visible width variation (spread=${spread.toFixed(3)})`);
});

test('#1620: Annotated and Flattened PDF exports preserve smooth variable-width Calligraphy and Pro strokes (including pre-smoothing saved strokes)', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const blankPdf = await doc.save();

  const calPts = makeSparseWave(180, { steps: 14 });
  const proPts = makeSparseWave(360, { steps: 18, slowFirstHalf: true });
  const calStroke = buildFreehandCommitJSON({
    tool: 'pen', id: 'cal-1', points: calPts, strokeColor: '#cc0000', strokeWidth: 5, penType: 'calligraphy',
  });
  const proStroke = buildFreehandCommitJSON({
    tool: 'pen', id: 'pro-1', points: proPts, strokeColor: '#0044cc', strokeWidth: 5, penType: 'pro',
  });

  // Also simulate a legacy pre-smoothing Calligraphy stroke (coarse unsmoothed ring on stored path)
  const coarseRadii = calStroke.data.penWidths.map((f) => Math.max(0.25, (calStroke.sourceWidth * f) / 2));
  const coarseRing = directVariableRing(calStroke.paperCenterline, coarseRadii);
  assert.ok(coarseRing, 'coarse direct ring builds for sparse wave');
  const legacyCalStroke = {
    ...calStroke,
    id: 'cal-legacy',
    data: { ...calStroke.data, id: 'cal-legacy' },
    polygons: [[coarseRing]],
    path: polygonSetToCommands([[coarseRing]]),
  };
  assert.ok(calStroke.path.length > legacyCalStroke.path.length * 2, 'new smooth variable stroke is much smoother than coarse ring');

  // 1) Annotated PDF export
  const annotBytes = await savePDFWithAnnotationsPdfLib(
    new Blob([blankPdf]),
    { 1: { version: '5.3.0', objects: [calStroke, proStroke, legacyCalStroke] } },
    { 1: { width: 612, height: 792 } },
    null,
    { returnBytes: true },
  );
  const loaded = await PDFDocument.load(annotBytes);
  const annots = loaded.getPage(0).node.Annots();
  assert.equal(annots.size(), 3);

  for (let i = 0; i < 3; i += 1) {
    const dict = loaded.context.lookup(annots.get(i));
    const ap = loaded.context.lookup(dict.get(PDFName.of('AP')));
    const nStream = loaded.context.lookup(ap.get(PDFName.of('N')));
    const stream = zlib.inflateSync(nStream.contents).toString('utf8');
    const lineOps = stream.split('\n').filter((l) => l.endsWith(' l')).length;
    assert.ok(
      lineOps > coarseRing.length * 2,
      `annot ${i} /AP /N should carry smooth variable-width outline (${lineOps} vs coarse ${coarseRing.length})`,
    );
    assert.match(stream, /\bf\*?\b/, `annot ${i} /AP /N fills variable-width ribbon`);
  }

  // 2) Flattened PDF export
  const payload = buildPrintableRegularAnnotationPayload({
    annotationsByPage: { 1: { version: '5.3.0', objects: [calStroke, proStroke, legacyCalStroke] } },
    callouts: [],
    surveyMarkers: {},
    spaces: [],
  });
  const flatBytes = await savePDFWithFlattenedRegularAnnotationsForPrint(
    new Blob([blankPdf]),
    payload.annotationsByPage,
    { 1: { width: 612, height: 792 } },
    { returnBytes: true },
  );
  assert.ok(flatBytes.length > blankPdf.length + 1000, 'flattened PDF includes smooth variable-width ink streams');
  assert.ok(variableWidthPolygon(calPts, coarseRadii).length >= 1);
});

test('#1723: phone-width tab session saves active drawing, reopens it on reload, and stays on Projects after tapping Back', () => {
  const storage = memoryStorage();
  const home = { id: 'home', isHome: true };
  const docTab = { id: 't1', name: 'B01.pdf', file: { id: 'doc-1', name: 'B01.pdf', isSupabaseDocument: true } };
  const docs = [{ id: 'doc-1', name: 'B01.pdf' }];

  // Session 1 at phone width: boot on Home, open drawing B01.pdf
  const phone1 = createTabSessionController(() => storage);
  phone1.restore({ enabled: true, userId: 'u1', documents: docs, documentsUserId: 'u1', tabs: [home], onRestore: () => {} });
  assert.equal(phone1.save({ enabled: true, userId: 'u1', tabs: [home, docTab], activeTabId: 't1' }), true);
  assert.equal(readTabSession(storage, 'u1')?.active, 'doc-1');

  // Reload at phone width: restores and activates B01.pdf
  const phone2 = createTabSessionController(() => storage);
  const restored = [];
  phone2.restore({
    enabled: true,
    userId: 'u1',
    documents: docs,
    documentsUserId: 'u1',
    tabs: [home],
    onRestore: (plan) => restored.push(plan),
  });
  assert.equal(restored.length, 1);
  assert.equal(restored[0].activeDocumentId, 'doc-1');
  assert.deepEqual(restored[0].rows.map((r) => r.id), ['doc-1']);

  // User taps Back to Projects list -> saves active: null
  phone2.save({ enabled: true, userId: 'u1', tabs: [home], activeTabId: 'home' }); // skipped restoring commit
  assert.equal(phone2.save({ enabled: true, userId: 'u1', tabs: [home, docTab], activeTabId: 'home' }), true);
  assert.equal(readTabSession(storage, 'u1')?.active, null);

  // Reload from Projects list -> stays on Projects list (activeDocumentId === null)
  const phone3 = createTabSessionController(() => storage);
  const restoredFromHome = [];
  phone3.restore({
    enabled: true,
    userId: 'u1',
    documents: docs,
    documentsUserId: 'u1',
    tabs: [home],
    onRestore: (plan) => restoredFromHome.push(plan),
  });
  assert.equal(restoredFromHome[0]?.activeDocumentId, null);

  // Dashboard must not stamp documentsUserId while initial fetch is still in flight with empty rows
  const dashboard = fs.readFileSync(path.join(repoRoot, 'src/Dashboard.jsx'), 'utf8');
  assert.match(dashboard, /if \(documentsInitialLoading && formattedDocs\.length === 0\) return;\s*onLibraryUserChange\?\./);
});

test('#1788: ToastHost clears desktop bottom chrome, skips hidden bars, updates on resize, and respects --app-toast-bottom with survey-rail footer', () => {
  const jsx = fs.readFileSync(path.join(repoRoot, 'src/components/ToastHost.jsx'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot, 'src/components/ToastHost.css'), 'utf8');

  assert.match(jsx, /DESKTOP_BOTTOM_CHROME_SELECTORS\s*=\s*\[[^\]]*\.sheet-set-bar/);
  assert.match(jsx, /isElementVisible/);
  assert.match(jsx, /window\.addEventListener\('resize',\s*updatePlacement\)/);
  assert.match(css, /bottom:\s*var\(--app-toast-bottom,\s*24px\);/);
  assert.match(css, /html\[data-undo-toast-open\]:has\(\.survey-rail__foot\)\s+\.app-toast-host\[data-bottom-clear="1"\]\s*\{\s*bottom:\s*max\(108px,\s*var\(--app-toast-bottom,\s*108px\)\);/);
});
