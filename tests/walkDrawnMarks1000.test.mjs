// KAL-1000: New / Import > Walkthru reads the walk itself. It brought the pages
// and the devices and left every drawn mark behind, a redaction box too, so the
// words under the box came in for anyone to read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { init } from '@embedpdf/pdfium';
import { PdfEngine, PdfiumNative } from '@embedpdf/engines/pdfium';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { readDrawnMarks, walkDrawnMarks } from '../src/suite/walkDrawnMarks.js';
import { cutRedactions } from '../src/utils/cutRedactions.js';
import { pdfDrawingHash } from '../src/suite/jobSheets.js';
import { uprightSpot } from '../src/suite/walkMarkup.js';

const toArrayBuffer = (v) => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
async function createEngine() {
  const wasm = readFileSync(fileURLToPath(import.meta.resolve('@embedpdf/pdfium/pdfium.wasm')));
  const module = await init({ wasmBinary: toArrayBuffer(wasm) });
  return new PdfEngine(new PdfiumNative(module, { fontFallback: null }), { imageConverter: async () => { throw new Error('no pictures'); } });
}
const cut = (pdf, pages) => cutRedactions(pdf, pages, { createEngine });

async function words(blob) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), verbosity: 0 }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n += 1) out.push((await (await pdf.getPage(n)).getTextContent()).items.map((item) => item.str).join(' ').trim());
  return out;
}

// Page 1 is saved sideways: 600 x 400 with /Rotate 90, so it shows 400 wide and 600 tall.
async function plan() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([600, 400]);
  first.drawText('SECRET', { x: 60, y: 300, size: 20, font });
  first.drawText('PUBLIC', { x: 60, y: 100, size: 20, font });
  first.setRotation(degrees(90));
  for (const name of ['HIDDEN', 'THIRD']) doc.addPage([600, 400]).drawText(name, { x: 60, y: 200, size: 20, font });
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

const at = (xPct, yPct) => ({ xPct, yPct });
const box = (l, t, r, b) => [at(l, t), at(r, t), at(r, b), at(l, b), at(l, t)];
const stroke = (points, extra) => ({ points, geometry: { type: 'centerline', segments: [points] }, color: '#112233', opacity: 1, widthPx: 4, ...extra });
const row = (id, page_index, value, kind = 'pen') => ({ id, floor_id: 'f1', page_index, kind, stroke: value, created_at: '2026-12-24T00:00:00Z' });
// As it shows on the sideways page: SECRET runs down the page at x 0.75 (300 / 400), y 0.1 to 0.25.
const rows = [
  row('hide', 0, stroke(box(0.7, 0.08, 0.85, 0.3), { textMarkup: { kind: 'redact', text: 'SECRET', quads: [[at(0.7, 0.08), at(0.85, 0.08), at(0.7, 0.3), at(0.85, 0.3)]] } })),
  row('box', 0, stroke(box(0.1, 0.2, 0.3, 0.6), { shape: { kind: 'rect' } })),
  row('link', 0, stroke(box(0.1, 0.7, 0.3, 0.8), { link: { kind: 'page', floorId: 'f1', pageIndex: 2 } })),
  row('gone', 1, stroke(box(0.1, 0.1, 0.2, 0.2), { shape: { kind: 'rect' } })),
];

async function arrive({ marks = rows, cutWith = cut } = {}) {
  const pdf = await plan();
  const sent = [];
  let byPage = {};
  let markers = {};
  const meta = {};
  await sendWalkToProject({
    supabase: { storage: { from: () => ({ download: async () => ({ data: pdf, error: null }) }) } },
    walk: {
      walk: { id: 'w1', name: 'Walk' }, nodeTypes: [{ id: 'cam', name: 'Camera' }],
      pageOrder: [{ floorId: 'f1', pageIndex: 0 }, { floorId: 'f1', pageIndex: 1, hidden: true }, { floorId: 'f1', pageIndex: 2 }],
      floors: [{ id: 'f1', name: 'Plan', asset: { format: 'pdf', storage_path: 'plan.pdf' }, nodes: [{ id: 'n1', page_index: 0, x_pct: 0.1, y_pct: 0.75, node_type_id: 'cam', title: 'C-1', suite_device_id: 's1' }] }],
    },
    template: { entities: [], modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera' }] }] }, moduleId: 'm1', categoryFor: { cam: 'c1' },
    drawnMarks: walkDrawnMarks(marks, { cut: cutWith }), importMarkups: importJobMarkups,
    addPdfToProject: async (file) => { sent.push(file); return { id: 'doc' }; },
    openDoc: async () => ({
      getSurveyMarkers: () => markers, applySurveyMarkers: (next) => { markers = next; },
      getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; },
    }),
    pageSizes: async (blob) => {
      const doc = await PDFDocument.load(await blob.arrayBuffer());
      return (n) => {
        const page = doc.getPage(n - 1);
        const { width, height } = page.getSize();
        const rotation = page.getRotation().angle;
        return rotation % 180 ? { width: height, height: width, rotation } : { width, height, rotation };
      };
    },
    newId: (() => { let n = 0; return () => `id-${++n}`; })(),
  });
  return { file: sent[0], byPage, markers: Object.values(markers), meta };
}

test('a redaction is cut out of the page before the page comes in', async () => {
  const { file, byPage } = await arrive();
  assert.deepEqual(await words(file), ['PUBLIC', 'THIRD']);
  assert.ok(!JSON.stringify(byPage).includes('SECRET'));
  assert.ok(!byPage[1].objects.some((mark) => mark.data?.markupType === 'redact'));
});

test('a mark under a redaction goes with it, as when redactions are applied', async () => {
  const marks = [...rows,
    row('note', 0, stroke([at(0.72, 0.1)], { text: { kind: 'text', value: 'SECRET is 4471', fontSizePx: 14 } })),
    row('level', 0, stroke([at(0.6, 0.2), at(0.9, 0.2)], { shape: { kind: 'line' } })),
    row('beside', 0, stroke([at(0.4, 0.1)], { text: { kind: 'text', value: 'PULL BOX', fontSizePx: 14 } }))];
  const { byPage } = await arrive({ marks });
  assert.ok(!JSON.stringify(byPage).includes('4471'));
  assert.equal(byPage[1].objects.length, 3);
  assert.ok(JSON.stringify(byPage).includes('PULL BOX'));
});

test('no page comes in when a redaction cannot be cut', async () => {
  await assert.rejects(arrive({ cutWith: async () => { throw new Error('Could not apply redactions on page 1.'); } }), /Could not apply redactions/);
});

test('marks and devices land where they were on a sheet saved sideways', async () => {
  const { byPage, markers } = await arrive();
  const rect = byPage[1].objects.find((mark) => mark.type === 'Rect' && !mark.data.link);
  assert.deepEqual([rect.left, rect.top, rect.width, rect.height].map(Math.round), [40, 120, 80, 240]);
  // Walkthru saves a Node from the page with no turn: 0.1, 0.75 shows at 0.25, 0.1.
  const [marker] = markers;
  const { x, y, width, height } = marker.bounds;
  assert.deepEqual([x + width / 2, y + height / 2].map(Math.round), [100, 60]);
});

test('a link follows its page past a hidden one, and a hidden page brings no marks', async () => {
  const { byPage } = await arrive();
  assert.deepEqual(byPage[1].objects.map((mark) => mark.data?.link).filter(Boolean), [{ kind: 'page', page: 2 }]);
  assert.deepEqual(Object.keys(byPage), ['1']);
});

test('the same walk gives the same drawing on every send', async () => {
  const hash = async () => pdfDrawingHash(new Uint8Array(await (await arrive()).file.arrayBuffer()));
  assert.equal(await hash(), await hash());
});

test('marks that cannot be read stop the import', async () => {
  const query = { select: () => query, eq: () => query, is: () => query, order: () => query, maybeSingle: async () => ({ data: null }), range: async () => ({ data: null, error: { message: 'offline' } }) };
  await assert.rejects(readDrawnMarks({ schema: () => ({ from: () => query }) }, 'w1'), /Could not read the walk's marks: offline/);
});

test('marks on a layer switched off in Walkthru stay out, but a redaction and the plan scale do not', async () => {
  const layers = [{ id: 'default', name: 'Default layer', visible: true }, { id: 'off', name: 'Draft', visible: false }];
  const pin = (id, layerId) => ({ id, floor_id: 'f1', page_index: 0, stroke: { layerId, counter: { seriesId: 's', displayNumber: 1 } } });
  const data = [
    pin('pin1', 'off'), pin('pin2', 'default'),
    { id: 'seen', floor_id: 'f1', page_index: 0, stroke: { layerId: 'gone' } },
    { id: 'box', floor_id: 'f1', page_index: 0, stroke: { layerId: 'off', textMarkup: { kind: 'redact' } } },
    { id: 'scale', floor_id: 'f1', page_index: 0, stroke: { layerId: 'off', pageScale: {} } },
  ];
  const query = { select: () => query, eq: () => query, is: () => query, order: () => query, maybeSingle: async () => ({ data: { annotation_layers: { layers } } }), range: async () => ({ data }) };
  const rows = walkDrawnMarks(await readDrawnMarks({ schema: () => ({ from: () => query }) }, 'w1')).rowsOf('f1');
  assert.deepEqual(rows.map(({ id }) => id), ['pin2', 'seen', 'box', 'scale']);
  const failing = { ...query, maybeSingle: async () => ({ error: { message: 'offline' } }) };
  for (const key of ['select', 'eq']) failing[key] = () => failing;
  await assert.rejects(readDrawnMarks({ schema: () => ({ from: () => failing }) }, 'w1'), /layers: offline/);
});

test('a spot on a turned page and back', () => {
  assert.deepEqual(uprightSpot({ x: 0.25, y: 0.1 }, 90), { x: 0.1, y: 0.75 });
  assert.deepEqual(uprightSpot({ x: 0.25, y: 0.1 }, 180), { x: 0.75, y: 0.9 });
  assert.deepEqual(uprightSpot({ x: 0.25, y: 0.1 }, 270), { x: 0.9, y: 0.25 });
  assert.deepEqual(uprightSpot({ x: 0.25, y: 0.1 }), { x: 0.25, y: 0.1 });
});
